import { describe, expect, it } from 'vitest';
import {
    getGrokImageMaxReferenceImages,
    isGrokImageModel,
    isGrokImagineImage20Model,
    isGrokImagineImage20UiModel,
} from '../../config/api.constants';
import {
    GROK_IMAGINE_IMAGE_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH,
    GROK_IMAGINE_IMAGE_FAL_MODEL_ID,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID,
    clampGrokImagineImageFalBatch,
    isGrokImagineImageFalModel,
    isGrokImagineImageQualityFalModel,
    normalizeGrokImagineImageFalNodeSettings,
    resolveGrokImagineImageFalApiPath,
    resolveGrokImagineImageFalAspectRatio,
    resolveGrokImagineImageFalResolution,
} from '../grokImagineImageFal';

describe('grokImagineImageFal', () => {
    it('identifies the canvas Fal model ids', () => {
        expect(isGrokImagineImageFalModel(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(true);
        expect(isGrokImagineImageFalModel(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID)).toBe(true);
        expect(isGrokImagineImageQualityFalModel(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID)).toBe(true);
        expect(isGrokImagineImageQualityFalModel(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImagineImageFalModel('grok-imagine-image')).toBe(false);
        expect(isGrokImagineImageFalModel('grok-imagine-image-quality')).toBe(false);
        expect(isGrokImagineImageFalModel('grok-imagine-image-2.0-fal')).toBe(false);
        expect(isGrokImagineImageFalModel('')).toBe(false);
        expect(isGrokImagineImage20Model(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImageModel(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImageModel(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImagineImage20UiModel(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(false);
        expect(getGrokImageMaxReferenceImages(GROK_IMAGINE_IMAGE_FAL_MODEL_ID)).toBe(3);
        expect(getGrokImageMaxReferenceImages(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID)).toBe(3);
    });

    it('uses official Fal endpoint ids for imagine and quality', () => {
        expect(GROK_IMAGINE_IMAGE_FAL_API_PATH).toBe('xai/grok-imagine-image');
        expect(GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH).toBe('xai/grok-imagine-image/edit');
        expect(GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH).toBe('xai/grok-imagine-image/quality/text-to-image');
        expect(GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH).toBe('xai/grok-imagine-image/quality/edit');
        expect(resolveGrokImagineImageFalApiPath(GROK_IMAGINE_IMAGE_FAL_MODEL_ID, false))
            .toBe(GROK_IMAGINE_IMAGE_FAL_API_PATH);
        expect(resolveGrokImagineImageFalApiPath(GROK_IMAGINE_IMAGE_FAL_MODEL_ID, true))
            .toBe(GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH);
        expect(resolveGrokImagineImageFalApiPath(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID, false))
            .toBe(GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH);
        expect(resolveGrokImagineImageFalApiPath(GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID, true))
            .toBe(GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH);
    });

    it('maps Auto to 1:1 for t2i and auto for edit', () => {
        expect(resolveGrokImagineImageFalAspectRatio('Auto', false)).toBe('1:1');
        expect(resolveGrokImagineImageFalAspectRatio('auto', true)).toBe('auto');
        expect(resolveGrokImagineImageFalAspectRatio('16:9', false)).toBe('16:9');
        expect(resolveGrokImagineImageFalAspectRatio('19.5:9', true)).toBe('19.5:9');
        expect(resolveGrokImagineImageFalAspectRatio('21:9', false)).toBe('1:1');
        expect(resolveGrokImagineImageFalAspectRatio('21:9', true)).toBe('auto');
    });

    it('maps UI resolution to 1k / 2k', () => {
        expect(resolveGrokImagineImageFalResolution('Auto')).toBe('1k');
        expect(resolveGrokImagineImageFalResolution('1K')).toBe('1k');
        expect(resolveGrokImagineImageFalResolution('2K')).toBe('2k');
        expect(resolveGrokImagineImageFalResolution('4K')).toBe('1k');
    });

    it('clamps batch to 4', () => {
        expect(clampGrokImagineImageFalBatch(9, 2)).toBe(4);
        expect(clampGrokImagineImageFalBatch('3')).toBe(3);
        expect(clampGrokImagineImageFalBatch(undefined)).toBe(1);
    });

    it('normalizes ratio, resolution and Fal batch size without quality', () => {
        const settings: Record<string, unknown> = {
            ratio: '21:9',
            resolution: '4K',
            grokImageQuality: 'high',
            batchSize: 9,
        };
        normalizeGrokImagineImageFalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('Auto');
        expect(settings.grokImageQuality).toBe('high');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
    });
});
