import { describe, expect, it } from 'vitest';
import {
    getGrokImageMaxReferenceImages,
    isGrokImageModel,
    isGrokImagineImage20Model,
    isGrokImagineImage20UiModel,
} from '../../config/api.constants';
import {
    GROK_IMAGINE_IMAGE_20_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH,
    GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID,
    clampGrokImagineImage20FalBatch,
    isGrokImagineImage20FalModel,
    normalizeGrokImagineImage20FalNodeSettings,
    resolveGrokImagineImage20FalApiPath,
    resolveGrokImagineImage20FalAspectRatio,
    resolveGrokImagineImage20FalQuality,
    resolveGrokImagineImage20FalResolution,
} from '../grokImagineImage20Fal';

describe('grokImagineImage20Fal', () => {
    it('identifies the canvas Fal model id', () => {
        expect(isGrokImagineImage20FalModel(GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID)).toBe(true);
        expect(isGrokImagineImage20FalModel('grok-imagine-image-2.0')).toBe(false);
        expect(isGrokImagineImage20FalModel('grok-3-fal')).toBe(false);
        expect(isGrokImagineImage20FalModel('')).toBe(false);
        expect(isGrokImagineImage20Model(GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImageModel(GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID)).toBe(false);
        expect(isGrokImagineImage20UiModel(GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID)).toBe(true);
        expect(getGrokImageMaxReferenceImages(GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID)).toBe(3);
        expect(getGrokImageMaxReferenceImages('grok-imagine-image-2.0')).toBe(5);
    });

    it('uses official Fal endpoint ids for t2i and edit', () => {
        expect(GROK_IMAGINE_IMAGE_20_FAL_API_PATH).toBe('xai/grok-imagine-image/v2.0/text-to-image');
        expect(GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH).toBe('xai/grok-imagine-image/v2.0/edit');
        expect(resolveGrokImagineImage20FalApiPath(false)).toBe(GROK_IMAGINE_IMAGE_20_FAL_API_PATH);
        expect(resolveGrokImagineImage20FalApiPath(true)).toBe(GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH);
    });

    it('maps Auto to 1:1 for t2i and auto for edit', () => {
        expect(resolveGrokImagineImage20FalAspectRatio('Auto', false)).toBe('1:1');
        expect(resolveGrokImagineImage20FalAspectRatio('auto', true)).toBe('auto');
        expect(resolveGrokImagineImage20FalAspectRatio('16:9', false)).toBe('16:9');
        expect(resolveGrokImagineImage20FalAspectRatio('19.5:9', true)).toBe('19.5:9');
        expect(resolveGrokImagineImage20FalAspectRatio('21:9', false)).toBe('1:1');
        expect(resolveGrokImagineImage20FalAspectRatio('21:9', true)).toBe('auto');
    });

    it('maps UI resolution to 1k / 2k', () => {
        expect(resolveGrokImagineImage20FalResolution('Auto')).toBe('1k');
        expect(resolveGrokImagineImage20FalResolution('1K')).toBe('1k');
        expect(resolveGrokImagineImage20FalResolution('2K')).toBe('2k');
        expect(resolveGrokImagineImage20FalResolution('4K')).toBe('1k');
    });

    it('resolves official-style quality and clamps batch to 4', () => {
        expect(resolveGrokImagineImage20FalQuality('high', 'low')).toBe('low');
        expect(resolveGrokImagineImage20FalQuality(undefined)).toBe('medium');
        expect(clampGrokImagineImage20FalBatch(9, 2)).toBe(4);
        expect(clampGrokImagineImage20FalBatch('3')).toBe(3);
        expect(clampGrokImagineImage20FalBatch(undefined)).toBe(1);
    });

    it('normalizes ratio, resolution, quality and Fal batch size', () => {
        const settings: Record<string, unknown> = {
            ratio: '21:9',
            resolution: '4K',
            grokImageQuality: 'high',
            batchSize: 9,
        };
        normalizeGrokImagineImage20FalNodeSettings(settings);
        expect(settings.ratio).toBe('Auto');
        expect(settings.resolution).toBe('Auto');
        expect(settings.grokImageQuality).toBe('medium');
        expect(settings.batchSize).toBe(4);
        expect(settings.batchCount).toBe(4);
        expect(settings.falSyncMode).toBe(false);
    });
});
