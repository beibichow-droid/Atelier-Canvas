import { describe, expect, it } from 'vitest';
import { isGptImageBackgroundUiModel } from '../gptImage2OfficialSize';
import {
    GPT_IMAGE_25_FLARE_FAL_API_PATH,
    GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH,
    GPT_IMAGE_25_FLARE_FAL_MODEL_ID,
    GPT_IMAGE_25_SUNBURST_FAL_API_PATH,
    GPT_IMAGE_25_SUNBURST_FAL_EDIT_API_PATH,
    GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID,
    GPT_IMAGE_2_FAL_API_PATH,
    GPT_IMAGE_2_FAL_EDIT_API_PATH,
    GPT_IMAGE_2_FAL_MODEL_ID,
    isAnyGptImageFalModel,
    isGptImage25FalModel,
    isGptImage2FalModel,
    normalizeGptImage25FalNodeSettings,
    resolveGptImage2FalApiImageSize,
    resolveGptImageFalApiPath,
    resolveGptImageFalBackground,
    resolveGptImageFalQuality,
} from '../gptImage2Fal';

describe('gptImage25Fal', () => {
    it('identifies Sunburst / Flare Fal as 2.5 Fal, not GPT Image 2 Fal', () => {
        expect(isGptImage25FalModel(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID)).toBe(true);
        expect(isGptImage25FalModel(GPT_IMAGE_25_FLARE_FAL_MODEL_ID)).toBe(true);
        expect(isGptImage25FalModel(GPT_IMAGE_2_FAL_MODEL_ID)).toBe(false);
        expect(isGptImage2FalModel(GPT_IMAGE_25_FLARE_FAL_MODEL_ID)).toBe(false);
        expect(isAnyGptImageFalModel(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID)).toBe(true);
        expect(isAnyGptImageFalModel(GPT_IMAGE_2_FAL_MODEL_ID)).toBe(true);
    });

    it('routes one canvas model to t2i or edit without a mode switch', () => {
        expect(resolveGptImageFalApiPath(GPT_IMAGE_25_FLARE_FAL_MODEL_ID, false)).toBe(
            GPT_IMAGE_25_FLARE_FAL_API_PATH,
        );
        expect(resolveGptImageFalApiPath(GPT_IMAGE_25_FLARE_FAL_MODEL_ID, true)).toBe(
            GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH,
        );
        expect(resolveGptImageFalApiPath(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID, false)).toBe(
            GPT_IMAGE_25_SUNBURST_FAL_API_PATH,
        );
        expect(resolveGptImageFalApiPath(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID, true)).toBe(
            GPT_IMAGE_25_SUNBURST_FAL_EDIT_API_PATH,
        );
        expect(resolveGptImageFalApiPath(GPT_IMAGE_2_FAL_MODEL_ID, false)).toBe(GPT_IMAGE_2_FAL_API_PATH);
        expect(resolveGptImageFalApiPath(GPT_IMAGE_2_FAL_MODEL_ID, true)).toBe(GPT_IMAGE_2_FAL_EDIT_API_PATH);
    });

    it('keeps 2.5 quality / background defaults aligned with canvas 2.5', () => {
        expect(resolveGptImageFalQuality(GPT_IMAGE_25_FLARE_FAL_MODEL_ID)).toBe('auto');
        expect(resolveGptImageFalQuality(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID, 'xhigh')).toBe('xhigh');
        expect(resolveGptImageFalQuality(GPT_IMAGE_2_FAL_MODEL_ID)).toBe('high');
        expect(resolveGptImageFalBackground(GPT_IMAGE_25_FLARE_FAL_MODEL_ID, 'transparent')).toBe(
            'transparent',
        );
        expect(resolveGptImageFalBackground(GPT_IMAGE_2_FAL_MODEL_ID, 'transparent')).toBeUndefined();
        expect(isGptImageBackgroundUiModel(GPT_IMAGE_25_FLARE_FAL_MODEL_ID)).toBe(true);
        expect(isGptImageBackgroundUiModel(GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID)).toBe(true);
        expect(isGptImageBackgroundUiModel(GPT_IMAGE_2_FAL_MODEL_ID)).toBe(false);
        expect(isGptImageBackgroundUiModel('gpt-image-2.5-flare')).toBe(true);
    });

    it('allows Auto image_size for 2.5 text-to-image', () => {
        const settings = { gptImage2AspectRatio: '1:1', gptImage2Resolution: 'auto' };
        expect(resolveGptImage2FalApiImageSize(settings, { isEdit: false, allowAutoT2i: true })).toBe(
            'auto',
        );
        expect(resolveGptImage2FalApiImageSize(settings, { isEdit: false })).toEqual({
            width: 1360,
            height: 1024,
        });
        expect(resolveGptImage2FalApiImageSize(settings, { isEdit: true })).toBe('auto');
    });

    it('normalizes 2.5 Fal node settings to official 2.5 quality and batch range', () => {
        const settings: Record<string, unknown> = { batchSize: 12 };
        normalizeGptImage25FalNodeSettings(settings);
        expect(settings.gptImageQuality).toBe('auto');
        expect(settings.gptImageBackground).toBe('auto');
        expect(settings.batchSize).toBe(10);
        expect(settings.gptImageOutputFormat).toBe('png');
    });
});
