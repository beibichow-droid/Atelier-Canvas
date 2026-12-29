import { describe, expect, it } from 'vitest';
import {
    apiPathForMiniMaxH3ImageFal,
    clampMiniMaxH3ImageFalBatch,
    convertMiniMaxH3ImageFalPromptTags,
    isMiniMaxH3ImageFalModel,
    MINIMAX_H3_IMAGE_FAL_API_PATH,
    MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH,
    MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH,
    MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH,
    MINIMAX_H3_IMAGE_FAL_MODEL_ID,
    normalizeMiniMaxH3ImageFalNodeSettings,
    resolveMiniMaxH3ImageFalImageSize,
    resolveMiniMaxH3ImageFalOutputFormat,
} from '../minimaxH3ImageFal';

describe('minimaxH3ImageFal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isMiniMaxH3ImageFalModel(MINIMAX_H3_IMAGE_FAL_MODEL_ID)).toBe(true);
        expect(isMiniMaxH3ImageFalModel('minimax-h3-max-fal')).toBe(false);
        expect(isMiniMaxH3ImageFalModel('qwen-image-3-fal')).toBe(false);
        expect(isMiniMaxH3ImageFalModel('')).toBe(false);
    });

    it('uses official Fal endpoint ids for t2i / edit / highspeed', () => {
        expect(MINIMAX_H3_IMAGE_FAL_API_PATH).toBe('minimax/h3-image/text-to-image');
        expect(MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH).toBe('minimax/h3-image/edit');
        expect(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH).toBe('minimax/h3-image/highspeed/text-to-image');
        expect(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH).toBe('minimax/h3-image/highspeed/edit');
        expect(apiPathForMiniMaxH3ImageFal(false, false)).toBe(MINIMAX_H3_IMAGE_FAL_API_PATH);
        expect(apiPathForMiniMaxH3ImageFal(true, false)).toBe(MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH);
        expect(apiPathForMiniMaxH3ImageFal(false, true)).toBe(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH);
        expect(apiPathForMiniMaxH3ImageFal(true, true)).toBe(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH);
    });

    it('maps Auto / ratio × 1K-4K to Fal image_size', () => {
        expect(resolveMiniMaxH3ImageFalImageSize('Auto', 'Auto', false)).toEqual({ width: 2048, height: 2048 });
        expect(resolveMiniMaxH3ImageFalImageSize('Auto', 'Auto', true)).toBe('auto');
        expect(resolveMiniMaxH3ImageFalImageSize('Auto', '1K', false)).toEqual({ width: 1024, height: 1024 });
        expect(resolveMiniMaxH3ImageFalImageSize('Auto', '4K', false)).toEqual({ width: 4096, height: 4096 });
        expect(resolveMiniMaxH3ImageFalImageSize('16:9', '2K', false)).toEqual({ width: 2048, height: 1152 });
        const portrait1k = resolveMiniMaxH3ImageFalImageSize('9:16', '1K', true);
        expect(typeof portrait1k).toBe('object');
        if (typeof portrait1k === 'object') {
            expect(portrait1k.height).toBeGreaterThanOrEqual(portrait1k.width);
            expect(portrait1k.width * portrait1k.height).toBeGreaterThanOrEqual(655360);
        }
        const wide1k = resolveMiniMaxH3ImageFalImageSize('16:9', '1K', false);
        expect(typeof wide1k).toBe('object');
        if (typeof wide1k !== 'object') return;
        expect(wide1k.width * wide1k.height).toBeGreaterThanOrEqual(655360);
        expect(wide1k.width / wide1k.height).toBeCloseTo(16 / 9, 1);
    });

    it('converts canvas @ tags to Fal Image N labels', () => {
        expect(convertMiniMaxH3ImageFalPromptTags('@1 wears @图片2')).toBe('Image 1 wears Image 2');
        expect(convertMiniMaxH3ImageFalPromptTags('把图片1放到图片2左边')).toBe('把Image 1放到Image 2左边');
        expect(convertMiniMaxH3ImageFalPromptTags('@img3')).toBe('Image 3');
    });

    it('normalizes ratio, format, resolution, prompt expansion, highspeed, and Fal batch size', () => {
        const settings: Record<string, unknown> = { ratio: '4:5', batchSize: 12, gptImageOutputFormat: 'JPG' };
        normalizeMiniMaxH3ImageFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('Auto');
        expect(settings.gptImageOutputFormat).toBe('jpeg');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
        expect(settings.promptExtend).toBe(true);
        expect(settings.h3ImageFalHighspeed).toBe(false);
        expect(clampMiniMaxH3ImageFalBatch(0, 2)).toBe(2);
        expect(clampMiniMaxH3ImageFalBatch('3')).toBe(3);
        expect(resolveMiniMaxH3ImageFalOutputFormat('webp')).toBe('webp');
    });
});
