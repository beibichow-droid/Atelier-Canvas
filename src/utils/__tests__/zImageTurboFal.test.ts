import { describe, expect, it } from 'vitest';
import {
    isZImageTurboFalModel,
    Z_IMAGE_TURBO_FAL_API_PATH,
    Z_IMAGE_TURBO_FAL_MODEL_ID,
    normalizeZImageTurboFalNodeSettings,
    resolveZImageTurboFalImageSize,
} from '../zImageTurboFal';

describe('zImageTurboFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isZImageTurboFalModel(Z_IMAGE_TURBO_FAL_MODEL_ID)).toBe(true);
        expect(isZImageTurboFalModel('z-image-official')).toBe(false);
        expect(isZImageTurboFalModel('z-image-turbo')).toBe(false);
        expect(isZImageTurboFalModel('')).toBe(false);
    });

    it('uses the official Fal endpoint id', () => {
        expect(Z_IMAGE_TURBO_FAL_API_PATH).toBe('fal-ai/z-image/turbo');
    });

    it('maps official Z-Image Turbo ratios to Fal image_size pixels', () => {
        expect(resolveZImageTurboFalImageSize('Auto')).toEqual({ width: 1024, height: 1024 });
        expect(resolveZImageTurboFalImageSize('1:1')).toEqual({ width: 1024, height: 1024 });
        expect(resolveZImageTurboFalImageSize('16:9')).toEqual({ width: 1280, height: 720 });
        expect(resolveZImageTurboFalImageSize('9:16')).toEqual({ width: 720, height: 1280 });
        expect(resolveZImageTurboFalImageSize('4:3')).toEqual({ width: 1152, height: 864 });
        expect(resolveZImageTurboFalImageSize('3:4')).toEqual({ width: 864, height: 1152 });
        expect(resolveZImageTurboFalImageSize('unknown')).toEqual({ width: 1024, height: 1024 });
    });

    it('normalizes ratio and official-style batch windows', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, resolution: '2K' };
        normalizeZImageTurboFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBeUndefined();
        expect(settings.batchSize).toBe(1);
        expect(settings.batchCount).toBe(1);
        expect(settings.falSyncMode).toBe(false);

        const nine: Record<string, unknown> = { ratio: '16:9', batchSize: 9 };
        normalizeZImageTurboFalNodeSettings(nine);
        expect(nine.ratio).toBe('16:9');
        expect(nine.batchSize).toBe(9);
        expect(nine.batchCount).toBe(9);
    });
});
