import { describe, expect, it } from 'vitest';
import {
    clampSeedream50LiteFalBatch,
    clampSeedream50LiteFalPixelSize,
    isSeedream50LiteFalModel,
    normalizeSeedream50LiteFalNodeSettings,
    resolveSeedream50LiteFalImageSize,
    SEEDREAM_50_LITE_FAL_API_PATH,
    SEEDREAM_50_LITE_FAL_EDIT_API_PATH,
    SEEDREAM_50_LITE_FAL_MODEL_ID,
} from '../seedream50LiteFal';

describe('seedream50LiteFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isSeedream50LiteFalModel(SEEDREAM_50_LITE_FAL_MODEL_ID)).toBe(true);
        expect(isSeedream50LiteFalModel('seedream-5.0-api')).toBe(false);
        expect(isSeedream50LiteFalModel('qwen-image-3-fal')).toBe(false);
        expect(isSeedream50LiteFalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(SEEDREAM_50_LITE_FAL_API_PATH).toBe('bytedance/seedream/v5/lite/text-to-image');
        expect(SEEDREAM_50_LITE_FAL_EDIT_API_PATH).toBe('bytedance/seedream/v5/lite/edit');
    });

    it('maps Auto / 1:1 to auto_2K or auto_3K', () => {
        expect(resolveSeedream50LiteFalImageSize('Auto', '2K', false)).toBe('auto_2K');
        expect(resolveSeedream50LiteFalImageSize('Auto', '3K', false)).toBe('auto_3K');
        expect(resolveSeedream50LiteFalImageSize('1:1', '2K', true)).toBe('auto_2K');
        expect(resolveSeedream50LiteFalImageSize('1:1', '3K', true)).toBe('auto_3K');
        expect(resolveSeedream50LiteFalImageSize('Auto', '4K', false)).toBe('auto_2K');
    });

    it('maps Seedream 5.0 Lite pixel tables and clamps 21:9 3K into Fal bounds', () => {
        expect(resolveSeedream50LiteFalImageSize('16:9', '2K', false)).toEqual({ width: 2848, height: 1600 });
        expect(resolveSeedream50LiteFalImageSize('16:9', '2K', true)).toEqual({ width: 2560, height: 1440 });
        expect(resolveSeedream50LiteFalImageSize('9:16', '3K', false)).toEqual({ width: 2304, height: 4096 });
        const wide3k = resolveSeedream50LiteFalImageSize('21:9', '3K', false);
        expect(wide3k).toEqual(expect.objectContaining({
            width: expect.any(Number),
            height: expect.any(Number),
        }));
        if (typeof wide3k === 'object') {
            expect(wide3k.width).toBeLessThanOrEqual(4096);
            expect(wide3k.height).toBeLessThanOrEqual(4096);
            expect(wide3k.width * wide3k.height).toBeGreaterThanOrEqual(2560 * 1440);
        }
    });

    it('clamps oversized custom pixels while keeping aspect', () => {
        const clamped = clampSeedream50LiteFalPixelSize(4704, 2016);
        expect(clamped.width).toBe(4096);
        expect(clamped.height).toBeLessThanOrEqual(4096);
        expect(clamped.width * clamped.height).toBeGreaterThanOrEqual(2560 * 1440);
    });

    it('normalizes ratio, resolution, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, resolution: '4K' };
        normalizeSeedream50LiteFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('2K');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(clampSeedream50LiteFalBatch(0, 2)).toBe(2);
        expect(clampSeedream50LiteFalBatch('3')).toBe(3);
    });
});
