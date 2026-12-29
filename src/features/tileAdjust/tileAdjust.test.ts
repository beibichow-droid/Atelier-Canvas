import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import Zip from 'jszip';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { normalizeTileMask, paintTileLine, parseTileDraft, parseTileRecipe, resizeTileMap, rotateTileMask, tileAssignment, tileLine, tileMapManifest, tileMask, tilePointAt, tileProblem, tileProject, tileShapes, tileSourceAt, tileSourceGrid, tileSourceRect, type TileDraft } from './tileAdjust';
import { drawRelationTile } from './tileAdjustRender';
import { renderTileAdjust, type TileArchiveOutput, type TileOutput } from './tileAdjust.worker';
const mocks = vi.hoisted(() => ({ load: vi.fn(), read: vi.fn(), original: vi.fn(), store: vi.fn() }));
vi.mock('../localEdit/localEditRuntime', () => ({ loadLocalImage: mocks.load }));
vi.mock('../../utils/historyLocalAssetResolve', () => ({ readLocalPreviewThumbnailAsUrl: mocks.read }));
vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: mocks.original, storeMatteMedia: mocks.store }));
import { importTileProject, runTileAdjust, tilePreviewImages } from './tileAdjustRuntime';

beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) { return createCanvas(width, height); });
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    vi.stubGlobal('FileReader', class { result: ArrayBuffer | null = null; onload: ((event: { target: unknown }) => void) | null = null; onerror: ((event: { target: unknown }) => void) | null = null; readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.({ target: this }); }, () => this.onerror?.({ target: this })); } });
});
afterEach(() => vi.unstubAllGlobals());
const document = (patch = {}) => parseTileDraft(JSON.stringify({ width: 5, height: 4, tileSize: 8, cells: [0, 0, -1, 1, 1, 0, 0, 0, 1, 1, -1, 0, 0, 0, 1, 0, -1, 1, 1, -1], ...patch }));
const sourceDraft = (relation: 'blob' | 'wang' = 'blob') => {
    const draft = document({ relation }); draft.terrains[0] = { ...draft.terrains[0], source: { url: '', assetId: 'tileset-original', thumbnailUrl: 'asset://localhost/preview.png', width: 41, height: 31 }, cellSize: 4, margin: 1, gap: 1 };
    const mask = tileMask(draft, 0, 0); draft.terrains[0].mapping[relation][mask] = { cell: 45, turns: 1, flipX: true, flipY: false }; return draft;
};
const sourceBlob = async () => {
    const width = 41, height = 31, data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < 48; index++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) data.set([(index * 43 + x * 23) % 255, (index * 71 + y * 31) % 255, (x * 45 + y * 13) % 255, x === 0 && y === 0 ? 0 : x === 3 && y === 3 ? 128 : 255], (((1 + Math.floor(index / 8) * 5 + y) * width) + 1 + index % 8 * 5 + x) * 4);
    return encodeDualAlphaPng(data, width, height);
};
const decode = async (blob: Blob) => { const image = await loadImage(Buffer.from(await blob.arrayBuffer())), canvas = createCanvas(image.width, image.height); canvas.getContext('2d').drawImage(image, 0, 0); return canvas; };
describe('tile relations, painting and exports', () => {
    it('enumerates exactly 47 and 16 shapes and exhaustively preserves rotation and corner-normalization invariants', () => {
        expect(tileShapes('blob')).toHaveLength(47); expect(tileShapes('wang')).toHaveLength(16);
        for (let mask = 0; mask < 256; mask++) {
            const normalized = normalizeTileMask(mask, 'blob'); expect(normalizeTileMask(normalized, 'blob')).toBe(normalized); expect(tileShapes('blob')).toContain(normalized);
            expect(rotateTileMask(mask, 4)).toBe(mask); expect(rotateTileMask(normalized)).toBe(normalizeTileMask(rotateTileMask(mask), 'blob'));
            expect(normalizeTileMask(mask, 'wang')).toBe(mask & 15);
            for (const [corner, sides] of [[16, 3], [32, 6], [64, 12], [128, 9]]) if ((mask & sides) !== sides) expect(normalized & corner).toBe(0);
        }
        expect(rotateTileMask(1 | 16)).toBe(2 | 32); expect(rotateTileMask(2, -1)).toBe(1);
    });
    it('updates all affected neighbours after painting and correctly connects wrapped boundaries', () => {
        const draft = document({ width: 3, height: 3, cells: Array(9).fill(0) }); expect(tileMask(draft, 1, 1)).toBe(255); expect(tileMask(draft, 0, 0)).toBe(2 | 4 | 32);
        draft.cells[0] = 1; expect(tileMask(draft, 1, 1)).toBe(255 & ~128); expect(tileMask(draft, 1, 1)).not.toBe(tileMask({ ...draft, relation: 'wang' }, 1, 1));
        expect(tileMask({ ...draft, cells: Array(9).fill(0), wrap: true }, 0, 0)).toBe(255);
    });
    it('interpolates fast strokes in every direction, respects erasing and brush limits and preserves cancelled snapshots', () => {
        const draft = document({ cells: [] }), before = [...draft.cells], cells = [...before]; paintTileLine(cells, draft.width, draft.height, { x: 0, y: 0 }, { x: 4, y: 3 }, 1);
        expect(tileLine({ x: 0, y: 0 }, { x: 4, y: 3 })).toEqual(tileLine({ x: 4, y: 3 }, { x: 0, y: 0 }).reverse()); expect(cells.filter(cell => cell === 1)).toHaveLength(5); expect(draft.cells).toEqual(before);
        paintTileLine(cells, draft.width, draft.height, { x: 0, y: 0 }, { x: 0, y: 0 }, -1, 3); expect(cells[0]).toBe(-1);
        expect(tilePointAt(5, 4, 1, .5)).toBeNull(); expect(tilePointAt(5, 4, -.01, .5)).toBeNull(); expect(tilePointAt(5, 4, .99, .99)).toEqual({ x: 4, y: 3 }); expect(() => tileLine({ x: 0, y: 0 }, { x: Infinity, y: 1 })).toThrow();
    });
    it('keeps map contents in place when resizing instead of reflowing rows or replacing the original', () => {
        const draft = document(), large = resizeTileMap(draft, 7, 6), small = resizeTileMap(large, 5, 4); expect(small.cells).toEqual(draft.cells); expect(large.cells[6]).toBe(-1); expect(draft.width).toBe(5); expect(() => resizeTileMap(draft, 0, 5)).toThrow();
    });
    it('uses actual source grid margins/gaps and rejects clicks in spacing or unmapped used shapes', () => {
        const draft = sourceDraft(), terrain = draft.terrains[0]; expect(tileSourceGrid(terrain)).toEqual({ columns: 8, rows: 6, count: 48 }); expect(tileSourceRect(terrain, 9)).toEqual({ x: 6, y: 6, width: 4, height: 4 });
        expect(tileSourceAt(terrain, 6.5, 6.5)).toBe(9); expect(tileSourceAt(terrain, 5.5, 6.5)).toBeNull(); expect(tileSourceAt(terrain, 0, 0)).toBeNull(); expect(tileSourceRect(terrain, 48)).toBeNull(); expect(tileProblem(draft)).toBe('');
        terrain.mapping.blob[tileMask(draft, 0, 0)] = { cell: -1, turns: 0, flipX: false, flipY: false }; expect(tileProblem(draft)).toContain('尚未对应'); expect(tileProblem(document({ width: 64, height: 64, tileSize: 128 }))).toContain('1677');
    });
    it('keeps separate Blob/Wang assignments through normalized drafts and strips transient URLs and secrets', () => {
        const original = sourceDraft(), mask = tileMask(original, 0, 0); original.terrains[0].mapping.wang[1] = { cell: 3, turns: 2, flipX: false, flipY: true };
        const draft = parseTileDraft(JSON.stringify({ ...original, apiKey: 'not-persisted', width: 500, title: '字'.repeat(200) })); expect(draft.width).toBe(64); expect(draft.title).toHaveLength(100); expect(JSON.stringify(draft)).not.toContain('not-persisted');
        expect(tileAssignment(draft.terrains[0], 'blob', mask)).toMatchObject({ cell: 45, turns: 1 }); expect(tileAssignment(draft.terrains[0], 'wang', 1)).toMatchObject({ cell: 3, turns: 2 });
        expect(parseTileDraft('{')).toEqual(parseTileDraft(null)); expect(parseTileRecipe({ draft: { ...original, cells: [] } })).toBeNull();
        expect(parseTileDraft(JSON.stringify({ terrains: [{ source: { ...original.terrains[0].source, assetId: undefined, url: 'blob:expired' } }] })).terrains[0].source).toBeUndefined();
    });
    it('flips source axes before clockwise rotation, without moving or modifying the original source pixels', () => {
        const source = createCanvas(2, 2), sc = source.getContext('2d'); for (const [i, color] of ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].entries()) { sc.fillStyle = color; sc.fillRect(i % 2, Math.floor(i / 2), 1, 1); }
        const before = sc.getImageData(0, 0, 2, 2).data, draft = document(); draft.terrains[0] = { ...draft.terrains[0], source: { url: '', assetId: 'asymmetric', width: 2, height: 2 }, cellSize: 2 }; draft.terrains[0].mapping.blob[0] = { cell: 0, turns: 1, flipX: true, flipY: false };
        const output = createCanvas(2, 2), context = output.getContext('2d'); drawRelationTile(context as unknown as CanvasRenderingContext2D, draft, 0, 0, source as unknown as HTMLCanvasElement, 0, 0, 2);
        expect(Array.from(context.getImageData(0, 0, 1, 1).data)).toEqual([255, 255, 0, 255]); expect(sc.getImageData(0, 0, 2, 2).data).toEqual(before);
    });
    it('retains source assets, both mappings, map cells and wrap settings through Canvas cold history and SQL serialization', () => {
        const draft = sourceDraft(), item: HistoryItem = { id: 'tile-map', type: 'image', status: 'completed', url: '', _assetId: 'map-original', modelName: '本地', time: '', studioTool: 'tile-adjust', tileAdjust: { draft } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'map-original', payload: { studioTool: 'tile-adjust', tileAdjust: JSON.parse(JSON.stringify({ draft })) } });
        expect(parseTileRecipe(cold.tileAdjust)).toMatchObject({ draft }); expect(planHistoryPersistence([item], [{ ...item, tileAdjust: { draft: { ...draft, wrap: true } } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_tile_adjust_v1')).toBe(true);
    });
    it.each(['blob', 'wang'] as const)('exports %s PNG, transformed atlases, map indexes and original bytes that reconstruct the exact map', async relation => {
        const source = await sourceBlob(), draft = sourceDraft(relation), output = await renderTileAdjust({ draft, sources: [source, null], mode: 'zip' }) as TileArchiveOutput;
        const zip = await Zip.loadAsync(await output.blob.arrayBuffer()), map = await decode(output.map), manifest = JSON.parse(await zip.file('map.json')!.async('string')), project = JSON.parse(await zip.file('project.json')!.async('string'));
        const atlases = await Promise.all([0, 1].map(async id => decode(new Blob([await zip.file(`atlas/${id}.png`)!.async('uint8array')])))), reconstructed = createCanvas(map.width, map.height), context = reconstructed.getContext('2d'); context.imageSmoothingEnabled = false;
        manifest.cells.forEach((cell: any, i: number) => { if (!cell) return; const columns = manifest.terrains[cell.terrain].columns, size = manifest.tileSize; context.drawImage(atlases[cell.terrain], cell.id % columns * size, Math.floor(cell.id / columns) * size, size, size, i % manifest.width * size, Math.floor(i / manifest.width) * size, size, size); });
        const expected = map.getContext('2d').getImageData(0, 0, map.width, map.height).data, actual = context.getImageData(0, 0, map.width, map.height).data; expect(Buffer.compare(Buffer.from(expected), Buffer.from(actual))).toBe(0);
        expect(await zip.file('sources/0.png')!.async('uint8array')).toEqual(new Uint8Array(await source.arrayBuffer())); expect(project.draft.terrains[0]).toMatchObject({ file: 'sources/0.png', sourceWidth: 41, sourceHeight: 31 }); expect(project.draft.terrains[0]).not.toHaveProperty('source');
        expect(manifest.neighborBits).toEqual({ N: 1, E: 2, S: 4, W: 8, NE: 16, SE: 32, SW: 64, NW: 128 }); expect((await decode(output.thumbnail)).width).toBeLessThanOrEqual(512);
        if (process.env.TILE_ADJUST_EVIDENCE_DIR) { const dir = process.env.TILE_ADJUST_EVIDENCE_DIR; await mkdir(dir, { recursive: true }); await writeFile(join(dir, `${relation}.zip`), Buffer.from(await output.blob.arrayBuffer())); await writeFile(join(dir, `${relation}.png`), Buffer.from(await output.map.arrayBuffer())); }
    });
    it('round-trips a real exported project and rejects invalid archive paths before storing any source', async () => {
        const source = await sourceBlob(), draft = sourceDraft(), output = await renderTileAdjust({ draft, sources: [source, null], mode: 'zip' }) as TileArchiveOutput;
        mocks.store.mockImplementation(async (_blob, name, _id, width, height) => ({ url: '', assetId: 'restored-source', width, height, name }));
        const restored = await importTileProject(new File([output.blob], 'map.zip'), new AbortController().signal); expect(restored.cells).toEqual(draft.cells); expect(restored.terrains[0]).toMatchObject({ source: { assetId: 'restored-source', width: 41, height: 31 }, mapping: draft.terrains[0].mapping });
        const malformed = tileProject(draft, ['../source.png']), zip = new Zip(); zip.file('project.json', JSON.stringify(malformed)); mocks.store.mockClear(); await expect(importTileProject(new File([await zip.generateAsync({ type: 'uint8array' })], 'bad.zip'), new AbortController().signal)).rejects.toThrow('路径'); expect(mocks.store).not.toHaveBeenCalled();
    });
    it('only reads cached thumbnails while editing, reads originals for exports and stops workers on cancellation', async () => {
        const draft = sourceDraft(), thumbnail = createCanvas(10, 8); mocks.read.mockResolvedValue('asset://localhost/cached-preview.png'); mocks.load.mockResolvedValue(thumbnail);
        expect(await tilePreviewImages(draft)).toEqual([thumbnail, null]); expect(mocks.load).toHaveBeenCalledWith({ url: 'asset://localhost/cached-preview.png' }); expect(mocks.original).not.toHaveBeenCalled();
        const terminate = vi.fn(), send = vi.fn(); vi.stubGlobal('Worker', class { terminate = terminate; postMessage = send; }); mocks.original.mockResolvedValue(await sourceBlob());
        const controller = new AbortController(), pending = runTileAdjust(draft, 'map', controller.signal); await vi.waitFor(() => expect(send).toHaveBeenCalledOnce()); controller.abort(); await expect(pending).rejects.toMatchObject({ name: 'AbortError' }); expect(mocks.original).toHaveBeenCalledWith(draft.terrains[0].source); expect(terminate).toHaveBeenCalledOnce();
    });
    it('rejects missing original data and oversized raster budgets before producing a misleading map', async () => {
        await expect(renderTileAdjust({ draft: sourceDraft(), sources: [], mode: 'map' })).rejects.toThrow('缺少');
        await expect(renderTileAdjust({ draft: document({ width: 64, height: 64, tileSize: 128 }), sources: [], mode: 'map' })).rejects.toThrow('1677');
        const output = await renderTileAdjust({ draft: document(), sources: [null, null], mode: 'map' }) as TileOutput; expect([output.width, output.height]).toEqual([40, 32]); expect(tileMapManifest(document()).terrains[0].kind).toBe('color-guide');
    });
    it('stores a bounded thumbnail separately from a larger exported map', async () => {
        const draft = document({ width: 20, height: 20, tileSize: 32, cells: Array(400).fill(0) }), output = await renderTileAdjust({ draft, sources: [null, null], mode: 'map' }) as TileOutput;
        expect([output.width, output.height]).toEqual([640, 640]); const original = await decode(output.blob), thumbnail = await decode(output.thumbnail); expect([original.width, original.height]).toEqual([640, 640]); expect([thumbnail.width, thumbnail.height]).toEqual([512, 512]);
    });
});
