import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildKlingV25TurboVideoPayload,
    planKlingV25TurboRequest,
    pickKlingV25TurboFrameSources,
    KLING_V25_IMAGE_CONVERT_ERROR,
    KLING_V25_TURBO_MODEL_NAME,
} from './klingV25TurboRequestAdapter';

it('plans text2video / image2video without inventing generate() or model field', () => {
    const t2v = planKlingV25TurboRequest({
        currentModel: 'kling-v2-5-turbo',
        baseUrl: 'https://comfly.invalid',
        duration: '8s',
        ratio: 'Auto',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        klingV25Resolution: 'pro',
    });
    expect(t2v?.isImage2Video).toBe(false);
    expect(t2v?.endpoint).toBe('https://comfly.invalid/kling/v1/videos/text2video');
    expect(t2v?.durationInt).toBe(8);
    expect(t2v?.mode).toBe('pro');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planKlingV25TurboRequest({
        currentModel: 'kling-video-v2-5-turbo',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '9:16',
        hasStartFrame: true,
        hasEndFrame: true,
        hasReferenceImage: false,
        klingV25Resolution: 'std',
    });
    expect(i2v?.isImage2Video).toBe(true);
    expect(i2v?.hasFrameInput).toBe(true);
    expect(i2v?.endpoint).toContain('/image2video');
    expect(i2v?.aspectRatio).toBe('9:16');

    const refOnly = planKlingV25TurboRequest({
        currentModel: 'kling-v2-5-turbo',
        baseUrl: 'https://comfly.invalid',
        duration: '10s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        klingV25Resolution: 'pro',
    });
    expect(refOnly?.endpoint).toContain('/image2video');
    expect(refOnly?.mode).toBe('pro');

    expect(planKlingV25TurboRequest({
        currentModel: 'kling-v3-omni',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
    expect(planKlingV25TurboRequest({
        currentModel: 'kling-v26-fal',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
});

it('builds official JSON with model_name only', () => {
    const t2v = buildKlingV25TurboVideoPayload({
        prompt: 'walk',
        durationInt: 8,
        mode: 'std',
        aspectRatio: '16:9',
    });
    expect(t2v).toMatchObject({
        model_name: KLING_V25_TURBO_MODEL_NAME,
        prompt: 'walk',
        duration: 8,
        mode: 'std',
        aspect_ratio: '16:9',
    });
    expect('model' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildKlingV25TurboVideoPayload({
        prompt: 'run',
        durationInt: 5,
        mode: 'pro',
        aspectRatio: '9:16',
        image: 'https://cdn.invalid/a.png',
        imageTail: 'https://cdn.invalid/b.png',
    });
    expect(i2v.image).toBe('https://cdn.invalid/a.png');
    expect(i2v.image_tail).toBe('https://cdn.invalid/b.png');
    expect(KLING_V25_IMAGE_CONVERT_ERROR).toMatch(/图片处理失败/);
});

it('picks frame ports first and falls back to the first strip image', () => {
    expect(pickKlingV25TurboFrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/start.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV25TurboFrameSources({
        hasFrameInput: true,
        startUrl: null,
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/end.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV25TurboFrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/start.png' });
    expect(pickKlingV25TurboFrameSources({
        hasFrameInput: false,
        startUrl: null,
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/a.png' });
    expect(pickKlingV25TurboFrameSources({
        hasFrameInput: false,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({});
});

it('useGeneration wires Kling v2.5 Turbo protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingV25TurboRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('processImageForKlingIfNeeded');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingV25TurboRequest');
    expect(source).toContain('pickKlingV25TurboFrameSources');
    expect(source).toContain('buildKlingV25TurboVideoPayload');
    expect(source).not.toMatch(/const klingV25Payload: Record<string, unknown> = \{/);
});
