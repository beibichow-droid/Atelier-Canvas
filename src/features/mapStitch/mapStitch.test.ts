import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { MAP_DIRECTIONS, MAP_VIEWS, mapExpansion, mapMarks, mapPatches, mapProblem, mapPrompt, mapRequestFrame, mapSeam, parseMapDraft, pasteMapPatch, shiftMapMarks, type MapDocument } from './mapStitch';
import { packMapCollision } from './mapStitchPaint';

const document = (): MapDocument => ({ media: { url: '', assetId: 'map-original', width: 100, height: 80 }, offsetX: 0, offsetY: 0, marks: [{ kind: 'rect', erase: false, x: 4, y: 5, width: 10, height: 12 }] });
describe('map stitching', () => {
    it('plans exact four-direction dimensions and old-map placement', () => {
        expect(mapExpansion(100, 80, 'right', 32)).toMatchObject({ width: 132, height: 80, x: 0, y: 0, band: { x: 100, y: 0, width: 32, height: 80 } });
        expect(mapExpansion(100, 80, 'left', 32)).toMatchObject({ width: 132, height: 80, x: 32, y: 0, band: { x: 0, width: 32 } });
        expect(mapExpansion(100, 80, 'up', 32)).toMatchObject({ width: 100, height: 112, x: 0, y: 32, band: { y: 0, height: 32 } });
        expect(mapExpansion(100, 80, 'down', 32)).toMatchObject({ width: 100, height: 112, x: 0, y: 0, band: { y: 80, height: 32 } });
    });
    it('partitions every new-band pixel once, including small images and uneven splits', () => {
        for (const direction of MAP_DIRECTIONS) for (const split of [1, 4, 8, 12]) {
            const plan = mapExpansion(11, 7, direction.id, 5), coverage = new Uint8Array(plan.width * plan.height);
            for (const patch of mapPatches(11, 7, direction.id, 5, split)) {
                expect(patch.target.x + patch.target.width).toBeLessThanOrEqual(patch.width); expect(patch.target.y + patch.target.height).toBeLessThanOrEqual(patch.height);
                for (let y = 0; y < patch.target.height; y++) for (let x = 0; x < patch.target.width; x++) coverage[(patch.destination.y + y) * plan.width + patch.destination.x + x]++;
            }
            for (let y = 0; y < plan.height; y++) for (let x = 0; x < plan.width; x++) expect(coverage[y * plan.width + x]).toBe(x >= plan.band.x && x < plan.band.x + plan.band.width && y >= plan.band.y && y < plan.band.y + plan.band.height ? 1 : 0);
        }
    });
    it('copies only new strips even when the model repaints all supplied context', () => {
        for (const direction of MAP_DIRECTIONS) {
            const plan = mapExpansion(9, 7, direction.id, 3), pixels = new Uint8ClampedArray(plan.width * plan.height * 4);
            for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) pixels.set([x * 20, y * 30, 40, (x + y) % 2 ? 255 : 80], ((y + plan.y) * plan.width + x + plan.x) * 4);
            const before = pixels.slice();
            for (const patch of mapPatches(9, 7, direction.id, 3, 4)) pasteMapPatch(pixels, plan.width, new Uint8ClampedArray(patch.width * patch.height * 4).fill(220), patch);
            for (let y = 0; y < 7; y++) for (let x = 0; x < 9; x++) { const offset = ((y + plan.y) * plan.width + x + plan.x) * 4; expect(pixels.slice(offset, offset + 4)).toEqual(before.slice(offset, offset + 4)); }
        }
    });
    it('uses neighbouring context and overlaps to cover uneven segment boundaries without duplicated output', () => {
        const parts = mapPatches(1024, 769, 'right', 128, 4);
        expect(parts).toHaveLength(4); expect(parts[1].target.y).toBeGreaterThan(0); expect(parts[1].source.y).toBeLessThan(parts[1].destination.y);
        expect(parts.at(-1)!.destination.y + parts.at(-1)!.target.height).toBe(769);
    });
    it('fits input into a real supported model ratio without stretching source geometry or allocating huge canvases', () => {
        const request = mapRequestFrame(500, 300, ['Auto', '1:1', '16:9']);
        expect(request.ratio).toBe('16:9'); expect(request.left).toBeGreaterThanOrEqual(0); expect(request.top).toBeGreaterThanOrEqual(0); expect(request.width / request.height).toBeCloseTo(16 / 9, 2);
        const huge = mapRequestFrame(2048, 8000, ['1:1']); expect(Math.max(huge.width, huge.height)).toBe(1536); expect(huge.scale).toBeLessThan(1); expect(huge.left).toBeGreaterThan(0);
        expect(mapRequestFrame(300, 200, ['Auto']).ratio).toBe('Auto');
    });
    it('translates collision shapes while preserving their world positions and erase order', () => {
        const marks = mapMarks([{ kind: 'rect', x: 4, y: 5, width: 10, height: 12 }, { kind: 'brush', erase: true, size: 6, points: [{ x: 7, y: 9 }] }]), before = JSON.stringify(marks);
        const shifted = shiftMapMarks(marks, 32, 16); expect(shifted[0]).toMatchObject({ x: 36, y: 21 }); expect(shifted[1]).toMatchObject({ erase: true, points: [{ x: 39, y: 25 }] }); expect(JSON.stringify(marks)).toBe(before);
        expect((shifted[0] as { x: number }).x - 32).toBe(4);
    });
    it('writes one collision bit per pixel with explicit least-significant-bit order and a zero tail', () => {
        const pixels = new Uint8ClampedArray(10 * 4); pixels[3] = 255; pixels[7 * 4 + 3] = 128; pixels[8 * 4 + 3] = 127; pixels[9 * 4 + 3] = 255;
        expect([...packMapCollision(pixels)]).toEqual([129, 2]);
    });
    it('keeps each camera prompt distinct and adds the user description without contradictory isometric instructions', () => {
        for (const view of MAP_VIEWS) { const draft = parseMapDraft(null); draft.view = view.id; draft.description = '连接河岸的小路'; const prompt = mapPrompt(draft, { width: 512, height: 384 }); expect(prompt).toContain(view.rule); expect(prompt).toContain('透明区域'); expect(prompt).toContain('512 × 384'); expect(prompt).toContain('连接河岸的小路'); }
        expect(mapPrompt(parseMapDraft(null))).not.toContain('补全这张');
    });
    it('computes edge colour differences without treating transparent pixels as seams', () => {
        const pixels = new Uint8ClampedArray(8 * 4 * 4).fill(255); expect(mapSeam(pixels, 8, 4, 'right', 2)).toBe(0);
        for (let y = 0; y < 4; y++) for (let c = 0; c < 3; c++) pixels[(y * 8 + 6) * 4 + c] = 155;
        expect(mapSeam(pixels, 8, 4, 'right', 2)).toBe(100); for (let y = 0; y < 4; y++) pixels[(y * 8 + 6) * 4 + 3] = 0;
        expect(mapSeam(pixels, 8, 4, 'right', 2)).toBe(0);
    });
    it('normalizes stored drafts, rejects expired source blobs and enforces the output budget', () => {
        const draft = parseMapDraft(JSON.stringify({ band: 9999, split: 7, key: 'secret', document: document(), previous: { media: { url: 'blob:expired', width: 1, height: 1 } } }));
        expect(draft.band).toBe(2048); expect(draft.split).toBe(1); expect(draft.previous).toBeUndefined(); expect(JSON.stringify(draft)).not.toContain('secret'); expect(mapProblem(draft)).toBe('');
        draft.document!.media.width = draft.document!.media.height = 4096; expect(mapProblem(draft)).toContain('预算'); expect(mapProblem(parseMapDraft(null))).toContain('导入'); expect(parseMapDraft('{')).toEqual(parseMapDraft(null));
    });
    it('retains current and previous map assets, world origin and collisions in cold SQL history', () => {
        const draft = parseMapDraft(null); draft.document = document(); draft.previous = { ...document(), offsetX: -128 };
        const item: HistoryItem = { id: 'map-task', type: 'image', status: 'completed', url: '', _assetId: 'map-original', thumbnailUrl: 'asset://localhost/thumbnails/map.png', modelName: '模型', time: '', studioTool: 'map-stitch', mapStitch: { draft, operation: '向右扩展', seam: 10 } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'map-original', payload: { studioTool: 'map-stitch', mapStitch: JSON.parse(JSON.stringify(item.mapStitch)) } });
        expect(planHistoryPersistence([item], [{ ...item, mapStitch: { ...item.mapStitch!, seam: 20 } }]).changed).toBe(true); expect(isCacheDirectoryContentKey('qiaodoumayi_map_stitch_v1')).toBe(true);
    });
});
