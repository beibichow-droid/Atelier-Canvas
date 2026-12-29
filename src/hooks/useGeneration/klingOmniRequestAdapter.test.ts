import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildKlingOmniVideoPayload,
    mapKlingOmniElementList,
    mapKlingOmniImageList,
    pickKlingOmniImageSources,
    planKlingOmniRequest,
    resolveKlingOmniCallbackUrl,
    KLING_OMNI_IMAGE_CONVERT_ERROR,
    KLING_OMNI_O1_MODEL_NAME,
    KLING_OMNI_V3_MODEL_NAME,
} from './klingOmniRequestAdapter';

it('plans O1 / v3 omni-video without inventing generate() or Fal paths', () => {
    const o1 = planKlingOmniRequest({
        currentModel: 'kling-o1',
        baseUrl: 'https://comfly.invalid',
        durationNum: 8,
        ratio: 'Auto',
        klingVideoKeepSound: 'yes',
    });
    expect(o1?.isV3Omni).toBe(false);
    expect(o1?.omniLogTag).toBe('Kling O1');
    expect(o1?.endpoint).toBe('https://comfly.invalid/kling/v1/videos/omni-video');
    expect(o1?.modelName).toBe(KLING_OMNI_O1_MODEL_NAME);
    expect(o1?.mode).toBe('pro');
    expect(o1?.sound).toBeUndefined();
    expect(o1?.aspectRatio).toBe('16:9');
    expect(o1?.finalDuration).toBe(8);
    expect('generate' in (o1 || {})).toBe(false);

    const v3 = planKlingOmniRequest({
        currentModel: 'kling-v3-omni',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '9:16',
        klingVideoUrl: 'https://cdn.invalid/v.mp4',
        klingVideoReferType: 'base',
        klingVideoSegment: { startTime: 1.2, endTime: 6.8 },
        resolution: '4K',
        klingV3Sound: 'on',
    });
    expect(v3?.isV3Omni).toBe(true);
    expect(v3?.modelName).toBe(KLING_OMNI_V3_MODEL_NAME);
    expect(v3?.mode).toBe('4k');
    expect(v3?.sound).toBe('off');
    expect(v3?.aspectRatio).toBe('9:16');
    expect(v3?.finalDuration).toBe(6);

    const v3Std = planKlingOmniRequest({
        currentModel: 'kling-v3-omni',
        baseUrl: 'https://comfly.invalid',
        durationNum: 10,
        ratio: '16:9',
        resolution: '720P',
        klingV3Sound: 'on',
    });
    expect(v3Std?.mode).toBe('std');
    expect(v3Std?.sound).toBe('on');

    expect(planKlingOmniRequest({
        currentModel: 'kling-v2-5-turbo',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
    expect(planKlingOmniRequest({
        currentModel: 'kling-v26-fal',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
    expect(planKlingOmniRequest({
        currentModel: 'kling-o1-fal',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
    expect(planKlingOmniRequest({
        currentModel: 'kling-o1-standard-fal',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
});

it('builds official JSON with image/element/video order', () => {
    const payload = buildKlingOmniVideoPayload({
        prompt: 'walk',
        modelName: KLING_OMNI_O1_MODEL_NAME,
        imageList: mapKlingOmniImageList([{ url: 'https://cdn.invalid/a.png' }]),
        elementList: mapKlingOmniElementList(['9007199254740993']),
        videoUrl: 'https://cdn.invalid/v.mp4',
        referType: 'feature',
        keepSound: 'no',
        mode: 'pro',
        aspectRatio: '16:9',
        duration: 8,
        callbackUrl: resolveKlingOmniCallbackUrl({
            origin: 'https://app.invalid',
        }),
    });
    expect(Object.keys(payload)).toEqual([
        'model_name',
        'prompt',
        'image_list',
        'element_list',
        'video_list',
        'mode',
        'aspect_ratio',
        'duration',
        'callback_url',
    ]);
    expect(payload).toMatchObject({
        model_name: KLING_OMNI_O1_MODEL_NAME,
        prompt: 'walk',
        image_list: [{ image_url: 'https://cdn.invalid/a.png' }],
        element_list: [{ element_id: '9007199254740993' }],
        video_list: [
            {
                video_url: 'https://cdn.invalid/v.mp4',
                refer_type: 'feature',
                keep_original_sound: 'no',
            },
        ],
        mode: 'pro',
        aspect_ratio: '16:9',
        duration: '8',
        callback_url: 'https://app.invalid/api/kling-callback/api/kling-callback',
    });
    expect('setNodes' in payload).toBe(false);
    expect(payload.sound).toBeUndefined();
    expect(KLING_OMNI_IMAGE_CONVERT_ERROR).toMatch(/图片处理失败/);
});

it('prefers uploaded klingImages over connected refs', () => {
    expect(pickKlingOmniImageSources({
        klingImages: [{ url: 'https://cdn.invalid/upload.png' }],
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        kind: 'uploaded',
        images: [{ url: 'https://cdn.invalid/upload.png' }],
    });
    expect(pickKlingOmniImageSources({
        klingImages: [],
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({
        kind: 'connected',
        urls: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    });
    expect(pickKlingOmniImageSources({
        klingImages: null,
        hasReferenceImage: false,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ kind: 'none' });
});

it('useGeneration wires Kling Omni protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingOmniRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('processImageForVideoAPI');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingOmniRequest');
    expect(source).toContain('pickKlingOmniImageSources');
    expect(source).toContain('buildKlingOmniVideoPayload');
    expect(source).not.toMatch(/endpoint = `\$\{baseUrl\}\/kling\/v1\/videos\/omni-video`/);
});
