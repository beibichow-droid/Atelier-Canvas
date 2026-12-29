import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import {
    clampSeedream55FalBatch,
    clampSeedream55FalPixelSize,
    isSeedream55FalModel,
    normalizeSeedream55FalNodeSettings,
    resolveSeedream55FalApiPath,
    resolveSeedream55FalImageSize,
    SEEDREAM_55_FAL_API_PATH,
    SEEDREAM_55_FAL_ASPECT_RATIOS,
    SEEDREAM_55_FAL_EDIT_API_PATH,
    SEEDREAM_55_FAL_MODEL_ID,
    SEEDREAM_55_FAL_RESOLUTIONS,
} from '../seedream55Fal';
import { lookupModelAssetCapability } from '../modelAssetTransport/modelAssetCapability';
import { resolveGenModelChannel } from '../genModelChannel';

describe('seedream55Fal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isSeedream55FalModel(SEEDREAM_55_FAL_MODEL_ID)).toBe(true);
        expect(isSeedream55FalModel('seedream-5.5-soon')).toBe(false);
        expect(isSeedream55FalModel('seedream-5.0-pro-fal')).toBe(false);
        expect(isSeedream55FalModel('seedream-5.0-lite-fal')).toBe(false);
        expect(isSeedream55FalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(SEEDREAM_55_FAL_API_PATH).toBe('bytedance/seedream/v5.5/text-to-image');
        expect(SEEDREAM_55_FAL_EDIT_API_PATH).toBe('bytedance/seedream/v5.5/edit');
        expect(resolveSeedream55FalApiPath(false)).toBe(SEEDREAM_55_FAL_API_PATH);
        expect(resolveSeedream55FalApiPath(true)).toBe(SEEDREAM_55_FAL_EDIT_API_PATH);
        const config = DEFAULT_API_CONFIGS.find(c => c.id === SEEDREAM_55_FAL_MODEL_ID);
        expect(config).toMatchObject({
            type: 'Image',
            provider: 'Seedream 5.5 - Fal',
            modelName: SEEDREAM_55_FAL_API_PATH,
            key: '',
            resolutions: [...SEEDREAM_55_FAL_RESOLUTIONS],
        });
        expect(legacyDefaults.find(c => c.id === SEEDREAM_55_FAL_MODEL_ID)).toEqual(config);
        expect(lookupModelAssetCapability(SEEDREAM_55_FAL_MODEL_ID)?.modelId).toBe(SEEDREAM_55_FAL_MODEL_ID);
        expect(resolveGenModelChannel({ id: SEEDREAM_55_FAL_MODEL_ID, provider: 'Seedream 5.5 - Fal' })).toBe('fal');
    });

    it('maps Auto / 1:1 to auto_1K, auto_1.5K or auto_2K', () => {
        expect(resolveSeedream55FalImageSize('Auto', '2K', false)).toBe('auto_2K');
        expect(resolveSeedream55FalImageSize('Auto', '1.5K', false)).toBe('auto_1.5K');
        expect(resolveSeedream55FalImageSize('Auto', '1K', false)).toBe('auto_1K');
        expect(resolveSeedream55FalImageSize('1:1', '2K', true)).toBe('auto_2K');
        expect(resolveSeedream55FalImageSize('1:1', '1.5K', true)).toBe('auto_1.5K');
        expect(resolveSeedream55FalImageSize('Auto', '4K', false)).toBe('auto_2K');
    });

    it('maps Seedream 5.5 pixel tables inside the documented area', () => {
        expect(resolveSeedream55FalImageSize('16:9', '1K', false)).toEqual({ width: 1424, height: 800 });
        expect(resolveSeedream55FalImageSize('16:9', '1.5K', false)).toEqual({ width: 2136, height: 1200 });
        expect(resolveSeedream55FalImageSize('16:9', '2K', true)).toEqual({ width: 2816, height: 1584 });
        const wide2k = resolveSeedream55FalImageSize('21:9', '2K', false);
        expect(wide2k).toEqual(expect.objectContaining({
            width: expect.any(Number),
            height: expect.any(Number),
        }));
        if (typeof wide2k === 'object') {
            expect(wide2k.width * wide2k.height).toBeLessThanOrEqual(4_624_220);
            expect(wide2k.width * wide2k.height).toBeGreaterThanOrEqual(921_600);
            expect(wide2k.width / wide2k.height).toBeCloseTo(21 / 9, 2);
        }
    });

    it('clamps undersized custom sizes up to Fal min area', () => {
        const clamped = clampSeedream55FalPixelSize(800, 600);
        expect(clamped.width * clamped.height).toBeGreaterThanOrEqual(921_600);
        expect(clamped.width * clamped.height).toBeLessThanOrEqual(4_624_220);
        expect(clamped.width / clamped.height).toBeCloseTo(4 / 3, 2);
    });

    it('exposes Seedream 5.5 Fal ratios and 1K / 1.5K / 2K resolutions', () => {
        expect(getRatiosForModel(SEEDREAM_55_FAL_MODEL_ID)).toEqual([...SEEDREAM_55_FAL_ASPECT_RATIOS]);
        expect(getResolutionsForModel(SEEDREAM_55_FAL_MODEL_ID)).toEqual([...SEEDREAM_55_FAL_RESOLUTIONS]);
    });

    it('normalizes ratio, resolution, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, resolution: '4K' };
        normalizeSeedream55FalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('2K');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(clampSeedream55FalBatch(0, 2)).toBe(2);
        expect(clampSeedream55FalBatch('3')).toBe(3);
    });
});
