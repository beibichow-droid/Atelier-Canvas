import { describe, expect, it } from 'vitest';
import {
    buildKlingV4ImageFalPayload,
    pickKlingV4ImageFalSourceImages,
    planKlingV4ImageFalRequest,
} from './klingV4ImageFalRequestAdapter';
import {
    KLING_V4_IMAGE_FAL_API_PATH,
    KLING_V4_IMAGE_FAL_MODEL_ID,
    normalizeKlingV4ImageFalNodeSettings,
} from '../../utils/klingV4ImageFal';
import {
    DEFAULT_API_CONFIGS,
    getRatiosForModel,
    getResolutionsForModel,
    isAnyFalImageModel,
} from '../../config/api.constants';
import { formatChannelModelLabel, resolveGenModelChannel } from '../../utils/genModelChannel';
import { isFalImageHistoryItem, resolveFalImageHistoryModelPath } from '../../utils/falImageHistory';

describe('klingV4ImageFalRequestAdapter', () => {
    it('registers Kling Image V4 in DEFAULT_API_CONFIGS under Fal channel with ratios and 2K/4K/8K', () => {
        expect(isAnyFalImageModel(KLING_V4_IMAGE_FAL_MODEL_ID)).toBe(true);
        const entry = DEFAULT_API_CONFIGS.find((c) => c.id === KLING_V4_IMAGE_FAL_MODEL_ID);
        expect(entry?.modelName).toBe(KLING_V4_IMAGE_FAL_API_PATH);
        expect(resolveGenModelChannel(entry)).toBe('fal');
        expect(formatChannelModelLabel(entry?.provider, 'fal')).toBe('Kling Image V4');
        expect(getRatiosForModel(KLING_V4_IMAGE_FAL_MODEL_ID)).toEqual([
            'Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9',
        ]);
        expect(getResolutionsForModel(KLING_V4_IMAGE_FAL_MODEL_ID)).toEqual(['2K', '4K', '8K']);
        expect(
            isFalImageHistoryItem({
                type: 'image',
                modelName: 'Kling Image V4 - Fal',
                apiConfig: { modelId: KLING_V4_IMAGE_FAL_MODEL_ID },
            }),
        ).toBe(true);
        expect(
            resolveFalImageHistoryModelPath({
                modelName: 'Kling Image V4 - Fal',
                apiConfig: { modelId: KLING_V4_IMAGE_FAL_MODEL_ID },
            }),
        ).toBe(KLING_V4_IMAGE_FAL_API_PATH);
    });

    it('plans text-to-image and image-to-image endpoints and builds single/series payloads', () => {
        const t2iPlan = planKlingV4ImageFalRequest({
            currentModel: KLING_V4_IMAGE_FAL_MODEL_ID,
            baseUrl: 'https://ai.comfly.org',
            isEdit: false,
            ratio: '16:9',
            resolution: '4K',
            settings: { batchSize: 4, klingV4ImageResultType: 'single' },
        })!;
        expect(t2iPlan.endpoint).toBe('https://ai.comfly.org/fal/kling/v4/text-to-image');
        expect(
            buildKlingV4ImageFalPayload({
                prompt: 'Editorial magazine cover',
                resultType: t2iPlan.resultType,
                numImages: t2iPlan.numImages,
                seriesAmount: t2iPlan.seriesAmount,
                resolution: t2iPlan.resolution,
                aspectRatio: t2iPlan.aspectRatio,
                syncMode: t2iPlan.syncMode,
            }),
        ).toEqual({
            prompt: 'Editorial magazine cover',
            result_type: 'single',
            num_images: 4,
            resolution: '4K',
            aspect_ratio: '16:9',
            sync_mode: false,
        });

        const i2iPlan = planKlingV4ImageFalRequest({
            currentModel: KLING_V4_IMAGE_FAL_MODEL_ID,
            baseUrl: 'https://ai.comfly.org',
            isEdit: true,
            ratio: 'Auto',
            resolution: '8K',
            settings: { klingV4ImageResultType: 'series', klingV4ImageSeriesAmount: 'auto' },
        })!;
        expect(i2iPlan.endpoint).toBe('https://ai.comfly.org/fal/kling/v4/image-to-image');
        const seriesPayload = buildKlingV4ImageFalPayload({
            prompt: '把 @1 和 @图片2 合成产品大片',
            resultType: i2iPlan.resultType,
            numImages: i2iPlan.numImages,
            seriesAmount: i2iPlan.seriesAmount,
            resolution: i2iPlan.resolution,
            aspectRatio: i2iPlan.aspectRatio,
            syncMode: i2iPlan.syncMode,
            imageUrls: ['https://cdn.example/1.png', 'https://cdn.example/2.png'],
        });
        expect(seriesPayload).toEqual({
            prompt: '把 @Image1 和 @Image2 合成产品大片',
            result_type: 'series',
            series_amount: 'auto',
            resolution: '8K',
            aspect_ratio: 'auto',
            sync_mode: false,
            image_urls: ['https://cdn.example/1.png', 'https://cdn.example/2.png'],
        });
        expect(seriesPayload).not.toHaveProperty('num_images');
    });

    it('caps reference images to 10 and normalizes node settings', () => {
        const refs = Array.from({ length: 12 }, (_, i) => `https://cdn.example/${i}.png`);
        expect(pickKlingV4ImageFalSourceImages({ hasReferenceImage: true, refImages: refs })).toHaveLength(10);

        const settings: Record<string, unknown> = {
            ratio: 'bad',
            resolution: '1K',
            klingV4ImageResultType: 'other',
            klingV4ImageSeriesAmount: '99',
            batchSize: 12,
        };
        normalizeKlingV4ImageFalNodeSettings(settings);
        expect(settings).toEqual({
            ratio: 'Auto',
            resolution: '2K',
            klingV4ImageResultType: 'single',
            klingV4ImageSeriesAmount: '4',
            batchSize: 9,
            batchCount: 9,
            falSyncMode: false,
        });
    });
});
