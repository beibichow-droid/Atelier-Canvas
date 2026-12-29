import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildVeo31FalVideoPayload,
    pickVeo31FalFramePorts,
    pickVeo31FalSourceImages,
    planVeo31FalRequest,
    VEO31_FAL_R2V_MIN_IMAGES_ERROR,
} from './veo31VideoFalRequestAdapter';

it('plans t2v / i2v / flf / r2v endpoints without inventing generate()', () => {
    const t2v = planVeo31FalRequest({
        currentModel: 'google-veo3.1-fast-fal',
        baseUrl: 'https://comfly.invalid',
        veoFramesMode: false,
        hasStartEndFrames: false,
        refImageCount: 0,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.variant).toBe('fast');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/veo3.1/fast');
    expect('generate' in (t2v || {})).toBe(false);

    const flf = planVeo31FalRequest({
        currentModel: 'google-veo3.1-pro-fal',
        baseUrl: 'https://comfly.invalid',
        veoFramesMode: true,
        hasStartEndFrames: true,
        refImageCount: 2,
    });
    expect(flf?.mode).toBe('flf');
    expect(flf?.endpoint).toContain('/first-last-frame-to-video');

    const r2v = planVeo31FalRequest({
        currentModel: 'google-veo3.1-pro-fal',
        baseUrl: 'https://comfly.invalid',
        veoFramesMode: false,
        hasStartEndFrames: false,
        refImageCount: 2,
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/reference-to-video');

    const i2v = planVeo31FalRequest({
        currentModel: 'google-veo3.1-lite-fal',
        baseUrl: 'https://comfly.invalid',
        veoFramesMode: false,
        hasStartEndFrames: false,
        refImageCount: 2,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/lite/image-to-video');

    expect(planVeo31FalRequest({
        currentModel: 'grok-3-fal',
        baseUrl: 'https://comfly.invalid',
        veoFramesMode: false,
        hasStartEndFrames: false,
        refImageCount: 0,
    })).toBeNull();
});

it('builds Fal JSON with auto_fix only on t2v', () => {
    const t2v = buildVeo31FalVideoPayload({
        prompt: '  city  ',
        ratio: '9:16',
        durationSetting: '6s',
        resolution: '1080P',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: 'city',
        aspect_ratio: '9:16',
        duration: '6s',
        resolution: '1080p',
        generate_audio: true,
        auto_fix: true,
        safety_tolerance: '4',
    });
    expect('setNodes' in t2v).toBe(false);

    const flf = buildVeo31FalVideoPayload({
        prompt: '',
        ratio: '16:9',
        durationSetting: '8s',
        resolution: '720P',
        generateAudio: false,
        mode: 'flf',
        firstFrameUrl: 'https://cdn.invalid/s.png',
        lastFrameUrl: 'https://cdn.invalid/e.png',
    });
    expect(flf.prompt).toBe(' ');
    expect(flf.auto_fix).toBe(false);
    expect(flf.generate_audio).toBe(false);
    expect(flf.first_frame_url).toBe('https://cdn.invalid/s.png');
    expect(flf.last_frame_url).toBe('https://cdn.invalid/e.png');

    const r2v = buildVeo31FalVideoPayload({
        prompt: 'walk',
        ratio: 'Auto',
        durationSetting: '4s',
        resolution: '4K',
        mode: 'r2v',
        imageUrls: ['https://a', 'https://b'],
    });
    expect(r2v.aspect_ratio).toBe('16:9');
    expect(r2v.image_urls).toEqual(['https://a', 'https://b']);
    expect(r2v.auto_fix).toBe(false);
    expect(VEO31_FAL_R2V_MIN_IMAGES_ERROR).toMatch(/2 张/);
});

it('picks Fal frame ports only when both exist, then sources by mode', () => {
    expect(pickVeo31FalFramePorts({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual({
        framesMode: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        hasStartEndFrames: true,
    });
    expect(pickVeo31FalFramePorts({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: null,
    }).hasStartEndFrames).toBe(false);
    expect(pickVeo31FalFramePorts({
        framesMode: false,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual({
        framesMode: false,
        startUrl: null,
        endUrl: null,
        hasStartEndFrames: false,
    });

    expect(pickVeo31FalSourceImages({
        mode: 'flf',
        startUrl: 's',
        endUrl: 'e',
        refImages: ['a', 'b', 'c'],
    })).toEqual({ startUrl: 's', endUrl: 'e' });
    expect(pickVeo31FalSourceImages({
        mode: 'i2v',
        startUrl: null,
        endUrl: null,
        refImages: ['a', 'b'],
    })).toEqual({ imageUrl: 'a' });
    expect(pickVeo31FalSourceImages({
        mode: 'r2v',
        startUrl: null,
        endUrl: null,
        refImages: ['a', 'b', 'c', 'd'],
    })).toEqual({ imageUrls: ['a', 'b', 'c'] });
    expect(pickVeo31FalSourceImages({
        mode: 't2v',
        startUrl: null,
        endUrl: null,
        refImages: ['a'],
    })).toEqual({});
});

it('useGeneration wires Veo 3.1 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/veo31VideoFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planVeo31FalRequest');
    expect(source).toContain('buildVeo31FalVideoPayload');
    expect(source).toContain('pickVeo31FalFramePorts');
    expect(source).toContain('pickVeo31FalSourceImages');
    expect(source).not.toMatch(/const falApiPath = apiPathForVeo31FalMode\(variant, mode\)/);
});
