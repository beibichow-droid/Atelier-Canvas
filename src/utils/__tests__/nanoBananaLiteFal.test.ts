import { expect, it } from 'vitest';
import { GEMINI_IMAGE_RATIOS } from '../../config/api.constants';
import {
    GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
    isGemini31FlashLiteImageFalModel,
    normalizeGemini31FlashLiteImageFalNodeSettings,
    resolveGemini31FlashLiteImageFalAspectRatio,
} from '../nanoBananaLiteFal';

it('identifies Lite Fal and normalizes like canvas Nano Banana 2 Lite', () => {
    expect(isGemini31FlashLiteImageFalModel(GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID)).toBe(true);
    expect(isGemini31FlashLiteImageFalModel('gemini-3.1-flash-lite-image')).toBe(false);
    expect(isGemini31FlashLiteImageFalModel('gemini-3.1-flash-image-preview-fal')).toBe(false);

    const settings: Record<string, unknown> = {
        ratio: '7:3',
        resolution: '4K',
        batchSize: 9,
    };
    normalizeGemini31FlashLiteImageFalNodeSettings(settings);
    expect(settings.ratio).toBe('Auto');
    expect(settings.resolution).toBe('1K');
    expect(settings.batchSize).toBe(4);
    expect(settings.batchCount).toBe(4);
    expect(settings.gptImageOutputFormat).toBe('png');
    expect(settings.falSafetyTolerance).toBe('4');

    settings.ratio = '8:1';
    normalizeGemini31FlashLiteImageFalNodeSettings(settings);
    expect(GEMINI_IMAGE_RATIOS).toContain('8:1');
    expect(settings.ratio).toBe('8:1');
});

it('maps Auto ratio to fal auto', () => {
    expect(resolveGemini31FlashLiteImageFalAspectRatio('Auto')).toBe('auto');
    expect(resolveGemini31FlashLiteImageFalAspectRatio('9:16')).toBe('9:16');
});
