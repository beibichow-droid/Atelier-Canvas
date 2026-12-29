import type { MatteMedia } from '../imageMatte/imageMatte';
import { parseProcessDraft, type ProcessImage } from '../gameImageProcess/gameImageProcess';

export type GifSource = { id: string; kind: 'gif' | 'image'; media: MatteMedia; count: number };
export type GifMergeFrame = { id: string; sourceId: string; index: number; width: number; height: number; delay: number; preview: string; previewAssetId?: string };
export type GifMergeDraft = { sources: GifSource[]; frames: GifMergeFrame[]; columns: number; timing: 'original' | 'uniform'; delay: number; repeat: number; scale: number; format: 'sheet' | 'gif'; resultId?: string };
export type GifMergeRecipe = { draft: GifMergeDraft };
export const GIF_FRAME_LIMIT = 300, GIF_PIXEL_LIMIT = 48 * 1024 * 1024;
const number = (n: unknown, fallback: number, low: number, high: number) => typeof n === 'number' && Number.isFinite(n) ? Math.max(low, Math.min(high, Math.round(n))) : fallback;
export function parseGifMergeDraft(raw: string | null): GifMergeDraft {
    let value: Partial<GifMergeDraft> = {};
    try { const parsed = JSON.parse(raw || '{}'); if (parsed && typeof parsed === 'object') value = parsed; } catch { /* Empty draft. */ }
    const sources: GifSource[] = [], sourceIds = new Set<string>();
    if (Array.isArray(value.sources)) for (const source of value.sources.slice(0, GIF_FRAME_LIMIT)) {
        if (!source || typeof source.id !== 'string' || !source.id || sourceIds.has(source.id) || !['gif', 'image'].includes(source.kind) || !Number.isInteger(source.count) || source.count < 1 || source.count > GIF_FRAME_LIMIT) continue;
        const media = parseProcessDraft(JSON.stringify({ source: source.media })).source; if (media) { sources.push({ id: source.id, media, kind: source.kind, count: source.count }); sourceIds.add(source.id); }
    }
    const byId = new Map(sources.map(source => [source.id, source])), ids = new Set<string>(), frames: GifMergeFrame[] = [];
    if (Array.isArray(value.frames)) for (const frame of value.frames.slice(0, GIF_FRAME_LIMIT)) {
        if (!frame || typeof frame.id !== 'string' || !frame.id || ids.has(frame.id)) continue;
        const source = byId.get(frame.sourceId); if (!source || !Number.isInteger(frame.index) || frame.index < 0 || frame.index >= source.count || frame.width !== source.media.width || frame.height !== source.media.height) continue;
        const preview = typeof frame.preview === 'string' && frame.preview.length < 180000 && /^(https?:|asset:|data:image\/)/.test(frame.preview) ? frame.preview : '';
        frames.push({ id: frame.id, sourceId: source.id, index: frame.index, width: frame.width, height: frame.height, delay: number(frame.delay, 100, 10, 655350), preview, previewAssetId: typeof frame.previewAssetId === 'string' ? frame.previewAssetId : undefined }); ids.add(frame.id);
    }
    return { sources, frames, columns: number(value.columns, 6, 1, 32), timing: value.timing === 'uniform' ? 'uniform' : 'original', delay: number(value.delay, 100, 20, 655350), repeat: number(value.repeat, 0, -1, 65535), scale: number(value.scale, 1, 1, 8), format: value.format === 'gif' ? 'gif' : 'sheet', resultId: typeof value.resultId === 'string' ? value.resultId : undefined };
}
export function parseGifMergeRecipe(value: unknown): GifMergeRecipe | null {
    if (!value || typeof value !== 'object' || !('draft' in value)) return null;
    const draft = parseGifMergeDraft(JSON.stringify(value.draft)); return draft.frames.length && !gifMergeProblem(draft, 'input') ? { draft } : null;
}
export function gifMergeSize(draft: GifMergeDraft) {
    const cellWidth = Math.max(0, ...draft.frames.map(frame => frame.width)), cellHeight = Math.max(0, ...draft.frames.map(frame => frame.height)), columns = Math.min(draft.columns, Math.max(1, draft.frames.length)), rows = Math.ceil(draft.frames.length / columns);
    return { cellWidth, cellHeight, columns, rows, width: cellWidth * columns, height: cellHeight * rows };
}
export const gifMergeDelays = (draft: GifMergeDraft) => draft.frames.map(frame => draft.timing === 'uniform' ? draft.delay : frame.delay);
export function gifMergeProblem(draft: GifMergeDraft, mode: 'input' | 'sheet' | 'gif' | 'zip' = draft.format) {
    if (!draft.frames.length) return '请导入 GIF 或一组 PNG / JPG / WebP 帧。';
    if (draft.frames.length > GIF_FRAME_LIMIT) return '最多处理 300 帧，请分批导入。';
    if (draft.frames.reduce((n, f) => n + f.width * f.height, 0) > GIF_PIXEL_LIMIT) return '帧总像素超过 4800 万，请减少帧数或缩小素材。';
    const size = gifMergeSize(draft);
    if ((mode === 'sheet' || mode === 'zip') && (size.width * size.height > 16777216 || size.width > 16384 || size.height > 16384)) return '拼合 PNG 超过尺寸预算，请减少帧数，或单独导出 GIF。';
    if (mode === 'gif' && (size.cellWidth * draft.scale > 4096 || size.cellHeight * draft.scale > 4096 || size.cellWidth * size.cellHeight * draft.scale ** 2 * draft.frames.length > GIF_PIXEL_LIMIT)) return 'GIF 尺寸或总像素超过预算，请减少倍率或帧数。';
    return '';
}
export function moveGifMergeFrame(frames: GifMergeFrame[], from: number, to: number) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= frames.length || to >= frames.length || from === to) return frames;
    const next = [...frames], [frame] = next.splice(from, 1); next.splice(to, 0, frame); return next;
}
export function removeGifMergeRow(draft: GifMergeDraft, row: number) {
    const columns = gifMergeSize(draft).columns; return draft.frames.filter((_, i) => Math.floor(i / columns) !== row);
}
export function mergeGifPixels(frames: ProcessImage[], draft: GifMergeDraft): ProcessImage {
    const problem = gifMergeProblem(draft, 'sheet'); if (problem) throw new Error(problem);
    const size = gifMergeSize(draft), data = new Uint8ClampedArray(size.width * size.height * 4);
    frames.forEach((frame, i) => { const x = i % size.columns * size.cellWidth, y = Math.floor(i / size.columns) * size.cellHeight;
        for (let row = 0; row < frame.height; row++) data.set(frame.data.subarray(row * frame.width * 4, (row + 1) * frame.width * 4), ((y + row) * size.width + x) * 4);
    });
    return { data, width: size.width, height: size.height };
}
export function gifMergeManifest(draft: GifMergeDraft) {
    const layout = gifMergeSize(draft), delays = gifMergeDelays(draft);
    return { format: 'atelier-gif-merge', version: 1, ...layout, repeat: draft.repeat, frames: draft.frames.map((frame, i) => ({ file: `frames/${String(i + 1).padStart(4, '0')}.png`, sourceId: frame.sourceId, sourceIndex: frame.index, durationMs: delays[i], x: i % layout.columns * layout.cellWidth, y: Math.floor(i / layout.columns) * layout.cellHeight, width: frame.width, height: frame.height })) };
}
