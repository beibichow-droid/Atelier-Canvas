import { cropProcessImage, parseProcessDraft, resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { clearDirectionBackground, directionPixelBounds } from '../eightDirections/eightDirections';
import { erodeAlpha } from '../imageCutout/cutoutCore';
import type { MatteMedia } from '../imageMatte/imageMatte';

export type FrameBox = { x: number; y: number; width: number; height: number };
export type FrameVideo = MatteMedia & { duration: number };
export type FrameOptions = { start: number; end: number; fps: number; limit: number; maxSide: number; left: number; top: number; right: number; bottom: number;
    matte: 'off' | 'connected' | 'color'; automatic: boolean; color: string; tolerance: number; erosion: number;
    alignment: 'full' | 'union' | 'individual'; width: number; height: number; columns: number; padding: number; gap: number; nearest: boolean; ignoreNeighbors: number };
export type FrameDraft = { source?: FrameVideo; options: FrameOptions; resultId: string };
export type VideoFrame = { index: number; time: number; media: MatteMedia; hash: string; signature: number[]; bounds: FrameBox | null; preview: string; previewAssetId?: string };
export type FrameRecipe = { draft: FrameDraft; frames: VideoFrame[]; selected: number[] };
export const FRAME_DEFAULTS: FrameOptions = { start: 0, end: 0, fps: 12, limit: 120, maxSide: 1024, left: 0, top: 0, right: 0, bottom: 0,
    matte: 'off', automatic: true, color: '#00ff00', tolerance: 45, erosion: 0, alignment: 'full', width: 128, height: 128, columns: 8, padding: 0, gap: 0, nearest: true, ignoreNeighbors: 1 };
const number = (v: unknown, fallback: number, min: number, max: number, integer = true) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, integer ? Math.round(v) : v)) : fallback;
export function parseFrameDraft(raw: string | null): FrameDraft {
    let value: any = {}; try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const input = value.options || {}, options = { ...FRAME_DEFAULTS };
    const ranges = { start: [0, 86400], end: [0, 86400], fps: [1, 60], limit: [1, 300], maxSide: [0, 4096], left: [0, 16384], top: [0, 16384], right: [0, 16384], bottom: [0, 16384], tolerance: [0, 160], erosion: [0, 4], width: [1, 1024], height: [1, 1024], columns: [1, 32], padding: [0, 64], gap: [0, 64], ignoreNeighbors: [0, 30] };
    for (const k of Object.keys(ranges) as (keyof typeof ranges)[]) options[k] = number(input[k], options[k], ranges[k][0], ranges[k][1], k !== 'start' && k !== 'end' && k !== 'fps');
    options.automatic = input.automatic !== false; options.nearest = input.nearest !== false;
    if (['connected', 'color'].includes(input.matte)) options.matte = input.matte;
    if (['union', 'individual'].includes(input.alignment)) options.alignment = input.alignment;
    if (typeof input.color === 'string' && /^#[a-f\d]{6}$/i.test(input.color)) options.color = input.color;
    const m = value.source, stable = m && (typeof m.assetId === 'string' && m.assetId || typeof m.url === 'string' && /^(https?:|asset:)/.test(m.url));
    const source = stable && Number.isInteger(m.width) && Number.isInteger(m.height) && m.width > 0 && m.height > 0 && m.width * m.height <= 16777216 && typeof m.duration === 'number' && Number.isFinite(m.duration) && m.duration > 0 && m.duration <= 86400
        ? { url: typeof m.url === 'string' ? m.url : '', assetId: typeof m.assetId === 'string' ? m.assetId : undefined, thumbnailUrl: typeof m.thumbnailUrl === 'string' ? m.thumbnailUrl : undefined, name: typeof m.name === 'string' ? m.name : undefined, width: m.width, height: m.height, duration: m.duration } : undefined;
    return { source, options, resultId: typeof value.resultId === 'string' ? value.resultId : '' };
}
export function frameTimes(duration: number, options: FrameOptions) {
    const end = Math.min(duration, options.end || duration), start = Math.max(0, options.start), count = Math.min(options.limit, Math.max(0, Math.ceil((end - start) * options.fps - 1e-7)));
    return Array.from({ length: count }, (_, i) => start + i / options.fps).filter(t => t < end);
}
export function frameSampleSize(source: Pick<FrameVideo, 'width' | 'height'>, o: FrameOptions) {
    const width = source.width - o.left - o.right, height = source.height - o.top - o.bottom, scale = o.maxSide ? Math.min(1, o.maxSide / Math.max(width, height)) : 1;
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
export function frameSheetLayout(count: number, o: FrameOptions) {
    const columns = Math.min(o.columns, Math.max(1, count)), rows = Math.ceil(count / columns);
    return { columns, rows, width: o.padding * 2 + columns * o.width + (columns - 1) * o.gap, height: o.padding * 2 + rows * o.height + Math.max(0, rows - 1) * o.gap };
}
export function frameProblem(draft: FrameDraft, count?: number) {
    const { source, options: o } = draft; if (!source) return '请先添加视频。';
    if (o.start >= Math.min(source.duration, o.end || source.duration)) return '结束时间需要大于开始时间，且范围须在视频内。';
    if (o.left + o.right >= source.width || o.top + o.bottom >= source.height) return '裁剪后至少保留 1 × 1 像素。';
    const total = count ?? frameTimes(source.duration, o).length, size = frameSampleSize(source, o), layout = frameSheetLayout(total, o);
    if (!total) return '至少选择一帧。';
    if (size.width * size.height * total > 128 * 1024 * 1024) return '采样总像素过大，请减小采样长边、帧数或时间范围。';
    return layout.width * layout.height > 16777216 || layout.width > 16384 || layout.height > 16384 ? '序列图超过尺寸预算，请减小单帧尺寸或帧数，或调整列数。' : '';
}
export function matteVideoFrame(image: ProcessImage, options: FrameOptions): ProcessImage {
    const data = new Uint8ClampedArray(image.data), key = options.automatic ? Array.from(data.subarray(0, 3)) : [1, 3, 5].map(i => parseInt(options.color.slice(i, i + 2), 16));
    if (options.matte === 'connected') clearDirectionBackground(data, image.width, image.height, key, options.tolerance);
    if (options.matte === 'color') for (let p = 0; p < data.length; p += 4) if (Math.max(...key.map((v, i) => Math.abs(data[p + i] - v))) <= options.tolerance) data[p + 3] = 0;
    if (options.matte !== 'off' && options.erosion) erodeAlpha(data, image.width, image.height, options.erosion);
    return { ...image, data };
}
export const frameBounds = (image: ProcessImage): FrameBox | null => { const b = directionPixelBounds(image.data, image.width, image.height); return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null; };
export function unionFrameBounds(boxes: (FrameBox | null)[]): FrameBox | null {
    const list = boxes.filter((b): b is FrameBox => !!b); if (!list.length) return null;
    const x = Math.min(...list.map(b => b.x)), y = Math.min(...list.map(b => b.y));
    return { x, y, width: Math.max(...list.map(b => b.x + b.width)) - x, height: Math.max(...list.map(b => b.y + b.height)) - y };
}
export function fitVideoFrame(image: ProcessImage, options: FrameOptions, box: FrameBox | null) {
    const cropped = box ? cropProcessImage(image, { left: box.x, top: box.y, right: image.width - box.x - box.width, bottom: image.height - box.y - box.height }) : image;
    return resizeProcessImage(cropped, options.width, options.height, true, options.nearest);
}
export function frameSignature(image: ProcessImage) {
    const values = Array.from({ length: 256 }, (_, i) => {
        const p = (Math.min(image.height - 1, Math.floor((Math.floor(i / 16) + .5) * image.height / 16)) * image.width + Math.min(image.width - 1, Math.floor((i % 16 + .5) * image.width / 16))) * 4;
        return (.2126 * image.data[p] + .7152 * image.data[p + 1] + .0722 * image.data[p + 2]) * image.data[p + 3] / 255;
    });
    const mean = values.reduce((a, b) => a + b, 0) / values.length; return values.map(v => Math.round(v - mean));
}
export function similarVideoFrames(frames: Pick<VideoFrame, 'index' | 'signature'>[], ignore: number) {
    return frames.map((frame, i) => {
        let best = -1, distance = Infinity;
        for (let j = 0; j < frames.length; j++) {
            if (i === j || Math.abs(frame.index - frames[j].index) <= ignore) continue;
            const d = frame.signature.reduce((sum, v, k) => sum + Math.abs(v - frames[j].signature[k]), 0) / 256 / 255 * 100;
            if (d < distance) { distance = d; best = j; }
        }
        return { index: frame.index, other: best < 0 ? null : frames[best].index, distance: best < 0 ? null : distance };
    });
}
export function uniqueVideoFrames(frames: Pick<VideoFrame, 'index' | 'hash'>[]) {
    const seen = new Set<string>(); return frames.filter(frame => { if (!frame.hash) return true; if (seen.has(frame.hash)) return false; seen.add(frame.hash); return true; }).map(frame => frame.index);
}
export function parseFrameRecipe(value: unknown): FrameRecipe | null {
    const recipe = value as FrameRecipe;
    if (!recipe || !Array.isArray(recipe.frames) || !recipe.frames.length || recipe.frames.length > 300 || !Array.isArray(recipe.selected)) return null;
    const frames: VideoFrame[] = [];
    for (const [index, f] of recipe.frames.entries()) {
        if (!f || typeof f !== 'object') return null;
        const media = parseProcessDraft(JSON.stringify({ source: f?.media })).source;
        if (!media || f.index !== index || !Number.isFinite(f.time) || f.time < 0) return null;
        frames.push({ index, time: f.time, media, hash: /^[\da-f]{64}$/i.test(f.hash) ? f.hash : '',
            signature: Array.isArray(f.signature) && f.signature.length === 256 ? f.signature.map(v => number(v, 0, -255, 255)) : Array(256).fill(0),
            bounds: f.bounds && [f.bounds.x, f.bounds.y, f.bounds.width, f.bounds.height].every(Number.isFinite) ? f.bounds : null,
            preview: typeof f.preview === 'string' && /^(data:image\/|https?:|asset:)/.test(f.preview) ? f.preview : media.thumbnailUrl || '', previewAssetId: typeof f.previewAssetId === 'string' ? f.previewAssetId : undefined });
    }
    return { draft: parseFrameDraft(JSON.stringify(recipe.draft)), frames, selected: [...new Set(recipe.selected)].filter(i => Number.isInteger(i) && i >= 0 && i < frames.length).sort((a, b) => a - b) };
}
