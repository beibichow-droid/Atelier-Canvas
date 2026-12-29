import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import {
    clampSeedream50ProFalBatch,
    clampSeedream50ProFalPixelSize,
    isSeedream50ProFalModel,
    isSeedream50ProUsFalModel,
    normalizeSeedream50ProFalNodeSettings,
    resolveSeedream50ProFalApiPath,
    resolveSeedream50ProFalImageSize,
    SEEDREAM_50_PRO_FAL_API_PATH,
    SEEDREAM_50_PRO_FAL_ASPECT_RATIOS,
    SEEDREAM_50_PRO_FAL_EDIT_API_PATH,
    SEEDREAM_50_PRO_FAL_MODEL_ID,
    SEEDREAM_50_PRO_FAL_RESOLUTIONS,
    SEEDREAM_50_PRO_US_FAL_API_PATH,
    SEEDREAM_50_PRO_US_FAL_EDIT_API_PATH,
    SEEDREAM_50_PRO_US_FAL_MODEL_ID,
} from '../seedream50ProFal';

describe('seedream50ProFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isSeedream50ProFalModel(SEEDREAM_50_PRO_FAL_MODEL_ID)).toBe(true);
        expect(isSeedream50ProFalModel(SEEDREAM_50_PRO_US_FAL_MODEL_ID)).toBe(true);
        expect(isSeedream50ProUsFalModel(SEEDREAM_50_PRO_US_FAL_MODEL_ID)).toBe(true);
        expect(isSeedream50ProUsFalModel(SEEDREAM_50_PRO_FAL_MODEL_ID)).toBe(false);
        expect(isSeedream50ProFalModel('seedream-5.0-pro')).toBe(false);
        expect(isSeedream50ProFalModel('seedream-5.0-pro-api')).toBe(false);
        expect(isSeedream50ProFalModel('seedream-5.0-lite-fal')).toBe(false);
        expect(isSeedream50ProFalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(SEEDREAM_50_PRO_FAL_API_PATH).toBe('bytedance/seedream/v5/pro/text-to-image');
        expect(SEEDREAM_50_PRO_FAL_EDIT_API_PATH).toBe('bytedance/seedream/v5/pro/edit');
        expect(resolveSeedream50ProFalApiPath(SEEDREAM_50_PRO_FAL_MODEL_ID, false)).toBe(SEEDREAM_50_PRO_FAL_API_PATH);
        expect(resolveSeedream50ProFalApiPath(SEEDREAM_50_PRO_FAL_MODEL_ID, true)).toBe(SEEDREAM_50_PRO_FAL_EDIT_API_PATH);
        expect(resolveSeedream50ProFalApiPath(SEEDREAM_50_PRO_US_FAL_MODEL_ID, false)).toBe(SEEDREAM_50_PRO_US_FAL_API_PATH);
        expect(resolveSeedream50ProFalApiPath(SEEDREAM_50_PRO_US_FAL_MODEL_ID, true)).toBe(SEEDREAM_50_PRO_US_FAL_EDIT_API_PATH);
        expect(SEEDREAM_50_PRO_US_FAL_EDIT_API_PATH).toBe('bytedance/seedream/v5/pro/us/edit');
        const config = DEFAULT_API_CONFIGS.find(c => c.id === SEEDREAM_50_PRO_US_FAL_MODEL_ID);
        expect(config).toMatchObject({
            type: 'Image',
            provider: 'Seedream 5.0 Pro US - Fal',
            modelName: SEEDREAM_50_PRO_US_FAL_API_PATH,
            key: '',
        });
        expect(legacyDefaults.find(c => c.id === SEEDREAM_50_PRO_US_FAL_MODEL_ID)).toEqual(config);
    });

    it('maps Auto / 1:1 to auto_1K or auto_2K', () => {
        expect(resolveSeedream50ProFalImageSize('Auto', '2K', false)).toBe('auto_2K');
        expect(resolveSeedream50ProFalImageSize('Auto', '1K', false)).toBe('auto_1K');
        expect(resolveSeedream50ProFalImageSize('1:1', '2K', true)).toBe('auto_2K');
        expect(resolveSeedream50ProFalImageSize('1:1', '1K', true)).toBe('auto_1K');
        expect(resolveSeedream50ProFalImageSize('Auto', '3K', false)).toBe('auto_2K');
    });

    it('maps Seedream 5.0 Pro pixel tables and clamps oversized 2K into Fal area', () => {
        expect(resolveSeedream50ProFalImageSize('16:9', '1K', false)).toEqual({ width: 1424, height: 800 });
        expect(resolveSeedream50ProFalImageSize('3:2', '2K', true)).toEqual({ width: 2496, height: 1664 });
        const wide2k = resolveSeedream50ProFalImageSize('16:9', '2K', false);
        expect(wide2k).toEqual(expect.objectContaining({
            width: expect.any(Number),
            height: expect.any(Number),
        }));
        if (typeof wide2k === 'object') {
            expect(wide2k.width * wide2k.height).toBeLessThanOrEqual(2048 * 2048);
            expect(wide2k.width * wide2k.height).toBeGreaterThanOrEqual(1024 * 1024);
            expect(wide2k.width / wide2k.height).toBeCloseTo(16 / 9, 2);
        }
    });

    it('clamps undersized official 1K 4:3 up to Fal min area', () => {
        const clamped = clampSeedream50ProFalPixelSize(1152, 864);
        expect(clamped.width * clamped.height).toBeGreaterThanOrEqual(1024 * 1024);
        expect(clamped.width * clamped.height).toBeLessThanOrEqual(2048 * 2048);
        expect(clamped.width / clamped.height).toBeCloseTo(4 / 3, 2);
    });

    it('exposes the same ratio / resolution UI as official Seedream 5.0 Pro', () => {
        expect(getRatiosForModel(SEEDREAM_50_PRO_FAL_MODEL_ID)).toEqual([...SEEDREAM_50_PRO_FAL_ASPECT_RATIOS]);
        // 两个渠道的可选比例一致即可；菜单顺序各自沿用。
        expect([...getRatiosForModel(SEEDREAM_50_PRO_FAL_MODEL_ID)].sort()).toEqual([...getRatiosForModel('seedream-5.0-pro')].sort());
        expect(getResolutionsForModel(SEEDREAM_50_PRO_FAL_MODEL_ID)).toEqual([...SEEDREAM_50_PRO_FAL_RESOLUTIONS]);
        expect(getRatiosForModel(SEEDREAM_50_PRO_US_FAL_MODEL_ID)).toEqual([...SEEDREAM_50_PRO_FAL_ASPECT_RATIOS]);
        expect(getResolutionsForModel(SEEDREAM_50_PRO_US_FAL_MODEL_ID)).toEqual([...SEEDREAM_50_PRO_FAL_RESOLUTIONS]);
        // 官方额外有 1.5K；Fal image_size 只有 auto_1K / auto_2K，因此只要求 Fal 档位都在官方里。
        expect(getResolutionsForModel('seedream-5.0-pro')).toEqual(expect.arrayContaining(getResolutionsForModel(SEEDREAM_50_PRO_FAL_MODEL_ID)));
    });

    it('keeps US 2K 16:9 inside the documented pixel budget without the CN clamp', () => {
        expect(resolveSeedream50ProFalImageSize('16:9', '2K', true, SEEDREAM_50_PRO_US_FAL_MODEL_ID))
            .toEqual({ width: 2816, height: 1584 });
    });

    it('normalizes ratio, resolution, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, resolution: '4K' };
        normalizeSeedream50ProFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('2K');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(clampSeedream50ProFalBatch(0, 2)).toBe(2);
        expect(clampSeedream50ProFalBatch('3')).toBe(3);
    });
});
