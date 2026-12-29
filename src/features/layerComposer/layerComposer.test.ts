import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { COMPOSER_LAYERS, applyComposerFrame, composerBounds, composerFrame, composerGrid, composerLayout, composerMatch, composerMatrix, composerProblem, composerTransform, parseComposerDraft, type ComposerDraft, type ComposerRecipe } from './layerComposer';
import { composerArchive, composerManifest, importComposerArchive } from './layerComposerRuntime';
import { hardenComposerMask } from './layerComposerPaint';

vi.mock('../imageMatte/imageMatteRuntime', () => ({ matteOriginalBlob: vi.fn(async () => new Blob(['original-bytes'], { type: 'image/png' })), storeMatteMedia: vi.fn() }));
function draft(): ComposerDraft {
    const value = parseComposerDraft(null);
    value.inputs.character = { ...value.inputs.character, media: { url: '', assetId: 'character-source', width: 96, height: 96 } };
    value.inputs.weapon = { ...value.inputs.weapon, media: { url: '', assetId: 'weapon-source', width: 16, height: 24 } };
    return value;
}
function recipe(): ComposerRecipe {
    const value = draft(), layout = composerLayout(value);
    return { draft: value, box: layout.box, columns: layout.columns, count: layout.count, layers: Object.fromEntries(COMPOSER_LAYERS.map(layer => [layer, { url: '', assetId: `result-${layer}`, thumbnailUrl: `asset://localhost/thumbnails/${layer}.png`, width: layout.width, height: layout.height }])) as ComposerRecipe['layers'] };
}
describe('Atelier layer composition', () => {
    it('uses a binary pixel mask so selection edges never introduce low-alpha character colour shifts', () => {
        const pixels = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 127, 255, 255, 255, 128, 255, 255, 255, 255]);
        hardenComposerMask(pixels); expect([...pixels.filter((_, i) => i % 4 === 3)]).toEqual([0, 0, 255, 255]);
    });
    it('cuts integer-sized cells, limits active frames, and matches loop or hold without empty frames', () => {
        const value = draft(); value.inputs.character.media!.width = 98;
        expect(composerGrid(value.inputs.character)).toEqual({ width: 32, height: 32, count: 9 });
        const input = { ...value.inputs.weapon, count: 4 };
        expect(Array.from({ length: 9 }, (_, i) => composerMatch(i, input))).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0]);
        expect(Array.from({ length: 9 }, (_, i) => composerMatch(i, { ...input, match: 'hold' }))).toEqual([0, 1, 2, 3, 3, 3, 3, 3, 3]);
    });
    it('honours zero pivots and swaps rotated dimensions around the selected anchor', () => {
        const t = composerTransform({ rotation: 90, pivotX: 0, pivotY: 0, x: 5, y: 6 });
        const [a, b, c, d, e, f] = composerMatrix(t, 10, 20);
        expect(a).toBeCloseTo(0); expect(b).toBe(1); expect(c).toBe(-1); expect(d).toBeCloseTo(0); expect([e, f]).toEqual([5, 6]);
        const bounds = composerBounds(t, 10, 20); expect(bounds.x).toBeCloseTo(-15); expect(bounds.y).toBeCloseTo(6); expect(bounds.right).toBeCloseTo(5); expect(bounds.bottom).toBeCloseTo(16);
    });
    it('unions every frame into a shared padded box so scaled or translated equipment is never clipped', () => {
        let value = draft(); expect(composerLayout(value).box).toEqual({ x: -12, y: -12, width: 56, height: 56, padding: 12 });
        const edit = { ...value.base, weapon: composerTransform({ x: -30, y: 20, rotation: 45, scale: 2 }) };
        value = applyComposerFrame(value, 8, edit, 'current'); const out = composerLayout(value), b = composerBounds(edit.weapon, 16, 24);
        expect(out.box.x).toBeLessThan(b.x); expect(out.box.y).toBeLessThan(b.y); expect(out.box.x + out.box.width).toBeGreaterThan(b.right); expect(out.box.y + out.box.height).toBeGreaterThan(b.bottom);
        value.edits[8].weapon.visible = false; expect(composerLayout(value).box.width).toBe(56);
    });
    it('applies current, remaining or all frame edits while preserving independent layer tracks', () => {
        let value = draft(); value.edits[3] = { ...value.base, effect: composerTransform({ x: 123 }), marks: [{ kind: 'rect', x: 1, y: 2, width: 3, height: 4 }] };
        const before = JSON.stringify(value), edit = { ...value.base, weapon: composerTransform({ x: 20 }) };
        const one = applyComposerFrame(value, 2, edit, 'current'); expect(composerFrame(one, 1).weapon.x).toBe(0); expect(composerFrame(one, 2).weapon.x).toBe(20); expect(JSON.stringify(value)).toBe(before);
        const rest = applyComposerFrame(value, 2, edit, 'rest', ['weapon']); expect(composerFrame(rest, 1).weapon.x).toBe(0); expect(composerFrame(rest, 8).weapon.x).toBe(20); expect(composerFrame(rest, 3).effect.x).toBe(123); expect(composerFrame(rest, 3).marks).toHaveLength(1);
        value = applyComposerFrame(value, 2, edit, 'all', ['weapon']); expect(composerFrame(value, 0).weapon.x).toBe(20); expect(composerFrame(value, 3).effect.x).toBe(123); expect(composerFrame(value, 3).marks).toHaveLength(1);
    });
    it('rejects grids larger than pixels and outputs beyond the shared memory budget', () => {
        const value = draft(); value.inputs.weapon.columns = 20; expect(composerProblem(value)).toContain('行列');
        value.inputs.weapon.columns = 1; value.base.weapon.scale = 8; value.base.weapon.x = 8192; expect(composerProblem(value)).toContain('过大');
        expect(composerProblem(parseComposerDraft(null))).toContain('角色');
    });
    it('whitelists draft data, bounds transforms and masks, and never persists expired blobs or keys', () => {
        const value = parseComposerDraft(JSON.stringify({ fps: 100, key: 'secret', inputs: { character: { media: { url: 'blob:expired', width: 10, height: 10 }, columns: 99, rows: 99, count: 999 } }, base: { weapon: { scale: 99, pivotX: 0 }, marks: [{ kind: 'brush', size: 1000, points: [{ x: 1, y: 2 }] }] } }));
        expect(value.fps).toBe(30); expect(value.inputs.character).toMatchObject({ columns: 32, rows: 32, count: 256 }); expect(value.inputs.character.media).toBeUndefined();
        expect(value.base.weapon).toMatchObject({ scale: 8, pivotX: 0 }); expect(value.base.marks[0]).toMatchObject({ size: 256 }); expect(JSON.stringify(value)).not.toContain('secret'); expect(parseComposerDraft('{')).toEqual(parseComposerDraft(null));
    });
    it('retains all source assets, per-frame masks and five layer files through cold history and SQL payloads', () => {
        const data = recipe(), item: HistoryItem = { id: 'composer-task', type: 'image', status: 'completed', url: '', _assetId: 'result-composite', thumbnailUrl: 'asset://localhost/thumbnails/composite.png', modelName: '本地', time: '', studioTool: 'layer-composer', layerComposer: data };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'result-composite', payload: { studioTool: 'layer-composer', layerComposer: JSON.parse(JSON.stringify(data)) } });
        expect(planHistoryPersistence([item], [{ ...item, layerComposer: { ...data, count: 1 } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_layer_composer_v1')).toBe(true);
    });
    it('exports an independent portable manifest with source paths and frame rectangles, without local asset IDs', () => {
        const data = recipe(), manifest = composerManifest(data, { character: 'sources/character.png', weapon: 'sources/weapon.png' });
        expect(manifest).toMatchObject({ format: 'atelier-layer-composer', version: 1, frameIndexBase: 0, draft: { inputs: { character: { file: 'sources/character.png' } } } });
        expect(manifest.output.frames[4]).toMatchObject({ index: 4, x: data.box.width, y: data.box.height }); expect(JSON.stringify(manifest)).not.toContain('character-source');
    });
    it('packs five aligned sheets plus editable originals, preserving original file bytes', async () => {
        const archive = await composerArchive(recipe()), zip = await JSZip.loadAsync(await archive.arrayBuffer());
        for (const layer of COMPOSER_LAYERS) expect(await zip.file(`layers/${layer}.png`)!.async('string')).toBe('original-bytes');
        expect(await zip.file('sources/character.png')!.async('string')).toBe('original-bytes'); expect(JSON.parse(await zip.file('project.json')!.async('string')).format).toBe('atelier-layer-composer');
    });
    it('rejects foreign projects and missing source files without changing any existing draft', async () => {
        const zip = new JSZip(); zip.file('project.json', JSON.stringify({ format: 'other', version: 1, draft: {} }));
        const file = new File([await zip.generateAsync({ type: 'uint8array' })], 'foreign.zip'); await expect(importComposerArchive(file, () => true)).rejects.toThrow('Atelier');
        zip.file('project.json', JSON.stringify(composerManifest(recipe(), { character: 'sources/character.png' })));
        await expect(importComposerArchive(new File([await zip.generateAsync({ type: 'uint8array' })], 'missing.zip'), () => true)).rejects.toThrow('缺少');
        await expect(importComposerArchive(file, () => false)).rejects.toThrow('停止');
    });
});
