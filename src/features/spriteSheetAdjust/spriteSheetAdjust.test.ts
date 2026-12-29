import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { buildSpriteFrames, composeSpriteSheet, parseSpriteDraft, parseSpriteRecipe, sampleSpriteColor, spriteCells, spriteGifProblem, spriteGroups, spriteIndices, spriteProblem, spriteRegion, spriteSize, spriteThumbnail, type SpriteDraft } from './spriteSheetAdjust';
import { renderSpriteAdjust, type SpriteOutput, type SpritePreview } from './spriteSheetAdjust.worker';
const mocks = vi.hoisted(() => ({ original: vi.fn() }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: mocks.original }));
import { createSpriteRunner } from './spriteSheetAdjustRuntime';

beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) { return createCanvas(width, height); });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
});
afterEach(() => vi.unstubAllGlobals());
const draftOf = (patch: Partial<SpriteDraft> = {}, width = 20, height = 12) => parseSpriteDraft(JSON.stringify({ source: { url: '', assetId: 'sprite-source', name: '角色.png', width, height }, columns: 4, rows: 3, ...patch }));
const pixelsOf = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const fixture = () => {
    const image = pixelsOf(20, 12);
    for (let i = 0; i < 12; i++) { const type = i % 4; if (type === 3) continue; image.data.set([[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 128]][type], ((Math.floor(i / 4) * 4 + type) * 20 + i % 4 * 5 + type) * 4); }
    return image;
};
const at = (image: ReturnType<typeof pixelsOf>, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));
const decoded = async (blob: Blob) => { const image = await loadImage(Buffer.from(await blob.arrayBuffer())), canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data }; };

describe('independent sprite sheet pixel operations', () => {
    it('sanitizes drafts, keeps an intentionally empty selection and rejects transient or incomplete history', () => {
        const draft = draftOf({ selected: [], shifts: { 999: { x: 1, y: 2 } } }); expect(draft.selected).toEqual([]); expect(draft.shifts).toEqual({});
        expect(spriteIndices([2, 1, 2, -1, 12, 1.5], 12)).toEqual([1, 2]); expect(parseSpriteDraft('null').columns).toBe(4); expect(parseSpriteDraft('{').rows).toBe(4);
        expect(parseSpriteDraft(JSON.stringify({ source: { url: 'blob:expired', width: 20, height: 12 }, rows: 64, columns: 64 })).source).toBeUndefined(); expect(parseSpriteDraft('{"rows":64,"columns":64}').rows).toBe(4);
        expect(parseSpriteRecipe({ draft: {} })).toBeNull(); expect(parseSpriteRecipe({ draft })).toEqual({ draft });
    });
    it('covers every pixel of a nondivisible sheet exactly once and recombines in row order', () => {
        const image = pixelsOf(10, 7); for (let i = 0; i < 70; i++) image.data.set([i, 100, 200, 255], i * 4);
        const draft = draftOf({ columns: 3, rows: 2, outputColumns: 3 }, 10, 7), cells = spriteCells(draft), frames = buildSpriteFrames(image, draft);
        expect(cells.map(c => c.width)).toEqual([3, 3, 4, 3, 3, 4]); expect(cells.map(c => c.height)).toEqual([3, 3, 3, 4, 4, 4]); expect(frames.reduce((n, f) => n + f.width * f.height, 0)).toBe(70);
        expect(at(frames[5], 3, 3)).toEqual([69, 100, 200, 255]); expect(spriteProblem({ ...draft, layout: 'uniform' }, true)).toContain('不一致');
        const atlas = composeSpriteSheet(frames, draft); expect([atlas.width, atlas.height]).toEqual([12, 8]); expect(at(atlas, 11, 7)).toEqual([69, 100, 200, 255]); expect(at(atlas, 3, 0)).toEqual([0, 0, 0, 0]);
    });
    it('clips shifts without wrapping, keeps source bytes intact and restores pixels by resetting offsets', () => {
        const image = fixture(), before = new Uint8ClampedArray(image.data), draft = draftOf({ shifts: { 0: { x: -1, y: 0 }, 1: { x: 1, y: -1 } } });
        const moved = buildSpriteFrames(image, draft); expect(moved[0].data.every(n => n === 0)).toBe(true); expect(at(moved[1], 2, 0)).toEqual([0, 255, 0, 255]); expect(image.data).toEqual(before);
        expect(at(buildSpriteFrames(image, { ...draft, shifts: {} })[0], 0, 0)).toEqual([255, 0, 0, 255]);
    });
    it('expands each frame before shifting and crops the final sheet separately', () => {
        const image = fixture(), draft = draftOf({ frameEdges: { left: -1, top: -1, right: 0, bottom: 0 }, shifts: { 0: { x: -1, y: -1 } }, sheetEdges: { left: 2, top: 2, right: 2, bottom: 2 } });
        const frames = buildSpriteFrames(image, draft); expect([frames[0].width, frames[0].height]).toEqual([6, 5]); expect(at(frames[0], 0, 0)).toEqual([255, 0, 0, 255]);
        const atlas = composeSpriteSheet(frames, draft); expect([atlas.width, atlas.height]).toEqual([20, 11]); expect(spriteSize(draft)).toMatchObject({ width: 20, height: 11 });
        expect(() => spriteRegion(image, 0, 0, 5000, 5000)).toThrow('尺寸'); expect(spriteProblem(draftOf({ frameEdges: { left: 5, top: 0, right: 0, bottom: 0 } }))).toContain('裁边');
        expect(spriteProblem(draftOf({ columns: 21 }), true)).toContain('行列'); expect(spriteProblem(draftOf({ sheetEdges: { left: 21, top: 0, right: 0, bottom: 0 } }), true)).toContain('范围');
    });
    it('samples current real pixels then selected fallback and applies a circular fixed point only to its recorded frames', () => {
        const image = fixture(), draft = draftOf(), frames = buildSpriteFrames(image, draft);
        expect(sampleSpriteColor(frames, [0, 1], 3, 0, 0)).toEqual([255, 0, 0, 255]); expect(sampleSpriteColor(frames, [3], 3, 0, 0)).toBeNull(); expect(sampleSpriteColor(frames, [2], 0, 999, 0)).toBeNull();
        const marked = buildSpriteFrames(image, { ...draft, marks: [{ x: 2, y: 1, radius: 1, color: [120, 90, 30, 128], frames: [0, 2] }] });
        expect(at(marked[0], 2, 1)).toEqual([120, 90, 30, 128]); expect(at(marked[0], 1, 1)).toEqual([120, 90, 30, 128]); expect(at(marked[0], 1, 0)).toEqual([0, 0, 0, 0]); expect(marked[1].data).toEqual(frames[1].data); expect(marked[3].data).toEqual(frames[3].data);
        expect(at(frames[0], 2, 1)).toEqual([0, 0, 0, 0]);
    });
    it('detects truly identical frames and blanks and includes dimensions in duplicate identity', async () => {
        const frames = buildSpriteFrames(fixture(), draftOf()), stats = await spriteGroups(frames);
        expect(stats.blanks).toEqual([3, 7, 11]); expect(stats.duplicates).toEqual([[0, 4, 8], [1, 5, 9], [2, 6, 10], [3, 7, 11]]);
        expect((await spriteGroups([pixelsOf(1, 4), pixelsOf(2, 2)])).duplicates).toEqual([]);
    });
    it('caps thumbnails without enlarging pixels and bounds expansion and GIF allocations before processing', () => {
        const large = pixelsOf(800, 400); expect(spriteThumbnail(large, 128)).toMatchObject({ width: 128, height: 64 }); expect(spriteThumbnail(pixelsOf(5, 4), 128)).toMatchObject({ width: 5, height: 4 });
        expect(spriteProblem(draftOf({ frameEdges: { left: -1024, top: -1024, right: -1024, bottom: -1024 } }))).toContain('总像素');
        expect(spriteGifProblem(draftOf({ selected: [] }))).toContain('勾选'); expect(spriteGifProblem(draftOf({ columns: 1, rows: 1, scale: 8 }, 4096, 4096))).toContain('预算');
    });
    it('round-trips source identity and edits through closed Canvas history, persistence planning and SQL payloads', () => {
        const draft = draftOf({ selected: [0, 2], shifts: { 2: { x: 1, y: -1 } }, marks: [{ x: 1, y: 2, radius: 0, color: [255, 255, 255, 255], frames: [0, 2] }] });
        const item: HistoryItem = { id: 'sprite-atlas', type: 'image', status: 'completed', url: '', _assetId: 'atlas-original', modelName: '本地', time: '', studioTool: 'sprite-sheet-adjust', spriteSheetAdjust: { draft } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'atlas-original', payload: { studioTool: 'sprite-sheet-adjust', spriteSheetAdjust: JSON.parse(JSON.stringify({ draft })) } }); expect(parseSpriteRecipe(cold.spriteSheetAdjust)).toEqual({ draft });
        expect(planHistoryPersistence([item], [{ ...item, spriteSheetAdjust: { draft: { ...draft, delay: 200 } } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_sprite_sheet_adjust_v1')).toBe(true);
    });
});

describe('production Worker PNG, previews and animated GIF', () => {
    it('renders lossless PNG and selected GIF, retains alpha, excludes preview guides and emits only bounded thumbnails', async () => {
        const image = fixture(), source = await encodeDualAlphaPng(image.data, image.width, image.height), draft = draftOf({ selected: [0, 1, 2], delay: 70, scale: 2 });
        const preview = await renderSpriteAdjust({ draft, source, mode: 'preview' }) as SpritePreview; expect(preview.frames).toHaveLength(12); expect(preview.blanks).toEqual([3, 7, 11]);
        const output = await renderSpriteAdjust({ draft, source, mode: 'gif' }) as SpriteOutput, atlas = await decoded(output.blob); expect([atlas.width, atlas.height]).toEqual([20, 12]); expect(at(atlas, 12, 2)).toEqual([0, 0, 255, 128]); expect(at(atlas, 15, 0)).toEqual([0, 0, 0, 0]);
        const detail = await renderSpriteAdjust({ draft, source, mode: 'detail', index: 1 }) as { blob: Blob }; expect(await decoded(detail.blob)).toMatchObject({ width: 5, height: 4 });
        expect(await renderSpriteAdjust({ draft, source, mode: 'sample', index: 3, point: { x: 0, y: 0 } })).toEqual({ color: [255, 0, 0, 255] });
        const restored = await renderSpriteAdjust({ draft: parseSpriteDraft(JSON.stringify(draft)), source, mode: 'save' }) as SpriteOutput; expect(new Uint8Array(await restored.blob.arrayBuffer())).toEqual(new Uint8Array(await output.blob.arrayBuffer()));
        if (process.env.SPRITE_ADJUST_EVIDENCE_DIR) { const folder = process.env.SPRITE_ADJUST_EVIDENCE_DIR; await mkdir(folder, { recursive: true }); for (const [name, blob] of Object.entries({ 'source.png': source, 'atlas.png': output.blob, 'atlas-thumb.png': output.thumbnail, 'animation.gif': output.gif! })) await writeFile(join(folder, name), new Uint8Array(await blob.arrayBuffer())); await writeFile(join(folder, 'recipe.json'), JSON.stringify(draft, null, 2)); }
    });
    it('exports an edited recipe reproducibly with full frames retained independently of the animation selection', async () => {
        const image = fixture(), source = await encodeDualAlphaPng(image.data, image.width, image.height), draft = draftOf({ selected: [0, 2], outputColumns: 6, shifts: { 0: { x: 1, y: 0 }, 1: { x: -1, y: 1 } },
            frameEdges: { left: -1, top: 0, right: 0, bottom: -1 }, sheetEdges: { left: 1, top: -1, right: -1, bottom: 1 }, marks: [{ x: 3, y: 2, radius: 1, color: [255, 255, 0, 255], frames: [0, 2] }] });
        const output = await renderSpriteAdjust({ draft, source, mode: 'save' }) as SpriteOutput, actual = await decoded(output.blob), expected = composeSpriteSheet(buildSpriteFrames(image, draft), draft);
        expect(actual.width).toBe(36); expect(actual.height).toBe(10); expect(actual.data).toEqual(expected.data);
        const again = await renderSpriteAdjust({ draft: parseSpriteDraft(JSON.stringify(draft)), source, mode: 'save' }) as SpriteOutput; expect(new Uint8Array(await again.blob.arrayBuffer())).toEqual(new Uint8Array(await output.blob.arrayBuffer()));
        if (process.env.SPRITE_ADJUST_EVIDENCE_DIR) { const folder = process.env.SPRITE_ADJUST_EVIDENCE_DIR; await mkdir(folder, { recursive: true }); await writeFile(join(folder, 'edited-atlas.png'), new Uint8Array(await output.blob.arrayBuffer())); await writeFile(join(folder, 'edited-recipe.json'), JSON.stringify(draft, null, 2)); }
    });
    it('keeps normal frame previews small and reads the full frame only for the explicit detail request', async () => {
        const image = pixelsOf(1200, 400); image.data.set([0, 255, 0, 255], (300 * 1200 + 500) * 4); const source = await encodeDualAlphaPng(image.data, image.width, image.height), draft = draftOf({ columns: 2, rows: 1 }, 1200, 400);
        const preview = await renderSpriteAdjust({ draft, source, mode: 'preview' }) as SpritePreview; expect(preview.frames[0]).toMatchObject({ width: 600, height: 400 }); expect(await decoded(preview.frames[0].thumbnail)).toMatchObject({ width: 128, height: 85 });
        const detail = await renderSpriteAdjust({ draft, source, mode: 'detail', index: 0 }) as { blob: Blob }; const full = await decoded(detail.blob); expect(full).toMatchObject({ width: 600, height: 400 }); expect(at(full, 500, 300)).toEqual([0, 255, 0, 255]);
    });
    it('rejects missing originals, excessive GIFs and invalid uniform layouts without producing a partial export', async () => {
        const image = fixture(), source = await encodeDualAlphaPng(image.data, image.width, image.height);
        await expect(renderSpriteAdjust({ draft: draftOf({}, 21, 12), source, mode: 'save' })).rejects.toThrow('尺寸');
        await expect(renderSpriteAdjust({ draft: draftOf({ selected: [] }), source, mode: 'gif' })).rejects.toThrow('勾选');
        const raw = pixelsOf(10, 7), uneven = await encodeDualAlphaPng(raw.data, raw.width, raw.height); await expect(renderSpriteAdjust({ draft: draftOf({ columns: 3, rows: 2, layout: 'uniform' }, 10, 7), source: uneven, mode: 'save' })).rejects.toThrow('不一致');
    });
});

describe('Worker ownership and original caching', () => {
    const workers: FakeWorker[] = [];
    class FakeWorker { onmessage: ((event: { data: unknown }) => void) | null = null; onerror: (() => void) | null = null; terminate = vi.fn(); postMessage = vi.fn(); constructor() { workers.push(this); } }
    beforeEach(() => { workers.length = 0; vi.stubGlobal('Worker', FakeWorker); mocks.original.mockResolvedValue(new Blob(['original'])); });
    it('terminates promptly on stop, never starts a Worker for an already cancelled request and reuses original bytes on later edits', async () => {
        const run = createSpriteRunner(), draft = draftOf(), first = new AbortController(), task = run(draft, 'preview', first.signal); await vi.waitFor(() => expect(workers).toHaveLength(1)); first.abort(); await expect(task).rejects.toMatchObject({ name: 'AbortError' }); expect(workers[0].terminate).toHaveBeenCalledOnce();
        await expect(run(draft, 'preview', first.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(workers).toHaveLength(1);
        const second = run(draft, 'preview', new AbortController().signal); await vi.waitFor(() => expect(workers).toHaveLength(2)); workers[1].onmessage?.({ data: { frames: [] } }); expect(await second).toEqual({ frames: [] }); expect(mocks.original).toHaveBeenCalledOnce(); expect(workers[1].terminate).toHaveBeenCalledOnce();
    });
    it('does not cache a failed source read and terminates on Worker failure', async () => {
        const run = createSpriteRunner(), draft = draftOf(); mocks.original.mockRejectedValueOnce(new Error('source unavailable')); await expect(run(draft, 'preview', new AbortController().signal)).rejects.toThrow('source unavailable');
        const task = run(draft, 'preview', new AbortController().signal); await vi.waitFor(() => expect(workers).toHaveLength(1)); workers[0].onerror?.(); await expect(task).rejects.toThrow('处理失败'); expect(workers[0].terminate).toHaveBeenCalledOnce(); expect(mocks.original).toHaveBeenCalledTimes(2);
    });
});
