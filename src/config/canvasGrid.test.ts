import { describe, expect, it } from 'vitest';
import { clampCanvasGridDotSize, formatCanvasGridDotSizeLabel } from './canvasGrid';

describe('canvas grid dot size', () => {
    it('preserves continuous values through repeated normalization', () => {
        for (const value of [0.51, 0.73642, 1.23456, 5.999]) {
            expect(clampCanvasGridDotSize(clampCanvasGridDotSize(value))).toBe(value);
        }
    });

    it('keeps the existing bounds and invalid-value fallback', () => {
        expect(clampCanvasGridDotSize(0.1)).toBe(0.5);
        expect(clampCanvasGridDotSize(8)).toBe(6);
        expect(clampCanvasGridDotSize(Number.NaN)).toBe(0.5);
    });

    it('limits label precision without trailing zeroes', () => {
        expect(formatCanvasGridDotSizeLabel(0.73642)).toBe('0.74px');
        expect(formatCanvasGridDotSizeLabel(0.5)).toBe('0.5px');
        expect(formatCanvasGridDotSizeLabel(2)).toBe('2px');
    });
});
