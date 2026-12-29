import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { FRAME_DEFAULTS, fitVideoFrame, frameBounds, frameProblem, frameSampleSize, frameSheetLayout, frameSignature, frameTimes, matteVideoFrame, parseFrameDraft, parseFrameRecipe, similarVideoFrames, unionFrameBounds, uniqueVideoFrames, type FrameRecipe } from './videoFrames';

const source = { url: '', assetId: 'video-original', width: 192, height: 128, duration: 3 };
const image = () => { const data = new Uint8ClampedArray(7 * 7 * 4); for (let p = 0; p < data.length; p += 4) data.set([0, 255, 0, 255], p); for (let y = 1; y < 6; y++) for (let x = 1; x < 6; x++) data.set([220, 70, 30, 255], (y * 7 + x) * 4); data.set([0, 255, 0, 255], (3 * 7 + 3) * 4); return { data, width: 7, height: 7 }; };
describe('video frames workflow', () => {
    it('samples end-exclusive timestamps without accumulating drift and honors range and count limits', () => {
        const o = { ...FRAME_DEFAULTS, fps: 4 }; expect(frameTimes(3, o)).toEqual(Array.from({ length: 12 }, (_, i) => i / 4));
        expect(frameTimes(3, { ...o, start: .5, end: 1.2 })).toEqual([.5, .75, 1]);
        expect(frameTimes(3, { ...o, limit: 2 })).toEqual([0, .25]); expect(frameTimes(1, { ...o, start: 2 })).toEqual([]);
        expect(frameTimes(100, { ...o, fps: 29.97, limit: 300 })[299]).toBe(299 / 29.97);
    });
    it('validates crop, output and aggregate budgets before decoding and never stretches sampled pixels', () => {
        const draft = parseFrameDraft(JSON.stringify({ source })); expect(frameProblem(draft)).toBe('');
        expect(frameSampleSize(source, { ...draft.options, maxSide: 96, left: 32, right: 32 })).toEqual({ width: 96, height: 96 });
        expect(frameProblem({ ...draft, options: { ...draft.options, left: 192 } })).toContain('裁剪');
        expect(frameProblem({ ...draft, options: { ...draft.options, start: 3 } })).toContain('结束');
        expect(frameProblem({ ...draft, options: { ...draft.options, width: 1024, height: 1024, columns: 8 } })).toContain('预算');
        expect(frameProblem({ ...draft, source: { ...source, width: 4096, height: 4096 }, options: { ...draft.options, maxSide: 0 } })).toContain('总像素');
    });
    it('keeps enclosed key colours in connected mode and preserves raw frames in every mode', () => {
        const raw = image(), before = new Uint8ClampedArray(raw.data), o = { ...FRAME_DEFAULTS, matte: 'connected' as const };
        const connected = matteVideoFrame(raw, o), full = matteVideoFrame(raw, { ...o, matte: 'color' });
        expect(connected.data[3]).toBe(0); expect(connected.data[(3 * 7 + 3) * 4 + 3]).toBe(255); expect(full.data[(3 * 7 + 3) * 4 + 3]).toBe(0);
        expect(raw.data).toEqual(before); expect(matteVideoFrame(raw, { ...o, matte: 'off', erosion: 4 }).data).toEqual(before);
        const eroded = matteVideoFrame(raw, { ...o, erosion: 1 }); expect(eroded.data[(1 * 7 + 1) * 4 + 3]).toBe(0);
    });
    it('uses one union box to retain animation displacement while individual crops center each pose', () => {
        const a = { data: new Uint8ClampedArray(12 * 8 * 4), width: 12, height: 8 }, b = { ...a, data: new Uint8ClampedArray(a.data.length) };
        a.data.set([255, 0, 0, 255], (3 * 12 + 2) * 4); b.data.set([255, 0, 0, 255], (3 * 12 + 9) * 4);
        const union = unionFrameBounds([frameBounds(a), frameBounds(b), null])!, o = { ...FRAME_DEFAULTS, width: 16, height: 8 };
        expect(union).toEqual({ x: 2, y: 3, width: 8, height: 1 });
        expect(frameBounds(fitVideoFrame(a, o, union))!.x).toBeLessThan(frameBounds(fitVideoFrame(b, o, union))!.x);
        expect(frameBounds(fitVideoFrame(a, o, frameBounds(a)))).toEqual(frameBounds(fitVideoFrame(b, o, frameBounds(b))));
        expect(unionFrameBounds([null])).toBeNull();
    });
    it('keeps grid padding and gaps outside cells, including the final incomplete row', () => {
        expect(frameSheetLayout(11, { ...FRAME_DEFAULTS, width: 64, height: 96, columns: 4, padding: 3, gap: 2 })).toEqual({ columns: 4, rows: 3, width: 268, height: 298 });
    });
    it('finds structural neighbours without confusing exact deduplication and supports ignoring adjacent frames', () => {
        const signature = frameSignature(image()), frames = [{ index: 0, signature, hash: 'a' }, { index: 1, signature: signature.map(v => v + 1), hash: 'b' }, { index: 2, signature, hash: 'a' }];
        expect(uniqueVideoFrames(frames)).toEqual([0, 1]); expect(similarVideoFrames(frames, 1)[0]).toMatchObject({ other: 2, distance: 0 });
        expect(similarVideoFrames(frames, 5).every(f => f.other === null)).toBe(true);
        expect(uniqueVideoFrames([{ index: 0, hash: '' }, { index: 1, hash: '' }])).toEqual([0, 1]);
    });
    it('rejects expired inputs and malformed history while dropping credentials and normalizing persisted settings', () => {
        const draft = parseFrameDraft(JSON.stringify({ source, key: 'secret', options: { limit: 999, fps: -5, color: 'invalid', end: 1.25 } }));
        expect(draft.options).toMatchObject({ limit: 300, fps: 1, color: '#00ff00', end: 1.25 }); expect(JSON.stringify(draft)).not.toContain('secret');
        expect(parseFrameDraft(JSON.stringify({ source: { ...source, assetId: undefined, url: 'blob:expired' } })).source).toBeUndefined();
        expect(parseFrameRecipe({ frames: [null], selected: [0] })).toBeNull(); expect(parseFrameDraft('{')).toEqual(parseFrameDraft(null));
    });
    it('preserves source video, original frames, selection and options through cold history packing and SQLite serialization', () => {
        const recipe: FrameRecipe = { draft: { source, options: FRAME_DEFAULTS, resultId: 'frames-task' }, selected: [0], frames: [{ index: 0, time: .25, media: { url: '', assetId: 'raw-frame', width: 192, height: 128 }, hash: 'a'.repeat(64), signature: Array(256).fill(0), bounds: null, preview: 'data:image/png;base64,AA==' }] };
        const item: HistoryItem = { id: 'frames-task', type: 'image', status: 'completed', url: '', _assetId: 'atlas', modelName: '本地', time: '', studioTool: 'video-frames', videoFrames: recipe };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'atlas', payload: { videoFrames: recipe, studioTool: 'video-frames' } });
        expect(parseFrameRecipe(cold.videoFrames)).toMatchObject({ draft: { source }, selected: [0] }); expect(planHistoryPersistence([item], [{ ...item, videoFrames: { ...recipe, selected: [] } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_video_frames_v1')).toBe(true);
    });
});
