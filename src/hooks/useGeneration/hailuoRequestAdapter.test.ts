import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildHailuoVideoPayload,
    pickHailuoFramePorts,
    pickHailuoInputStrategy,
    planHailuoRequest,
    resolveHailuoBaseUrl,
    HAILUO_DEFAULT_MODEL,
} from './hailuoRequestAdapter';

it('plans Hailuo endpoint on Comfly/T8Star/Soon and clamps frame resolution', () => {
    const t2v = planHailuoRequest({
        currentModel: 'hailuo-2.3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: 'Auto',
        resolution: 'Auto',
        durationNum: 6,
        veoFramesMode: false,
        hasStartFrame: false,
        hasEndFrame: false,
    });
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/minimax/v1/video_generation');
    expect(t2v?.model).toBe(HAILUO_DEFAULT_MODEL);
    expect(t2v?.aspectRatio).toBeUndefined();
    expect(t2v?.duration).toBe(6);
    expect(t2v?.resolution).toBe('768P');
    expect(t2v?.isHailuoFramesMode).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const t8 = planHailuoRequest({
        currentModel: 'hailuo-2.0',
        baseUrl: 'https://ai.t8star.org/',
        modelName: 'MiniMax-Hailuo-02',
        ratio: '9:16',
        resolution: '1080P',
        durationNum: 6,
        veoFramesMode: true,
        hasStartFrame: true,
        hasEndFrame: true,
    });
    expect(t8?.endpoint).toBe('https://ai.t8star.org/minimax/v1/video_generation');
    expect(t8?.model).toBe('MiniMax-Hailuo-02');
    expect(t8?.aspectRatio).toBe('9:16');
    expect(t8?.isHailuoFramesMode).toBe(true);
    expect(t8?.resolution).toBe('1080P');
    expect(resolveHailuoBaseUrl('https://ai.t8star.cn/')).toBe('https://ai.t8star.cn');

    const soon = planHailuoRequest({
        currentModel: 'hailuo-2.0',
        baseUrl: 'https://soonstudio.ai',
        modelName: 'MiniMax-Hailuo-02',
        ratio: '16:9',
        resolution: '768P',
        durationNum: 6,
        veoFramesMode: false,
        hasStartFrame: false,
        hasEndFrame: false,
    });
    expect(soon?.endpoint).toBe('https://api.soonstudio.ai/minimax/v1/video_generation');
    expect(resolveHailuoBaseUrl('https://api-hk.soonstudio.ai/v1')).toBe('https://api-hk.soonstudio.ai');

    const clamped = planHailuoRequest({
        currentModel: 'hailuo-2.0',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        resolution: '720P',
        durationNum: 8,
        veoFramesMode: true,
        hasStartFrame: true,
        hasEndFrame: true,
    });
    expect(clamped?.resolution).toBe('768P');

    const hailuo23Frames = planHailuoRequest({
        currentModel: 'hailuo-2.3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        resolution: '720P',
        durationNum: 8,
        veoFramesMode: true,
        hasStartFrame: true,
        hasEndFrame: true,
    });
    expect(hailuo23Frames?.isHailuoFramesMode).toBe(false);
    expect(hailuo23Frames?.resolution).toBe('720P');

    expect(planHailuoRequest({
        currentModel: 'minimax-h3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 8,
        veoFramesMode: false,
        hasStartFrame: false,
        hasEndFrame: false,
    })).toBeNull();
    expect(planHailuoRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 8,
        veoFramesMode: false,
        hasStartFrame: false,
        hasEndFrame: false,
    })).toBeNull();
});

it('builds Hailuo JSON without inventing generate()', () => {
    const t2v = buildHailuoVideoPayload({
        prompt: 'walk',
        model: HAILUO_DEFAULT_MODEL,
        duration: 6,
        resolution: '768P',
    });
    expect(t2v).toMatchObject({
        model: HAILUO_DEFAULT_MODEL,
        prompt: 'walk',
        duration: 6,
        resolution: '768P',
    });
    expect('first_frame_image' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const frames = buildHailuoVideoPayload({
        prompt: 'run',
        model: 'MiniMax-Hailuo-02',
        aspectRatio: '9:16',
        duration: 6,
        resolution: '1080P',
        firstFrameImage: 'data:image/png;base64,aaa',
        lastFrameImage: 'https://cdn.invalid/b.png',
    });
    expect(frames.first_frame_image).toBe('data:image/png;base64,aaa');
    expect(frames.last_frame_image).toBe('https://cdn.invalid/b.png');
    expect(frames.aspect_ratio).toBe('9:16');
});

it('picks Hailuo frame ports only in capable frames mode, then dual-frame or strip i2v', () => {
    expect(pickHailuoFramePorts({
        currentModel: 'hailuo-2.0',
        veoFramesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual({
        startRaw: 'https://cdn.invalid/start.png',
        endRaw: 'https://cdn.invalid/end.png',
    });
    expect(pickHailuoFramePorts({
        currentModel: 'hailuo-2.0',
        veoFramesMode: false,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual({ startRaw: null, endRaw: null });
    expect(pickHailuoFramePorts({
        currentModel: 'hailuo-2.3',
        veoFramesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual({ startRaw: null, endRaw: null });

    expect(pickHailuoInputStrategy({
        startResolved: 'start',
        endResolved: 'end',
        refImages: ['strip'],
    })).toEqual({ mode: 'frames', first: 'start', last: 'end' });
    expect(pickHailuoInputStrategy({
        startResolved: 'start',
        endResolved: null,
        refImages: ['strip-a', 'strip-b'],
    })).toEqual({ mode: 'i2v', raw: 'strip-a' });
    expect(pickHailuoInputStrategy({
        startResolved: null,
        endResolved: null,
        refImages: [],
    })).toEqual({ mode: 't2v' });
});

it('useGeneration wires Hailuo protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/hailuoRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('processImageForVideoAPI');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planHailuoRequest');
    expect(source).toContain('buildHailuoVideoPayload');
    expect(source).toContain('pickHailuoFramePorts');
    expect(source).toContain('pickHailuoInputStrategy');
    expect(source).not.toContain('isHailuoFramesModeUi');
    expect(source).not.toMatch(/const hailuoPayload: Record<string, unknown> = \{/);
});
