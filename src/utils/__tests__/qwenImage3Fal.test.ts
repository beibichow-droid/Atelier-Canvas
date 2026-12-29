import { describe, expect, it } from 'vitest';
import {
    isQwenImage3FalModel,
    QWEN_IMAGE_3_FAL_API_PATH,
    QWEN_IMAGE_3_FAL_EDIT_API_PATH,
    QWEN_IMAGE_3_FAL_MODEL_ID,
    clampQwenImage3FalBatch,
    normalizeQwenImage3FalNodeSettings,
    resolveQwenImage3FalImageSize,
} from '../qwenImage3Fal';

describe('qwenImage3Fal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isQwenImage3FalModel(QWEN_IMAGE_3_FAL_MODEL_ID)).toBe(true);
        expect(isQwenImage3FalModel('qwen-image-edit')).toBe(false);
        expect(isQwenImage3FalModel('muse-image-fal')).toBe(false);
        expect(isQwenImage3FalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(QWEN_IMAGE_3_FAL_API_PATH).toBe('alibaba/qwen-image-3/text-to-image');
        expect(QWEN_IMAGE_3_FAL_EDIT_API_PATH).toBe('alibaba/qwen-image-3/edit');
    });

    it('maps Auto / ratio × 1K-2K to Fal image_size', () => {
        expect(resolveQwenImage3FalImageSize('Auto', 'Auto', false)).toBe('square_hd');
        expect(resolveQwenImage3FalImageSize('Auto', '1K', false)).toBe('square_hd');
        expect(resolveQwenImage3FalImageSize('Auto', '2K', false)).toEqual({ width: 2048, height: 2048 });
        expect(resolveQwenImage3FalImageSize('Auto', 'Auto', true)).toBeUndefined();
        expect(resolveQwenImage3FalImageSize('16:9', '1K', false)).toEqual({ width: 1024, height: 576 });
        expect(resolveQwenImage3FalImageSize('9:16', '2K', true)).toEqual({ width: 1152, height: 2048 });
        expect(resolveQwenImage3FalImageSize('4:5', 'Auto', false)).toBe('square_hd');
    });

    it('normalizes ratio, format, resolution, prompt expansion, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12 };
        normalizeQwenImage3FalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('Auto');
        expect(settings.gptImageOutputFormat).toBe('png');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(settings.promptExtend).toBe(true);
        expect(clampQwenImage3FalBatch(0, 2)).toBe(2);
        expect(clampQwenImage3FalBatch('3')).toBe(3);
    });
});
