import { quantize } from '../videoToGif/vendor/gifenc.js';
import type { MatteMedia } from '../imageMatte/imageMatte';

export const PIXEL_MODES = [
    { id: 'grid', label: '网格还原', hint: '识别像素格点，将不齐的网格重新取样。' },
    { id: 'colors', label: '限制色数', hint: '收敛配色，保留图片尺寸和透明度。' },
    { id: 'palette', label: '匹配色表', hint: '提取参考图的常用色，统一素材配色。' },
    { id: 'blocks', label: '像素块', hint: '按指定颗粒度，将图片转成像素画。' },
] as const;
export type PixelMode = typeof PIXEL_MODES[number]['id'];
export type PixelSample = 'center' | 'median' | 'majority';
export type PixelImage = { data: Uint8ClampedArray; width: number; height: number };
export type PixelOptions = {
    sample: PixelSample; manual: boolean; columns: number; rows: number; minCell: number; snap: number; square: boolean;
    colors: number; metric: 'rgb' | 'lab'; dither: boolean; paletteColors: number; blockSize: number; blockSample: 'center' | 'median'; blockColors: number;
};
export type PixelDraft = { mode: PixelMode; source?: MatteMedia; template?: MatteMedia; options: PixelOptions };
export type PixelRecipe = { draft: PixelDraft; palette: number[][]; grid?: { columns: number; rows: number; automatic: boolean } };
export const PIXEL_DEFAULTS: PixelOptions = { sample: 'center', manual: false, columns: 32, rows: 32, minCell: 4, snap: 25, square: false,
    colors: 16, metric: 'lab', dither: false, paletteColors: 64, blockSize: 8, blockSample: 'median', blockColors: 0 };
export const MAX_PIXEL_PIXELS = 4096 * 4096;
export function parsePixelDraft(raw: string | null): PixelDraft {
    let value: Partial<PixelDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const options = { ...PIXEL_DEFAULTS }, input = value.options || {} as Partial<PixelOptions>;
    const ranges = { columns: [1, 512], rows: [1, 512], minCell: [2, 16], snap: [0, 50], colors: [2, 64], paletteColors: [2, 128], blockSize: [1, 64], blockColors: [0, 64] };
    for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
        const n = input[key], [min, max] = ranges[key];
        if (typeof n === 'number' && Number.isFinite(n)) options[key] = Math.max(min, Math.min(max, Math.round(n)));
    }
    if (options.blockColors === 1) options.blockColors = 2;
    options.manual = input.manual === true; options.square = input.square === true; options.dither = input.dither === true;
    if (input.sample === 'median' || input.sample === 'majority') options.sample = input.sample;
    if (input.blockSample === 'center') options.blockSample = 'center';
    if (input.metric === 'rgb') options.metric = 'rgb';
    const media = (item: MatteMedia | undefined): MatteMedia | undefined => item &&
        (typeof item.assetId === 'string' && item.assetId || typeof item.url === 'string' && /^(https?:|data:image\/|asset:)/.test(item.url)) &&
        Number.isInteger(item.width) && Number.isInteger(item.height) && item.width > 0 && item.height > 0 && item.width * item.height <= MAX_PIXEL_PIXELS
        ? { url: typeof item.url === 'string' ? item.url : '', assetId: typeof item.assetId === 'string' ? item.assetId : undefined, thumbnailUrl: item.thumbnailUrl, name: item.name, width: item.width, height: item.height } : undefined;
    return { mode: PIXEL_MODES.some(mode => mode.id === value.mode) ? value.mode! : 'grid', source: media(value.source), template: media(value.template), options };
}
export function pixelInputProblem(draft: PixelDraft): string {
    if (!draft.source) return '请先添加需要处理的图片。';
    if (draft.mode === 'palette' && !draft.template) return '请添加用于提取色表的参考图。';
    if (draft.mode === 'grid' && draft.options.manual && (draft.options.columns > draft.source.width || draft.options.rows > draft.source.height)) return '网格列数、行数不能超过原图的宽、高。';
    return '';
}
function validateImage(image: PixelImage) {
    if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.width * image.height > MAX_PIXEL_PIXELS || image.data.length !== image.width * image.height * 4) throw new Error('像素数据或尺寸无效，最多支持 1677 万像素。');
}

/** Sparse cross-sections retain the original coordinate scale, even on large images. */
function edgeProfiles(image: PixelImage) {
    const { data, width, height } = image, xs = new Float64Array(width), ys = new Float64Array(height);
    const distance = (a: number, b: number) => {
        let sum = Math.abs(data[a + 3] - data[b + 3]);
        for (let ch = 0; ch < 3; ch++) sum += Math.abs(data[a + ch] * data[a + 3] - data[b + ch] * data[b + 3]) / 255;
        return sum;
    };
    for (let line = 0; line < Math.min(128, height); line++) {
        const y = Math.floor((line + .5) * height / Math.min(128, height));
        for (let x = 1; x < width; x++) xs[x] += distance((y * width + x) * 4, (y * width + x - 1) * 4);
    }
    for (let line = 0; line < Math.min(128, width); line++) {
        const x = Math.floor((line + .5) * width / Math.min(128, width));
        for (let y = 1; y < height; y++) ys[y] += distance((y * width + x) * 4, ((y - 1) * width + x) * 4);
    }
    return { xs, ys };
}
function gridPeriod(profile: Float64Array, min: number): number | null {
    const maximum = profile.reduce((a, b) => Math.max(a, b), 0), peaks: number[] = [];
    if (!maximum) return null;
    for (let p = 1; p < profile.length - 1; p++) {
        if (profile[p] < maximum * .18 || profile[p] <= profile[p - 1] || profile[p] < profile[p + 1]) continue;
        const last = peaks[peaks.length - 1];
        if (last !== undefined && p - last < min) { if (profile[p] > profile[last]) peaks[peaks.length - 1] = p; }
        else peaks.push(p);
    }
    if (peaks.length < 3) return null;
    const gaps = peaks.slice(1).map((p, i) => p - peaks[i]), votes = new Map<number, number>();
    for (const gap of gaps) for (let divisor = 1; divisor <= Math.min(8, Math.floor(gap / min)); divisor++) {
        const candidate = Math.round(gap / divisor);
        votes.set(candidate, (votes.get(candidate) || 0) + 1 / divisor);
    }
    const winner = [...votes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0];
    if (!winner) return null;
    const normalized = gaps.map(gap => gap / Math.max(1, Math.round(gap / winner))).filter(gap => Math.abs(gap - winner) <= Math.max(1, winner * .18));
    if (normalized.length < gaps.length * .65) return null;
    const period = normalized.reduce((a, b) => a + b, 0) / normalized.length;
    let cos = 0, sin = 0;
    for (const p of peaks) { cos += Math.cos(p / period * Math.PI * 2); sin += Math.sin(p / period * Math.PI * 2); }
    return Math.hypot(cos, sin) / peaks.length >= .45 ? period : null;
}
export function detectPixelGrid(image: PixelImage, minimum = 4) {
    validateImage(image);
    const profiles = edgeProfiles(image), x = gridPeriod(profiles.xs, minimum), y = gridPeriod(profiles.ys, minimum);
    if (!x && !y) throw new Error('没有识别到稳定像素网格，请手动指定列数和行数，或使用“像素块”。');
    const cell = x && y ? Math.max(x, y) / Math.min(x, y) <= 1.5 ? (x + y) / 2 : Math.min(x, y) : (x || y)!;
    return { columns: Math.max(1, Math.round(image.width / cell)), rows: Math.max(1, Math.round(image.height / cell)), profiles };
}
export function pixelGridLines(profile: Float64Array, count: number, strength: number) {
    const size = profile.length, step = size / count, lines = [0];
    for (let i = 1; i < count; i++) {
        const expected = i * step, radius = step * strength / 100;
        let best = Math.round(expected), score = profile[best] || 0;
        for (let p = Math.max(lines[i - 1] + 1, Math.ceil(expected - radius)); p <= Math.min(size - (count - i), Math.floor(expected + radius)); p++) {
            const value = profile[p] / (1 + Math.abs(p - expected) / step);
            if (value > score) { score = value; best = p; }
        }
        lines.push(Math.max(lines[i - 1] + 1, Math.min(size - (count - i), best)));
    }
    lines.push(size); return lines;
}
function resample(image: PixelImage, xs: number[], ys: number[], sample: PixelSample, square: boolean): PixelImage {
    let width = xs.length - 1, height = ys.length - 1;
    if (square && Math.abs(width - height) === 1) width = height = Math.min(width, height);
    const output = new Uint8ClampedArray(width * height * 4), channels = Array.from({ length: 4 }, () => new Uint8Array(64));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const out = (y * width + x) * 4, left = xs[x], top = ys[y], right = xs[x + 1], bottom = ys[y + 1];
        if (sample === 'center' || right - left === 1 && bottom - top === 1) {
            const p = (Math.floor((top + bottom) / 2) * image.width + Math.floor((left + right) / 2)) * 4;
            output.set(image.data.subarray(p, p + 4), out); continue;
        }
        const inset = sample === 'median' ? .25 : 0, w = right - left, h = bottom - top;
        const nx = Math.min(8, Math.max(1, Math.ceil(w * (1 - inset * 2)))), ny = Math.min(8, Math.max(1, Math.ceil(h * (1 - inset * 2))));
        let count = 0, visible = 0, best = 0, color = 0;
        const histogram = new Map<number, number>();
        for (let sy = 0; sy < ny; sy++) for (let sx = 0; sx < nx; sx++) {
            const px = Math.min(right - 1, Math.floor(left + w * (inset + (sx + .5) / nx * (1 - inset * 2))));
            const py = Math.min(bottom - 1, Math.floor(top + h * (inset + (sy + .5) / ny * (1 - inset * 2))));
            const p = (py * image.width + px) * 4;
            for (let ch = 0; ch < 4; ch++) channels[ch][count] = image.data[p + ch];
            count++;
            if (image.data[p + 3] > 8) {
                visible++;
                if (sample === 'majority') {
                    const key = (image.data[p] << 24 | image.data[p + 1] << 16 | image.data[p + 2] << 8 | image.data[p + 3]) >>> 0;
                    const votes = (histogram.get(key) || 0) + 1; histogram.set(key, votes);
                    if (votes > best) { best = votes; color = key; }
                }
            }
        }
        if (sample === 'majority') {
            if (visible * 2 >= count) output.set([color >>> 24, color >>> 16 & 255, color >>> 8 & 255, color & 255], out);
        } else for (let ch = 0; ch < 4; ch++) output[out + ch] = channels[ch].subarray(0, count).sort()[Math.floor(count / 2)];
    }
    return { data: output, width, height };
}

/** Fixed-seed reservoir sampling bounds palette memory and includes sparse opaque subjects. */
function opaqueSamples(image: PixelImage, maximum: number) {
    const samples = new Uint8ClampedArray(maximum * 4);
    let seen = 0, used = 0, seed = 0x12345678;
    for (let p = 0; p < image.data.length; p += 4) {
        if (!image.data[p + 3]) continue;
        seen++;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const index = used < maximum ? used++ : seed % seen;
        if (index < maximum) { samples.set(image.data.subarray(p, p + 3), index * 4); samples[index * 4 + 3] = 255; }
    }
    return samples.slice(0, used * 4);
}
export function extractPixelPalette(image: PixelImage, limit: number) {
    validateImage(image);
    const samples = opaqueSamples(image, 65536), counts = new Map<number, number>();
    for (let p = 0; p < samples.length; p += 4) {
        const key = samples[p] << 16 | samples[p + 1] << 8 | samples[p + 2];
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, limit).map(([key]) => [key >>> 16, key >>> 8 & 255, key & 255]);
}
const linear = Float64Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
export function pixelLab(rgb: number[]) {
    const [r, g, b] = rgb.map(c => linear[c]);
    const f = (v: number) => v > 216 / 24389 ? Math.cbrt(v) : v * 841 / 108 + 4 / 29;
    const x = f((r * .4124564 + g * .3575761 + b * .1804375) / .95047), y = f(r * .2126729 + g * .7151522 + b * .072175), z = f((r * .0193339 + g * .119192 + b * .9503041) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function mapPixelPalette(image: PixelImage, palette: number[][], metric: 'rgb' | 'lab', dither: boolean, progress: (n: number) => void = () => {}): PixelImage {
    validateImage(image);
    const data = new Uint8ClampedArray(image.data), colors = metric === 'lab' ? palette.map(pixelLab) : palette;
    if (!palette.length) return { ...image, data };
    const cache = new Map<number, number>(), rows = [new Float32Array((image.width + 2) * 3), new Float32Array((image.width + 2) * 3)];
    for (let y = 0; y < image.height; y++) {
        const row = rows[y % 2], next = rows[(y + 1) % 2]; next.fill(0);
        for (let x = 0; x < image.width; x++) {
            const p = (y * image.width + x) * 4, at = (x + 1) * 3;
            if (!data[p + 3]) continue;
            const rgb = [0, 1, 2].map(ch => Math.max(0, Math.min(255, Math.round(image.data[p + ch] + (dither ? row[at + ch] : 0)))));
            const key = rgb[0] << 16 | rgb[1] << 8 | rgb[2];
            let index = cache.get(key);
            if (index === undefined) {
                const value = metric === 'lab' ? pixelLab(rgb) : rgb;
                let distance = Infinity; index = 0;
                for (let i = 0; i < colors.length; i++) {
                    const d = (value[0] - colors[i][0]) ** 2 + (value[1] - colors[i][1]) ** 2 + (value[2] - colors[i][2]) ** 2;
                    if (d < distance) { distance = d; index = i; }
                }
                if (cache.size < 65536) cache.set(key, index);
            }
            for (let ch = 0; ch < 3; ch++) {
                data[p + ch] = palette[index][ch];
                if (!dither) continue;
                const error = (rgb[ch] - data[p + ch]) * data[p + 3] / 255;
                if (x + 1 < image.width && image.data[p + 7]) row[at + 3 + ch] += error * 7 / 16;
                if (y + 1 < image.height) {
                    if (x && image.data[p + image.width * 4 - 1]) next[at - 3 + ch] += error * 3 / 16;
                    if (image.data[p + image.width * 4 + 3]) next[at + ch] += error * 5 / 16;
                    if (x + 1 < image.width && image.data[p + image.width * 4 + 7]) next[at + 3 + ch] += error / 16;
                }
            }
        }
        if (y % 64 === 0) progress(50 + y / image.height * 40);
    }
    return { ...image, data };
}
export function optimizePixels(image: PixelImage, draft: PixelDraft, template?: PixelImage, progress: (n: number) => void = () => {}) {
    validateImage(image);
    const options = parsePixelDraft(JSON.stringify(draft)).options;
    let result: PixelImage = image, grid: PixelRecipe['grid'], palette: number[][] = [];
    if (draft.mode === 'grid') {
        const detected = options.manual ? { columns: options.columns, rows: options.rows, profiles: edgeProfiles(image) } : detectPixelGrid(image, options.minCell);
        if (detected.columns > image.width || detected.rows > image.height) throw new Error('网格列数、行数不能超过原图的宽、高。');
        result = resample(image, pixelGridLines(detected.profiles.xs, detected.columns, options.snap), pixelGridLines(detected.profiles.ys, detected.rows, options.snap), options.sample, options.square);
        grid = { columns: result.width, rows: result.height, automatic: !options.manual };
    } else if (draft.mode === 'blocks') {
        const lines = (size: number) => [...Array.from({ length: Math.ceil(size / options.blockSize) }, (_, i) => i * options.blockSize), size];
        result = resample(image, lines(image.width), lines(image.height), options.blockSample, false);
    }
    progress(45);
    const limit = draft.mode === 'colors' ? options.colors : draft.mode === 'blocks' ? options.blockColors : 0;
    if (draft.mode === 'palette') {
        if (!template) throw new Error('请添加用于提取色表的参考图。');
        palette = extractPixelPalette(template, options.paletteColors);
        if (!palette.length) throw new Error('色表参考图完全透明，请选择含可见颜色的图片。');
    } else if (limit) {
        const existing = extractPixelPalette(result, limit + 1);
        if (existing.length <= limit) palette = existing;
        else { const samples = opaqueSamples(result, 8192); if (samples.length) palette = quantize(samples, limit); }
    }
    if (palette.length) result = mapPixelPalette(result, palette, options.metric, options.dither, progress);
    return { ...result, palette, grid };
}
