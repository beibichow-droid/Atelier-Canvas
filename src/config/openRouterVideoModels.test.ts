import { expect, it } from 'vitest';
import { isKlingV3Model, isSeedanceModel } from './api.constants';
import { OPENROUTER_BASE_URL } from './openRouterModels';
import {
    OPENROUTER_VIDEO_CONFIGS,
    OPENROUTER_VIDEO_MODELS,
    buildOpenRouterVideoPayload,
    getOpenRouterVideoModel,
    getOpenRouterVideoDefaultDuration,
    getOpenRouterVideoUiDurations,
    getOpenRouterVideoUiRatios,
    getOpenRouterVideoUiResolutions,
    openRouterVideoEndpoint,
    openRouterVideoOutputUrls,
    openRouterVideoPollUrl,
} from './openRouterVideoModels';

it('pairs each OpenRouter video model with one Fal canvas model', () => {
    expect(OPENROUTER_VIDEO_MODELS.map(model => model.falId)).toEqual([
        'google-veo3-fal',
        'google-veo3.1-fast-fal',
        'google-veo3.1-lite-fal',
        'flux-3-fal',
        'grok-imagine-video-fal',
        'grok-1.5-video-fal',
        'minimax-h3-max-fal',
        'wan-3.0-fal',
        'happy-horse-fal',
        'happy-wan-prime-fal',
        'happy-wan-extend-fal',
        'seedance-2.0-fal',
        'seedance-2.5-fal',
        'seedance-2.5-flash-fal',
        'seedance-2.0-fast-fal',
        'seedance-2.0-mini-fal',
    ]);
    expect(new Set(OPENROUTER_VIDEO_MODELS.map(model => model.falId)).size).toBe(OPENROUTER_VIDEO_MODELS.length);
    for (const model of OPENROUTER_VIDEO_CONFIGS) {
        expect(model.type).toBe('Video');
        expect(model.url).toBe(OPENROUTER_BASE_URL);
        expect(model.followGlobalBaseUrl).toBe(false);
        expect(model.modelName).toBe(getOpenRouterVideoModel(model.id)?.slug);
        if (!getOpenRouterVideoModel(model.id)?.task) expect(model.modelName).toBe(model.id.slice('openrouter:'.length));
    }
});

it('builds an OpenRouter video request from the documented fields only', () => {
    expect(openRouterVideoEndpoint('https://openrouter.ai/api/v1')).toBe('https://openrouter.ai/api/v1/videos');
    expect(openRouterVideoPollUrl('https://openrouter.ai/api', 'job-abc123')).toBe('https://openrouter.ai/api/v1/videos/job-abc123');
    expect(buildOpenRouterVideoPayload({
        modelId: 'openrouter:google/veo-3.1',
        prompt: 'a harbor at dusk',
        ratio: '16:9',
        resolution: '1080P',
        duration: '8s',
        referenceUrls: ['https://example.com/first.png', 'https://example.com/last.png'],
    })).toEqual({
        model: 'google/veo-3.1',
        prompt: 'a harbor at dusk',
        aspect_ratio: '16:9',
        resolution: '1080p',
        duration: 8,
        frame_images: [
            { type: 'image_url', image_url: { url: 'https://example.com/first.png' }, frame_type: 'first_frame' },
            { type: 'image_url', image_url: { url: 'https://example.com/last.png' }, frame_type: 'last_frame' },
        ],
    });
    expect(buildOpenRouterVideoPayload({
        modelId: 'openrouter:bytedance/seedance-2.0',
        prompt: 'walk through',
        ratio: 'Auto',
        duration: '99s',
        referenceUrls: [
            'https://example.com/a.png',
            'https://example.com/b.png',
            'https://example.com/c.png',
            'https://example.com/clip.mp4',
        ],
    })).toMatchObject({
        model: 'bytedance/seedance-2.0',
        duration: 15,
        frame_images: [
            { frame_type: 'first_frame', image_url: { url: 'https://example.com/a.png' } },
            { frame_type: 'last_frame', image_url: { url: 'https://example.com/b.png' } },
        ],
        input_references: [
            { type: 'image_url', image_url: { url: 'https://example.com/c.png' } },
            { type: 'video_url', video_url: { url: 'https://example.com/clip.mp4' } },
        ],
    });
    expect(getOpenRouterVideoUiRatios('openrouter:google/veo-3.1')[0]).toBe('Auto');
    expect(getOpenRouterVideoUiDurations('openrouter:google/veo-3.1')).toEqual(['4s', '6s', '8s']);
    expect(getOpenRouterVideoUiResolutions('openrouter:google/veo-3.1')).toEqual(['Auto', '720p', '1080p', '4K']);
    expect(getOpenRouterVideoDefaultDuration('openrouter:google/veo-3.1')).toBe('8s');
    expect(openRouterVideoOutputUrls({
        urls: ['https://cdn.example/out.mp4'],
        unsigned_urls: ['https://openrouter.ai/api/v1/videos/job/content'],
    })).toEqual(['https://cdn.example/out.mp4']);
    expect(isSeedanceModel('openrouter:bytedance/seedance-2.0')).toBe(false);
    expect(isKlingV3Model('openrouter:google/veo-3.1')).toBe(false);
});

it('sends HappyWan Prime as an extend task with video references only', () => {
    expect(buildOpenRouterVideoPayload({
        modelId: 'openrouter:alibaba/happywan-prime-extend',
        prompt: 'keep walking',
        ratio: '16:9',
        resolution: '720p',
        duration: '12s',
        referenceUrls: ['https://example.com/src.mp4', 'https://example.com/ref.mp4'],
    })).toEqual({
        model: 'alibaba/happywan-prime',
        prompt: 'keep walking',
        resolution: '720p',
        duration: 12,
        task: 'extend',
        input_references: [
            { type: 'video_url', video_url: { url: 'https://example.com/src.mp4' } },
            { type: 'video_url', video_url: { url: 'https://example.com/ref.mp4' } },
        ],
    });
    expect(() => buildOpenRouterVideoPayload({ modelId: 'openrouter:alibaba/happywan-prime-extend', prompt: 'x', referenceUrls: [] })).toThrow();
});

it('sends HappyWan Prime generation with ratio, frames and media references', () => {
    expect(buildOpenRouterVideoPayload({
        modelId: 'openrouter:alibaba/happywan-prime',
        prompt: 'a city at night',
        ratio: '21:9',
        resolution: '1080p',
        duration: '45s',
        referenceUrls: ['https://example.com/a.png', 'https://example.com/b.png'],
    })).toMatchObject({
        model: 'alibaba/happywan-prime',
        aspect_ratio: '21:9',
        resolution: '1080p',
        duration: 45,
        frame_images: [
            { type: 'image_url', image_url: { url: 'https://example.com/a.png' }, frame_type: 'first_frame' },
            { type: 'image_url', image_url: { url: 'https://example.com/b.png' }, frame_type: 'last_frame' },
        ],
    });
});
