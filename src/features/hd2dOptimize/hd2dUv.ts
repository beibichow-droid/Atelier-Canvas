import { BufferAttribute, BufferGeometry, CanvasTexture, ClampToEdgeWrapping, Float16BufferAttribute, Float32BufferAttribute, InstancedBufferAttribute, InterleavedBufferAttribute, Matrix4, MirroredRepeatWrapping, NearestFilter, RepeatWrapping, Texture, Vector3 } from 'three';

type Point = [number, number];
type Bounds = { min: Point; max: Point; width: number; height: number };
type Edge = [number, number];
export interface UvIsland { id: number; faces: number[]; vertices: number[]; bounds: Bounds; area: number; boundaryEdges: Edge[] }
export interface UvReport {
    faceCount: number; vertexCount: number; bounds: Bounds; islands: UvIsland[];
    outsideFaces: number[]; overlapFaces: number[]; degenerateFaces: number[]; skewFaces: number[]; problemIslands: number[];
    /** False means the bounded broad phase exhausted its budget, not that remaining faces are clean. */
    overlapComplete: boolean;
}
export interface UvTransform { islandIds?: number[]; offset?: Point; scale?: Point; rotation?: number; snap?: number }
export interface UvPixels { width: number; height: number; data: Uint8ClampedArray }
type Attribute = BufferAttribute | InterleavedBufferAttribute;
const EPS = 1e-7, MAX_FACES = 200_000;
const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const point = (uv: Attribute, vertex: number): Point => [uv.getX(vertex), uv.getY(vertex)];
const finitePoint = (p: Point) => Number.isFinite(p[0]) && Number.isFinite(p[1]);

function indices(geometry: BufferGeometry, requireUv = true): number[] {
    const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
    if (!position || position.itemSize !== 3) throw new Error('模型缺少三维顶点。');
    if (requireUv && (!uv || uv.itemSize !== 2 || uv.count !== position.count)) throw new Error('模型没有有效的 UV 坐标，请先生成 UV。');
    const count = geometry.index?.count ?? position.count;
    if (count % 3 || count / 3 > MAX_FACES) throw new Error('UV 编辑需要三角网格，单个网格最多支持 20 万面。');
    const result = Array.from({ length: count }, (_, i) => geometry.index ? geometry.index.getX(i) : i);
    if (result.some(i => !Number.isInteger(i) || i < 0 || i >= position.count)) throw new Error('模型索引超出顶点范围。');
    if (result.some(i => !Number.isFinite(position.getX(i)) || !Number.isFinite(position.getY(i)) || !Number.isFinite(position.getZ(i)))) throw new Error('模型顶点包含无效数值。');
    return result;
}
function bounds(points: Point[]): Bounds {
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const [u, v] of points) if (Number.isFinite(u) && Number.isFinite(v)) { minU = Math.min(minU, u); minV = Math.min(minV, v); maxU = Math.max(maxU, u); maxV = Math.max(maxV, v); }
    if (!Number.isFinite(minU)) return { min: [0, 0], max: [0, 0], width: 0, height: 0 };
    return { min: [minU, minV], max: [maxU, maxV], width: maxU - minU, height: maxV - minV };
}
function disjoint(size: number) {
    const parent = Int32Array.from({ length: size }, (_, i) => i);
    const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    return { find, join(a: number, b: number) { a = find(a); b = find(b); if (a !== b) parent[b] = a; } };
}
function topology(geometry: BufferGeometry, order: number[]) {
    const uv = geometry.getAttribute('uv'), position = geometry.getAttribute('position'), joined = disjoint(order.length / 3);
    const keys = new Map<number, string>(), edges = new Map<string, { face: number; edge: Edge }[]>();
    // Require an entire geometric edge AND its UV edge. Equal UVs on separate surfaces do not connect islands.
    const key = (i: number) => {
        if (geometry.index) return String(i);
        let value = keys.get(i);
        if (value === undefined) { value = [position.getX(i), position.getY(i), position.getZ(i), uv.getX(i), uv.getY(i)].map(n => Math.round(n / EPS)).join(','); keys.set(i, value); }
        return value;
    };
    for (let f = 0; f < order.length / 3; f++) for (let e = 0; e < 3; e++) {
        const a = order[f * 3 + e], b = order[f * 3 + (e + 1) % 3], ak = key(a), bk = key(b), code = ak < bk ? `${ak}/${bk}` : `${bk}/${ak}`;
        const owners = edges.get(code) || []; owners.push({ face: f, edge: [a, b] }); edges.set(code, owners);
    }
    // Non-manifold edges are boundaries, so touching/stacked shells do not become one editable island.
    for (const owners of edges.values()) if (owners.length === 2 && owners[0].face !== owners[1].face) joined.join(owners[0].face, owners[1].face);
    const groups = new Map<number, UvIsland>();
    for (let f = 0; f < order.length / 3; f++) {
        const root = joined.find(f); let island = groups.get(root);
        if (!island) { island = { id: groups.size, faces: [], vertices: [], bounds: bounds([]), area: 0, boundaryEdges: [] }; groups.set(root, island); }
        island.faces.push(f);
        const [a, b, c] = order.slice(f * 3, f * 3 + 3).map(i => point(uv, i));
        const area = Math.abs(cross(a, b, c)) / 2; if (Number.isFinite(area)) island.area += area;
    }
    const faceIsland = new Int32Array(order.length / 3);
    for (const island of groups.values()) {
        island.vertices = [...new Set(island.faces.flatMap(f => order.slice(f * 3, f * 3 + 3)))];
        island.bounds = bounds(island.vertices.map(i => point(uv, i)));
        for (const f of island.faces) faceIsland[f] = island.id;
    }
    for (const owners of edges.values()) if (owners.length !== 2) for (const owner of owners) groups.get(joined.find(owner.face))!.boundaryEdges.push(owner.edge);
    return { islands: [...groups.values()], faceIsland, edges };
}
/** Positive-area intersection only; shared edges/points are not overlaps. */
function triangleOverlap(a: Point[], b: Point[]) {
    let polygon = a;
    const sign = Math.sign(cross(b[0], b[1], b[2]));
    for (let i = 0; i < 3 && polygon.length; i++) {
        const p = b[i], q = b[(i + 1) % 3], next: Point[] = [];
        for (let j = 0; j < polygon.length; j++) {
            const s = polygon[j], t = polygon[(j + 1) % polygon.length], ds = cross(p, q, s) * sign, dt = cross(p, q, t) * sign;
            if (ds >= 0) next.push(s);
            if ((ds >= 0) !== (dt >= 0)) { const ratio = ds / (ds - dt); next.push([s[0] + ratio * (t[0] - s[0]), s[1] + ratio * (t[1] - s[1])]); }
        }
        polygon = next;
    }
    let area = 0; for (let i = 1; i + 1 < polygon.length; i++) area += Math.abs(cross(polygon[0], polygon[i], polygon[i + 1])) / 2;
    return area > EPS * EPS;
}
export function analyzeUv(geometry: BufferGeometry, angleTolerance = 3): UvReport {
    const order = indices(geometry), uv = geometry.getAttribute('uv'), { islands, faceIsland, edges } = topology(geometry, order);
    const outside = new Set<number>(), degenerate = new Set<number>(), skew = new Set<number>(), overlap = new Set<number>();
    const triangles: Point[][] = [], boxes: Bounds[] = [];
    for (let f = 0; f < order.length / 3; f++) {
        const tri = order.slice(f * 3, f * 3 + 3).map(i => point(uv, i)); triangles.push(tri); boxes.push(bounds(tri));
        if (tri.some(p => !finitePoint(p) || p.some(v => v < -EPS || v > 1 + EPS))) outside.add(f);
        if (tri.some(p => !finitePoint(p)) || Math.abs(cross(tri[0], tri[1], tri[2])) < EPS * 2) degenerate.add(f);
    }
    for (const owners of edges.values()) if (owners.length !== 2) for (const { face, edge: [a, b] } of owners) {
        const du = Math.abs(uv.getX(a) - uv.getX(b)), dv = Math.abs(uv.getY(a) - uv.getY(b));
        if (Math.max(du, dv) > EPS && Math.atan2(Math.min(du, dv), Math.max(du, dv)) * 180 / Math.PI > angleTolerance) skew.add(face);
    }
    const coverage = bounds(order.map(i => point(uv, i))), cells = Math.max(1, Math.min(128, Math.ceil(Math.sqrt(triangles.length)))), buckets = new Map<number, number[]>();
    let complete = true, comparisons = 0, insertions = 0;
    const cellX = (u: number) => Math.min(cells - 1, Math.max(0, Math.floor((u - coverage.min[0]) / Math.max(coverage.width, EPS) * cells)));
    const cellY = (v: number) => Math.min(cells - 1, Math.max(0, Math.floor((v - coverage.min[1]) / Math.max(coverage.height, EPS) * cells)));
    outer: for (let f = 0; f < triangles.length; f++) {
        if (degenerate.has(f)) continue;
        const box = boxes[f], candidates = new Set<number>();
        for (let y = cellY(box.min[1]); y <= cellY(box.max[1]); y++) for (let x = cellX(box.min[0]); x <= cellX(box.max[0]); x++) {
            if (++insertions > 2_000_000) { complete = false; break outer; }
            const key = y * cells + x, bucket = buckets.get(key) || [];
            for (const other of bucket) {
                if (++comparisons > 2_000_000) { complete = false; break outer; }
                candidates.add(other);
            }
            bucket.push(f); buckets.set(key, bucket);
        }
        for (const other of candidates) {
            const b = boxes[other]; if (box.min[0] >= b.max[0] || b.min[0] >= box.max[0] || box.min[1] >= b.max[1] || b.min[1] >= box.max[1]) continue;
            if (triangleOverlap(triangles[f], triangles[other])) { overlap.add(f); overlap.add(other); }
        }
    }
    return { faceCount: order.length / 3, vertexCount: uv.count, bounds: coverage, islands, outsideFaces: [...outside], degenerateFaces: [...degenerate], skewFaces: [...skew], overlapFaces: [...overlap].sort((a, b) => a - b), problemIslands: [...new Set([...outside, ...degenerate, ...skew, ...overlap].map(f => faceIsland[f]))].sort((a, b) => a - b), overlapComplete: complete };
}

function copyAttribute(source: Attribute, oldVertices: number[]) {
    if (source instanceof InstancedBufferAttribute) return source.clone();
    const storage = source instanceof InterleavedBufferAttribute ? source.data.array : source.array;
    const values = new (storage.constructor as { new(size: number): typeof storage })(oldVertices.length * source.itemSize);
    oldVertices.forEach((old, vertex) => { for (let c = 0; c < source.itemSize; c++) values[vertex * source.itemSize + c] = storage[source instanceof InterleavedBufferAttribute ? old * source.data.stride + source.offset + c : old * source.itemSize + c]; });
    const result = source instanceof Float16BufferAttribute ? new Float16BufferAttribute(values, source.itemSize, source.normalized) : new BufferAttribute(values, source.itemSize, source.normalized);
    result.name = source.name; if (source instanceof BufferAttribute) { result.gpuType = source.gpuType; result.setUsage(source.usage); }
    return result;
}
/** Split shared corners by region, preserving groups, normalized joint/color attributes, and every morph target. */
function splitRegions(geometry: BufferGeometry, regions: number[], order: number[]) {
    const result = new BufferGeometry().copy(geometry), oldVertices: number[] = [], lookup = new Map<string, number>();
    const next = order.map((old, corner) => { const key = `${old}:${regions[Math.floor(corner / 3)]}`; let i = lookup.get(key); if (i === undefined) { i = oldVertices.length; oldVertices.push(old); lookup.set(key, i); } return i; });
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        if (!(attribute instanceof InstancedBufferAttribute) && attribute.count !== geometry.getAttribute('position').count) throw new Error(`顶点属性 ${name} 的长度不匹配，无法安全拆分 UV。`);
        result.setAttribute(name, copyAttribute(attribute, oldVertices));
    }
    for (const [name, attributes] of Object.entries(geometry.morphAttributes)) result.morphAttributes[name as keyof typeof result.morphAttributes] = attributes!.map(attribute => {
        if (attribute.count !== geometry.getAttribute('position').count) throw new Error('形变属性的长度不匹配，无法安全拆分 UV。'); return copyAttribute(attribute, oldVertices);
    });
    result.setIndex(geometry.index ? next : null); return result;
}
function floatUv(geometry: BufferGeometry) {
    const previous = geometry.getAttribute('uv'), uv = new Float32BufferAttribute(Array.from({ length: previous.count * 2 }, (_, i) => i % 2 ? previous.getY(Math.floor(i / 2)) : previous.getX(Math.floor(i / 2))), 2);
    geometry.setAttribute('uv', uv); return uv;
}
export function transformUv(geometry: BufferGeometry, options: UvTransform): BufferGeometry {
    const order = indices(geometry), { islands, faceIsland } = topology(geometry, order), result = splitRegions(geometry, Array.from(faceIsland), order), uv = floatUv(result), resultOrder = indices(result);
    const rotation = (options.rotation ?? 0) * Math.PI / 180, scale = options.scale ?? [1, 1], offset = options.offset ?? [0, 0];
    if (![rotation, ...scale, ...offset, options.snap ?? 1].every(Number.isFinite) || (options.snap !== undefined && options.snap < 1)) throw new Error('UV 变换参数无效。');
    for (const island of islands) {
        if (options.islandIds && !options.islandIds.includes(island.id)) continue;
        const center: Point = [(island.bounds.min[0] + island.bounds.max[0]) / 2, (island.bounds.min[1] + island.bounds.max[1]) / 2];
        for (const i of new Set(island.faces.flatMap(f => resultOrder.slice(f * 3, f * 3 + 3)))) {
            const x = (uv.getX(i) - center[0]) * scale[0], y = (uv.getY(i) - center[1]) * scale[1];
            let u = center[0] + x * Math.cos(rotation) - y * Math.sin(rotation) + offset[0], v = center[1] + x * Math.sin(rotation) + y * Math.cos(rotation) + offset[1];
            if (options.snap) { u = Math.round(u * options.snap) / options.snap; v = Math.round(v * options.snap) / options.snap; }
            uv.setXY(i, u, v);
        }
    }
    return result;
}
export function packUvIslands(geometry: BufferGeometry, options: { textureSize?: number; padding?: number; minimumTriangleArea?: number } = {}): BufferGeometry {
    const textureSize = options.textureSize ?? 1024, padding = (options.padding ?? 2) / textureSize, minimumArea = options.minimumTriangleArea ?? 0;
    if (!Number.isFinite(textureSize) || textureSize < 4 || !Number.isFinite(padding) || padding < 0 || padding >= .25 || !Number.isFinite(minimumArea) || minimumArea < 0) throw new Error('UV 边距或贴图尺寸无效。');
    const order = indices(geometry), { islands, faceIsland } = topology(geometry, order), result = splitRegions(geometry, Array.from(faceIsland), order), uv = floatUv(result), next = indices(result);
    if (!islands.length) return result;
    const sorted = [...islands].sort((a, b) => b.bounds.height - a.bounds.height || b.bounds.width - a.bounds.width), locations = new Map<number, Point>(), minimumScales = new Map<number, number>();
    if (minimumArea) for (const island of islands) {
        let smallest = Infinity;
        for (const face of island.faces) { const [a, b, c] = order.slice(face * 3, face * 3 + 3).map(i => point(geometry.getAttribute('uv'), i)); smallest = Math.min(smallest, Math.abs(cross(a, b, c)) / 2); }
        if (!(smallest > 0)) { result.dispose(); throw new Error('模型包含无法投影的零面积面，请先检查几何；原模型已保留。'); }
        minimumScales.set(island.id, Math.sqrt(minimumArea / smallest));
    }
    const place = (scale: number, save = false) => {
        let x = padding, y = padding, rowHeight = 0;
        for (const island of sorted) {
            const factor = Math.max(scale, minimumScales.get(island.id) ?? 0), width = Math.max(island.bounds.width * factor, 1 / textureSize), height = Math.max(island.bounds.height * factor, 1 / textureSize);
            if (x + width + padding > 1) { x = padding; y += rowHeight + padding; rowHeight = 0; }
            if (width + padding * 2 > 1 || y + height + padding > 1) return false;
            if (save) locations.set(island.id, [x, y]); x += width + padding; rowHeight = Math.max(rowHeight, height);
        }
        return true;
    };
    if (!place(0)) throw new Error('UV 岛过多，当前贴图尺寸无法保留指定边距。');
    let low = 0, high = 1 / islands.reduce((largest, island) => Math.max(largest, island.bounds.width, island.bounds.height), EPS);
    for (let i = 0; i < 32; i++) { const mid = (low + high) / 2; if (place(mid)) low = mid; else high = mid; } place(low, true);
    for (const island of islands) {
        const [x, y] = locations.get(island.id)!;
        const factor = Math.max(low, minimumScales.get(island.id) ?? 0);
        for (const vertex of new Set(island.faces.flatMap(f => next.slice(f * 3, f * 3 + 3)))) uv.setXY(vertex, x + (uv.getX(vertex) - island.bounds.min[0]) * factor, y + (uv.getY(vertex) - island.bounds.min[1]) * factor);
    }
    return result;
}
/** Signed-axis charts are checked after packing: concave folds can overlap even when all normals share an axis.
 * Split only conflicting/tiny faces into new charts, then repack with a minimum area instead of bypassing bake validation.
 */
export function projectUv(geometry: BufferGeometry, mode: 'box' | 'xy' | 'xz' | 'yz' = 'box', projectionMatrix?: Matrix4): BufferGeometry {
    const order = indices(geometry, false), originalPosition = geometry.getAttribute('position'), regions: number[] = [];
    if (projectionMatrix && (projectionMatrix.elements.some(value => !Number.isFinite(value)) || Math.abs(projectionMatrix.determinant()) < 1e-15)) throw new Error('投影坐标系无效或包含零缩放。');
    const position = projectionMatrix ? new Float32BufferAttribute(Array.from({ length: originalPosition.count }, (_, i) => new Vector3().fromBufferAttribute(originalPosition, i).applyMatrix4(projectionMatrix).toArray()).flat(), 3) : originalPosition;
    for (let f = 0; f < order.length / 3; f++) {
        const [a, b, c] = order.slice(f * 3, f * 3 + 3), x = [position.getX(a), position.getY(a), position.getZ(a)], ab = [position.getX(b) - x[0], position.getY(b) - x[1], position.getZ(b) - x[2]], ac = [position.getX(c) - x[0], position.getY(c) - x[1], position.getZ(c) - x[2]];
        const normal = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]], axis = mode === 'yz' ? 0 : mode === 'xz' ? 1 : mode === 'xy' ? 2 : normal.reduce((best, value, i) => Math.abs(value) > Math.abs(normal[best]) ? i : best, 0);
        regions.push(axis * 2 + (mode === 'box' && normal[axis] < 0 ? 1 : 0));
    }
    const result = splitRegions(geometry, regions, order), next = indices(result, false), p = result.getAttribute('position'), uv = new Float32BufferAttribute(p.count * 2, 2), projected = new Vector3();
    for (let f = 0; f < regions.length; f++) for (const i of next.slice(f * 3, f * 3 + 3)) {
        const axis = Math.floor(regions[f] / 2), sign = regions[f] % 2 ? -1 : 1;
        projected.fromBufferAttribute(p, i); if (projectionMatrix) projected.applyMatrix4(projectionMatrix);
        uv.setXY(i, sign * (axis === 0 ? projected.z : projected.x), axis === 1 ? projected.z : projected.y);
    }
    result.setAttribute('uv', uv);
    let packed: BufferGeometry;
    try { packed = packUvIslands(result); } finally { result.dispose(); }
    const report = analyzeUv(packed);
    if (!report.overlapComplete) { packed.dispose(); throw new Error('投影重叠检查达到预算，请拆分网格后再试。'); }
    if (!report.overlapFaces.length && !report.degenerateFaces.length) return packed;
    const packedOrder = indices(packed), { faceIsland } = topology(packed, packedOrder), charts = Array.from(faceIsland);
    let chart = report.islands.length;
    for (const face of new Set([...report.overlapFaces, ...report.degenerateFaces])) charts[face] = chart++;
    const separated = splitRegions(packed, charts, packedOrder); packed.dispose();
    // An explicit index records new seams on originally non-indexed geometry, whose coincident UV edges otherwise reconnect.
    if (!separated.index) separated.setIndex(Array.from({ length: separated.getAttribute('position').count }, (_, i) => i));
    try { packed = packUvIslands(separated, { minimumTriangleArea: Math.max(EPS * 4, 1 / 1024 ** 2) }); } finally { separated.dispose(); }
    const checked = analyzeUv(packed);
    if (!checked.overlapComplete || checked.overlapFaces.length || checked.degenerateFaces.length || checked.outsideFaces.length) { packed.dispose(); throw new Error('投影分岛后仍有不安全的 UV，原模型已保留；请拆分问题区域后再试。'); }
    return packed;
}
export function cleanupUv(geometry: BufferGeometry, options: { textureSize?: number; angleTolerance?: number } = {}) {
    const textureSize = options.textureSize ?? 1024, tolerance = options.angleTolerance ?? 3;
    let current = new BufferGeometry().copy(geometry), report = analyzeUv(current, tolerance);
    const steps: { name: string; applied: boolean; reason?: string }[] = [];
    const attempt = (name: string, operation: () => BufferGeometry) => {
        try {
            const candidate = operation(), next = analyzeUv(candidate, tolerance);
            if (!next.overlapComplete || !report.overlapComplete) { candidate.dispose(); steps.push({ name, applied: false, reason: '重叠检查达到预算，保留原 UV。' }); return; }
            const worsens = (['overlapFaces', 'degenerateFaces', 'outsideFaces'] as const).some(key => { const previous = new Set(report[key]); return next[key].some(face => !previous.has(face)); });
            if (worsens) { candidate.dispose(); steps.push({ name, applied: false, reason: '会新增重叠、退化或越界，已回退。' }); return; }
            current.dispose(); current = candidate; report = next; steps.push({ name, applied: true });
        } catch (error) { steps.push({ name, applied: false, reason: error instanceof Error ? error.message : '整理失败，已保留原 UV。' }); }
    };
    attempt('整岛摆正', () => {
        let next = current.clone();
        // Align from the longest boundary edge, not a triangulated quad's diagonal.
        for (const island of report.islands) {
            const uv = current.getAttribute('uv'); let longest = 0, angle = 0;
            for (const [a, b] of island.boundaryEdges) { const x = uv.getX(b) - uv.getX(a), y = uv.getY(b) - uv.getY(a), length = x * x + y * y; if (length > longest) { longest = length; angle = Math.atan2(y, x) * 180 / Math.PI; } }
            const changed = transformUv(next, { islandIds: [island.id], rotation: Math.round(angle / 90) * 90 - angle }); next.dispose(); next = changed;
        }
        return next;
    });
    attempt('近轴边拉直', () => {
        const next = current.clone(), uv = floatUv(next), uGroups = disjoint(uv.count), vGroups = disjoint(uv.count);
        for (const island of report.islands) for (const [a, b] of island.boundaryEdges) {
            const du = Math.abs(uv.getX(a) - uv.getX(b)), dv = Math.abs(uv.getY(a) - uv.getY(b));
            if (Math.max(du, dv) < EPS || Math.atan2(Math.min(du, dv), Math.max(du, dv)) * 180 / Math.PI > tolerance) continue;
            (du < dv ? uGroups : vGroups).join(a, b);
        }
        for (const [axis, group] of [uGroups, vGroups].entries()) {
            const sums = new Map<number, [number, number]>();
            for (let i = 0; i < uv.count; i++) { const key = group.find(i), sum = sums.get(key) || [0, 0]; sum[0] += axis ? uv.getY(i) : uv.getX(i); sum[1]++; sums.set(key, sum); }
            for (let i = 0; i < uv.count; i++) { const [sum, count] = sums.get(group.find(i))!; if (axis) uv.setY(i, sum / count); else uv.setX(i, sum / count); }
        }
        return next;
    });
    attempt('岛间留边排布', () => packUvIslands(current, { textureSize }));
    attempt('像素网格吸附', () => transformUv(current, { snap: textureSize }));
    return { geometry: current, report, steps };
}

function wrap(value: number, mode: number) {
    if (mode === RepeatWrapping) return value - Math.floor(value);
    if (mode === MirroredRepeatWrapping) { const tile = Math.floor(value), fraction = value - tile; return Math.abs(tile % 2) ? 1 - fraction : fraction; }
    return Math.max(0, Math.min(1, value));
}
/** Rows are top-to-bottom RGBA; with flipY=true UV v=0 addresses the bottom row, like a standard CanvasTexture.
 * Face order must be unchanged; the projection/transform functions above preserve it even when splitting seams.
 */
type BakeOptions = { sourceFlipY?: boolean; targetFlipY?: boolean; wrapS?: number; wrapT?: number };
function* rasterizeUv(before: BufferGeometry, after: BufferGeometry, source: UvPixels, size: number, options: BakeOptions): Generator<void, UvPixels, void> {
    const oldOrder = indices(before), newOrder = indices(after), oldUv = before.getAttribute('uv'), newUv = after.getAttribute('uv');
    if (oldOrder.length !== newOrder.length) throw new Error('拓扑已改变，不能按原三角面重烘焙。');
    if (!Number.isInteger(size) || size < 1 || size > 4096 || !Number.isInteger(source.width) || !Number.isInteger(source.height) || source.width < 1 || source.height < 1 || source.width * source.height > 16_777_216 || source.data.length !== source.width * source.height * 4) throw new Error('贴图尺寸或像素数据无效，最大支持 4096²。');
    const report = analyzeUv(after);
    if (!report.overlapComplete || report.overlapFaces.length || report.degenerateFaces.length || report.outsideFaces.length) throw new Error('目标 UV 存在重叠、退化、越界或未完成的检查，请先修复后重烘焙。');
    const output = new Uint8ClampedArray(size * size * 4), oldPosition = before.getAttribute('position'), newPosition = after.getAttribute('position');
    let work = 0, sinceYield = 0;
    for (let f = 0; f < oldOrder.length / 3; f++) {
        if (f % 1024 === 0) yield;
        const oldCorners = oldOrder.slice(f * 3, f * 3 + 3), newCorners = newOrder.slice(f * 3, f * 3 + 3);
        for (let c = 0; c < 3; c++) for (let axis = 0; axis < 3; axis++) if (Math.abs(oldPosition.getComponent(oldCorners[c], axis) - newPosition.getComponent(newCorners[c], axis)) > EPS) throw new Error('面顶点顺序已改变，请在编辑几何前完成 UV 烘焙。');
        const oldTri = oldCorners.map(i => point(oldUv, i)), tri = newCorners.map(i => point(newUv, i));
        if (oldTri.some(p => !finitePoint(p))) throw new Error('原 UV 包含无效数值，无法重烘焙。');
        const box = bounds(tri), denominator = cross(tri[0], tri[1], tri[2]), minX = Math.max(0, Math.floor(box.min[0] * size)), maxX = Math.min(size - 1, Math.ceil(box.max[0] * size)), minV = Math.max(0, Math.floor(box.min[1] * size)), maxV = Math.min(size - 1, Math.ceil(box.max[1] * size));
        work += (maxX - minX + 1) * (maxV - minV + 1);
        if (work > 64_000_000) throw new Error('本次烘焙采样量过大，请降低贴图尺寸或按网格处理。');
        for (let y = minV; y <= maxV; y++) {
            sinceYield += maxX - minX + 1;
            if (sinceYield >= 131_072) { sinceYield = 0; yield; }
            for (let x = minX; x <= maxX; x++) {
            const p: Point = [(x + .5) / size, (y + .5) / size], a = cross(tri[1], tri[2], p) / denominator, b = cross(tri[2], tri[0], p) / denominator, c = 1 - a - b;
            if (Math.min(a, b, c) < -EPS) continue;
            const u = wrap(a * oldTri[0][0] + b * oldTri[1][0] + c * oldTri[2][0], options.wrapS ?? ClampToEdgeWrapping), v = wrap(a * oldTri[0][1] + b * oldTri[1][1] + c * oldTri[2][1], options.wrapT ?? ClampToEdgeWrapping);
            const sx = Math.min(source.width - 1, Math.floor(u * source.width)), sy = Math.min(source.height - 1, Math.floor((options.sourceFlipY === false ? v : 1 - v) * source.height)), ty = options.targetFlipY === false ? y : size - 1 - y;
            output.set(source.data.subarray((sy * source.width + sx) * 4, (sy * source.width + sx) * 4 + 4), (ty * size + x) * 4);
            }
        }
    }
    return { width: size, height: size, data: output };
}
export function rebakeUvPixels(before: BufferGeometry, after: BufferGeometry, source: UvPixels, size: number, options: BakeOptions = {}): UvPixels {
    const raster = rasterizeUv(before, after, source, size, options); let next = raster.next(); while (!next.done) next = raster.next(); return next.value;
}
export async function rebakeUvPixelsAsync(before: BufferGeometry, after: BufferGeometry, source: UvPixels, size: number, options: BakeOptions = {}, signal?: AbortSignal): Promise<UvPixels> {
    const raster = rasterizeUv(before, after, source, size, options); let next: IteratorResult<void, UvPixels>;
    do { if (signal?.aborted) throw new DOMException('已取消贴图烘焙。', 'AbortError'); next = raster.next(); if (!next.done) await new Promise<void>(resolve => setTimeout(resolve, 0)); } while (!next.done);
    return next.value;
}
function checkTexture(texture: Texture) {
    if (texture.channel !== 0 || texture.offset.lengthSq() > EPS || Math.abs(texture.repeat.x - 1) > EPS || Math.abs(texture.repeat.y - 1) > EPS || Math.abs(texture.rotation) > EPS) throw new Error('贴图使用了偏移、缩放、旋转或其他 UV 通道，请先应用贴图变换。');
    if (!texture.matrixAutoUpdate && texture.matrix.elements.some((n, i) => Math.abs(n - (i % 4 === 0 ? 1 : 0)) > EPS)) throw new Error('贴图包含自定义 UV 矩阵，无法安全重烘焙。');
    if ((texture as Texture & { isCompressedTexture?: boolean }).isCompressedTexture) throw new Error('压缩贴图需要先转换为可编辑的 PNG。');
}
function canvas(width: number, height: number) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
    const result = document.createElement('canvas'); result.width = width; result.height = height; return result;
}
export function texturePixels(texture: Texture, validateMapping = true): UvPixels {
    if (validateMapping) checkTexture(texture);
    const image = texture.image as { width?: number; height?: number; data?: Uint8Array | Uint8ClampedArray }, width = image?.width || 0, height = image?.height || 0;
    if (!width || !height || width * height > 16_777_216) throw new Error('贴图尚未加载或超过 4096² 像素预算。');
    if (image.data && typeof image.data !== 'function') {
        if (image.data.length !== width * height * 4 || !(image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray)) throw new Error('仅支持 8 位 RGBA 数据贴图。');
        return { width, height, data: new Uint8ClampedArray(image.data) };
    }
    const target = canvas(width, height), context = target.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new Error('当前环境无法读取贴图。');
    context.drawImage(texture.image as CanvasImageSource, 0, 0); return { width, height, data: context.getImageData(0, 0, width, height).data };
}
export function pixelsTexture(pixels: UvPixels, source: Texture) {
    const target = canvas(pixels.width, pixels.height), context = target.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new Error('当前环境无法创建贴图。');
    const image = context.createImageData(pixels.width, pixels.height); image.data.set(pixels.data); context.putImageData(image, 0, 0);
    const result = new CanvasTexture(target); result.name = source.name; result.colorSpace = source.colorSpace; result.flipY = source.flipY;
    result.channel = source.channel; result.offset.copy(source.offset); result.repeat.copy(source.repeat); result.center.copy(source.center); result.rotation = source.rotation; result.matrix.copy(source.matrix); result.matrixAutoUpdate = source.matrixAutoUpdate;
    result.wrapS = source.wrapS; result.wrapT = source.wrapT; result.minFilter = NearestFilter; result.magFilter = NearestFilter; result.generateMipmaps = false; result.needsUpdate = true; return result;
}
export async function bakeUvTexture(before: BufferGeometry, after: BufferGeometry, texture: Texture, size = 1024, signal?: AbortSignal): Promise<Texture> {
    const pixels = texturePixels(texture);
    return pixelsTexture(await rebakeUvPixelsAsync(before, after, pixels, size, { sourceFlipY: texture.flipY, targetFlipY: texture.flipY, wrapS: texture.wrapS, wrapT: texture.wrapT }, signal), texture);
}
/** Box-average RGB in premultiplied alpha, preserving transparent pixels instead of introducing dark fringes. */
function* pixelateBlocks(source: UvPixels, pixelSize: number, paletteLevels: number): Generator<void, UvPixels, void> {
    if (!Number.isInteger(pixelSize) || pixelSize < 1 || pixelSize > 256 || !Number.isInteger(paletteLevels) || paletteLevels < 2 || paletteLevels > 256) throw new Error('像素块须为 1–256，色阶须为 2–256。');
    const { width, height, data } = source, output = new Uint8ClampedArray(data.length);
    if (width < 1 || height < 1 || width * height > 16_777_216 || data.length !== width * height * 4) throw new Error('贴图像素数据无效。');
    const quantize = (value: number) => Math.round(value / 255 * (paletteLevels - 1)) / (paletteLevels - 1) * 255;
    let budget = 0;
    for (let y = 0; y < height; y += pixelSize) {
        budget += width * pixelSize; if (budget >= 131_072) { budget = 0; yield; }
        for (let x = 0; x < width; x += pixelSize) {
        let r = 0, g = 0, b = 0, alpha = 0, count = 0;
        for (let py = y; py < Math.min(height, y + pixelSize); py++) for (let px = x; px < Math.min(width, x + pixelSize); px++) { const i = (py * width + px) * 4, a = data[i + 3]; r += data[i] * a; g += data[i + 1] * a; b += data[i + 2] * a; alpha += a; count++; }
        const rgba = [alpha ? quantize(r / alpha) : 0, alpha ? quantize(g / alpha) : 0, alpha ? quantize(b / alpha) : 0, alpha / count];
        for (let py = y; py < Math.min(height, y + pixelSize); py++) for (let px = x; px < Math.min(width, x + pixelSize); px++) output.set(rgba, (py * width + px) * 4);
        }
    }
    return { width, height, data: output };
}
export function pixelatePixels(source: UvPixels, pixelSize: number, paletteLevels = 256): UvPixels {
    const blocks = pixelateBlocks(source, pixelSize, paletteLevels); let next = blocks.next(); while (!next.done) next = blocks.next(); return next.value;
}
export async function pixelateTexture(texture: Texture, pixelSize: number, paletteLevels = 256, signal?: AbortSignal): Promise<Texture> {
    const blocks = pixelateBlocks(texturePixels(texture), pixelSize, paletteLevels); let next: IteratorResult<void, UvPixels>;
    do { signal?.throwIfAborted(); next = blocks.next(); if (!next.done) await new Promise<void>(resolve => setTimeout(resolve, 0)); } while (!next.done);
    return pixelsTexture(next.value, texture);
}
