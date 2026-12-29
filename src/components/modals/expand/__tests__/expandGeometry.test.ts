import { describe, expect, it } from 'vitest';
import {
    clampExpandScale,
    expandPresetHasExpansion,
    getExpandPresetScales,
    getExpandRequestRatio,
    isExpandScaleAvailable,
    listVisibleExpandRatioPills,
} from '../expandGeometry';

describe('expandGeometry', () => {
    it('keeps the default original-ratio frame at 1.5x', () => {
        expect(getExpandPresetScales(400, 300, 'original')).toEqual({ scaleW: 1.5, scaleH: 1.5 });
    });

    it('applies 2x / 3x only on the original ratio', () => {
        expect(getExpandPresetScales(400, 300, 'original', 2)).toEqual({ scaleW: 2, scaleH: 2 });
        expect(getExpandPresetScales(400, 300, 'original', 3)).toEqual({ scaleW: 3, scaleH: 3 });
        const fixed = getExpandPresetScales(400, 300, '16:9', 3);
        expect(fixed.scaleW).not.toBe(3);
        expect(fixed.scaleH).toBe(1);
        expect((400 * fixed.scaleW) / (300 * fixed.scaleH)).toBeCloseTo(16 / 9, 2);
    });

    it('creates an exact landscape preset without cropping a portrait source', () => {
        const scales = getExpandPresetScales(300, 600, '16:9');
        const width = 300 * scales.scaleW;
        const height = 600 * scales.scaleH;
        expect(width).toBeGreaterThanOrEqual(300);
        expect(height).toBeGreaterThanOrEqual(600);
        expect(width / height).toBeCloseTo(16 / 9, 2);
    });

    it('hides ratio pills that would not expand the source', () => {
        expect(expandPresetHasExpansion(512, 512, '1:1')).toBe(false);
        expect(expandPresetHasExpansion(512, 512, 'original', 1.5)).toBe(true);
        const labels = listVisibleExpandRatioPills(512, 512).map((item) => item.value);
        expect(labels).toContain('original');
        expect(labels).not.toContain('1:1');
    });

    it('disables scale except on the original ratio', () => {
        expect(isExpandScaleAvailable('original')).toBe(true);
        expect(isExpandScaleAvailable('16:9')).toBe(false);
        expect(isExpandScaleAvailable('custom')).toBe(false);
    });

    it('uses Auto for freely dragged frames and a ratio for fixed presets', () => {
        expect(getExpandRequestRatio('custom')).toBe('Auto');
        expect(getExpandRequestRatio('original')).toBe('Auto');
        expect(getExpandRequestRatio('21:9')).toBe('21:9');
    });

    it('limits manual resizing to the supported range', () => {
        expect(clampExpandScale(0.2)).toBe(1);
        expect(clampExpandScale(8)).toBe(5);
    });
});

