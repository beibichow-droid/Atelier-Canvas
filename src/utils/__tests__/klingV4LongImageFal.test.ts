import { describe, expect, it } from 'vitest';
import {
    KLING_V4_LONG_IMAGE_FAL_API_PATH,
    KLING_V4_LONG_IMAGE_FAL_MODEL_ID,
    clampKlingV4LongImageFalBatch,
    convertKlingV4LongImageFalPromptTags,
    formatKlingV4LongImageFalSummary,
    getKlingV4LongImageFalMaxReferenceImages,
    isKlingV4LongImageFalModel,
    normalizeKlingV4LongImageFalNodeSettings,
    resolveKlingV4LongImageFalLength,
    resolveKlingV4LongImageFalResolution,
    resolveKlingV4LongImageFalSkill,
    resolveKlingV4LongImageFalWebpageRefOrder,
} from '../klingV4LongImageFal';
import { DEFAULT_API_CONFIGS, isAnyFalImageModel, getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { formatChannelModelLabel, resolveGenModelChannel } from '../genModelChannel';
import { isFalImageHistoryItem, resolveFalImageHistoryModelPath } from '../falImageHistory';
import { resolveFalCanvasPricingBaseName } from '../platformFalPricing';

describe('klingV4LongImageFal', () => {
    it('identifies model and registers in Fal helpers', () => {
        expect(isKlingV4LongImageFalModel(KLING_V4_LONG_IMAGE_FAL_MODEL_ID)).toBe(true);
        expect(isKlingV4LongImageFalModel('kling-4.0-fal')).toBe(false);
        expect(isAnyFalImageModel(KLING_V4_LONG_IMAGE_FAL_MODEL_ID)).toBe(true);
        const defaultEntry = DEFAULT_API_CONFIGS.find((c) => c.id === KLING_V4_LONG_IMAGE_FAL_MODEL_ID);
        expect(defaultEntry?.modelName).toBe(KLING_V4_LONG_IMAGE_FAL_API_PATH);
        expect(defaultEntry?.type).toBe('Image');
        expect(resolveGenModelChannel(defaultEntry)).toBe('fal');
        expect(formatChannelModelLabel(defaultEntry?.provider, 'fal')).toBe('Kling V4 Long Image');
        expect(getRatiosForModel(KLING_V4_LONG_IMAGE_FAL_MODEL_ID)).toEqual([]);
        expect(getResolutionsForModel(KLING_V4_LONG_IMAGE_FAL_MODEL_ID)).toEqual(['1K', '2K']);
        expect(resolveFalCanvasPricingBaseName(KLING_V4_LONG_IMAGE_FAL_MODEL_ID, KLING_V4_LONG_IMAGE_FAL_API_PATH)).toBe(
            'kling-v4-long-image',
        );
        expect(
            isFalImageHistoryItem({
                type: 'image',
                modelName: 'Kling V4 Long Image - Fal',
                apiConfig: { modelId: KLING_V4_LONG_IMAGE_FAL_MODEL_ID },
            }),
        ).toBe(true);
        expect(
            resolveFalImageHistoryModelPath({
                modelName: 'Kling V4 Long Image - Fal',
                apiConfig: { modelId: KLING_V4_LONG_IMAGE_FAL_MODEL_ID },
            }),
        ).toBe(KLING_V4_LONG_IMAGE_FAL_API_PATH);
    });

    it('normalizes skill, length, resolution, refOrder and batch', () => {
        expect(resolveKlingV4LongImageFalSkill('ecommerce')).toBe('ecommerce');
        expect(resolveKlingV4LongImageFalSkill('unknown')).toBe('webpage');
        expect(resolveKlingV4LongImageFalLength('short')).toBe('short');
        expect(resolveKlingV4LongImageFalLength('long')).toBe('long');
        expect(resolveKlingV4LongImageFalLength('bad')).toBe('medium');
        expect(resolveKlingV4LongImageFalResolution('2k')).toBe('2K');
        expect(resolveKlingV4LongImageFalResolution('4K')).toBe('1K');
        expect(resolveKlingV4LongImageFalWebpageRefOrder('subject-style')).toBe('subject-style');
        expect(resolveKlingV4LongImageFalWebpageRefOrder('invalid')).toBe('style-subject');
        expect(getKlingV4LongImageFalMaxReferenceImages('ecommerce')).toBe(3);
        expect(getKlingV4LongImageFalMaxReferenceImages('webpage')).toBe(2);
        expect(clampKlingV4LongImageFalBatch(2)).toBe(2);
        expect(clampKlingV4LongImageFalBatch(3)).toBe(1);
        expect(clampKlingV4LongImageFalBatch(4)).toBe(4);
    });

    it('converts canvas @ tags for ecommerce and webpage modes', () => {
        expect(
            convertKlingV4LongImageFalPromptTags('展示 @1 和 @图片2 以及 图片3 的细节', 'ecommerce'),
        ).toBe('展示 @Image1 和 @Image2 以及 @Image3 的细节');

        expect(
            convertKlingV4LongImageFalPromptTags('参考 @1 的风格和 @2 的主体', 'webpage', 'style-subject'),
        ).toBe('参考 @StyleImage 的风格和 @SubjectImage 的主体');

        expect(
            convertKlingV4LongImageFalPromptTags('围绕 @1 展开，采用 @图片2 的版式', 'webpage', 'subject-style'),
        ).toBe('围绕 @SubjectImage 展开，采用 @StyleImage 的版式');

        expect(
            convertKlingV4LongImageFalPromptTags('Use @StyleImage layout with @SubjectImage hero', 'webpage'),
        ).toBe('Use @StyleImage layout with @SubjectImage hero');
    });

    it('formats summary and normalizes node settings', () => {
        expect(formatKlingV4LongImageFalSummary({ klingLongImageSkill: 'webpage' })).toBe('网页');
        expect(
            formatKlingV4LongImageFalSummary({
                klingLongImageSkill: 'ecommerce',
                klingLongImageLength: 'long',
            }),
        ).toBe('电商 · 长');

        const settings: Record<string, unknown> = {
            klingLongImageSkill: 'invalid',
            klingLongImageLength: 'huge',
            klingLongImageRefOrder: 'bad',
            resolution: '4K',
            batchSize: 3,
        };
        normalizeKlingV4LongImageFalNodeSettings(settings);
        expect(settings).toEqual({
            klingLongImageSkill: 'webpage',
            klingLongImageLength: 'medium',
            klingLongImageRefOrder: 'style-subject',
            resolution: '1K',
            batchSize: 1,
            batchCount: 1,
            falSyncMode: false,
        });
    });
});
