import { TERRAIN_RESOLUTIONS, type TerrainDocument, type TerrainSettings } from './terrain';

/** Decode single-channel PNG16 before browser canvas can quantize it to 8 bits. */
export async function decodeHeightPng(bytes: Uint8Array): Promise<{ width: number; height: number; values: Float32Array } | null> {
    if (bytes.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)) return null;
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), width = data.getUint32(16), height = data.getUint32(20);
    if (bytes[24] !== 16) return null;
    if (bytes[25] !== 0 || bytes[26] || bytes[27] || bytes[28]) throw new Error('16 位高度图需要灰度单通道、非隔行 PNG。');
    if (!width || width !== height || width > 4096) throw new Error('高度图需为不超过 4096 × 4096 的正方形。');
    const chunks: BlobPart[] = [];
    for (let offset = 8; offset + 12 <= bytes.length;) {
        const length = data.getUint32(offset); if (length > bytes.length - offset - 12) throw new Error('PNG 高度图数据不完整。');
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        if (type === 'IDAT') chunks.push(bytes.slice(offset + 8, offset + 8 + length));
        offset += length + 12; if (type === 'IEND') break;
    }
    const stride = width * 2, expected = (stride + 1) * height, raw = new Uint8Array(expected), reader = new Blob(chunks).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let offset = 0;
    try { while (true) { const chunk = await reader.read(); if (chunk.done) break; if (offset + chunk.value.length > expected) throw new Error('PNG 解压尺寸不符。'); raw.set(chunk.value, offset); offset += chunk.value.length; } }
    finally { await reader.cancel(); }
    if (offset !== expected) throw new Error('PNG 高度图行数据不完整。');
    const pixels = new Uint8Array(width * height * 2);
    const paeth = (a: number, b: number, c: number) => { const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c); return da <= db && da <= dc ? a : db <= dc ? b : c; };
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)]; if (filter > 4) throw new Error('PNG 使用了未知行滤镜。');
        for (let x = 0; x < stride; x++) {
            const index = y * stride + x, a = x >= 2 ? pixels[index - 2] : 0, b = y ? pixels[index - stride] : 0, c = y && x >= 2 ? pixels[index - stride - 2] : 0;
            pixels[index] = raw[y * (stride + 1) + x + 1] + (filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : filter === 4 ? paeth(a, b, c) : 0);
        }
    }
    const values = new Float32Array(width * height); for (let i = 0; i < values.length; i++) values[i] = (pixels[i * 2] * 256 + pixels[i * 2 + 1]) / 65535;
    return { width, height, values };
}
export async function readHeightImage(file: Blob, settings: TerrainSettings): Promise<TerrainDocument> {
    let source = await decodeHeightPng(new Uint8Array(await file.arrayBuffer()));
    if (!source) {
        const image = await createImageBitmap(file);
        try {
            if (image.width !== image.height || image.width > 4096) throw new Error('高度图需为不超过 4096 × 4096 的正方形。');
            const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
            const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) throw new Error('无法读取高度图。');
            context.drawImage(image, 0, 0); const rgba = context.getImageData(0, 0, image.width, image.height).data, values = new Float32Array(image.width * image.height);
            for (let i = 0; i < values.length; i++) { if (rgba[i * 4 + 3] !== 255) throw new Error('高度图不能含透明区域，请先合并为灰度图。'); values[i] = (.2126 * rgba[i * 4] + .7152 * rgba[i * 4 + 1] + .0722 * rgba[i * 4 + 2]) / 255; }
            source = { width: image.width, height: image.height, values }; canvas.width = canvas.height = 1;
        } finally { image.close(); }
    }
    const n = TERRAIN_RESOLUTIONS.includes(source.width as 129) ? source.width : settings.resolution, heights = new Float32Array(n * n), w = source.width;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / (n - 1) * (w - 1), v = y / (n - 1) * (w - 1), x0 = Math.floor(u), y0 = Math.floor(v), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(w - 1, y0 + 1), a = u - x0, b = v - y0;
        heights[y * n + x] = (source.values[y0 * w + x0] * (1 - a) + source.values[y0 * w + x1] * a) * (1 - b) + (source.values[y1 * w + x0] * (1 - a) + source.values[y1 * w + x1] * a) * b;
    }
    return { settings: { ...settings, resolution: n }, heights };
}
