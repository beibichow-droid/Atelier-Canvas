import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { getModelType } from '../../services/imageGeneration';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { buildGptImageFalPayload, pickGptImageFalSourceImages, planGptImageFalRequest } from '../../hooks/useGeneration/gptImageFalRequestAdapter';
import {
    GPT_IMAGE_26_FLARE_FAL_EDIT_API_PATH,
    GPT_IMAGE_26_SUNBURST_FAL_API_PATH,
    GPT_IMAGE_26_SUNBURST_FAL_EDIT_API_PATH,
    normalizeAnyGptImageFalNodeSettings,
} from '../gptImage2Fal';
import { isGptImage2OfficialSizeUiModel, isGptImageBackgroundUiModel } from '../gptImage2OfficialSize';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';
import { resolveGenModelChannel } from '../genModelChannel';
import { resolveFalImageHistoryModelPath } from '../falImageHistory';
import { isEditImageFamilyModelId } from '../paintToolModelIds';

const model = 'gpt-image-2.6-flare-fal';
const endpoint = 'openai/gpt-image-2.6/flare/text-to-image';

describe('GPT Image 2.6 Flare Fal', () => {
    it('registers the requested endpoint with Fal controls and history recovery', () => {
        const config = DEFAULT_API_CONFIGS.find(c => c.id === model);
        expect(config).toMatchObject({ type: 'Image', provider: 'GPT Image 2.6 Fast - Fal', modelName: endpoint, key: '' });
        expect(legacyDefaults.find(c => c.id === model)).toEqual(config);
        expect(getModelType(model)).toBe(model);
        expect(prepareGenModelSelection('gen-image', { batchSize: 4, batchCount: 4 }, model).batchSize).toBe(4);
        expect(resolveGenModelChannel(config!)).toBe('fal');
        expect(isGptImage2OfficialSizeUiModel(model)).toBe(true);
        expect(isGptImageBackgroundUiModel(model)).toBe(true);
        expect(resolveGenQualityControls('gen-image', model).options?.map(o => o.value))
            .toEqual(['auto', 'max', 'xhigh', 'high', 'medium', 'low']);
        expect(resolveFalImageHistoryModelPath({ apiConfig: { modelId: model } } as any)).toBe(endpoint);
        expect(isEditImageFamilyModelId(model)).toBe(true);
    });

    it('uses the existing gateway and documented quality, size, background and batch parameters', () => {
        const settings: Record<string, unknown> = { batchSize: 12 };
        normalizeAnyGptImageFalNodeSettings(model, settings);
        expect(settings).toMatchObject({ gptImageQuality: 'high', batchSize: 10, gptImageOutputFormat: 'png' });
        const plan = planGptImageFalRequest({ currentModel: model, baseUrl: 'https://comfly.invalid', isEdit: false,
            settings: { ...settings, gptImageQuality: 'max', gptImageBackground: 'transparent' } });
        expect(plan).toMatchObject({ endpoint: `https://comfly.invalid/fal/${endpoint}`, isEdit: false,
            quality: 'max', imageSize: 'auto', numImages: 10, background: 'transparent' });
        expect(buildGptImageFalPayload({ ...plan!, prompt: '  一只猫  ' })).toEqual({
            prompt: '一只猫', image_size: 'auto', quality: 'max', background: 'transparent',
            num_images: 10, output_format: 'png', sync_mode: false,
        });
    });

    it('sends references to the documented edit endpoint, capped at 16', () => {
        const refs = Array.from({ length: 18 }, (_, index) => `https://cdn.invalid/${index}.png`);
        expect(pickGptImageFalSourceImages({ currentModel: model, hasReferenceImage: true, refImages: refs }))
            .toEqual(refs.slice(0, 16));
        const plan = planGptImageFalRequest({ currentModel: model, baseUrl: 'https://comfly.invalid', isEdit: true,
            settings: { gptImageQuality: 'high', gptImageBackground: 'opaque', batchSize: 1 } });
        expect(plan).toMatchObject({ endpoint: `https://comfly.invalid/fal/${GPT_IMAGE_26_FLARE_FAL_EDIT_API_PATH}`,
            isEdit: true, quality: 'high', imageSize: 'auto', background: 'opaque' });
        expect(buildGptImageFalPayload({ ...plan!, prompt: '改成夜景', imageUrls: refs.slice(0, 1), maskBase64: 'abc' }))
            .toMatchObject({
                prompt: '改成夜景',
                image_urls: ['https://cdn.invalid/0.png'],
                mask_url: 'data:image/png;base64,abc',
                image_size: 'auto',
                quality: 'high',
                background: 'opaque',
                output_format: 'png',
            });
    });
});

describe('GPT Image 2.6 Sunburst Fal', () => {
    const sunburst = 'gpt-image-2.6-sunburst-fal';

    it('registers text-to-image and routes references to the documented edit endpoint', () => {
        const config = DEFAULT_API_CONFIGS.find(c => c.id === sunburst);
        expect(config).toMatchObject({ type: 'Image', provider: 'GPT Image 2.6 Pro - Fal', modelName: GPT_IMAGE_26_SUNBURST_FAL_API_PATH, key: '' });
        expect(legacyDefaults.find(c => c.id === sunburst)).toEqual(config);
        expect(getModelType(sunburst)).toBe(sunburst);
        expect(prepareGenModelSelection('gen-image', { batchSize: 4, batchCount: 4 }, sunburst).batchSize).toBe(4);
        expect(resolveGenModelChannel(config!)).toBe('fal');
        expect(isGptImage2OfficialSizeUiModel(sunburst)).toBe(true);
        expect(isGptImageBackgroundUiModel(sunburst)).toBe(true);
        expect(resolveGenQualityControls('gen-image', sunburst).options?.map(o => o.value))
            .toEqual(['auto', 'max', 'xhigh', 'high', 'medium', 'low']);
        expect(resolveFalImageHistoryModelPath({ apiConfig: { modelId: sunburst } } as any)).toBe(GPT_IMAGE_26_SUNBURST_FAL_API_PATH);
        expect(isEditImageFamilyModelId(sunburst)).toBe(true);

        const settings: Record<string, unknown> = { batchSize: 12 };
        normalizeAnyGptImageFalNodeSettings(sunburst, settings);
        expect(settings).toMatchObject({ gptImageQuality: 'high', batchSize: 10, gptImageOutputFormat: 'png' });

        const textPlan = planGptImageFalRequest({ currentModel: sunburst, baseUrl: 'https://comfly.invalid', isEdit: false, settings });
        expect(textPlan).toMatchObject({ endpoint: `https://comfly.invalid/fal/${GPT_IMAGE_26_SUNBURST_FAL_API_PATH}`, isEdit: false, quality: 'high', imageSize: 'auto' });

        const refs = Array.from({ length: 18 }, (_, index) => `https://cdn.invalid/${index}.png`);
        expect(pickGptImageFalSourceImages({ currentModel: sunburst, hasReferenceImage: true, refImages: refs })).toEqual(refs.slice(0, 16));
        const editPlan = planGptImageFalRequest({ currentModel: sunburst, baseUrl: 'https://comfly.invalid', isEdit: true,
            settings: { gptImageQuality: 'high', gptImageBackground: 'transparent', batchSize: 1 } });
        expect(editPlan).toMatchObject({ endpoint: `https://comfly.invalid/fal/${GPT_IMAGE_26_SUNBURST_FAL_EDIT_API_PATH}`,
            isEdit: true, quality: 'high', imageSize: 'auto', background: 'transparent' });
        expect(buildGptImageFalPayload({ ...editPlan!, prompt: '改成夜景', imageUrls: refs.slice(0, 1), maskBase64: 'abc' }))
            .toMatchObject({
                prompt: '改成夜景',
                image_urls: ['https://cdn.invalid/0.png'],
                mask_url: 'data:image/png;base64,abc',
                output_format: 'png',
            });
    });
});
