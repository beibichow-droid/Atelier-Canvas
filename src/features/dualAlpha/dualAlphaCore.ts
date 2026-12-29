export type DualAlphaOptions = { removeHaze: boolean; hazeThreshold: number; correctBackground: boolean };
export const DEFAULT_DUAL_ALPHA_OPTIONS: DualAlphaOptions = { removeHaze: false, hazeThreshold: 12, correctBackground: false };
export const MAX_DUAL_ALPHA_PIXELS = 4096 * 4096;

/** Border medians are only used when the user explicitly enables background correction. */
export function borderColor(data: Uint8ClampedArray, width: number, height: number): number[] {
    const band = Math.min(Math.min(width, height), Math.max(1, Math.round(Math.min(width, height) * .02)));
    const histograms = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let count = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (x >= band && x < width - band && y >= band && y < height - band) continue;
        const p = (y * width + x) * 4;
        for (let ch = 0; ch < 3; ch++) histograms[ch][data[p + ch]]++;
        count++;
    }
    return histograms.map(histogram => {
        let total = 0;
        for (let value = 0; value < 256; value++) { total += histogram[value]; if (total > count / 2) return value; }
        return 0;
    });
}

/** Transparify's dual-background solve; never interpret the images as monochrome masks. */
export function restoreDualAlpha(white: Uint8ClampedArray, black: Uint8ClampedArray, width: number, height: number, options = DEFAULT_DUAL_ALPHA_OPTIONS) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_DUAL_ALPHA_PIXELS || white.length !== width * height * 4 || black.length !== white.length) throw new Error('双图尺寸或像素数据无效，最多支持 1677 万像素。');
    if (!Number.isInteger(options.hazeThreshold) || options.hazeThreshold < 0 || options.hazeThreshold > 255) throw new Error('淡雾阈值无效。');
    const sampledWhite = borderColor(white, width, height), sampledBlack = borderColor(black, width, height);
    if (sampledWhite.reduce((sum, v, ch) => sum + v - sampledBlack[ch], 0) < -96) throw new Error('黑白底图可能放反了，请点击“交换”后重试。');
    const bw = options.correctBackground ? sampledWhite : [255, 255, 255];
    const bb = options.correctBackground ? sampledBlack : [0, 0, 0];
    const difference = bw.map((value, ch) => value - bb[ch]);
    const denominator = difference.reduce((sum, value) => sum + value * value, 0);
    if (options.correctBackground && denominator < 3 * 48 * 48) throw new Error('边缘背景颜色太接近，无法自动校正。请关闭偏灰底色校正，或换用背景清晰的双图。');
    const data = new Uint8ClampedArray(white.length);
    let inconsistent = 0, hazeCount = 0;
    for (let p = 0; p < data.length; p += 4) {
        const dr = white[p] - black[p], dg = white[p + 1] - black[p + 1], db = white[p + 2] - black[p + 2];
        const projected = (dr * difference[0] + dg * difference[1] + db * difference[2]) / denominator;
        const a = Math.max(0, Math.min(1, 1 - (options.correctBackground ? projected : Math.hypot(dr, dg, db) / Math.sqrt(195075))));
        if (Math.hypot(dr - projected * difference[0], dg - projected * difference[1], db - projected * difference[2]) > 30 || projected < -.1) inconsistent++;
        const alpha = Math.round(a * 255);
        if (alpha > 0 && alpha <= options.hazeThreshold) hazeCount++;
        if (!alpha || (options.removeHaze && alpha <= options.hazeThreshold)) continue;
        if (a > .01) for (let ch = 0; ch < 3; ch++) data[p + ch] = (black[p + ch] - (1 - a) * bb[ch]) / a;
        data[p + 3] = alpha;
    }
    return { data, hazeCount, inconsistentRatio: inconsistent / (width * height) };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function pngChunk(type: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(payload.length + 12), view = new DataView(bytes.buffer);
    view.setUint32(0, payload.length);
    for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
    bytes.set(payload, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < bytes.length - 4; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    view.setUint32(bytes.length - 4, (crc ^ 0xffffffff) >>> 0);
    return bytes;
}

/** Encode straight RGBA directly, avoiding Canvas's low-alpha color rounding during export. */
export async function encodeDualAlphaPng(data: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
    if (data.length !== width * height * 4 || width < 1 || height < 1) throw new Error('PNG 像素数据无效。');
    const stride = width * 4, scanlines = new Uint8Array((stride + 1) * height);
    for (let y = 0; y < height; y++) scanlines.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    const compressed = new Uint8Array(await new Response(new Blob([scanlines]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const header = new Uint8Array(13), view = new DataView(header.buffer);
    view.setUint32(0, width); view.setUint32(4, height); header[8] = 8; header[9] = 6;
    return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', compressed), pngChunk('IEND', new Uint8Array())], { type: 'image/png' });
}
