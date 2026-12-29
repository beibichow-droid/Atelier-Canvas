import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildKlingV26VideoPayload,
    planKlingV26Request,
    pickKlingV26FrameSources,
    KLING_V26_IMAGE_CONVERT_ERROR,
    KLING_V26_MODEL_NAME,
} from './klingV26RequestAdapter';

it('plans text2video / image2video and forces pro for frames', () => {
    const t2v = planKlingV26Request({
        currentModel: 'kling-v2-6',
        baseUrl: 'https://comfly.invalid',
        duration: '8s',
        ratio: 'Auto',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        klingV26Resolution: 'std',
        klingV26Sound: 'on',
    });
    expect(t2v?.isImage2Video).toBe(false);
    expect(t2v?.endpoint).toBe('https://comfly.invalid/kling/v1/videos/text2video');
    expect(t2v?.durationStr).toBe('8');
    expect(t2v?.mode).toBe('std');
    expect(t2v?.sound).toBe('off');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const t2vPro = planKlingV26Request({
        currentModel: 'kling-v2-6',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        klingV26Resolution: 'pro',
        klingV26Sound: 'on',
    });
    expect(t2vPro?.mode).toBe('pro');
    expect(t2vPro?.sound).toBe('on');

    const t2vInvalidMode = planKlingV26Request({
        currentModel: 'kling-v2-6',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        klingV26Resolution: '1080p',
        klingV26Sound: 'on',
    });
    expect(t2vInvalidMode?.mode).toBe('std');
    expect(t2vInvalidMode?.sound).toBe('off');

    const frames = planKlingV26Request({
        currentModel: 'kling-video-v2-6',
        baseUrl: 'https://comfly.invalid',
        duration: '10s',
        ratio: '9:16',
        hasStartFrame: true,
        hasEndFrame: true,
        hasReferenceImage: false,
        klingV26Resolution: 'std',
        klingV26Sound: 'on',
    });
    expect(frames?.isImage2Video).toBe(true);
    expect(frames?.endpoint).toContain('/image2video');
    expect(frames?.mode).toBe('pro');
    expect(frames?.sound).toBe('on');
    expect(frames?.aspectRatio).toBe('9:16');

    const refStd = planKlingV26Request({
        currentModel: 'kling-v2-6',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: true,
        klingV26Resolution: 'std',
        klingV26Sound: 'on',
    });
    expect(refStd?.mode).toBe('std');
    expect(refStd?.sound).toBe('off');

    expect(planKlingV26Request({
        currentModel: 'kling-v2-5-turbo',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
    expect(planKlingV26Request({
        currentModel: 'kling-video-v2-6-fal',
        baseUrl: 'https://comfly.invalid',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
});

it('builds official JSON with string duration and no model field', () => {
    const t2v = buildKlingV26VideoPayload({
        prompt: 'walk',
        durationStr: '8',
        mode: 'pro',
        sound: 'on',
        aspectRatio: '16:9',
    });
    expect(t2v).toMatchObject({
        model_name: KLING_V26_MODEL_NAME,
        prompt: 'walk',
        duration: '8',
        mode: 'pro',
        sound: 'on',
        aspect_ratio: '16:9',
    });
    expect(typeof t2v.duration).toBe('string');
    expect('model' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildKlingV26VideoPayload({
        prompt: 'run',
        durationStr: '5',
        mode: 'pro',
        sound: 'off',
        aspectRatio: '9:16',
        image: 'https://cdn.invalid/a.png',
        imageTail: 'https://cdn.invalid/b.png',
    });
    expect(i2v.image).toBe('https://cdn.invalid/a.png');
    expect(i2v.image_tail).toBe('https://cdn.invalid/b.png');
    expect(KLING_V26_IMAGE_CONVERT_ERROR).toMatch(/图片处理失败/);
});

it('picks frame ports first and falls back to the first strip image', () => {
    expect(pickKlingV26FrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/start.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV26FrameSources({
        hasFrameInput: true,
        startUrl: null,
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/end.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV26FrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/start.png' });
    expect(pickKlingV26FrameSources({
        hasFrameInput: false,
        startUrl: null,
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/a.png' });
    expect(pickKlingV26FrameSources({
        hasFrameInput: false,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({});
});

it('useGeneration wires Kling v2.6 protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingV26RequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('processImageForKlingIfNeeded');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingV26Request');
    expect(source).toContain('pickKlingV26FrameSources');
    expect(source).toContain('buildKlingV26VideoPayload');
    expect(source).not.toMatch(/const klingV26Payload: Record<string, unknown> = \{/);
});
