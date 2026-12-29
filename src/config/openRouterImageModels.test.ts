import { expect, it } from 'vitest';
import { OPENROUTER_BASE_URL } from './openRouterModels';
import {
    OPENROUTER_IMAGE_CONFIGS,
    OPENROUTER_IMAGE_MODELS,
    buildOpenRouterImagePayload,
    getOpenRouterImageUiRatios,
    getOpenRouterImageUiResolutions,
    openRouterImageAcceptsCount,
    openRouterImageEndpoint,
} from './openRouterImageModels';

it('pairs each OpenRouter image model with one Fal canvas model', () => {
    expect(OPENROUTER_IMAGE_MODELS.map(model => model.falId)).toEqual([
        'nano-banana-fal',
        'gemini-nano-banana-2.1-fal',
        'gemini-3.1-flash-lite-image-fal',
        'gemini-3.1-flash-image-preview-fal',
        'nano-banana-2-fal',
        'gpt-image-2-fal',
        'gpt-image-2.5-sunburst-fal',
        'gpt-image-2.5-flare-fal',
        'gpt-image-2.6-sunburst-fal',
        'gpt-image-2.6-flare-fal',
        'minimax-h3-image-fal',
        'qwen-image-3-fal',
        'seedream-5.0-lite-fal',
        'seedream-5.0-pro-fal',
        'seedream-5.5-fal',
        'grok-imagine-image-2.0-fal',
    ]);
    expect(new Set(OPENROUTER_IMAGE_CONFIGS.map(model => model.id)).size).toBe(OPENROUTER_IMAGE_MODELS.length);
    for (const model of OPENROUTER_IMAGE_CONFIGS) {
        expect(model.type).toBe('Image');
        expect(model.url).toBe(OPENROUTER_BASE_URL);
        expect(model.followGlobalBaseUrl).toBe(false);
        expect(model.modelName).toBe(model.id.slice('openrouter:'.length));
    }
});

it('builds an OpenRouter image request from the documented fields only', () => {
    expect(openRouterImageEndpoint('https://openrouter.ai/api/')).toBe('https://openrouter.ai/api/v1/images');
    expect(openRouterImageEndpoint('https://openrouter.ai/api/v1')).toBe('https://openrouter.ai/api/v1/images');
    expect(buildOpenRouterImagePayload({
        modelId: 'openrouter:openai/gpt-image-2',
        prompt: 'a storefront',
        ratio: '16:9',
        resolution: '2K',
        quality: 'high',
        referenceUrls: ['https://example.com/a.png'],
    })).toEqual({
        model: 'openai/gpt-image-2',
        prompt: 'a storefront',
        aspect_ratio: '16:9',
        quality: 'high',
        input_references: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }],
    });
    expect(buildOpenRouterImagePayload({
        modelId: 'openrouter:google/gemini-3.1-flash-image',
        prompt: 'a panda',
        ratio: 'Auto',
        resolution: '512px',
    })).toEqual({ model: 'google/gemini-3.1-flash-image', prompt: 'a panda', resolution: '512' });
    expect(getOpenRouterImageUiRatios('openrouter:bytedance-seed/seedream-5-0-lite')[0]).toBe('Auto');
    expect(getOpenRouterImageUiResolutions('openrouter:bytedance-seed/seedream-5-0-lite')).toEqual(['Auto', '2K', '4K']);
    expect(getOpenRouterImageUiResolutions('openrouter:google/gemini-3.1-flash-lite-image')).toEqual(['1K']);
    expect(getOpenRouterImageUiResolutions('openrouter:openai/gpt-image-2')).toEqual([]);
    expect(openRouterImageAcceptsCount('gpt-image-2')).toBe(true);
});
