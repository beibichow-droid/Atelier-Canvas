import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import Zip from 'jszip';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { gifMergeDelays, gifMergeManifest, gifMergeProblem, gifMergeSize, mergeGifPixels, moveGifMergeFrame, parseGifMergeDraft, parseGifMergeRecipe, removeGifMergeRow, type GifMergeDraft } from './gifMerge';
import { decodeGifFrames, inspectGif } from './decodeGif';
import { renderGifMerge, type GifImportOutput, type GifMergeOutput } from './gifMerge.worker';
const mocks = vi.hoisted(() => ({ original: vi.fn(), thumbnail: vi.fn() }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: mocks.original }));
vi.mock('../../utils/historyLocalAssetResolve', () => ({ readLocalPreviewThumbnailAsUrl: mocks.thumbnail }));
import { readGifMergeSources, restoreGifMergePreviews, runGifMerge } from './gifMergeRuntime';

beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) { return createCanvas(width, height); });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    vi.stubGlobal('FileReader', class { result: ArrayBuffer | null = null; onload: ((event: { target: unknown }) => void) | null = null; onerror: ((event: { target: unknown }) => void) | null = null; readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.({ target: this }); }, () => this.onerror?.({ target: this })); } });
});
afterEach(() => vi.unstubAllGlobals());
const fixtures = JSON.parse(readFileSync(new URL('./__fixtures__/expected.json', import.meta.url), 'utf8')) as Record<string, { width: number; height: number; repeat: number; frames: { rgba: string; duration: number; disposal: number }[] }>;
const fixtureBlob = (name = 'disposal') => new Blob([new Uint8Array(readFileSync(new URL(`./__fixtures__/${name}.gif`, import.meta.url)))], { type: 'image/gif' });
const normalize = (data: Uint8ClampedArray) => { const copy = new Uint8ClampedArray(data); for (let p = 0; p < copy.length; p += 4) if (!copy[p + 3]) copy.fill(0, p, p + 3); return copy; };
const draftOf = (patch: Partial<GifMergeDraft> = {}) => parseGifMergeDraft(JSON.stringify({ sources: [{ id: 'source', kind: 'gif', count: 6, media: { url: '', assetId: 'original-gif', width: 12, height: 8 } }],
    frames: fixtures.disposal.frames.map((frame, index) => ({ id: `f${index}`, sourceId: 'source', index, width: 12, height: 8, delay: frame.duration, preview: '', previewAssetId: `preview-${index}` })), columns: 3, repeat: 2, ...patch }));
const decodePng = async (blob: Blob) => { const bitmap = await loadImage(Buffer.from(await blob.arrayBuffer())), canvas = createCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0); return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data }; };

describe('GIF display-frame decoding against independent Pillow fixtures', () => {
    it.each(['disposal', 'opaque', 'interlaced'])('reconstructs %s frames, timing and loop metadata without trails or palette mistakes', async name => {
        const info = inspectGif(await fixtureBlob(name).arrayBuffer()), expected = fixtures[name], frames = [...decodeGifFrames(info)];
        expect([info.width, info.height, info.repeat]).toEqual([expected.width, expected.height, expected.repeat]); expect(frames).toHaveLength(expected.frames.length);
        frames.forEach((frame, i) => { expect(Buffer.from(normalize(frame.data))).toEqual(Buffer.from(expected.frames[i].rgba, 'base64')); expect(frame.delay).toBe(expected.frames[i].duration); });
        if (name === 'disposal') { expect(info.frames.some(frame => frame.gce.extras.disposal === 2)).toBe(true); expect(info.frames.some(frame => frame.gce.extras.disposal === 3)).toBe(true); expect(info.frames.some(frame => frame.image.descriptor.left > 0 || frame.image.descriptor.width < info.width)).toBe(true); }
        if (name === 'interlaced') expect(info.frames[0].image.descriptor.lct.interlaced).toBe(true);
    });
    it('rejects invalid headers and oversized display canvases before decoding pixel patches', async () => {
        expect(() => inspectGif(new Uint8Array([1, 2, 3]).buffer)).toThrow('无效'); const bytes = new Uint8Array(await fixtureBlob().arrayBuffer()); bytes[6] = 255; bytes[7] = 255; bytes[8] = 255; bytes[9] = 255;
        expect(() => inspectGif(bytes.buffer)).toThrow('预算'); await expect(renderGifMerge({ mode: 'import', source: new Blob(['not gif'], { type: 'image/gif' }) })).rejects.toThrow('文件头');
    });
    it('rejects truncated blocks and unknown extensions instead of hanging the permissive GIF parser', async () => {
        const bytes = new Uint8Array(await fixtureBlob().arrayBuffer()); expect(() => inspectGif(bytes.slice(0, -1).buffer)).toThrow('结束');
        const invalid = new Uint8Array(bytes.length + 3); invalid.set(bytes.slice(0, -1)); invalid.set([0x21, 0xce, 0, 0x3b], bytes.length - 1); expect(() => inspectGif(invalid.buffer)).toThrow('扩展');
    });
});

describe('frame order, timing and Canvas persistence', () => {
    it('moves stable frame records together with their delays and previews, removes partial rows and supports inverse operations', () => {
        const draft = draftOf(), moved = moveGifMergeFrame(draft.frames, 0, 4); expect(moved.map(frame => frame.index)).toEqual([1, 2, 3, 4, 0, 5]); expect(moved[4]).toBe(draft.frames[0]); expect(moved[4].delay).toBe(70); expect(moved[4].previewAssetId).toBe('preview-0');
        expect(moveGifMergeFrame(moved, 4, 0)).toEqual(draft.frames); expect(moveGifMergeFrame(draft.frames, -1, 2)).toBe(draft.frames);
        expect(removeGifMergeRow({ ...draft, frames: draft.frames.slice(0, 5) }, 1).map(frame => frame.index)).toEqual([0, 1, 2]); expect(draft.frames).toHaveLength(6);
    });
    it('keeps per-frame delays, applies a uniform duration only at output and validates format-specific budgets', () => {
        const draft = draftOf(); expect(gifMergeDelays(draft)).toEqual([70, 110, 170, 230, 90, 130]); expect(gifMergeDelays({ ...draft, timing: 'uniform', delay: 80 })).toEqual(Array(6).fill(80));
        expect(gifMergeProblem({ ...draft, scale: 8 }, 'gif')).toBe(''); expect(gifMergeProblem({ ...draft, frames: [] })).toContain('导入'); expect(gifMergeProblem({ ...draft, frames: Array(301).fill(draft.frames[0]) })).toContain('300');
        const huge = { ...draft, frames: draft.frames.map(frame => ({ ...frame, width: 2048, height: 2048 })) }; expect(gifMergeProblem(huge, 'input')).toBe(''); expect(gifMergeProblem(huge, 'sheet')).toContain('PNG'); expect(gifMergeProblem({ ...huge, scale: 2 }, 'gif')).toContain('预算');
    });
    it('sanitizes transient sources, duplicate IDs and out-of-range indices without dropping the valid timeline order', () => {
        const draft = draftOf(); draft.frames = [draft.frames[3], draft.frames[0]]; const parsed = parseGifMergeDraft(JSON.stringify(draft)); expect(parsed.frames.map(frame => frame.index)).toEqual([3, 0]); expect(parseGifMergeRecipe({ draft })).toEqual({ draft: parsed });
        expect(parseGifMergeDraft('null').frames).toEqual([]); expect(parseGifMergeDraft('{').repeat).toBe(0); expect(parseGifMergeRecipe({ draft: {} })).toBeNull();
        expect(parseGifMergeDraft(JSON.stringify({ ...draft, frames: [draft.frames[0], draft.frames[0], { ...draft.frames[1], id: 'bad', index: 999 }] })).frames).toHaveLength(1);
        expect(parseGifMergeDraft(JSON.stringify({ ...draft, sources: [{ ...draft.sources[0], media: { url: 'blob:expired', width: 12, height: 8 } }] })).frames).toEqual([]);
    });
    it('pads mixed image sizes to a common transparent cell while keeping every original alpha byte', () => {
        const imageA = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 128, 0, 0, 255, 0]) }, imageB = { width: 1, height: 2, data: new Uint8ClampedArray([0, 255, 0, 255, 255, 255, 0, 255]) }, draft = draftOf();
        draft.frames = [{ ...draft.frames[0], width: 2, height: 1 }, { ...draft.frames[1], width: 1, height: 2 }]; draft.columns = 2;
        const sheet = mergeGifPixels([imageA, imageB], draft); expect([sheet.width, sheet.height]).toEqual([4, 2]); expect(Array.from(sheet.data.slice(0, 16))).toEqual([255, 0, 0, 128, 0, 0, 255, 0, 0, 255, 0, 255, 0, 0, 0, 0]); expect(Array.from(imageA.data)).toEqual([255, 0, 0, 128, 0, 0, 255, 0]);
    });
    it('retains GIF source assets, order, timing and lightweight thumbnails through Canvas cold packing and SQL planning', () => {
        const draft = draftOf(), item: HistoryItem = { id: 'gif-result', type: 'image', status: 'completed', url: '', _assetId: 'merged-gif', modelName: '本地', time: '', studioTool: 'gif-merge', gifMerge: { draft } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'merged-gif', payload: { studioTool: 'gif-merge', gifMerge: JSON.parse(JSON.stringify({ draft })) } }); expect(parseGifMergeRecipe(cold.gifMerge)).toEqual({ draft });
        expect(planHistoryPersistence([item], [{ ...item, gifMerge: { draft: { ...draft, frames: [...draft.frames].reverse() } } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_gif_merge_v1')).toBe(true);
    });
});

describe('production Worker imports and PNG / GIF / ZIP exports', () => {
    it('imports small thumbnails and the first-frame cover while preserving disposal-correct full frames for explicit reads', async () => {
        const source = fixtureBlob(), imported = await renderGifMerge({ mode: 'import', source }) as GifImportOutput; expect(imported).toMatchObject({ kind: 'gif', width: 12, height: 8, repeat: 2 }); expect(imported.frames.map(frame => frame.delay)).toEqual([70, 110, 170, 230, 90, 130]);
        for (const frame of imported.frames) { const image = await decodePng(frame.thumbnail); expect(image.width).toBeLessThanOrEqual(128); expect(image.height).toBeLessThanOrEqual(128); }
        const full = await renderGifMerge({ mode: 'frame', draft: draftOf(), sources: { source }, frameId: 'f2' }) as { blob: Blob }; expect(Buffer.from(normalize((await decodePng(full.blob)).data))).toEqual(Buffer.from(fixtures.disposal.frames[2].rgba, 'base64'));
        const bitmap = { width: 600, height: 400, data: new Uint8ClampedArray(600 * 400 * 4) }, image = await encodeDualAlphaPng(bitmap.data, bitmap.width, bitmap.height), pngImport = await renderGifMerge({ mode: 'import', source: image }) as GifImportOutput; expect(pngImport.kind).toBe('image'); expect(await decodePng(pngImport.frames[0].thumbnail)).toMatchObject({ width: 128, height: 85 });
    });
    it('exports the reordered timeline with exact durations, finite loops and scaled transparency; ZIP order matches the atlas index', async () => {
        const source = fixtureBlob(), draft = draftOf({ scale: 2 }); draft.frames = [draft.frames[4], draft.frames[1], draft.frames[2], draft.frames[0]]; draft.columns = 2;
        const gif = await renderGifMerge({ mode: 'gif', draft, sources: { source } }) as GifMergeOutput, parsed = inspectGif(await gif.blob.arrayBuffer()), decoded = [...decodeGifFrames(parsed)]; expect([gif.width, gif.height, parsed.repeat]).toEqual([24, 16, 2]); expect(decoded.map(frame => frame.delay)).toEqual([90, 110, 170, 70]);
        decoded.forEach((image, i) => { const expected = Buffer.from(fixtures.disposal.frames[draft.frames[i].index].rgba, 'base64'); for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) expect(Array.from(image.data.slice((y * 24 + x) * 4, (y * 24 + x) * 4 + 4))).toEqual(Array.from(expected.slice((Math.floor(y / 2) * 12 + Math.floor(x / 2)) * 4, (Math.floor(y / 2) * 12 + Math.floor(x / 2)) * 4 + 4))); });
        const zipOutput = await renderGifMerge({ mode: 'zip', draft, sources: { source } }) as GifMergeOutput, archive = await Zip.loadAsync(await zipOutput.archive!.arrayBuffer()), manifest = JSON.parse(await archive.file('index.json')!.async('string')); expect(manifest).toEqual(gifMergeManifest(draft)); expect(manifest.frames.map((frame: { sourceIndex: number }) => frame.sourceIndex)).toEqual([4, 1, 2, 0]);
        for (const [i, frame] of draft.frames.entries()) { const bytes = await archive.file(`frames/${String(i + 1).padStart(4, '0')}.png`)!.async('uint8array'), pixels = await decodePng(new Blob([bytes])); expect(Buffer.from(normalize(pixels.data))).toEqual(Buffer.from(fixtures.disposal.frames[frame.index].rgba, 'base64')); }
        const atlas = await decodePng(zipOutput.blob); expect([atlas.width, atlas.height]).toEqual([24, 16]); expect(gifMergeSize(draft)).toMatchObject({ width: 24, height: 16 });
        if (process.env.GIF_MERGE_EVIDENCE_DIR) { const folder = process.env.GIF_MERGE_EVIDENCE_DIR; await mkdir(folder, { recursive: true }); for (const [name, blob] of Object.entries({ 'source.gif': source, 'merged.gif': gif.blob, 'atlas.png': zipOutput.blob, 'frames.zip': zipOutput.archive! })) await writeFile(join(folder, name), new Uint8Array(await blob.arrayBuffer())); await writeFile(join(folder, 'recipe.json'), JSON.stringify(draft, null, 2)); }
    });
    it('reconstructs identical output from the saved recipe and refuses inconsistent originals', async () => {
        const source = fixtureBlob(), draft = draftOf(), first = await renderGifMerge({ mode: 'sheet', draft, sources: { source } }) as GifMergeOutput, next = await renderGifMerge({ mode: 'sheet', draft: parseGifMergeDraft(JSON.stringify(draft)), sources: { source } }) as GifMergeOutput; expect(new Uint8Array(await first.blob.arrayBuffer())).toEqual(new Uint8Array(await next.blob.arrayBuffer()));
        await expect(renderGifMerge({ mode: 'sheet', draft, sources: {} })).rejects.toThrow('原始素材'); await expect(renderGifMerge({ mode: 'sheet', draft: { ...draft, sources: [{ ...draft.sources[0], count: 5 }] }, sources: { source } })).rejects.toThrow('不符');
    });
});

describe('small-preview reads and cancellable Worker ownership', () => {
    it('hydrates only thumbnail assets during preview; full reads are limited to sources actually needed by the current frame', async () => {
        const draft = draftOf(); draft.sources.push({ ...draft.sources[0], id: 'unused' }); mocks.thumbnail.mockImplementation(async id => `asset://localhost/${id}.png`); mocks.original.mockResolvedValue(fixtureBlob());
        expect((await restoreGifMergePreviews(draft, new AbortController().signal)).f2).toBe('asset://localhost/preview-2.png'); expect(mocks.original).not.toHaveBeenCalled();
        expect(Object.keys(await readGifMergeSources(draft, new AbortController().signal, 'f2'))).toEqual(['source']); expect(mocks.original).toHaveBeenCalledOnce();
    });
    it('terminates on stop and Worker failure, and never starts work after cancellation', async () => {
        const workers: FakeWorker[] = [];
        class FakeWorker { onerror: (() => void) | null = null; onmessage: ((event: { data: unknown }) => void) | null = null; terminate = vi.fn(); postMessage = vi.fn(); constructor() { workers.push(this); } }
        vi.stubGlobal('Worker', FakeWorker); const controller = new AbortController(), task = runGifMerge({ mode: 'import', source: fixtureBlob() }, controller.signal); controller.abort(); await expect(task).rejects.toMatchObject({ name: 'AbortError' }); expect(workers[0].terminate).toHaveBeenCalledOnce();
        expect(() => runGifMerge({ mode: 'import', source: fixtureBlob() }, controller.signal)).toThrow(); expect(workers).toHaveLength(1);
        const next = runGifMerge({ mode: 'import', source: fixtureBlob() }, new AbortController().signal); workers[1].onerror?.(); await expect(next).rejects.toThrow('处理失败'); expect(workers[1].terminate).toHaveBeenCalledOnce();
    });
});
