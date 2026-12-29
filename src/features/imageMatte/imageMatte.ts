import { erodeAlpha, alphaCutoff } from '../imageCutout/cutoutCore';
import { MAX_DUAL_ALPHA_PIXELS, restoreDualAlpha } from '../dualAlpha/dualAlphaCore';
import type { DirectionMedia } from '../eightDirections/eightDirections';

export const MATTE_MODES = [
    { id: 'chroma', label: '色幕去背', hint: '绿幕、蓝幕或自选纯色' },
    { id: 'white', label: '白底去背', hint: '去除白底，保留柔和边缘' },
    { id: 'dual', label: '黑白还原', hint: '同一画面的白底图 + 黑底图' },
] as const;
export type MatteMode = typeof MATTE_MODES[number]['id'];
export type MatteSlot = 'source' | 'white' | 'black';
export type MatteMedia = DirectionMedia & { width: number; height: number };
export type MatteOptions = { color: string; tolerance: number; softness: number; spill: number; erosion: number; trim: number; clean: boolean; opacity: number; contrast: number };
export type MatteDraft = { mode: MatteMode; inputs: Partial<Record<MatteSlot, MatteMedia>>; options: MatteOptions };
export type MatteRecipe = { draft: MatteDraft };
export const MATTE_DEFAULTS: MatteOptions = { color: '#00ff00', tolerance: 35, softness: 30, spill: 65, erosion: 0, trim: 0, clean: false, opacity: 50, contrast: 50 };
export function parseMatteDraft(raw: string | null): MatteDraft {
    let value: Partial<MatteDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const options = { ...MATTE_DEFAULTS }, input = value.options || {} as Partial<MatteOptions>;
    for (const key of ['tolerance', 'softness', 'spill', 'erosion', 'trim', 'opacity', 'contrast'] as const) {
        const n = input[key];
        if (typeof n === 'number' && Number.isFinite(n)) options[key] = Math.round(Math.max(0, Math.min(key === 'erosion' ? 5 : 100, n)));
    }
    if (typeof input.color === 'string' && /^#[\da-f]{6}$/i.test(input.color)) options.color = input.color;
    options.clean = input.clean === true;
    const inputs: MatteDraft['inputs'] = {};
    for (const slot of ['source', 'white', 'black'] as const) {
        const media = value.inputs?.[slot];
        if (media && (typeof media.assetId === 'string' && media.assetId || typeof media.url === 'string' && /^(https?:|data:image\/|asset:)/.test(media.url))
            && Number.isInteger(media.width) && Number.isInteger(media.height) && media.width > 0 && media.height > 0 && media.width * media.height <= MAX_DUAL_ALPHA_PIXELS) {
            inputs[slot] = { url: media.url || '', assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, name: media.name, width: media.width, height: media.height };
        }
    }
    return { mode: MATTE_MODES.some(mode => mode.id === value.mode) ? value.mode! : 'chroma', inputs, options };
}
export function matteInputProblem(draft: MatteDraft): string {
    if (draft.mode !== 'dual') return draft.inputs.source ? '' : '请先添加需要去背的图片。';
    const { white, black } = draft.inputs;
    if (!white || !black) return '请添加同一画面的白底图和黑底图。';
    return white.width === black.width && white.height === black.height ? '' : '黑白两张图的宽、高必须分别相同，请勿缩放或移动其中一张。';
}
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => { const x = clamp(n); return x * x * (3 - 2 * x); };

/** A 4-connected scan discards only small opaque islands; soft edges are not thresholded away. */
function removeIslands(data: Uint8ClampedArray, width: number, height: number) {
    const count = width * height, visited = new Uint8Array(count), queue = new Int32Array(count);
    for (let start = 0; start < count; start++) {
        if (visited[start] || !data[start * 4 + 3]) continue;
        let head = 0, tail = 1;
        queue[0] = start; visited[start] = 1;
        const visit = (index: number) => {
            if (!visited[index] && data[index * 4 + 3]) { visited[index] = 1; queue[tail++] = index; }
        };
        while (head < tail) {
            const p = queue[head++];
            if (p % width) visit(p - 1);
            if (p % width < width - 1) visit(p + 1);
            if (p >= width) visit(p - width);
            if (p < count - width) visit(p + width);
        }
        if (tail < 12) for (let i = 0; i < tail; i++) data[queue[i] * 4 + 3] = 0;
    }
}

/** Work on a copy, preserve existing alpha and straight RGB, and never resize the original. */
export function applyMatte(source: Uint8ClampedArray, width: number, height: number, mode: MatteMode, options: MatteOptions, black?: Uint8ClampedArray, progress: (n: number) => void = () => {}) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width * height > MAX_DUAL_ALPHA_PIXELS || source.length !== width * height * 4) throw new Error('图片尺寸无效或超过 1677 万像素。');
    const settings = parseMatteDraft(JSON.stringify({ options })).options;
    let data: Uint8ClampedArray<ArrayBuffer>, inconsistentRatio = 0;
    if (mode === 'dual') {
        if (!black || black.length !== source.length) throw new Error('黑白两张图的尺寸必须相同。');
        const restored = restoreDualAlpha(source, black, width, height);
        data = restored.data; inconsistentRatio = restored.inconsistentRatio;
        for (let p = 3; p < data.length; p += 4) data[p] = 255 * clamp(data[p] / 255 * (settings.opacity / 100 + .5)) ** (settings.contrast / 100 + .5);
    } else {
        data = new Uint8ClampedArray(source);
        const rgb = settings.color.match(/[\da-f]{2}/gi)!.map(hex => parseInt(hex, 16));
        const dominant = rgb[1] > rgb[0] && rgb[1] > rgb[2] ? 1 : rgb[2] > rgb[0] && rgb[2] > rgb[1] ? 2 : -1;
        for (let p = 0; p < data.length; p += 4) {
            const factor = mode === 'white'
                ? 1 - smooth((Math.min(data[p], data[p + 1], data[p + 2]) / 255 - (1 - settings.tolerance / 250)) / Math.max(.004, settings.softness / 400))
                : smooth((Math.hypot(data[p] - rgb[0], data[p + 1] - rgb[1], data[p + 2] - rgb[2]) - settings.tolerance * 2) / Math.max(1, settings.softness * 2));
            data[p + 3] = source[p + 3] * factor;
            if (mode === 'chroma' && dominant >= 0 && factor > 0 && factor < 1) {
                const other = dominant === 1 ? (data[p] + data[p + 2]) / 2 : (data[p] + data[p + 1]) / 2;
                data[p + dominant] -= Math.max(0, data[p + dominant] - other) * settings.spill / 100 * (1 - factor);
            }
        }
    }
    progress(60);
    if (settings.erosion) erodeAlpha(data, width, height, settings.erosion);
    if (settings.trim) alphaCutoff(data, settings.trim * 1.5);
    progress(80);
    if (settings.clean) removeIslands(data, width, height);
    progress(90);
    return { data, inconsistentRatio };
}
