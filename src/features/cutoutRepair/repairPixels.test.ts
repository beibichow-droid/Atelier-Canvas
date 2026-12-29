import { describe, expect, it } from 'vitest';
import { blendRepairBackground, repairMask, repairSelectionAlpha } from './repairPixels';
import { parseRepairReview } from './repairWorkflow';
import { zoomRepairCamera } from './cutoutRepair';

function pixels(width: number, height: number, color: number[]) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set(color, i);
    return data;
}

describe('source selection background repair', () => {
    it('covers the whole selected area including missed eyes and edges, without bridging separate boxes', () => {
        const alpha = repairSelectionAlpha([[.1,.1,.4,.7],[.6,.2,.9,.8]], 100, 100);
        expect(alpha[30 * 100 + 20]).toBe(255);
        expect(alpha[30 * 100 + 70]).toBe(255);
        expect(alpha[30 * 100 + 50]).toBe(0);
        expect(alpha[90 * 100 + 20]).toBe(0);
        expect(() => repairSelectionAlpha([], 100, 100)).toThrow('框选');
    });
    it('feathers only outside the object and corrects background tint without changing outside pixels', () => {
        const w = 40, h = 40, alpha = new Uint8ClampedArray(w * h);
        const source = pixels(w, h, [230, 220, 150, 255]);
        for (let y = 16; y < 24; y++) for (let x = 16; x < 24; x++) {
            const p = y * w + x; alpha[p] = 255; source.set([15, 20, 25, 255], p * 4);
        }
        const generated = pixels(w, h, [210, 204, 140, 255]);
        const { mask, distance } = repairMask(alpha, w, h, 2, 3);
        const result = blendRepairBackground(source, generated, alpha, mask, distance, 5);
        expect(mask[20 * w + 20]).toBe(255);
        expect(mask[20 * w + 13]).toBeGreaterThan(0); expect(mask[20 * w + 13]).toBeLessThan(255);
        expect([...result.subarray((20 * w + 20) * 4, (20 * w + 20) * 4 + 4)]).toEqual([230, 220, 150, 255]);
        for (let p = 0; p < alpha.length; p++) if (!mask[p]) expect(result.slice(p * 4, p * 4 + 4)).toEqual(source.slice(p * 4, p * 4 + 4));
    });
    it('rejects a no-op background even when the provider changes the global tint', () => {
        const w = 40, h = 40, alpha = new Uint8ClampedArray(w * h);
        const source = pixels(w, h, [220, 210, 120, 255]);
        for (let y = 17; y < 23; y++) for (let x = 17; x < 23; x++) { alpha[y * w + x] = 255; source.set([80, 70, 60, 255], (y * w + x) * 4); }
        const fake = source.map((value, i) => i % 4 === 3 ? value : value - 10);
        const { mask, distance } = repairMask(alpha, w, h, 2, 2);
        expect(() => blendRepairBackground(source, fake, alpha, mask, distance, 4)).toThrow('背景基本未变化');
    });
    it('rejects unfilled transparent holes and failed or malformed LLM reviews', () => {
        const alpha = new Uint8ClampedArray(100).fill(255), { mask, distance } = repairMask(alpha, 10, 10, 2, 2);
        expect(() => blendRepairBackground(pixels(10, 10, [0, 0, 0, 255]), pixels(10, 10, [90, 100, 120, 0]), alpha, mask, distance, 4)).toThrow('透明空洞');
        expect(() => parseRepairReview('{"passed":true,"remainingTargets":["黑猫"]}')).toThrow('检查未通过');
        expect(() => parseRepairReview('看起来不错')).toThrow('有效');
        expect(parseRepairReview('{"passed":true,"summary":"无残留","remainingTargets":[]}')).toBe('无残留');
    });
    it('keeps the same image point under the cursor across zooming and clamps zoom', () => {
        const before = { zoom: 2, x: 120, y: -60 }, cursor = { x: 230, y: 150 };
        const after = zoomRepairCamera(before, cursor, 1.8);
        expect((cursor.x - after.x) / after.zoom).toBeCloseTo((cursor.x - before.x) / before.zoom);
        expect((cursor.y - after.y) / after.zoom).toBeCloseTo((cursor.y - before.y) / before.zoom);
        expect(zoomRepairCamera(before, cursor, 100).zoom).toBe(16);
        expect(zoomRepairCamera(before, cursor, .001).zoom).toBe(.1);
    });
});
