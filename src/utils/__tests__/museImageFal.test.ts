import { describe, expect, it } from 'vitest';
import {
    isMuseImageFalModel,
    MUSE_IMAGE_FAL_API_PATH,
    MUSE_IMAGE_FAL_EDIT_API_PATH,
    MUSE_IMAGE_FAL_MODEL_ID,
    normalizeMuseImageFalNodeSettings,
    resolveMuseImageFalAspectRatio,
} from '../museImageFal';

describe('museImageFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isMuseImageFalModel(MUSE_IMAGE_FAL_MODEL_ID)).toBe(true);
        expect(isMuseImageFalModel('gpt-image-2-fal')).toBe(false);
        expect(isMuseImageFalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(MUSE_IMAGE_FAL_API_PATH).toBe('meta/muse-image/text-to-image');
        expect(MUSE_IMAGE_FAL_EDIT_API_PATH).toBe('meta/muse-image/edit');
    });

    it('omits aspect_ratio when Auto so Muse chooses dimensions', () => {
        expect(resolveMuseImageFalAspectRatio('Auto')).toBeUndefined();
        expect(resolveMuseImageFalAspectRatio('auto')).toBeUndefined();
        expect(resolveMuseImageFalAspectRatio('')).toBeUndefined();
        expect(resolveMuseImageFalAspectRatio('16:9')).toBe('16:9');
        expect(resolveMuseImageFalAspectRatio('9:21')).toBe('9:21');
        expect(resolveMuseImageFalAspectRatio('4:5')).toBeUndefined();
    });

    it('normalizes ratio, format, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12 };
        normalizeMuseImageFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.gptImageOutputFormat).toBe('png');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
    });
});
