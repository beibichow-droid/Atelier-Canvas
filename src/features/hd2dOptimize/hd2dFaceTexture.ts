import { BufferAttribute, BufferGeometry, DoubleSide, Float16BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute, InterleavedBufferAttribute, Mesh, MeshStandardMaterial, SRGBColorSpace, Texture, Vector3 } from 'three';

type Attribute = BufferAttribute | InterleavedBufferAttribute;
const MAX_FACES = 100_000;

function appendCorners(attribute: Attribute, originals: number[], vertexCount: number): Attribute {
    if (attribute instanceof InstancedBufferAttribute) return attribute.clone();
    if (attribute.count !== vertexCount) throw new Error('顶点属性长度不一致，无法安全分配局部贴图。');
    const storage = attribute instanceof InterleavedBufferAttribute ? attribute.data.array : attribute.array;
    const result = new (storage.constructor as { new(length: number): typeof storage })((vertexCount + originals.length) * attribute.itemSize);
    for (let vertex = 0; vertex < vertexCount + originals.length; vertex++) {
        const old = vertex < vertexCount ? vertex : originals[vertex - vertexCount];
        for (let component = 0; component < attribute.itemSize; component++) result[vertex * attribute.itemSize + component] = storage[attribute instanceof InterleavedBufferAttribute ? old * attribute.data.stride + attribute.offset + component : old * attribute.itemSize + component];
    }
    const copied = attribute instanceof Float16BufferAttribute ? new Float16BufferAttribute(result, attribute.itemSize, attribute.normalized) : new BufferAttribute(result, attribute.itemSize, attribute.normalized);
    copied.name = attribute.name; if (attribute instanceof BufferAttribute) { copied.setUsage(attribute.usage); copied.gpuType = attribute.gpuType; }
    return copied;
}

/** Assigns one image across the selected region, projected in the mesh's local space.
 * Only selected corners are duplicated; all original vertices and unselected face indices remain unchanged.
 * The caller owns the transaction mesh. Nothing is assigned to it until validation and construction succeed.
 */
export function assignFaceTexture(mesh: Mesh, faceIds: number[], texture: Texture): void {
    const source = mesh.geometry, position = source.getAttribute('position'), uv = source.getAttribute('uv');
    if (!position || position.itemSize !== 3 || (uv && uv.itemSize !== 2)) throw new Error('局部贴图需要有效的三角网格和二维 UV。');
    const count = source.index?.count ?? position.count, faceCount = count / 3;
    if (!Number.isInteger(faceCount) || faceCount > MAX_FACES) throw new Error('局部贴图单网格最多支持 10 万个三角面，请先拆分网格。');
    const selected = [...new Set(faceIds)].sort((a, b) => a - b);
    if (!selected.length) throw new Error('请至少选择一个需要贴图的面。');
    if (selected.some(face => !Number.isInteger(face) || face < 0 || face >= faceCount)) throw new Error('所选面已经失效，请重新选择。');
    if (!texture?.isTexture) throw new Error('请提供有效的图片贴图。');
    const indices = Array.from({ length: count }, (_, corner) => source.index ? source.index.getX(corner) : corner);
    if (indices.some(vertex => !Number.isInteger(vertex) || vertex < 0 || vertex >= position.count)) throw new Error('模型索引超出顶点范围。');
    const corners = selected.flatMap(face => indices.slice(face * 3, face * 3 + 3)), points = corners.map(vertex => new Vector3().fromBufferAttribute(position, vertex));
    if (points.some(point => ![point.x, point.y, point.z].every(Number.isFinite))) throw new Error('选区顶点包含无效数值。');
    const normal = new Vector3(), largest = new Vector3(); let largestArea = 0;
    for (let corner = 0; corner < points.length; corner += 3) {
        const cross = new Vector3().subVectors(points[corner + 1], points[corner]).cross(new Vector3().subVectors(points[corner + 2], points[corner]));
        if (cross.lengthSq() < 1e-20) throw new Error('选区含退化三角面，请先清理再贴图。');
        normal.add(cross); if (cross.lengthSq() > largestArea) { largestArea = cross.lengthSq(); largest.copy(cross); }
    }
    if (normal.lengthSq() < largestArea * 1e-12) normal.copy(largest); normal.normalize();
    const up = Math.abs(normal.y) < .95 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1), right = up.cross(normal).normalize(), vertical = new Vector3().crossVectors(normal, right).normalize();
    const projected = points.map(point => [point.dot(right), point.dot(vertical)] as const);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [u, v] of projected) { minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v); }
    const width = maxU - minU, height = maxV - minV;
    if (!(width > 0 && height > 0)) throw new Error('选区无法形成有效的贴图平面。');
    for (let corner = 0; corner < projected.length; corner += 3) {
        const [a, b, c] = projected.slice(corner, corner + 3), area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (area / (width * height) < 1e-12) throw new Error('部分选面与投影方向垂直，请按朝向分批贴图。');
    }
    const originalMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], faceMaterials = new Int32Array(faceCount).fill(Array.isArray(mesh.material) ? -1 : 0);
    if (Array.isArray(mesh.material)) for (const group of source.groups) {
        if (!Number.isInteger(group.start) || !Number.isInteger(group.count) || group.start < 0 || group.count < 0 || group.start % 3 || group.count % 3 || group.start + group.count > count) throw new Error('材质分组没有按三角面划分，无法安全分配局部贴图。');
        const materialIndex = group.materialIndex ?? 0;
        if (!Number.isInteger(materialIndex) || materialIndex < 0 || materialIndex >= originalMaterials.length) continue;
        for (let face = group.start / 3; face < (group.start + group.count) / 3; face++) { if (faceMaterials[face] !== -1) throw new Error('模型存在重叠材质分组，请先拆分后再贴图。'); faceMaterials[face] = materialIndex; }
    }
    const result = new BufferGeometry().copy(source); let map: Texture | undefined, material: MeshStandardMaterial | undefined;
    try {
        for (const [name, attribute] of Object.entries(source.attributes)) result.setAttribute(name, appendCorners(attribute, corners, position.count));
        for (const [name, attributes] of Object.entries(source.morphAttributes)) result.morphAttributes[name as keyof typeof result.morphAttributes] = attributes!.map(attribute => appendCorners(attribute, corners, position.count));
        if (!uv) result.setAttribute('uv', new Float32BufferAttribute((position.count + corners.length) * 2, 2));
        const nextUv = result.getAttribute('uv');
        selected.forEach((face, offset) => {
            faceMaterials[face] = originalMaterials.length;
            for (let corner = 0; corner < 3; corner++) { const local = offset * 3 + corner, vertex = position.count + local, [u, v] = projected[local]; indices[face * 3 + corner] = vertex; nextUv.setXY(vertex, (u - minU) / width, (v - minV) / height); }
        });
        result.setIndex(indices); result.clearGroups();
        for (let start = 0; start < faceCount;) {
            let end = start + 1; while (end < faceCount && faceMaterials[end] === faceMaterials[start]) end++;
            if (faceMaterials[start] >= 0) result.addGroup(start * 3, (end - start) * 3, faceMaterials[start]); start = end;
        }
        map = texture.clone(); map.channel = 0; map.colorSpace = SRGBColorSpace; map.needsUpdate = true;
        material = new MeshStandardMaterial({ name: `局部贴图${texture.name ? ` · ${texture.name}` : ''}`, map, transparent: true, alphaTest: .001, depthWrite: false, roughness: 1, metalness: 0, side: DoubleSide });
        mesh.geometry = result; mesh.material = [...originalMaterials, material];
    } catch (error) { result.dispose(); map?.dispose(); material?.dispose(); throw error; }
}
