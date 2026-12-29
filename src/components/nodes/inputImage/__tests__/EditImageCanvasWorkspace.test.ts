import { describe, expect, it } from 'vitest';
import { getEditImageFrameLayout } from '../EditImageCanvasWorkspace';

describe('getEditImageFrameLayout', () => {
    it('keeps the original image size at scale 1 and expands the outer frame with scale', () => {
        const base = getEditImageFrameLayout(400, 300, 1600, 1200, 1, 1);
        expect(base.frameWidth).toBeCloseTo(base.baseWidth, 5);
        expect(base.frameHeight).toBeCloseTo(base.baseHeight, 5);
        expect(base.baseWidth / base.baseHeight).toBeCloseTo(4 / 3, 5);

        const expanded = getEditImageFrameLayout(400, 300, 1600, 1200, 1.5, 2);
        expect(expanded.frameWidth).toBeCloseTo(base.baseWidth * 1.5, 5);
        expect(expanded.frameHeight).toBeCloseTo(base.baseHeight * 2, 5);
        expect(expanded.baseWidth).toBeCloseTo(base.baseWidth, 5);
        expect(expanded.baseHeight).toBeCloseTo(base.baseHeight, 5);
    });

    it('fits a portrait image inside the node box the same way cover layout does', () => {
        const size = getEditImageFrameLayout(320, 480, 900, 1600, 1, 1);
        expect(size.baseWidth).toBeLessThanOrEqual(320);
        expect(size.baseHeight).toBeLessThanOrEqual(480);
        expect(size.baseWidth / size.baseHeight).toBeCloseTo(9 / 16, 5);
    });

    it('keeps a usable frame on compact nodes', () => {
        const size = getEditImageFrameLayout(180, 160, 1024, 1024, 1, 1);
        expect(size.baseWidth).toBeGreaterThan(0);
        expect(size.baseHeight).toBeGreaterThan(0);
        expect(size.frameWidth).toBe(size.baseWidth);
        expect(size.frameHeight).toBe(size.baseHeight);
    });
});
