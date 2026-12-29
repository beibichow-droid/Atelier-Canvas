import { describe, expect, it } from 'vitest';
import {
    FIBO_2_GENERATE_FAL_API_PATH,
    FIBO_2_GENERATE_FAL_MODEL_ID,
    clampFibo2GenerateFalBatch,
    isFibo2GenerateFalModel,
    normalizeFibo2GenerateFalNodeSettings,
    resolveFibo2GenerateFalAspectRatio,
    resolveFibo2GenerateFalSeed,
    resolveFibo2GenerateFalStyle,
} from '../fibo2GenerateFal';

describe('fibo2GenerateFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isFibo2GenerateFalModel(FIBO_2_GENERATE_FAL_MODEL_ID)).toBe(true);
        expect(isFibo2GenerateFalModel('bria-fibo-edit-1.5-edit-fal')).toBe(false);
        expect(isFibo2GenerateFalModel('muse-image-fal')).toBe(false);
        expect(isFibo2GenerateFalModel('')).toBe(false);
    });

    it('uses the official Fal endpoint id', () => {
        expect(FIBO_2_GENERATE_FAL_API_PATH).toBe('bria/fibo-2/generate');
    });

    it('maps unknown ratios to 1:1 and keeps documented ones', () => {
        expect(resolveFibo2GenerateFalAspectRatio('Auto')).toBe('1:1');
        expect(resolveFibo2GenerateFalAspectRatio('')).toBe('1:1');
        expect(resolveFibo2GenerateFalAspectRatio('16:9')).toBe('16:9');
        expect(resolveFibo2GenerateFalAspectRatio('9:21')).toBe('9:21');
        expect(resolveFibo2GenerateFalAspectRatio('5:1')).toBe('5:1');
    });

    it('accepts only the documented styles', () => {
        expect(resolveFibo2GenerateFalStyle('Kodak Film')).toBe('Kodak Film');
        expect(resolveFibo2GenerateFalStyle('')).toBeUndefined();
        expect(resolveFibo2GenerateFalStyle('oil')).toBeUndefined();
    });

    it('keeps a valid seed and randomizes when unset', () => {
        expect(resolveFibo2GenerateFalSeed(7)).toBe(7);
        expect(resolveFibo2GenerateFalSeed(5555)).toBe(5555);
        const random = resolveFibo2GenerateFalSeed('');
        expect(random).toBeGreaterThanOrEqual(0);
        expect(random).toBeLessThanOrEqual(2147483647);
        expect(resolveFibo2GenerateFalSeed(-1)).toBeGreaterThanOrEqual(0);
    });

    it('normalizes ratio, style, and 1/2/4 batch', () => {
        const settings: Record<string, unknown> = {
            ratio: 'Auto',
            fiboStyle: 'nope',
            batchSize: 9,
            resolution: '2K',
        };
        normalizeFibo2GenerateFalNodeSettings(settings);
        expect(settings.ratio).toBe('1:1');
        expect(settings.fiboStyle).toBe('');
        expect(settings.batchSize).toBe(1);
        expect(settings.batchCount).toBe(1);
        expect(settings.resolution).toBeUndefined();
        expect(settings.falSyncMode).toBe(false);
        expect(clampFibo2GenerateFalBatch(4, 9)).toBe(4);
    });
});
