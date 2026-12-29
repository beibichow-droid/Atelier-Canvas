import { describe, expect, it } from 'vitest';
import { actionSourceFrameRects, clearActionBackground } from './characterActionFrames';
import { actionPages, CHARACTER_ACTIONS } from './characterActions';

describe('generated action frame pixels', () => {
    it('removes connected dark key fringes, unmixes soft edges and preserves enclosed green details', () => {
        const size = 9, pixels = new Uint8ClampedArray(size * size * 4);
        const put = (x: number, y: number, color: number[]) => pixels.set(color, (y * size + x) * 4);
        const at = (x: number, y: number) => Array.from(pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 4));
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) put(x, y, [0, 255, 0, 255]);
        for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) put(x, y, [0, 150, 0, 255]);
        for (let y = 2; y < 7; y++) for (let x = 2; x < 7; x++) put(x, y, [45, 60, 95, 255]);
        put(2, 4, [30, 160, 30, 255]); put(3, 4, [40, 120, 40, 255]); put(5, 5, [0, 255, 0, 255]);
        clearActionBackground(pixels, size, size, [0, 255, 0]);
        expect(at(0, 0)[3]).toBe(0); expect(at(1, 4)[3]).toBe(0);
        const edge = at(2, 4);
        expect(edge[3]).toBeGreaterThan(0); expect(edge[3]).toBeLessThan(255); expect(Math.abs(edge[1] - edge[0])).toBeLessThanOrEqual(1);
        expect(at(3, 4)[1]).toBe(at(3, 4)[0]);
        expect(at(5, 5)).toEqual([0, 255, 0, 255]); expect(at(4, 2)).toEqual([45, 60, 95, 255]);
    });
    it('keeps existing transparency and handles neutral keys without eroding the subject', () => {
        const pixels = new Uint8ClampedArray(5 * 5 * 4).fill(255);
        for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) pixels.set([30, 40, 50, 255], (y * 5 + x) * 4);
        pixels.set([255, 255, 255, 255], 12 * 4);
        clearActionBackground(pixels, 5, 5, [255, 255, 255]);
        expect(pixels[3]).toBe(0); expect(pixels[12 * 4 + 3]).toBe(255); expect(pixels[6 * 4 + 3]).toBe(255);
        const transparent = new Uint8ClampedArray(5 * 5 * 4);
        transparent.set([0, 255, 0, 160], 12 * 4);
        const original = transparent.slice();
        clearActionBackground(transparent, 5, 5, [0, 255, 0]);
        expect(transparent).toEqual(original);
    });
    it('uses the actual empty bands with outer margins, keeping a shared origin instead of centering each frame', () => {
        const size = 120, pixels = new Uint8ClampedArray(size * size * 4), page = actionPages(CHARACTER_ACTIONS[0])[0];
        for (const [row, count] of page.counts.entries()) for (let col = 0; col < count; col++) {
            for (let y = 24 + row * 24; y < 36 + row * 24; y++) for (let x = 27 + col * 24; x < 35 + col * 24; x++) pixels.set([50, 80, 130, 255], (y * size + x) * 4);
        }
        const frames = actionSourceFrameRects(pixels, size, size, page);
        expect(frames.map(row => row.length)).toEqual([2, 2, 1]);
        expect(frames[0][0]).toEqual({ x: 19, y: 18, width: 24, height: 24 });
        expect(frames[0][1].x - frames[0][0].x).toBe(24);
        expect(frames[2][0].y - frames[0][0].y).toBe(48);
    });
    it('falls back to the declared grid when noise or connected frames make detection ambiguous', () => {
        const pixels = new Uint8ClampedArray(120 * 120 * 4).fill(255), page = actionPages(CHARACTER_ACTIONS[0])[0];
        expect(actionSourceFrameRects(pixels, 120, 120, page)[1][0]).toEqual({ x: 0, y: 40, width: 40, height: 40 });
    });
});
