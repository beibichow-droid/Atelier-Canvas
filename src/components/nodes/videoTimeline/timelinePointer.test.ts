import { describe, expect, it } from 'vitest';
import { screenDeltaToLocalX } from './timelinePointer';

describe('timeline pointer scale mapping', () => {
    it('keeps 1:1 mapping when the canvas is not zoomed', () => {
        expect(screenDeltaToLocalX(120, 800, 800)).toBe(120);
    });

    it('converts screen x back to local x when the canvas is scaled down', () => {
        // 画布 0.5x：屏幕上 60px 对应本地 120px
        expect(screenDeltaToLocalX(60, 400, 800)).toBe(120);
    });

    it('converts screen x back to local x when the canvas is scaled up', () => {
        // 画布 2x：屏幕上 240px 对应本地 120px
        expect(screenDeltaToLocalX(240, 1600, 800)).toBe(120);
    });

    it('falls back to the screen delta when sizes are invalid', () => {
        expect(screenDeltaToLocalX(40, 0, 800)).toBe(40);
        expect(screenDeltaToLocalX(40, 800, 0)).toBe(40);
    });
});
