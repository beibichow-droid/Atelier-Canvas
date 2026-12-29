import { clearDirectionBackground } from '../eightDirections/eightDirections';
import { erodeAlpha } from '../imageCutout/cutoutCore';
import type { MatteMedia } from '../imageMatte/imageMatte';

export type ProcessImage = { data: Uint8ClampedArray; width: number; height: number };
export type ProcessOptions = {
    quickSize: number; quickExtend: number; quickMatte: boolean;
    left: number; top: number; right: number; bottom: number; width: number; height: number;
    keepRatio: boolean; nearest: boolean; matte: 'off' | 'connected' | 'soft'; keyMode: 'auto' | 'color'; color: string;
    tolerance: number; softness: number; stroke: number; strokeColor: string; repairFringe: boolean;
};
export type ProcessDraft = { mode: 'quick' | 'fine'; source?: MatteMedia; options: ProcessOptions };
export type ProcessStep = { label: string; width: number; height: number };
export type ProcessRecipe = { draft: ProcessDraft; steps: ProcessStep[] };
export const MAX_PROCESS_PIXELS = 4096 * 4096;
export const PROCESS_DEFAULTS: ProcessOptions = { quickSize: 144, quickExtend: 48, quickMatte: true,
    left: 0, top: 0, right: 0, bottom: 0, width: 256, height: 256, keepRatio: true, nearest: true,
    matte: 'connected', keyMode: 'auto', color: '#00ff00', tolerance: 80, softness: 5, stroke: 0, strokeColor: '#1b1b1b', repairFringe: true };
export function parseProcessDraft(raw: string | null): ProcessDraft {
    let value: Partial<ProcessDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const input = value.options || {} as Partial<ProcessOptions>, options = { ...PROCESS_DEFAULTS };
    const ranges = { quickSize: [32, 512], quickExtend: [0, 256], left: [0, 4095], top: [0, 4095], right: [0, 4095], bottom: [0, 4095], width: [1, 4096], height: [1, 4096], tolerance: [0, 160], softness: [0, 80], stroke: [0, 16] };
    for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
        const n = input[key], [min, max] = ranges[key];
        if (typeof n === 'number' && Number.isFinite(n)) options[key] = Math.max(min, Math.min(max, Math.round(n)));
    }
    for (const key of ['quickMatte', 'keepRatio', 'nearest', 'repairFringe'] as const) options[key] = input[key] !== false;
    if (input.matte === 'off' || input.matte === 'soft') options.matte = input.matte;
    if (input.keyMode === 'color') options.keyMode = 'color';
    for (const key of ['color', 'strokeColor'] as const) if (typeof input[key] === 'string' && /^#[\da-f]{6}$/i.test(input[key])) options[key] = input[key];
    const media = value.source;
    const stable = media && (typeof media.assetId === 'string' && media.assetId || typeof media.url === 'string' && /^(https?:|data:image\/|asset:)/.test(media.url));
    const source = stable && Number.isInteger(media.width) && Number.isInteger(media.height) && media.width > 0 && media.height > 0 && media.width * media.height <= MAX_PROCESS_PIXELS
        ? { url: typeof media.url === 'string' ? media.url : '', assetId: typeof media.assetId === 'string' ? media.assetId : undefined, thumbnailUrl: media.thumbnailUrl, name: media.name, width: media.width, height: media.height } : undefined;
    return { mode: value.mode === 'fine' ? 'fine' : 'quick', source, options };
}
export function processOutputSize(draft: ProcessDraft) {
    return draft.mode === 'quick' ? { width: draft.options.quickSize, height: draft.options.quickSize + draft.options.quickExtend } : { width: draft.options.width, height: draft.options.height };
}
export function processInputProblem(draft: ProcessDraft): string {
    if (!draft.source) return '请先添加需要处理的图片。';
    if (draft.mode === 'fine') {
        if (draft.options.left + draft.options.right >= draft.source.width || draft.options.top + draft.options.bottom >= draft.source.height) return '裁剪后必须至少保留 1 × 1 像素，请减小裁剪范围。';
    }
    const size = processOutputSize(draft);
    return size.width * size.height > MAX_PROCESS_PIXELS ? '输出超过 1677 万像素，请减小尺寸。' : '';
}
function validate(image: ProcessImage) {
    if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.width * image.height > MAX_PROCESS_PIXELS || image.data.length !== image.width * image.height * 4) throw new Error('图片尺寸或像素数据无效，最多支持 1677 万像素。');
}
const rgb = (color: string) => [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));

export function cropProcessImage(image: ProcessImage, options: Pick<ProcessOptions, 'left' | 'top' | 'right' | 'bottom'>): ProcessImage {
    const { left, top, right, bottom } = options, width = image.width - left - right, height = image.height - top - bottom;
    if (![left, top, right, bottom].every(n => Number.isInteger(n) && n >= 0) || width < 1 || height < 1) throw new Error('裁剪范围无效，请至少保留 1 × 1 像素。');
    if (!left && !top && !right && !bottom) return image;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) data.set(image.data.subarray(((top + y) * image.width + left) * 4, ((top + y) * image.width + left + width) * 4), y * width * 4);
    return { data, width, height };
}

/** Smooth sampling mixes premultiplied colours, avoiding dark fringes beside transparent pixels. */
export function resizeProcessImage(image: ProcessImage, width: number, height: number, keepRatio: boolean, nearest: boolean): ProcessImage {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_PROCESS_PIXELS) throw new Error('输出尺寸无效或超过 1677 万像素。');
    if (image.width === width && image.height === height) return image;
    const scale = Math.min(width / image.width, height / image.height);
    const drawWidth = keepRatio ? Math.max(1, Math.round(image.width * scale)) : width, drawHeight = keepRatio ? Math.max(1, Math.round(image.height * scale)) : height;
    const left = Math.floor((width - drawWidth) / 2), top = Math.floor((height - drawHeight) / 2), data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < drawHeight; y++) for (let x = 0; x < drawWidth; x++) {
        const out = ((top + y) * width + left + x) * 4;
        if (nearest) {
            const p = (Math.floor((y + .5) * image.height / drawHeight) * image.width + Math.floor((x + .5) * image.width / drawWidth)) * 4;
            data.set(image.data.subarray(p, p + 4), out); continue;
        }
        const sx = (x + .5) * image.width / drawWidth - .5, sy = (y + .5) * image.height / drawHeight - .5;
        const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
        const sums = [0, 0, 0]; let alpha = 0;
        for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
            const p = (Math.max(0, Math.min(image.height - 1, y0 + dy)) * image.width + Math.max(0, Math.min(image.width - 1, x0 + dx))) * 4;
            const a = image.data[p + 3] * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
            alpha += a; for (let ch = 0; ch < 3; ch++) sums[ch] += image.data[p + ch] * a;
        }
        if (alpha > 0) { for (let ch = 0; ch < 3; ch++) data[out + ch] = sums[ch] / alpha; data[out + 3] = alpha; }
    }
    return { data, width, height };
}

/** Derive the inner ring using the canvas's existing 8-neighbour erosion, without expanding into alpha-zero pixels. */
export function processInnerStroke(image: ProcessImage, thickness: number, color: string, repairFringe: boolean): ProcessImage {
    if (!thickness) return image;
    const mask = new Uint8ClampedArray(image.data.length), data = new Uint8ClampedArray(image.data), ink = rgb(color);
    for (let p = 3; p < mask.length; p += 4) mask[p] = image.data[p] > 5 ? 255 : 0;
    erodeAlpha(mask, image.width, image.height, thickness);
    const ring = (p: number) => image.data[p * 4 + 3] > 5 && !mask[p * 4 + 3];
    for (let p = 0; p < image.width * image.height; p++) {
        const a = image.data[p * 4 + 3]; let paint = ring(p), fill = false;
        if (!paint && repairFringe && a > 0 && a <= 5) {
            const x = p % image.width, y = Math.floor(p / image.width);
            for (let yy = Math.max(0, y - 1); yy <= Math.min(image.height - 1, y + 1) && !fill; yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(image.width - 1, x + 1); xx++) if (ring(yy * image.width + xx)) { fill = true; break; }
            paint = fill;
        }
        if (paint) { data.set(ink, p * 4); if (fill) data[p * 4 + 3] = 255; }
    }
    return { ...image, data };
}

/** Insert a horizontally mirrored middle strip and retain every original row, including any remainder. */
export function extendProcessImage(image: ProcessImage, extra: number): ProcessImage {
    if (!extra) return image;
    const { width, height } = image, outHeight = height + extra;
    if (!Number.isInteger(extra) || extra < 0 || width * outHeight > MAX_PROCESS_PIXELS) throw new Error('镜像扩展尺寸无效或超过 1677 万像素。');
    const insert = Math.floor(height * 2 / 3), start = Math.floor(height / 3), band = Math.max(1, insert - start), data = new Uint8ClampedArray(width * outHeight * 4);
    data.set(image.data.subarray(0, insert * width * 4));
    for (let y = 0; y < extra; y++) for (let x = 0; x < width; x++) {
        const from = ((start + Math.min(band - 1, Math.floor(y * band / extra))) * width + width - 1 - x) * 4;
        data.set(image.data.subarray(from, from + 4), ((insert + y) * width + x) * 4);
    }
    data.set(image.data.subarray(insert * width * 4), (insert + extra) * width * 4);
    return { data, width, height: outHeight };
}

export function runGameImageProcess(image: ProcessImage, draft: ProcessDraft, progress: (n: number) => void = () => {}) {
    validate(image);
    const normalized = parseProcessDraft(JSON.stringify(draft)), options = normalized.options;
    const problem = processInputProblem({ ...normalized, source: { url: '', assetId: 'processing-input', width: image.width, height: image.height } });
    if (problem) throw new Error(problem);
    let result: ProcessImage = { ...image, data: new Uint8ClampedArray(image.data) };
    const steps: ProcessStep[] = [], record = (label: string) => steps.push({ label, width: result.width, height: result.height });
    if (draft.mode === 'fine' && (options.left || options.top || options.right || options.bottom)) { result = cropProcessImage(result, options); record('裁剪'); }
    progress(20);
    const method = draft.mode === 'quick' ? options.quickMatte ? 'connected' : 'off' : options.matte;
    if (method !== 'off') {
        const automatic = draft.mode === 'quick' || options.keyMode === 'auto';
        if (automatic && result.data[3] < 8) record('已有透明背景');
        else {
            const key = automatic ? Array.from(result.data.subarray(0, 3)) : rgb(options.color);
            if (method === 'connected') clearDirectionBackground(result.data, result.width, result.height, key, draft.mode === 'quick' ? 80 : options.tolerance);
            else for (let p = 0; p < result.data.length; p += 4) {
                const distance = Math.hypot(...key.map((value, ch) => result.data[p + ch] - value));
                const amount = Math.max(0, Math.min(1, (distance - options.tolerance) / Math.max(1, options.softness)));
                result.data[p + 3] *= amount * amount * (3 - 2 * amount);
            }
            record(method === 'connected' ? '连通去底' : '柔和去底');
        }
    }
    progress(45);
    const size = draft.mode === 'quick' ? options.quickSize : options.width, height = draft.mode === 'quick' ? options.quickSize : options.height;
    result = resizeProcessImage(result, size, height, draft.mode === 'fine' && options.keepRatio, draft.mode === 'quick' || options.nearest); record('缩放');
    progress(70);
    if (draft.mode === 'fine' && options.stroke) { result = processInnerStroke(result, options.stroke, options.strokeColor, options.repairFringe); record('内描边'); }
    if (draft.mode === 'quick' && options.quickExtend) { result = extendProcessImage(result, options.quickExtend); record('镜像条带扩展'); }
    progress(90);
    return { ...result, steps };
}
