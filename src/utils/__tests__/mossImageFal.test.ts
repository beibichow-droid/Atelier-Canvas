import { describe, expect, it } from 'vitest';
import {
    isMossImageFalModel,
    MOSS_IMAGE_FAL_API_PATH,
    MOSS_IMAGE_FAL_MODEL_ID,
    normalizeMossImageFalNodeSettings,
    resolveMossImageFalImageSize,
} from '../mossImageFal';

describe('mossImageFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isMossImageFalModel(MOSS_IMAGE_FAL_MODEL_ID)).toBe(true);
        expect(isMossImageFalModel('z-image-turbo-fal')).toBe(false);
        expect(isMossImageFalModel('')).toBe(false);
    });

    it('uses the official Fal endpoint id', () => {
        expect(MOSS_IMAGE_FAL_API_PATH).toBe('fal-ai/moss-image');
    });

    it('maps ratios to square_hd or 16-aligned pixels inside 512–2048', () => {
        expect(resolveMossImageFalImageSize('Auto')).toBe('square_hd');
        expect(resolveMossImageFalImageSize('1:1')).toBe('square_hd');
        expect(resolveMossImageFalImageSize('16:9')).toEqual({ width: 1280, height: 720 });
        expect(resolveMossImageFalImageSize('9:16')).toEqual({ width: 720, height: 1280 });
        expect(resolveMossImageFalImageSize('21:9')).toEqual({ width: 1344, height: 576 });
        expect(resolveMossImageFalImageSize('unknown')).toBe('square_hd');
    });

    it('normalizes ratio and batch windows', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, resolution: '2K' };
        normalizeMossImageFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBeUndefined();
        expect(settings.batchSize).toBe(1);
        expect(settings.batchCount).toBe(1);
        expect(settings.falSyncMode).toBe(false);

        const nine: Record<string, unknown> = { ratio: '16:9', batchSize: 9 };
        normalizeMossImageFalNodeSettings(nine);
        expect(nine.ratio).toBe('16:9');
        expect(nine.batchSize).toBe(9);
        expect(nine.batchCount).toBe(9);
    });
});
