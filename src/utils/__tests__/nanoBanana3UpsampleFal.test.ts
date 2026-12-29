import { describe, expect, it } from 'vitest';
import {
    buildNanoBanana3UpsampleInput,
    isNanoBanana3UpsampleModel,
    NANO_BANANA_3_UPSAMPLE_API_PATH,
    NANO_BANANA_3_UPSAMPLE_MODEL_ID,
    normalizeNanoBanana3UpsampleOutputFormat,
    normalizeNanoBanana3UpsampleResolution,
} from '../nanoBanana3UpsampleFal';

describe('nanoBanana3UpsampleFal', () => {
    it('identifies the model and endpoint', () => {
        expect(isNanoBanana3UpsampleModel(NANO_BANANA_3_UPSAMPLE_MODEL_ID)).toBe(true);
        expect(isNanoBanana3UpsampleModel('seedvr2-upscale-image')).toBe(false);
        expect(NANO_BANANA_3_UPSAMPLE_API_PATH).toBe('google/nano-banana-3/upsample');
    });

    it('normalizes resolution and format to Fal enums', () => {
        expect(normalizeNanoBanana3UpsampleResolution('8k')).toBe('8K');
        expect(normalizeNanoBanana3UpsampleResolution('1K')).toBe('2K');
        expect(normalizeNanoBanana3UpsampleResolution(undefined)).toBe('2K');
        expect(normalizeNanoBanana3UpsampleOutputFormat('jpg')).toBe('jpeg');
        expect(normalizeNanoBanana3UpsampleOutputFormat('webp')).toBe('webp');
        expect(normalizeNanoBanana3UpsampleOutputFormat('bmp')).toBe('png');
    });

    it('builds the request body with defaults', () => {
        expect(buildNanoBanana3UpsampleInput({ imageUrls: ['https://a/x.png'] })).toEqual({
            image_urls: ['https://a/x.png'],
            resolution: '2K',
            output_format: 'png',
            sync_mode: false,
            safety_tolerance: '4',
        });
    });

    it('caps images at 14 and rejects empty input', () => {
        const urls = Array.from({ length: 20 }, (_, i) => `https://a/${i}.png`);
        expect(buildNanoBanana3UpsampleInput({ imageUrls: urls, resolution: '4K', safetyTolerance: '6' }))
            .toMatchObject({ resolution: '4K', safety_tolerance: '6' });
        expect(buildNanoBanana3UpsampleInput({ imageUrls: urls }).image_urls).toHaveLength(14);
        expect(() => buildNanoBanana3UpsampleInput({ imageUrls: [' '] })).toThrow();
    });
});
