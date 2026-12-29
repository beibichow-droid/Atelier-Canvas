import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { cleanSequenceEdge, packSequencePixels, parseSequenceDraft, parseSequenceRecipe, processSequenceFrame, quantizeSequence, sequenceLayout, sequencePlan, sequenceProblem, sequencePrompt, sequenceSize, type SequenceRecipe } from './freeSequence';

const reference = { url: '', assetId: 'identity-original', width: 128, height: 128 };
const makeDraft = (patch = {}) => parseSequenceDraft(JSON.stringify({ reference, description: '蓄力、向前挥剑、收剑站稳', ...patch }));
const image = (size = 9) => { const data = new Uint8ClampedArray(size * size * 4); for (let p = 0; p < data.length; p += 4) data.set([0, 255, 0, 255], p); for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) data.set([180, 25, 40, 255], (y * size + x) * 4); data.set([0, 255, 0, 255], (Math.floor(size / 2) * size + Math.floor(size / 2)) * 4); return { data, width: size, height: size }; };
const recipe = (): SequenceRecipe => {
    const draft = makeDraft({ resultId: 'sequence-task', post: { every: 5, scale: 50, columns: 2 } }), size = sequenceSize(draft);
    return { draft, raw: { url: '', assetId: 'raw-atlas', width: 768, height: 256 }, original: { url: '', assetId: 'model-original', width: 2048, height: 2048 }, digest: 'a'.repeat(64), prompt: sequencePrompt(draft),
        cells: sequencePlan(draft.duration, draft.post).map((cell, i) => ({ ...cell, x: i % size.columns * size.cell, y: Math.floor(i / size.columns) * size.cell, width: size.cell, height: size.cell, preview: '', previewAssetId: `frame-${i}` })) };
};
describe('free sequence settings and delivery', () => {
    it('normalizes drafts without retaining credentials or expired blob references', () => {
        const draft = makeDraft({ secret: 'do-not-store', apiKey: 'private-key', duration: 9, cellSize: 500, color: 'red', sourceScale: 500, group: 'auto', description: '字'.repeat(2400), post: { every: 0, scale: -1, radius: 99, colors: 17 } });
        expect(draft).toMatchObject({ duration: 2, cellSize: 128, color: '#00ff00', sourceScale: 100, group: '', post: { every: 1, scale: 1, radius: 6, colors: 64 } });
        expect(draft.description).toHaveLength(2000); expect(JSON.stringify(draft)).not.toContain('private-key'); expect(JSON.stringify(draft)).not.toContain('do-not-store');
        expect(parseSequenceDraft('{')).toEqual(parseSequenceDraft(null)); expect(makeDraft({ reference: { ...reference, url: 'blob:expired', assetId: undefined } }).reference).toBeUndefined();
        expect(sequenceProblem(makeDraft())).toBe(''); expect(sequenceProblem(makeDraft({ reference: undefined }))).toContain('参考图'); expect(sequenceProblem(makeDraft({ description: ' ' }))).toContain('描述');
    });
    it.each([2, 3, 4])('preserves exactly %i seconds for every sampling step, including the final short hold', duration => {
        for (let every = 1; every <= 6; every++) { const plan = sequencePlan(duration, { ...makeDraft().post, every });
            expect(plan.map(cell => cell.sourceIndex)).toEqual(Array.from({ length: Math.ceil(duration * 6 / every) }, (_, i) => i * every));
            expect(plan.every(cell => cell.delayMs > 0 && cell.delayMs % 10 === 0)).toBe(true); expect(plan.reduce((sum, cell) => sum + cell.delayMs, 0)).toBe(duration * 1000);
        }
    });
    it('requests one complete square atlas with independently authored identity, motion and layout constraints', () => {
        expect(sequenceLayout(2)).toEqual({ count: 12, grid: 4 }); expect(sequenceLayout(3)).toEqual({ count: 18, grid: 5 }); expect(sequenceLayout(4)).toEqual({ count: 24, grid: 5 });
        const prompt = sequencePrompt(makeDraft({ duration: 4, loop: false, style: 'reference' }));
        for (const text of ['24 帧', '5 × 5', '蓄力、向前挥剑', '第一张输入图', '第二张图', '不把参考图简单旋转', '锁定相机', '单向完成', '保持参考图']) expect(prompt).toContain(text);
        expect(prompt).not.toMatch(/frameronin|Astra|Optus|冷却/);
    });
    it('cuts the connected background before contour cleanup and preserves enclosed key colours and input pixels', () => {
        const raw = image(), before = new Uint8ClampedArray(raw.data), draft = makeDraft({ post: { radius: 1, strength: 100 } }), output = processSequenceFrame(raw, draft);
        expect(output.data[3]).toBe(0); const center = (64 * 128 + 64) * 4; expect(Array.from(output.data.slice(center, center + 4))).toEqual([0, 255, 0, 255]); expect(raw.data).toEqual(before);
        const kept = processSequenceFrame(raw, { ...draft, post: { ...draft.post, skipCutout: true } }); expect(kept.data[3]).toBe(255);
        const edge = { data: new Uint8ClampedArray(5 * 5 * 4), width: 5, height: 5 }; edge.data.set([10, 180, 30, 255], (2 * 5 + 2) * 4);
        expect(cleanSequenceEdge(edge, draft.post, [0, 255, 0]).data[(2 * 5 + 2) * 4 + 1]).toBe(30);
    });
    it('cleans only tiny connected specks when enabled and retains larger thin components', () => {
        const raw = { data: new Uint8ClampedArray(10 * 6 * 4), width: 10, height: 6 }; for (const [x, y] of [[1, 1], [5, 2], [6, 2], [7, 2]]) raw.data.set([200, 20, 40, 255], (y * 10 + x) * 4);
        const draft = makeDraft({ post: { clean: true, radius: 1, strength: 100 } }), output = cleanSequenceEdge(raw, draft.post, [0, 255, 0]);
        expect(output.data[(1 * 10 + 1) * 4 + 3]).toBe(0); expect(output.data[(2 * 10 + 6) * 4 + 3]).toBe(255); expect(cleanSequenceEdge(raw, { ...draft.post, clean: false }, [0, 255, 0]).data[(1 * 10 + 1) * 4 + 3]).toBe(255);
    });
    it('floors nearest-neighbour output dimensions and packs incomplete rows without filling unused cells', () => {
        const draft = makeDraft({ post: { every: 5, scale: 33, columns: 2 } }); expect(sequenceSize(draft)).toEqual({ count: 3, cell: 42, columns: 2, rows: 2, width: 84, height: 84 });
        expect(sequenceSize(makeDraft({ post: { scale: 1 } })).cell).toBe(1);
        const packed = packSequencePixels([image(), image(), image()], 2); expect(packed).toMatchObject({ width: 18, height: 18 }); expect(packed.data[(12 * 18 + 12) * 4 + 3]).toBe(0);
        expect(() => packSequencePixels([], 1)).toThrow(); expect(() => packSequencePixels([{ data: new Uint8ClampedArray(), width: 0, height: 0 }], 1)).toThrow();
    });
    it('quantizes the entire atlas together without altering alpha', () => {
        const raw = image(8); for (let p = 0; p < raw.data.length; p += 4) { raw.data[p] = p % 256; raw.data[p + 3] = p % 200; }
        const output = quantizeSequence(raw, 16), colors = new Set<string>(); for (let p = 0; p < output.data.length; p += 4) { expect(output.data[p + 3]).toBe(raw.data[p + 3]); if (output.data[p + 3]) colors.add(Array.from(output.data.slice(p, p + 3)).join()); }
        expect(colors.size).toBeLessThanOrEqual(16); expect(quantizeSequence(raw, 0)).toBe(raw);
    });
    it('rejects malformed restored frame rectangles, timing and raw dimensions', () => {
        const r = recipe(); expect(parseSequenceRecipe(r)).toEqual(r);
        expect(parseSequenceRecipe({ ...r, cells: [null] })).toBeNull(); expect(parseSequenceRecipe({ ...r, raw: { ...r.raw, width: 512 } })).toBeNull();
        expect(parseSequenceRecipe({ ...r, cells: r.cells.map((cell, i) => i ? cell : { ...cell, delayMs: 5 }) })).toBeNull();
        expect(parseSequenceRecipe({ ...r, cells: r.cells.map((cell, i) => i ? cell : { ...cell, x: 5000 }) })).toBeNull();
    });
    it('keeps raw/model originals, individual thumbnail ids and playback timing through Canvas SQL serialization', () => {
        const r = recipe(), item: HistoryItem = { id: 'sequence-task', type: 'image', status: 'completed', url: '', _assetId: 'processed-atlas', modelName: 'model-wire-id', time: '', studioTool: 'free-sequence', freeSequence: r };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'processed-atlas', payload: { studioTool: 'free-sequence', freeSequence: JSON.parse(JSON.stringify(r)) } });
        expect(parseSequenceRecipe(cold.freeSequence)).toEqual(r); expect(planHistoryPersistence([item], [{ ...item, freeSequence: { ...r, digest: 'b'.repeat(64) } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_free_sequence_v1')).toBe(true);
    });
});
