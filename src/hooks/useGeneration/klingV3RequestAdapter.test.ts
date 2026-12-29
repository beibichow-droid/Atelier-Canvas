import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildKlingV3VideoPayload,
    planKlingV3Request,
    pickKlingV3FrameSources,
    KLING_V3_IMAGE_CONVERT_ERROR,
    KLING_V3_MODEL_NAME,
} from './klingV3RequestAdapter';

it('plans text2video / image2video with v3 resolution and default sound on', () => {
    const t2v = planKlingV3Request({
        currentModel: 'kling-v3',
        baseUrl: 'https://comfly.invalid',
        prompt: 'walk',
        duration: '8s',
        ratio: 'Auto',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    });
    expect(t2v?.isImage2Video).toBe(false);
    expect(t2v?.endpoint).toBe('https://comfly.invalid/kling/v1/videos/text2video');
    expect(t2v?.prompt).toBe('walk');
    expect(t2v?.durationStr).toBe('8');
    expect(t2v?.sound).toBe('on');
    expect(t2v?.resolution).toBe('720p');
    expect(t2v?.mode).toBe('std');
    expect(t2v?.multiShot).toBe(false);
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const hd = planKlingV3Request({
        currentModel: 'kling-v3',
        baseUrl: 'https://comfly.invalid',
        prompt: 'run',
        duration: '10s',
        ratio: '9:16',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        resolution: '1080P',
        klingV3Sound: 'off',
    });
    expect(hd?.resolution).toBe('1080p');
    expect(hd?.mode).toBe('pro');
    expect(hd?.sound).toBe('off');
    expect(hd?.aspectRatio).toBe('9:16');

    const fourK = planKlingV3Request({
        currentModel: 'kling-v3',
        baseUrl: 'https://comfly.invalid',
        prompt: 'fly',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        resolution: '4K',
    });
    expect(fourK?.resolution).toBe('4k');
    expect(fourK?.mode).toBe('4k');

    const frames = planKlingV3Request({
        currentModel: 'kling-v3',
        baseUrl: 'https://comfly.invalid',
        prompt: 'turn',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: true,
        hasEndFrame: true,
        hasReferenceImage: false,
        resolution: '720P',
    });
    expect(frames?.isImage2Video).toBe(true);
    expect(frames?.endpoint).toContain('/image2video');
    expect(frames?.mode).toBe('std');

    const multi = planKlingV3Request({
        currentModel: 'kling-v3',
        baseUrl: 'https://comfly.invalid',
        prompt: 'ignored',
        duration: '12s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
        klingV3MultiShot: true,
        klingV3MultiPrompt: [{ index: 1, prompt: 'shot a', duration: '' }],
        klingSubjects: ['el-1'],
    });
    expect(multi?.prompt).toBe('');
    expect(multi?.shotType).toBe('intelligence');
    expect(multi?.multiPrompt).toEqual([{ index: 1, prompt: 'shot a', duration: '2' }]);
    expect(multi?.elementList).toEqual([{ element_id: 'el-1' }]);

    expect(planKlingV3Request({
        currentModel: 'kling-v3-omni',
        baseUrl: 'https://comfly.invalid',
        prompt: 'x',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
    expect(planKlingV3Request({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        prompt: 'x',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
    expect(planKlingV3Request({
        currentModel: 'kling-v2-6',
        baseUrl: 'https://comfly.invalid',
        prompt: 'x',
        duration: '5s',
        ratio: '16:9',
        hasStartFrame: false,
        hasEndFrame: false,
        hasReferenceImage: false,
    })).toBeNull();
});

it('builds official JSON with string duration and no model field', () => {
    const t2v = buildKlingV3VideoPayload({
        prompt: 'walk',
        durationStr: '8',
        sound: 'on',
        resolution: '720p',
        mode: 'std',
        multiShot: false,
        aspectRatio: '16:9',
    });
    expect(t2v).toMatchObject({
        model_name: KLING_V3_MODEL_NAME,
        prompt: 'walk',
        duration: '8',
        sound: 'on',
        resolution: '720p',
        mode: 'std',
        multi_shot: false,
        aspect_ratio: '16:9',
    });
    expect(typeof t2v.duration).toBe('string');
    expect('model' in t2v).toBe(false);
    expect('shot_type' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildKlingV3VideoPayload({
        prompt: '',
        durationStr: '12',
        sound: 'on',
        resolution: '1080p',
        mode: 'pro',
        multiShot: true,
        shotType: 'customize',
        multiPrompt: [{ index: 0, prompt: 'a', duration: '3' }],
        elementList: [{ element_id: 'el-9' }],
        aspectRatio: '9:16',
        image: 'https://cdn.invalid/a.png',
        imageTail: 'https://cdn.invalid/b.png',
    });
    expect(i2v.shot_type).toBe('customize');
    expect(i2v.multi_prompt).toEqual([{ index: 0, prompt: 'a', duration: '3' }]);
    expect(i2v.element_list).toEqual([{ element_id: 'el-9' }]);
    expect(i2v.image).toBe('https://cdn.invalid/a.png');
    expect(i2v.image_tail).toBe('https://cdn.invalid/b.png');
    expect(KLING_V3_IMAGE_CONVERT_ERROR).toMatch(/图片处理失败/);
});

it('picks frame ports first and falls back to the first strip image', () => {
    expect(pickKlingV3FrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/start.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV3FrameSources({
        hasFrameInput: true,
        startUrl: null,
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({
        imageUrl: 'https://cdn.invalid/end.png',
        imageTailUrl: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingV3FrameSources({
        hasFrameInput: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/start.png' });
    expect(pickKlingV3FrameSources({
        hasFrameInput: false,
        startUrl: null,
        endUrl: null,
        hasReferenceImage: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({ imageUrl: 'https://cdn.invalid/a.png' });
    expect(pickKlingV3FrameSources({
        hasFrameInput: false,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasReferenceImage: false,
        refImages: [],
    })).toEqual({});
});

it('useGeneration wires Kling v3 protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingV3RequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('processImageForKlingIfNeeded');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingV3Request');
    expect(source).toContain('pickKlingV3FrameSources');
    expect(source).toContain('buildKlingV3VideoPayload');
    expect(source).not.toMatch(/const klingV3Payload: Record<string, unknown> = \{/);
});
