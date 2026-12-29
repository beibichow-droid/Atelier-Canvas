import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { capMotion, frameAt, measureMotion, parseTweenDraft, softenMotion, tweenFrames, tweenProblem, type FrameBuffer } from './frameTween';

const paint = (width: number, height: number, pixel: (x: number, y: number) => number[]): FrameBuffer => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    return { data, width, height };
};
const speck = (x: number, y: number) => (Math.imul(Math.round(x) + 19, 2246822519) ^ Math.imul(Math.round(y) + 7, 3266489917)) >>> 16 & 255;
const textured = (shift: number, size = 64) => paint(size, size, (x, y) => {
    const sx = x - shift;
    const inside = Math.abs(sx - size / 2) <= 14 && Math.abs(y - size / 2) <= 14;
    if (!inside) return [0, 0, 0, 255];
    const tone = speck(sx, y);
    return [tone, tone, tone, 255];
});
const centroid = (frame: FrameBuffer) => {
    let sum = 0, count = 0;
    for (let y = 20; y <= 44; y++) for (let x = 16; x <= 52; x++) if (frame.data[(y * frame.width + x) * 4] > 30) { sum += x; count += 1; }
    return { count, x: count ? sum / count : 0 };
};

describe('optical flow frame tween', () => {
    it('reports a six-pixel shift on one pyramid level and stays still on identical frames', () => {
        const flow = measureMotion(textured(0), textured(6), 1);
        expect(Math.abs(flow[(32 * 64 + 32) * 2] - 6)).toBeLessThan(1.6);
        expect(Math.abs(flow[(32 * 64 + 32) * 2 + 1])).toBeLessThan(1.6);
        const still = measureMotion(textured(0), textured(0), 1);
        const average = still.reduce((sum, value) => sum + Math.abs(value), 0) / still.length;
        expect(average).toBeLessThan(0.5);
    });

    it('shortens oversized motion and spreads a spike to its neighbors', () => {
        expect([...capMotion(new Float32Array([10, 0, 0, 3]), 5)]).toEqual([5, 0, 0, 3]);
        const field = new Float32Array(3 * 3 * 2);
        field[(1 * 3 + 1) * 2] = 9;
        const soft = softenMotion(field, 3, 3);
        expect(soft[(1 * 3 + 1) * 2]).toBeLessThan(9);
        expect(soft[0]).toBeGreaterThan(0);
    });

    it('places one blended block halfway, and a one-way endpoint on the destination', () => {
        const start = textured(0), end = textured(6);
        const forward = measureMotion(start, end, 2), backward = measureMotion(end, start, 2);
        const midway = frameAt(start, end, 0.5, forward, backward, false);
        const middle = centroid(midway);
        expect(middle.count).toBeGreaterThan(50);
        expect(middle.x).toBeGreaterThan(32);
        expect(middle.x).toBeLessThan(38);
        const arrived = centroid(frameAt(start, end, 1, forward, null, true));
        expect(arrived.x).toBeGreaterThan(35);
        const columns: number[] = [];
        for (let x = 0; x < 64; x++) {
            let sum = 0;
            for (let y = 24; y <= 40; y++) sum += midway.data[(y * 64 + x) * 4];
            columns.push(sum);
        }
        const peak = Math.max(...columns);
        let runs = 0, inside = false;
        for (const value of columns) {
            if (value > peak * 0.4) { if (!inside) runs += 1; inside = true; } else inside = false;
        }
        expect(runs).toBe(1);
    });

    it('rejects mismatched sizes and keeps the draft through history', () => {
        expect(() => tweenFrames(textured(0), paint(32, 32, () => [0, 0, 0, 255]), { count: 1, quality: 'fast', bothWays: false, smooth: false, hardEdge: true, motionLimit: 35 })).toThrow(/宽高/);
        const draft = parseTweenDraft(JSON.stringify({ options: { count: 2, quality: 'fine', hardEdge: true } }));
        expect(draft.options).toMatchObject({ count: 2, quality: 'fine', hardEdge: true, bothWays: true });
        expect(tweenProblem(draft)).toContain('起始帧');
        const item: HistoryItem = { id: 'tween-1', type: 'image', status: 'completed', url: '', _assetId: 'tween-png', thumbnailUrl: 'asset://localhost/thumbnails/tween.webp', modelName: '本地', time: '', studioTool: 'frame-tween', frameTween: { draft, batchId: 'batch', index: 0, count: 2 } };
        const cold = packHistoryForClosedPanelMemory([item])[0];
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'tween-png', payload: { studioTool: 'frame-tween', frameTween: JSON.parse(JSON.stringify(item.frameTween)) } });
        expect(planHistoryPersistence([item], [{ ...item, frameTween: { ...item.frameTween!, count: 3 } }]).changed).toBe(true);
    });
});
