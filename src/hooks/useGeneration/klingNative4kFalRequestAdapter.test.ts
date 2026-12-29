import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyKlingNative4kFalR2vDefaultPrompt,
    applyKlingNative4kFalV2vDefaultPrompt,
    buildKlingNative4kFalVideoPayload,
    collectKlingNative4kFalRefs,
    pickKlingNative4kFalFrameSources,
    planKlingNative4kFalRequest,
    resolveKlingNative4kFalRequestFlags,
    resolveKlingNative4kFalSourceVideoError,
    resolveKlingNative4kFalSubmitPrompt,
    sliceKlingNative4kFalR2vImages,
    KLING_NATIVE_4K_FAL_EDIT_DEFAULT_PROMPT,
    KLING_NATIVE_4K_FAL_EDIT_NEED_VIDEO_ERROR,
    KLING_NATIVE_4K_FAL_V2V_DEFAULT_PROMPT,
    KLING_O1_FAL_T2V_NEED_IMAGE_ERROR,
} from './klingNative4kFalRequestAdapter';

it('plans t2v / i2v / r2v / edit / v2v-ref without inventing generate()', () => {
    const t2v = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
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
        'https://comfly.invalid/fal/fal-ai/kling-video/o3/4k/text-to-video',
    );
    expect(t2v?.durationStr).toBe('8');
    expect(t2v?.generateAudio).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kSound: 'on' },
        durationNum: 5,
        ratio: '9:16',
        imageCount: 1,
        hasStart: false,
        hasEnd: false,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.generateAudio).toBe(true);

    const r2v = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 6,
        ratio: '16:9',
        imageCount: 2,
        hasStart: false,
        hasEnd: false,
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/reference-to-video');

    const frames = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { veoFramesMode: true },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: true,
        hasEnd: true,
    });
    expect(frames?.isFramesMode).toBe(true);
    expect(frames?.mode).toBe('i2v');

    const edit = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kWorkflowMode: 'edit', klingNative4kKeepAudio: 'off' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(edit?.keepAudio).toBe(false);
    expect(edit?.endpoint).toContain('/video-to-video/edit');
    expect(resolveKlingNative4kFalSourceVideoError('edit')).toBe(
        KLING_NATIVE_4K_FAL_EDIT_NEED_VIDEO_ERROR,
    );

    const v2v = planKlingNative4kFalRequest({
        currentModel: 'kling-native-4k-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kWorkflowMode: 'v2v-ref' },
        durationNum: 10,
        ratio: 'Auto',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(v2v?.mode).toBe('v2v-ref');
    expect(v2v?.aspectRatio).toBe('auto');
    expect(v2v?.endpoint).toContain('/video-to-video/reference');

    expect(planKlingNative4kFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    })).toBeNull();

    const o3Pro = planKlingNative4kFalRequest({
        currentModel: 'kling-o3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '5s' },
        durationNum: '5s',
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(o3Pro?.mode).toBe('t2v');
    expect(o3Pro?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/o3/pro/text-to-video',
    );

    const o3Edit = planKlingNative4kFalRequest({
        currentModel: 'kling-o3-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kWorkflowMode: 'edit' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(o3Edit?.endpoint).toContain('/o3/pro/video-to-video/edit');

    const o3Std = planKlingNative4kFalRequest({
        currentModel: 'kling-o3-standard-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '10s' },
        durationNum: '5s',
        ratio: '16:9',
        imageCount: 1,
        hasStart: false,
        hasEnd: false,
    });
    expect(o3Std?.mode).toBe('i2v');
    expect(o3Std?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/o3/standard/image-to-video',
    );

    const o3StdRef = planKlingNative4kFalRequest({
        currentModel: 'kling-o3-standard-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kWorkflowMode: 'v2v-ref' },
        durationNum: 8,
        ratio: 'Auto',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(o3StdRef?.mode).toBe('v2v-ref');
    expect(o3StdRef?.aspectRatio).toBe('auto');
    expect(o3StdRef?.endpoint).toContain('/o3/standard/video-to-video/reference');

    const o1Pro = planKlingNative4kFalRequest({
        currentModel: 'kling-o1-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '8s' },
        durationNum: '5s',
        ratio: '16:9',
        imageCount: 1,
        hasStart: false,
        hasEnd: false,
    });
    expect(o1Pro?.isO1).toBe(true);
    expect(o1Pro?.mode).toBe('i2v');
    expect(o1Pro?.generateAudio).toBe(false);
    expect(o1Pro?.endpoint).toBe(
        'https://comfly.invalid/fal/fal-ai/kling-video/o1/image-to-video',
    );

    const o1StdFrames = planKlingNative4kFalRequest({
        currentModel: 'kling-o1-standard-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { veoFramesMode: true, duration: '12s' },
        durationNum: 12,
        ratio: '16:9',
        imageCount: 0,
        hasStart: true,
        hasEnd: true,
    });
    expect(o1StdFrames?.mode).toBe('i2v');
    expect(o1StdFrames?.durationStr).toBe('10');
    expect(o1StdFrames?.endpoint).toContain('/o1/standard/image-to-video');

    const o1TextOnly = planKlingNative4kFalRequest({
        currentModel: 'kling-o1-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(o1TextOnly?.mode).toBe('t2v');
    expect(o1TextOnly?.isO1).toBe(true);
    expect(KLING_O1_FAL_T2V_NEED_IMAGE_ERROR).toMatch(/参考图或首帧/);

    const o1Edit = planKlingNative4kFalRequest({
        currentModel: 'kling-o1-standard-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingNative4kWorkflowMode: 'edit' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(o1Edit?.endpoint).toContain('/o1/standard/video-to-video/edit');
    expect(o1Edit?.keepAudio).toBe(true);
});

it('collects image/video and skips audio; strip ignores meta extras', () => {
    expect(resolveKlingNative4kFalRequestFlags({ veoFramesMode: true }).isFramesMode).toBe(true);
    expect(resolveKlingNative4kFalRequestFlags({
        klingNative4kWorkflowMode: 'edit',
        veoFramesMode: true,
    }).isFramesMode).toBe(false);
    const refs = collectKlingNative4kFalRefs({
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
    expect(refs.strip).toEqual([{ type: 'image' }, { type: 'video' }]);
    expect(sliceKlingNative4kFalR2vImages(refs.imageRefs)).toEqual(refs.imageRefs);
});

it('builds Fal JSON with elements / keep_audio and default tags', () => {
    const t2v = buildKlingNative4kFalVideoPayload({
        prompt: '  walk  ',
        mode: 't2v',
        durationStr: '8',
        aspectRatio: '16:9',
        generateAudio: false,
        keepAudio: true,
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        shot_type: 'customize',
        duration: '8',
        aspect_ratio: '16:9',
        generate_audio: false,
    });
    expect(t2v.keep_audio).toBeUndefined();
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildKlingNative4kFalVideoPayload({
        prompt: '',
        mode: 'i2v',
        durationStr: '5',
        aspectRatio: '9:16',
        generateAudio: true,
        keepAudio: true,
        imageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
    });
    expect(i2v.prompt).toBe(' ');
    expect(i2v.aspect_ratio).toBeUndefined();
    expect(i2v.image_url).toBe('https://cdn.invalid/a.png');
    expect(i2v.end_image_url).toBe('https://cdn.invalid/b.png');

    const o1i2v = buildKlingNative4kFalVideoPayload({
        prompt: 'morph',
        mode: 'i2v',
        durationStr: '5',
        aspectRatio: '16:9',
        generateAudio: true,
        keepAudio: true,
        imageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
        isO1: true,
    });
    expect(o1i2v.start_image_url).toBe('https://cdn.invalid/a.png');
    expect(o1i2v.image_url).toBeUndefined();
    expect(o1i2v.generate_audio).toBeUndefined();
    expect(o1i2v.shot_type).toBeUndefined();
    expect(o1i2v.end_image_url).toBe('https://cdn.invalid/b.png');
    expect(o1i2v.duration).toBe('5');

    const r2v = applyKlingNative4kFalR2vDefaultPrompt(
        buildKlingNative4kFalVideoPayload({
            prompt: 'keep walking',
            mode: 'r2v',
            durationStr: '6',
            aspectRatio: '16:9',
            generateAudio: false,
            keepAudio: true,
            hostedImageUrls: ['https://cdn.invalid/a.png'],
        }),
        1,
    );
    expect(r2v.elements).toEqual([
        {
            frontal_image_url: 'https://cdn.invalid/a.png',
            reference_image_urls: ['https://cdn.invalid/a.png'],
        },
    ]);
    expect(String(r2v.prompt)).toMatch(/^@Element1 /);
    expect(resolveKlingNative4kFalSubmitPrompt('@图片1 walk', [{ type: 'image' }], 'r2v')).toContain(
        '@Element1',
    );

    const edit = applyKlingNative4kFalV2vDefaultPrompt(
        buildKlingNative4kFalVideoPayload({
            prompt: '   ',
            mode: 'edit',
            durationStr: '5',
            aspectRatio: '16:9',
            generateAudio: false,
            keepAudio: true,
            videoUrl: 'https://cdn.invalid/src.mp4',
        }),
        0,
        'edit',
    );
    expect(edit.keep_audio).toBe(true);
    expect(edit.generate_audio).toBeUndefined();
    expect(edit.aspect_ratio).toBeUndefined();
    expect(edit.prompt).toBe('@Video1');

    const v2v = applyKlingNative4kFalV2vDefaultPrompt(
        buildKlingNative4kFalVideoPayload({
            prompt: '',
            mode: 'v2v-ref',
            durationStr: '10',
            aspectRatio: 'auto',
            generateAudio: false,
            keepAudio: false,
            videoUrl: 'https://cdn.invalid/src.mp4',
        }),
        0,
        'v2v-ref',
    );
    expect(v2v.duration).toBe('10');
    expect(v2v.aspect_ratio).toBe('auto');
    expect(v2v.prompt).toBe('@Video1');
    expect(KLING_NATIVE_4K_FAL_EDIT_DEFAULT_PROMPT).toMatch(/Edit this video/);
    expect(KLING_NATIVE_4K_FAL_V2V_DEFAULT_PROMPT).toMatch(/reference video/);
});

it('picks i2v frames only in frames mode', () => {
    expect(pickKlingNative4kFalFrameSources({
        mode: 'i2v',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/start.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickKlingNative4kFalFrameSources({
        mode: 'i2v',
        isFramesMode: true,
        startFrame: null,
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickKlingNative4kFalFrameSources({
        mode: 'i2v',
        isFramesMode: false,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickKlingNative4kFalFrameSources({
        mode: 'i2v',
        isFramesMode: false,
        startFrame: null,
        endFrame: null,
        imageRefs: [],
    })).toEqual({});
    expect(pickKlingNative4kFalFrameSources({
        mode: 'r2v',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({});
});

it('useGeneration wires Kling Native 4k Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/klingNative4kFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveKlingNative4kFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planKlingNative4kFalRequest');
    expect(source).toContain('collectKlingNative4kFalRefs');
    expect(source).toContain('pickKlingNative4kFalFrameSources');
    expect(source).toContain('buildKlingNative4kFalVideoPayload');
    expect(source).toContain('KLING_O1_FAL_T2V_NEED_IMAGE_ERROR');
    expect(source).not.toMatch(/const falApiPath = apiPathForKlingNative4kFalMode\(mode\)/);
});
