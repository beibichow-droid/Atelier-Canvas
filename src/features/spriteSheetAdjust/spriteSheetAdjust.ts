import type { MatteMedia } from '../imageMatte/imageMatte';
import { parseProcessDraft, resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { encodeGifFrames } from '../videoToGif/encodeGifFrames';

export type SpriteEdges = { left: number; top: number; right: number; bottom: number };
export type SpriteMark = { x: number; y: number; radius: number; color: number[]; frames: number[] };
export type SpriteDraft = {
    source?: MatteMedia; columns: number; rows: number; selected: number[];
    shifts: Record<number, { x: number; y: number }>; marks: SpriteMark[];
    frameEdges: SpriteEdges; sheetEdges: SpriteEdges; outputColumns: number; layout: 'uniform' | 'max';
    delay: number; scale: number; loop: boolean; resultId?: string;
};
export type SpriteRecipe = { draft: SpriteDraft };
export const SPRITE_LIMIT = 256;
const MAX_PIXELS = 16777216;
const zeroEdges = (): SpriteEdges => ({ left: 0, top: 0, right: 0, bottom: 0 });
const integer = (value: unknown, fallback: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : fallback;
export const spriteIndices = (value: unknown, count: number): number[] => Array.isArray(value) ? [...new Set(value.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < count))].sort((a, b) => a - b) : Array.from({ length: count }, (_, i) => i);
export function parseSpriteDraft(raw: string | null): SpriteDraft {
    let value: Partial<SpriteDraft> = {};
    try { const parsed = JSON.parse(raw || '{}'); if (parsed && typeof parsed === 'object') value = parsed; } catch { /* Empty draft. */ }
    const columns = integer(value.columns, 4, 1, 64), rows = integer(value.rows, 4, 1, Math.min(64, Math.floor(SPRITE_LIMIT / columns))), count = columns * rows;
    const edges = (input?: Partial<SpriteEdges>) => Object.fromEntries(Object.keys(zeroEdges()).map(key => [key, integer(input?.[key as keyof SpriteEdges], 0, -1024, 1024)])) as SpriteEdges;
    const shifts: SpriteDraft['shifts'] = {};
    if (value.shifts && typeof value.shifts === 'object') for (const [key, shift] of Object.entries(value.shifts)) {
        const i = Number(key); if (Number.isInteger(i) && i >= 0 && i < count && shift) shifts[i] = { x: integer(shift.x, 0, -4096, 4096), y: integer(shift.y, 0, -4096, 4096) };
    }
    const marks = Array.isArray(value.marks) ? value.marks.slice(0, 128).filter(mark => mark && Array.isArray(mark.color) && mark.color.length === 4 && mark.color.every(n => Number.isInteger(n) && n >= 0 && n <= 255) && Array.isArray(mark.frames)).map(mark => ({ x: integer(mark.x, 0, 0, 16383), y: integer(mark.y, 0, 0, 16383), radius: integer(mark.radius, 0, 0, 12), color: [...mark.color], frames: spriteIndices(mark.frames, count) })) : [];
    return { source: parseProcessDraft(JSON.stringify({ source: value.source })).source, columns, rows, selected: spriteIndices(value.selected, count), shifts, marks,
        frameEdges: edges(value.frameEdges), sheetEdges: edges(value.sheetEdges), outputColumns: integer(value.outputColumns, columns, 1, 64), layout: value.layout === 'uniform' ? 'uniform' : 'max',
        delay: integer(value.delay, 120, 20, 2000), scale: integer(value.scale, 1, 1, 8), loop: value.loop !== false, resultId: typeof value.resultId === 'string' ? value.resultId : undefined };
}
export function parseSpriteRecipe(value: unknown): SpriteRecipe | null {
    if (!value || typeof value !== 'object' || !('draft' in value)) return null;
    const draft = parseSpriteDraft(JSON.stringify(value.draft)); return draft.source ? { draft } : null;
}
export function spriteCells(draft: SpriteDraft) {
    const { source, columns, rows } = draft;
    if (!source) return [];
    return Array.from({ length: columns * rows }, (_, index) => {
        const col = index % columns, row = Math.floor(index / columns), x = Math.floor(col * source.width / columns), y = Math.floor(row * source.height / rows);
        return { x, y, width: Math.floor((col + 1) * source.width / columns) - x, height: Math.floor((row + 1) * source.height / rows) - y };
    });
}
export function spriteSize(draft: SpriteDraft) {
    const cells = spriteCells(draft), e = draft.frameEdges, cw = Math.max(0, ...cells.map(c => c.width - e.left - e.right)), ch = Math.max(0, ...cells.map(c => c.height - e.top - e.bottom));
    return { cellWidth: cw, cellHeight: ch, width: cw * draft.outputColumns - draft.sheetEdges.left - draft.sheetEdges.right,
        height: ch * Math.ceil(cells.length / draft.outputColumns) - draft.sheetEdges.top - draft.sheetEdges.bottom };
}
export function spriteProblem(draft: SpriteDraft, output = false) {
    if (!draft.source) return '请先添加角色序列图。';
    if (!Number.isInteger(draft.columns) || !Number.isInteger(draft.rows) || draft.columns < 1 || draft.rows < 1 || draft.columns * draft.rows > SPRITE_LIMIT || draft.columns > draft.source.width || draft.rows > draft.source.height) return '切分行列不能超过原图尺寸，总帧数最多 256。';
    const cells = spriteCells(draft), e = draft.frameEdges, sizes = cells.map(c => ({ width: c.width - e.left - e.right, height: c.height - e.top - e.bottom }));
    if (sizes.some(c => c.width < 1 || c.height < 1)) return '单帧裁边过多，请至少保留一个像素。';
    if (sizes.reduce((n, c) => n + c.width * c.height, 0) > MAX_PIXELS) return '扩边后的帧总像素超过 1677 万，请减小扩边。';
    if (output) {
        if (draft.layout === 'uniform' && sizes.some(c => c.width !== sizes[0].width || c.height !== sizes[0].height)) return '帧尺寸不一致，请选择「补齐最大格」或调整切分行列。';
        const size = spriteSize(draft);
        const rawWidth = size.cellWidth * draft.outputColumns, rawHeight = size.cellHeight * Math.ceil(cells.length / draft.outputColumns);
        if (size.width < 1 || size.height < 1 || size.width * size.height > MAX_PIXELS || rawWidth * rawHeight > MAX_PIXELS || size.width > 16384 || size.height > 16384) return '拼合图裁边或尺寸超出范围，请减少扩边或调整输出列数。';
    }
    return '';
}
// Copy whole pixel spans, including RGB under transparent alpha; input bytes are never changed.
export function spriteRegion(image: ProcessImage, x: number, y: number, width: number, height: number): ProcessImage {
    if (width < 1 || height < 1 || width * height > MAX_PIXELS) throw new Error('像素区域超出处理尺寸。');
    const data = new Uint8ClampedArray(width * height * 4), start = Math.max(0, x), end = Math.min(image.width, x + width);
    if (end > start) for (let row = Math.max(0, y); row < Math.min(image.height, y + height); row++) {
        data.set(image.data.subarray((row * image.width + start) * 4, (row * image.width + end) * 4), ((row - y) * width + start - x) * 4);
    }
    return { data, width, height };
}
export function spriteFrame(image: ProcessImage, draft: SpriteDraft, index: number) {
    const cell = spriteCells(draft)[index]; if (!cell) throw new Error('帧号无效。');
    const base = spriteRegion(image, cell.x, cell.y, cell.width, cell.height), e = draft.frameEdges;
    const edged = spriteRegion(base, e.left, e.top, base.width - e.left - e.right, base.height - e.top - e.bottom), offset = draft.shifts[index] || { x: 0, y: 0 };
    const frame = offset.x || offset.y ? spriteRegion(edged, -offset.x, -offset.y, edged.width, edged.height) : edged;
    for (const mark of draft.marks) if (mark.frames.includes(index)) {
        for (let y = Math.max(0, mark.y - mark.radius); y <= Math.min(frame.height - 1, mark.y + mark.radius); y++) for (let x = Math.max(0, mark.x - mark.radius); x <= Math.min(frame.width - 1, mark.x + mark.radius); x++) {
            if ((x - mark.x) ** 2 + (y - mark.y) ** 2 <= mark.radius ** 2) frame.data.set(mark.color, (y * frame.width + x) * 4);
        }
    }
    return frame;
}
export function buildSpriteFrames(image: ProcessImage, draft: SpriteDraft) {
    const problem = spriteProblem(draft); if (problem) throw new Error(problem);
    if (image.width !== draft.source!.width || image.height !== draft.source!.height || image.data.length !== image.width * image.height * 4) throw new Error('序列图原图与记录尺寸不符，请重新导入。');
    return spriteCells(draft).map((_, i) => spriteFrame(image, draft, i));
}
export function sampleSpriteColor(frames: ProcessImage[], selected: number[], active: number, x: number, y: number) {
    for (const i of [active, ...selected.filter(i => i !== active)]) {
        const frame = frames[i]; if (!frame || x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
        const at = (y * frame.width + x) * 4; if (frame.data[at + 3]) return Array.from(frame.data.subarray(at, at + 4));
    }
    return null;
}
export async function spriteGroups(frames: ProcessImage[]) {
    const groups = new Map<string, number[]>(), blanks: number[] = [];
    for (const [i, frame] of frames.entries()) {
        if (!frame.data.some((value, n) => n % 4 === 3 && value > 0)) blanks.push(i);
        const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(frame.data)), key = `${frame.width}x${frame.height}:` + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
        const group = groups.get(key); if (group) group.push(i); else groups.set(key, [i]);
    }
    return { blanks, duplicates: [...groups.values()].filter(indices => indices.length > 1) };
}
export function composeSpriteSheet(frames: ProcessImage[], draft: SpriteDraft) {
    const problem = spriteProblem(draft, true); if (problem) throw new Error(problem);
    const size = spriteSize(draft), width = size.cellWidth * draft.outputColumns, height = size.cellHeight * Math.ceil(frames.length / draft.outputColumns);
    if (width * height > MAX_PIXELS) throw new Error('裁边前的拼合图超过 1677 万像素，请调整输出列数。');
    const data = new Uint8ClampedArray(width * height * 4);
    frames.forEach((frame, i) => {
        const x = i % draft.outputColumns * size.cellWidth, y = Math.floor(i / draft.outputColumns) * size.cellHeight;
        for (let row = 0; row < frame.height; row++) data.set(frame.data.subarray(row * frame.width * 4, (row + 1) * frame.width * 4), ((y + row) * width + x) * 4);
    });
    const e = draft.sheetEdges; return spriteRegion({ data, width, height }, e.left, e.top, size.width, size.height);
}
export function spriteThumbnail(image: ProcessImage, side: number) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    return resizeProcessImage(image, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)), false, true);
}
export function spriteGifProblem(draft: SpriteDraft) {
    const selected = spriteIndices(draft.selected, draft.columns * draft.rows), size = spriteSize(draft);
    if (!selected.length) return '请至少勾选一帧再播放或导出 GIF。';
    if (size.cellWidth * draft.scale > 4096 || size.cellHeight * draft.scale > 4096 || size.cellWidth * size.cellHeight * draft.scale ** 2 * selected.length > 48 * 1024 * 1024) return 'GIF 总像素超过处理预算，请减少帧数或倍率。';
    return '';
}
export function spriteGif(frames: ProcessImage[], draft: SpriteDraft) {
    const problem = spriteGifProblem(draft); if (problem) throw new Error(problem);
    const selected = spriteIndices(draft.selected, frames.length), size = spriteSize(draft);
    return encodeGifFrames(selected.map(i => frames[i]), { width: size.cellWidth, height: size.cellHeight, delays: selected.map(() => draft.delay), repeat: draft.loop ? 0 : -1, scale: draft.scale, center: true });
}
