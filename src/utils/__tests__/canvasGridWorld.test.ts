import { describe, expect, it } from 'vitest';
import {
    CANVAS_GRID_DOT_SIZE_DEFAULT,
    CANVAS_GRID_SPACING_DEFAULT,
    CANVAS_SNAP_GRID_SIZE,
} from '../../config/canvasGrid';
import {
    applyCanvasGridPan,
    computeCanvasGridOpacity,
    getCanvasGridDotColor,
    getCanvasGridDotCssColor,
    registerCanvasGridPanApplier,
} from '../canvasGridWorld';

describe('qiaodomayi-style canvas grid', () => {
    it('uses the reference world-space spacing and dot radius', () => {
        expect(CANVAS_GRID_SPACING_DEFAULT).toBe(20);
        expect(CANVAS_GRID_DOT_SIZE_DEFAULT).toBe(0.5);
        expect(CANVAS_SNAP_GRID_SIZE).toBe(15);
    });

    it('keeps opacity stable and lets geometry create the low-zoom fade', () => {
        expect(computeCanvasGridOpacity(2)).toBe(1);
        expect(computeCanvasGridOpacity(0.99)).toBe(1);
        expect(computeCanvasGridOpacity(0.15)).toBe(1);
        expect(computeCanvasGridOpacity(0)).toBe(0);
    });

    it('uses dark dots and the light XYFlow dot color', () => {
        expect(getCanvasGridDotColor(true, 1)).toEqual([1, 1, 1, 0.3]);
        expect(getCanvasGridDotCssColor(true, 1)).toBe('rgba(255, 255, 255, 0.3)');
        expect(getCanvasGridDotCssColor(false, 1)).toBe('rgba(145, 145, 154, 1)');
    });

    it('applies pan origin through the registered grid applier', () => {
        let last: { x: number; y: number } | null = null;
        registerCanvasGridPanApplier((x, y) => {
            last = { x, y };
        });
        applyCanvasGridPan(12.5, -8);
        expect(last).toEqual({ x: 12.5, y: -8 });
        registerCanvasGridPanApplier(null);
        last = null;
        applyCanvasGridPan(1, 1);
        expect(last).toBeNull();
    });
});
