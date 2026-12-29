import { parseProcessDraft } from '../gameImageProcess/gameImageProcess';
import type { MatteMedia } from '../imageMatte/imageMatte';

export const COMPOSER_SLOTS = ['character', 'weapon', 'effect'] as const;
export const COMPOSER_LAYERS = ['character', 'weapon', 'effect', 'occlusion', 'composite'] as const;
export type ComposerSlot = typeof COMPOSER_SLOTS[number];
export type ComposerLayer = typeof COMPOSER_LAYERS[number];
export const COMPOSER_LABELS = { character: '角色', weapon: '武器', effect: '特效', occlusion: '角色遮挡', composite: '合成结果' };
export const MAX_COMPOSER_PIXELS = 4096 * 4096;
export type ComposerInput = { media?: MatteMedia; columns: number; rows: number; count: number; match: 'loop' | 'hold' };
export type ComposerTransform = { x: number; y: number; scale: number; rotation: number; pivotX: number | null; pivotY: number | null; opacity: number; visible: boolean };
export type ComposerPoint = { x: number; y: number };
export type ComposerMark = { kind: 'rect'; x: number; y: number; width: number; height: number } | { kind: 'brush'; size: number; points: ComposerPoint[] };
export type ComposerFrame = { weapon: ComposerTransform; effect: ComposerTransform; marks: ComposerMark[] };
export type ComposerDraft = { inputs: Record<ComposerSlot, ComposerInput>; base: ComposerFrame; edits: Record<string, ComposerFrame>; outputColumns: number; fps: number };
export type ComposerBox = { x: number; y: number; width: number; height: number; padding: number };
export type ComposerRecipe = { draft: ComposerDraft; box: ComposerBox; columns: number; count: number; layers: Record<ComposerLayer, MatteMedia> };
const number = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const integer = (value: unknown, fallback: number, min: number, max: number) => Math.round(number(value, fallback, min, max));
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
export function composerTransform(value: unknown, opacity = 1): ComposerTransform {
    const v = object(value);
    return { x: number(v.x, 0, -8192, 8192), y: number(v.y, 0, -8192, 8192), scale: number(v.scale, 1, .05, 8), rotation: number(v.rotation, 0, -360, 360),
        pivotX: typeof v.pivotX === 'number' ? number(v.pivotX, 0, -8192, 8192) : null, pivotY: typeof v.pivotY === 'number' ? number(v.pivotY, 0, -8192, 8192) : null,
        opacity: number(v.opacity, opacity, 0, 1), visible: v.visible !== false };
}
function frame(value: unknown): ComposerFrame {
    const v = object(value), marks: ComposerMark[] = [];
    for (const raw of (Array.isArray(v.marks) ? v.marks : []).slice(0, 64)) {
        const m = object(raw);
        if (m.kind === 'rect') marks.push({ kind: 'rect', x: number(m.x, 0, -8192, 8192), y: number(m.y, 0, -8192, 8192), width: number(m.width, 1, 1, 8192), height: number(m.height, 1, 1, 8192) });
        if (m.kind === 'brush' && Array.isArray(m.points) && m.points.length) marks.push({ kind: 'brush', size: number(m.size, 6, 1, 256), points: m.points.slice(0, 512).map((p: unknown) => ({ x: number(object(p).x, 0, -8192, 8192), y: number(object(p).y, 0, -8192, 8192) })) });
    }
    return { weapon: composerTransform(v.weapon), effect: composerTransform(v.effect, .8), marks };
}
export function parseComposerDraft(raw: string | null): ComposerDraft {
    let value: Record<string, any> = {}; try { value = object(JSON.parse(raw || '{}')); } catch { /* Empty draft. */ }
    const inputs = {} as ComposerDraft['inputs'];
    for (const slot of COMPOSER_SLOTS) {
        const v = object(value.inputs?.[slot]), columns = integer(v.columns, slot === 'character' ? 3 : 1, 1, 32), rows = integer(v.rows, slot === 'character' ? 3 : 1, 1, 32);
        inputs[slot] = { media: parseProcessDraft(JSON.stringify({ source: v.media })).source, columns, rows, count: integer(v.count, Math.min(256, columns * rows), 1, Math.min(256, columns * rows)), match: v.match === 'hold' ? 'hold' : 'loop' };
    }
    const edits: ComposerDraft['edits'] = {};
    for (const [key, edit] of Object.entries(object(value.edits))) if (/^(0|[1-9]\d*)$/.test(key) && Number(key) < 256) edits[key] = frame(edit);
    return { inputs, base: frame(value.base), edits, outputColumns: integer(value.outputColumns, 3, 1, 32), fps: integer(value.fps, 10, 1, 30) };
}
export function composerGrid(input: ComposerInput) {
    return { width: Math.floor((input.media?.width || 0) / input.columns), height: Math.floor((input.media?.height || 0) / input.rows), count: input.count };
}
export const composerFrame = (draft: ComposerDraft, index: number) => draft.edits[index] || draft.base;
export const composerMatch = (index: number, input: ComposerInput) => input.match === 'hold' ? Math.min(index, input.count - 1) : index % input.count;
export function applyComposerFrame(draft: ComposerDraft, index: number, value: ComposerFrame, scope: 'current' | 'rest' | 'all', tracks: (keyof ComposerFrame)[] = ['weapon', 'effect', 'marks']): ComposerDraft {
    const patch = Object.fromEntries(tracks.map(key => [key, value[key]]));
    if (scope === 'all') return { ...draft, base: { ...draft.base, ...patch }, edits: Object.fromEntries(Object.entries(draft.edits).map(([key, edit]) => [key, { ...edit, ...patch }])) };
    const edits = { ...draft.edits }, end = scope === 'rest' ? draft.inputs.character.count : index + 1;
    for (let i = index; i < end; i++) edits[i] = { ...composerFrame(draft, i), ...patch };
    return { ...draft, edits };
}
/** Affine matrix keeps the user's exact pivot, including an explicit (0, 0). X/Y are translation offsets. */
export function composerMatrix(t: ComposerTransform, width: number, height: number) {
    const angle = t.rotation * Math.PI / 180, a = Math.cos(angle) * t.scale, b = Math.sin(angle) * t.scale, c = -b, d = a;
    const px = t.pivotX ?? width / 2, py = t.pivotY ?? height / 2;
    return [a, b, c, d, t.x + px - a * px - c * py, t.y + py - b * px - d * py] as const;
}
export function composerBounds(t: ComposerTransform, width: number, height: number) {
    const [a, b, c, d, e, f] = composerMatrix(t, width, height), cx = a * width / 2 + c * height / 2 + e, cy = b * width / 2 + d * height / 2 + f;
    const rx = (Math.abs(a) * width + Math.abs(c) * height) / 2, ry = (Math.abs(b) * width + Math.abs(d) * height) / 2;
    return { x: cx - rx, y: cy - ry, right: cx + rx, bottom: cy + ry };
}
export function composerLayout(draft: ComposerDraft) {
    const character = composerGrid(draft.inputs.character), count = character.count;
    let x = 0, y = 0, right = character.width, bottom = character.height;
    let side = Math.max(character.width, character.height);
    for (const slot of ['weapon', 'effect'] as const) {
        if (!draft.inputs[slot].media) continue;
        const size = composerGrid(draft.inputs[slot]); side = Math.max(side, size.width, size.height);
        for (let i = 0; i < count; i++) {
            const t = composerFrame(draft, i)[slot]; if (!t.visible || !t.opacity) continue;
            const b = composerBounds(t, size.width, size.height); x = Math.min(x, b.x); y = Math.min(y, b.y); right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
        }
    }
    const padding = Math.max(12, Math.ceil(side / 4)), originX = Math.floor(x - padding), originY = Math.floor(y - padding);
    const box = { x: originX, y: originY, width: Math.ceil(right + padding) - originX, height: Math.ceil(bottom + padding) - originY, padding };
    const columns = Math.min(count, draft.outputColumns), rows = Math.ceil(count / columns);
    return { box, count, columns, rows, width: columns * box.width, height: rows * box.height };
}
export function composerProblem(draft: ComposerDraft) {
    if (!draft.inputs.character.media) return '请先添加角色序列图。';
    for (const slot of COMPOSER_SLOTS) {
        const input = draft.inputs[slot], size = composerGrid(input);
        if (input.media && (size.width < 1 || size.height < 1)) return `${COMPOSER_LABELS[slot]}行列数超过图片像素，请减小行列数。`;
    }
    const out = composerLayout(draft);
    return out.width * out.height > MAX_COMPOSER_PIXELS || out.width > 16384 || out.height > 16384 ? '合成序列图过大，请减小素材、缩放或帧数，并调整输出列数。' : '';
}
