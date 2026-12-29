import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildFlux3FalVideoPayload,
    collectFlux3FalRefs,
    pickFlux3FalFrameSources,
    planFlux3FalRequest,
    resolveFlux3FalRequestFlags,
    resolveFlux3FalSourceVideoError,
    sliceFlux3FalKeyframeImages,
    FLUX_3_FAL_EDIT_DEFAULT_PROMPT,
    FLUX_3_FAL_EDIT_NEED_VIDEO_ERROR,
    FLUX_3_FAL_EXTEND_DEFAULT_PROMPT,
    FLUX_3_FAL_KEYFRAMES_MIN_ERROR,
} from './flux3VideoFalRequestAdapter';

it('plans t2v / i2v / flf / keyframes / edit / extend without inventing generate()', () => {
    const t2v = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '8s' },
        durationNum: '5s',
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/blackforestlabs/flux-3/text-to-video',
    );
    expect(t2v?.durationValue).toBe(8);
    expect(t2v?.generateAudio).toBe(true);
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { flux3GenerateAudio: false, resolution: '1080p' },
        durationNum: 5,
        ratio: 'Auto',
        imageCount: 1,
        hasStart: false,
        hasEnd: false,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.aspectRatio).toBe('auto');
    expect(i2v?.generateAudio).toBe(false);
    expect(i2v?.resolutionStr).toBe('1080p');

    const keyframes = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 6,
        ratio: '16:9',
        imageCount: 2,
        hasStart: false,
        hasEnd: false,
    });
    expect(keyframes?.mode).toBe('keyframes');
    expect(keyframes?.endpoint).toContain('/keyframes-to-video');

    const flf = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { veoFramesMode: true },
        durationNum: 'auto',
        ratio: '16:9',
        imageCount: 0,
        hasStart: true,
        hasEnd: true,
    });
    expect(flf?.isFramesMode).toBe(true);
    expect(flf?.mode).toBe('flf');
    expect(flf?.durationValue).toBe(5);
    expect(flf?.endpoint).toContain('/first-last-frame-to-video');

    const edit = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { flux3WorkflowMode: 'edit' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(edit?.endpoint).toContain('/edit-video');
    expect(resolveFlux3FalSourceVideoError('edit')).toBe(FLUX_3_FAL_EDIT_NEED_VIDEO_ERROR);

    const extend = planFlux3FalRequest({
        currentModel: 'flux-3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { flux3WorkflowMode: 'extend' },
        durationNum: 10,
        ratio: '9:16',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(extend?.mode).toBe('extend');
    expect(extend?.endpoint).toContain('/extend-video');

    expect(planFlux3FalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    })).toBeNull();
});

it('collects image/video and skips audio', () => {
    expect(resolveFlux3FalRequestFlags({ veoFramesMode: true }).isFramesMode).toBe(true);
    expect(resolveFlux3FalRequestFlags({
        flux3WorkflowMode: 'edit',
        veoFramesMode: true,
    }).isFramesMode).toBe(false);
    const refs = collectFlux3FalRefs({
        refImages: [
            'https://cdn.invalid/a.png',
            'https://cdn.invalid/clip.mp4',
            'https://cdn.invalid/voice.mp3',
        ],
        refMetaByRawUrl: new Map([
            ['https://cdn.invalid/clip.mp4', { type: 'video' }],
            ['https://cdn.invalid/voice.mp3', { type: 'audio' }],
            ['https://cdn.invalid/extra.png', { type: 'image' }],
        ]),
    });
    expect(refs.imageRefs).toEqual(['https://cdn.invalid/a.png', 'https://cdn.invalid/extra.png']);
    expect(refs.videoRefs).toEqual(['https://cdn.invalid/clip.mp4']);
    expect(sliceFlux3FalKeyframeImages(refs.imageRefs)).toEqual(refs.imageRefs);
    expect(FLUX_3_FAL_KEYFRAMES_MIN_ERROR).toMatch(/2 张/);
});

it('builds Fal JSON with safety_tolerance and default prompts', () => {
    const t2v = buildFlux3FalVideoPayload({
        prompt: '  walk  ',
        mode: 't2v',
        durationValue: 8,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        generateAudio: true,
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        safety_tolerance: 2,
        duration: 8,
        aspect_ratio: '16:9',
        resolution: '720p',
        generate_audio: true,
    });
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildFlux3FalVideoPayload({
        prompt: '',
        mode: 'i2v',
        durationValue: 'auto',
        aspectRatio: 'auto',
        resolutionStr: '1080p',
        generateAudio: false,
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(i2v.prompt).toBe(' ');
    expect(i2v.duration).toBe('auto');
    expect(i2v.image_url).toBe('https://cdn.invalid/a.png');

    const flf = buildFlux3FalVideoPayload({
        prompt: 'pair',
        mode: 'flf',
        durationValue: 5,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        generateAudio: true,
        startImageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
    });
    expect(flf.start_image_url).toBe('https://cdn.invalid/a.png');
    expect(flf.end_image_url).toBe('https://cdn.invalid/b.png');

    const keyframes = buildFlux3FalVideoPayload({
        prompt: 'move',
        mode: 'keyframes',
        durationValue: 5,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        generateAudio: true,
        hostedImageUrls: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    });
    expect(Array.isArray(keyframes.keyframes)).toBe(true);
    expect((keyframes.keyframes as unknown[]).length).toBe(2);

    const edit = buildFlux3FalVideoPayload({
        prompt: '   ',
        mode: 'edit',
        durationValue: 5,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        generateAudio: true,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(edit.prompt).toBe(FLUX_3_FAL_EDIT_DEFAULT_PROMPT);
    expect(edit.aspect_ratio).toBeUndefined();
    expect(edit.duration).toBeUndefined();
    expect(edit.video_url).toBe('https://cdn.invalid/src.mp4');

    const extend = buildFlux3FalVideoPayload({
        prompt: '',
        mode: 'extend',
        durationValue: 10,
        aspectRatio: '9:16',
        resolutionStr: '720p',
        generateAudio: true,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(extend.prompt).toBe(FLUX_3_FAL_EXTEND_DEFAULT_PROMPT);
    expect(extend.duration).toBe(10);
});

it('picks i2v start only and flf both frames', () => {
    expect(pickFlux3FalFrameSources({
        mode: 'i2v',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/start.png' });
    expect(pickFlux3FalFrameSources({
        mode: 'i2v',
        isFramesMode: false,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickFlux3FalFrameSources({
        mode: 'flf',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/start.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickFlux3FalFrameSources({
        mode: 'flf',
        isFramesMode: true,
        startFrame: null,
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/a.png',
        endSource: 'https://cdn.invalid/b.png',
    });
    expect(pickFlux3FalFrameSources({
        mode: 'flf',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/start.png' });
    expect(pickFlux3FalFrameSources({
        mode: 'keyframes',
        isFramesMode: false,
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({});
});

it('useGeneration wires Flux 3 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/flux3VideoFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveFlux3FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planFlux3FalRequest');
    expect(source).toContain('collectFlux3FalRefs');
    expect(source).toContain('pickFlux3FalFrameSources');
    expect(source).toContain('buildFlux3FalVideoPayload');
    expect(source).not.toMatch(/const falApiPath = apiPathForFlux3FalMode\(mode\)/);
});
