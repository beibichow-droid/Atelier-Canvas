import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildViduVideoPayload,
    pickViduFrameImages,
    pickViduSourceImages,
    planViduRequest,
    VIDU_DEFAULT_MODEL,
    VIDU_EMPTY_PROMPT,
    VIDU_MAX_REFERENCE_IMAGES,
} from './viduRequestAdapter';

it('plans text2video / img2video / reference / start-end and clamps duration', () => {
    const t2v = planViduRequest({
        currentModel: 'vidu-q2',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'viduq2-pro',
        durationSetting: '12s',
        ratio: 'Auto',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 0,
    });
    expect(t2v?.mode).toBe('text2video');
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/vidu/ent/v2/text2video');
    expect(t2v?.durationNum).toBe(10);
    expect(t2v?.minDuration).toBe(1);
    expect(t2v?.maxDuration).toBe(10);
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.includeStyle).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const img = planViduRequest({
        currentModel: 'vidu-q2',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: VIDU_DEFAULT_MODEL,
        durationSetting: '5s',
        ratio: '9:16',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 1,
    });
    expect(img?.mode).toBe('img2video');
    expect(img?.endpoint).toContain('/img2video');

    const refs = planViduRequest({
        currentModel: 'vidu-q2',
        baseUrl: 'https://ai.comfly.invalid',
        durationSetting: '5s',
        ratio: '16:9',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 2,
    });
    expect(refs?.mode).toBe('reference');
    expect(refs?.endpoint).toContain('/reference2video');

    const q3Single = planViduRequest({
        currentModel: 'vidu-q3-pro',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'viduq3-pro',
        durationSetting: '20s',
        ratio: '16:9',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 1,
    });
    expect(q3Single?.mode).toBe('reference');
    expect(q3Single?.viduQ3).toBe(true);
    expect(q3Single?.durationNum).toBe(16);

    const turbo = planViduRequest({
        currentModel: 'vidu-q3-turbo',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'viduq3-turbo',
        durationSetting: '1s',
        ratio: '16:9',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 0,
    });
    expect(turbo?.durationNum).toBe(3);

    const frames = planViduRequest({
        currentModel: 'vidu-2.0',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'vidu2.0',
        durationSetting: '10s',
        ratio: '16:9',
        veoFramesMode: true,
        frameImageCount: 2,
        refImageCount: 0,
    });
    expect(frames?.mode).toBe('start-end');
    expect(frames?.endpoint).toContain('/start-end2video');
    expect(frames?.durationNum).toBe(8);
    expect(frames?.minDuration).toBe(4);

    expect(planViduRequest({
        currentModel: 'mj-video',
        baseUrl: 'https://ai.comfly.invalid',
        durationSetting: '5s',
        ratio: '16:9',
        veoFramesMode: false,
        frameImageCount: 0,
        refImageCount: 0,
    })).toBeNull();
});

it('builds Vidu JSON with Q3 audio vs Q2 movement_amplitude', () => {
    const t2v = buildViduVideoPayload({
        mode: 'text2video',
        modelName: 'viduq2-pro',
        durationNum: 5,
        resolution: '720p',
        viduQ3: false,
        prompt: '  ',
        aspectRatio: '16:9',
        includeStyle: false,
    });
    expect(t2v).toMatchObject({
        model: 'viduq2-pro',
        duration: 5,
        seed: 0,
        resolution: '720p',
        off_peak: false,
        movement_amplitude: 'auto',
        prompt: VIDU_EMPTY_PROMPT,
        aspect_ratio: '16:9',
    });
    expect('audio' in t2v).toBe(false);
    expect('style' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const styled = buildViduVideoPayload({
        mode: 'text2video',
        modelName: 'legacy-vidu',
        durationNum: 5,
        resolution: '720p',
        viduQ3: false,
        prompt: 'walk',
        aspectRatio: '16:9',
        includeStyle: true,
    });
    expect(styled.style).toBe('general');

    const frames = buildViduVideoPayload({
        mode: 'start-end',
        modelName: 'vidu2.0',
        durationNum: 6,
        resolution: '720p',
        viduQ3: false,
        prompt: '',
        aspectRatio: '16:9',
        includeStyle: false,
        images: ['data:a', 'data:b'],
    });
    expect(frames.images).toEqual(['data:a', 'data:b']);
    expect('prompt' in frames).toBe(false);
    expect('aspect_ratio' in frames).toBe(false);

    const q3 = buildViduVideoPayload({
        mode: 'reference',
        modelName: 'viduq3-pro',
        durationNum: 8,
        resolution: '1080p',
        viduQ3: true,
        prompt: 'run',
        aspectRatio: '9:16',
        includeStyle: false,
        images: ['data:a'],
    });
    expect(q3.audio).toBe(true);
    expect('movement_amplitude' in q3).toBe(false);
    expect(q3.prompt).toBe('run');
    expect(q3.aspect_ratio).toBe('9:16');
});

it('picks Vidu frame ports only in frames mode, then sources by planned mode', () => {
    expect(pickViduFrameImages({
        currentModel: 'vidu-2.0',
        veoFramesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual(['https://cdn.invalid/start.png', 'https://cdn.invalid/end.png']);
    expect(pickViduFrameImages({
        currentModel: 'vidu-2.0',
        veoFramesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: null,
    })).toEqual(['https://cdn.invalid/start.png']);
    expect(pickViduFrameImages({
        currentModel: 'vidu-2.0',
        veoFramesMode: false,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual([]);

    expect(pickViduSourceImages({
        mode: 'start-end',
        frameImages: ['start', 'end'],
        refImages: ['a', 'b'],
    })).toEqual(['start', 'end']);
    expect(pickViduSourceImages({
        mode: 'img2video',
        frameImages: ['start', 'end'],
        refImages: ['a'],
    })).toEqual(['a']);
    const many = Array.from({ length: VIDU_MAX_REFERENCE_IMAGES + 2 }, (_, i) => `img-${i}`);
    expect(pickViduSourceImages({
        mode: 'reference',
        frameImages: [],
        refImages: many,
    })).toEqual(many.slice(0, VIDU_MAX_REFERENCE_IMAGES));
    expect(pickViduSourceImages({
        mode: 'text2video',
        frameImages: [],
        refImages: ['a'],
    })).toBeUndefined();
});

it('useGeneration wires Vidu protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/viduRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planViduRequest');
    expect(source).toContain('buildViduVideoPayload');
    expect(source).toContain('pickViduFrameImages');
    expect(source).toContain('pickViduSourceImages');
    expect(source).not.toContain('const isViduFramesMode');
    expect(source).not.toMatch(/const viduCommonPayload = \(\): Record<string, unknown> =>/);
});
