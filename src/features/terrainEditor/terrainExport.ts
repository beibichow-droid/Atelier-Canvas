import { terrainSurface, type TerrainDocument } from './terrain';

const encoder = new TextEncoder();
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let offset = 0; for (const part of parts) { out.set(part, offset); offset += part.length; } return out; };
function crc32(bytes: Uint8Array) { let crc = -1; for (const b of bytes) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ -1) >>> 0; }
function pngChunk(type: string, bytes: Uint8Array) {
    const out = new Uint8Array(bytes.length + 12), data = new DataView(out.buffer);
    data.setUint32(0, bytes.length); out.set(encoder.encode(type), 4); out.set(bytes, 8); data.setUint32(out.length - 4, crc32(out.subarray(4, out.length - 4))); return out;
}
/** Browser canvas writes 8-bit PNG. Height assets need an explicit 16-bit grayscale stream. */
export function heightPng16(doc: TerrainDocument): Uint8Array {
    const n = doc.settings.resolution, raw = new Uint8Array(n * (1 + n * 2)), data = new DataView(raw.buffer);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) data.setUint16(z * (1 + n * 2) + 1 + x * 2, Math.round(doc.heights[z * n + x] * 65535));
    const blocks: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
    for (let offset = 0; offset < raw.length; offset += 65535) {
        const size = Math.min(65535, raw.length - offset), header = new Uint8Array(5), view = new DataView(header.buffer);
        header[0] = offset + size === raw.length ? 1 : 0; view.setUint16(1, size, true); view.setUint16(3, ~size & 65535, true); blocks.push(header, raw.subarray(offset, offset + size));
    }
    let a = 1, b = 0; for (const byte of raw) { a = (a + byte) % 65521; b = (b + a) % 65521; }
    const checksum = new Uint8Array(4); new DataView(checksum.buffer).setUint32(0, (b << 16 | a) >>> 0); blocks.push(checksum);
    const header = new Uint8Array(13), hv = new DataView(header.buffer); hv.setUint32(0, n); hv.setUint32(4, n); header[8] = 16;
    return join(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', join(...blocks)), pngChunk('IEND', new Uint8Array()));
}
export function heightRaw16(doc: TerrainDocument) {
    const out = new Uint8Array(doc.heights.length * 2), view = new DataView(out.buffer);
    doc.heights.forEach((h, i) => view.setUint16(i * 2, Math.round(h * 65535), true)); return out;
}

export function terrainMesh(doc: TerrainDocument) {
    const { settings: s, heights: h } = doc, n = s.resolution, positions = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), indices = new Uint32Array((n - 1) ** 2 * 6), { normals, color } = terrainSurface(doc);
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
        const i = z * n + x; positions.set([(x / (n - 1) - .5) * s.worldSize, h[i] * s.heightScale, (z / (n - 1) - .5) * s.worldSize], i * 3); uv.set([x / (n - 1), 1 - z / (n - 1)], i * 2);
        if (x < n - 1 && z < n - 1) indices.set([i, i + n, i + 1, i + 1, i + n, i + n + 1], (z * (n - 1) + x) * 6);
    }
    return { positions, normals, uv, indices, color };
}
export function terrainGlb(doc: TerrainDocument) {
    const mesh = terrainMesh(doc), arrays = [mesh.positions, mesh.normals, mesh.uv, mesh.color, mesh.indices], bufferViews: object[] = [];
    let length = 0;
    const parts = arrays.map((a, i) => { const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target: i === 4 ? 34963 : 34962 }); length += bytes.length; return bytes; });
    const s = doc.settings, count = doc.heights.length;
    let low = 1, high = 0; for (const h of doc.heights) { low = Math.min(low, h); high = Math.max(high, h); }
    const accessors = [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: [-s.worldSize / 2, low * s.heightScale, -s.worldSize / 2], max: [s.worldSize / 2, high * s.heightScale, s.worldSize / 2] },
        { bufferView: 1, componentType: 5126, count, type: 'VEC3' }, { bufferView: 2, componentType: 5126, count, type: 'VEC2' },
        { bufferView: 3, componentType: 5121, count, type: 'VEC4', normalized: true }, { bufferView: 4, componentType: 5125, count: mesh.indices.length, type: 'SCALAR' },
    ];
    const json = encoder.encode(JSON.stringify({ asset: { version: '2.0', generator: 'Atelier Terrain' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: '地形' }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, COLOR_0: 3 }, indices: 4, material: 0 }] }], materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 }, doubleSided: false }], buffers: [{ byteLength: length }], bufferViews, accessors }));
    const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(32); padded.set(json);
    const out = new Uint8Array(12 + 8 + padded.length + 8 + length), view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true); view.setUint32(12, padded.length, true); view.setUint32(16, 0x4e4f534a, true); out.set(padded, 20);
    const offset = 20 + padded.length; view.setUint32(offset, length, true); view.setUint32(offset + 4, 0x004e4942, true); out.set(join(...parts), offset + 8); return out;
}
export function terrainObj(doc: TerrainDocument) {
    const mesh = terrainMesh(doc), lines = ['# Atelier terrain; metres; Y up'];
    for (let i = 0; i < mesh.positions.length; i += 3) lines.push(`v ${mesh.positions[i]} ${mesh.positions[i + 1]} ${mesh.positions[i + 2]}`);
    for (let i = 0; i < mesh.uv.length; i += 2) lines.push(`vt ${mesh.uv[i]} ${mesh.uv[i + 1]}`);
    for (let i = 0; i < mesh.normals.length; i += 3) lines.push(`vn ${mesh.normals[i]} ${mesh.normals[i + 1]} ${mesh.normals[i + 2]}`);
    for (let i = 0; i < mesh.indices.length; i += 3) lines.push(`f ${Array.from(mesh.indices.subarray(i, i + 3), v => `${v + 1}/${v + 1}/${v + 1}`).join(' ')}`);
    return lines.join('\n');
}
export function terrainReadme(doc: TerrainDocument) {
    const s = doc.settings;
    return `Atelier 地形通用资源包\n\n尺寸 ${s.resolution} x ${s.resolution}，范围 ${s.worldSize} 米，高度 0..${s.heightScale} 米。\n坐标：X 右、Y 上、Z 下；贴图首行对应 -Z。GLB 为有限网格，无 LOD。水位 ${s.water * s.heightScale} 米；颜色图含水色，GLB 没有水面网格。\n\nheightmap.png：16 位单通道灰度。heightmap.r16：无头、16 位小端，逐行从上到下。\nnormal.png：切线空间 RGB，X 右、Y 对应 -Z、Z 向上（平地为 128,128,255）。\nsplat.png：R 草 / G 岩 / B 雪，三通道权重和为 1；不是 Godot Terrain3D 原生 control map。\ncolor.png：含光照和水色的俯视预览。terrain.glb：带顶点色的网格。terrain.obj：网格、UV 和法线。terrain.json：可恢复笔刷修改的本工具工程。\n\nUnity：按 ${s.resolution} 的分辨率导入 RAW，高度缩放设为 ${s.heightScale}，宽深设为 ${s.worldSize}。\nUnreal：按所选组件布局核对 Landscape 尺寸后，使用 16 位 PNG；本包不生成 Unreal 工程。\nGodot / Blender / Three.js：可导入 GLB；使用 Terrain3D 时需在引擎内转换材质权重。\n\n参考逻辑：ZyFou/ProceduralTerrains（MIT）和用户提供的 OpenTerrain 示例。此包由 Atelier 的独立实现生成，不是上游 .ptrterrain 文件。\n`;
}
