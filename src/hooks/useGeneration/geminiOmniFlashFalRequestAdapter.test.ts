import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyGeminiOmniFlashFalR2vDefaultPrompt,
    buildGeminiOmniFlashFalVideoPayload,
    collectGeminiOmniFlashFalRefs,
    pickGeminiOmniFlashFalFrameSources,
    planGeminiOmniFlashFalRequest,
    resolveGeminiOmniFlashFalRequestFlags,
    resolveGeminiOmniFlashFalSubmitPrompt,
    sliceGeminiOmniFlashFalR2vRefs,
    GEMINI_OMNI_FLASH_FAL_EDIT_DEFAULT_PROMPT,
    GEMINI_OMNI_FLASH_FAL_NEED_SOURCE_VIDEO_ERROR,
} from './geminiOmniFlashFalRequestAdapter';

it('plans t2v / i2v / r2v / edit without inventing generate()', () => {
    const t2v = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: '8s',
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.workflowMode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/google/gemini-omni-flash/v1.1/text-to-video',
    );
    expect(t2v?.durationSec).toBe(8);
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 5,
        ratio: '9:16',
        imageCount: 1,
        hasStart: false,
        hasEnd: false,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.aspectRatio).toBe('9:16');

    const r2vFromImages = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 6,
        ratio: '16:9',
        imageCount: 2,
        hasStart: false,
        hasEnd: false,
    });
    expect(r2vFromImages?.mode).toBe('r2v');
    expect(r2vFromImages?.endpoint).toContain('/reference-to-video');

    const frames = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { veoFramesMode: true },
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        hasStart: true,
        hasEnd: true,
    });
    expect(frames?.isFramesMode).toBe(true);
    expect(frames?.mode).toBe('i2v');

    const edit = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { geminiOmniFlashWorkflowMode: 'edit', resolution: '1080p' },
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(edit?.resolutionStr).toBe('1080p');
    expect(edit?.endpoint).toContain('/edit');

    expect(planGeminiOmniFlashFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    })).toBeNull();
});

it('collects image/video and skips audio; strip ignores meta extras', () => {
    expect(resolveGeminiOmniFlashFalRequestFlags({ veoFramesMode: true }).isFramesMode).toBe(true);
    expect(resolveGeminiOmniFlashFalRequestFlags({
        geminiOmniFlashWorkflowMode: 'edit',
        veoFramesMode: true,
    }).isFramesMode).toBe(false);
    const refs = collectGeminiOmniFlashFalRefs({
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
    expect(sliceGeminiOmniFlashFalR2vRefs(refs.imageRefs, refs.videoRefs).vidSlice).toEqual([
        'https://cdn.invalid/clip.mp4',
    ]);
});

it('builds Fal JSON and prefixes r2v labels', () => {
    const t2v = buildGeminiOmniFlashFalVideoPayload({
        prompt: '  walk  ',
        resolutionStr: '720p',
        mode: 't2v',
        aspectRatio: '16:9',
        durationSec: 8,
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        resolution: '720p',
        aspect_ratio: '16:9',
        duration: 8,
    });
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildGeminiOmniFlashFalVideoPayload({
        prompt: '',
        resolutionStr: '720p',
        mode: 'i2v',
        aspectRatio: '16:9',
        durationSec: 5,
        imageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
    });
    expect(i2v.prompt).toBe(' ');
    expect(i2v.image_url).toBe('https://cdn.invalid/a.png');
    expect(i2v.end_image_url).toBe('https://cdn.invalid/b.png');

    const edit = buildGeminiOmniFlashFalVideoPayload({
        prompt: '   ',
        resolutionStr: '1080p',
        mode: 'edit',
        aspectRatio: '16:9',
        durationSec: 8,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(edit.prompt).toBe(GEMINI_OMNI_FLASH_FAL_EDIT_DEFAULT_PROMPT);
    expect(edit.aspect_ratio).toBeUndefined();
    expect(edit.duration).toBeUndefined();
    expect(edit.video_url).toBe('https://cdn.invalid/src.mp4');

    const r2v = applyGeminiOmniFlashFalR2vDefaultPrompt(
        buildGeminiOmniFlashFalVideoPayload({
            prompt: 'keep walking',
            resolutionStr: '720p',
            mode: 'r2v',
            aspectRatio: '16:9',
            durationSec: 6,
            imageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
    );
    expect(String(r2v.prompt)).toMatch(/^<IMAGE_REF_0> <VIDEO_REF_0> /);
    expect(resolveGeminiOmniFlashFalSubmitPrompt('@图片1 walk', [{ type: 'image' }])).toContain(
        '<IMAGE_REF_0>',
    );
    expect(GEMINI_OMNI_FLASH_FAL_NEED_SOURCE_VIDEO_ERROR).toMatch(/源视频/);

    const extend = buildGeminiOmniFlashFalVideoPayload({
        prompt: '',
        resolutionStr: '720p',
        mode: 'extend',
        aspectRatio: '16:9',
        durationSec: 8,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(extend.prompt).toBe('Continue the scene.');
    expect(extend.aspect_ratio).toBeUndefined();
    expect(extend.duration).toBe(8);
    expect(extend.video_url).toBe('https://cdn.invalid/src.mp4');

    const upscale = buildGeminiOmniFlashFalVideoPayload({
        prompt: 'ignore me',
        resolutionStr: '4k',
        mode: 'upscale',
        aspectRatio: '16:9',
        durationSec: 8,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(upscale).toEqual({
        resolution: '4k',
        video_url: 'https://cdn.invalid/src.mp4',
    });
});

it('plans Gemini Omni Flash 1.2 endpoints and duration caps', () => {
    const t2v = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-1.2-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { resolution: '1080p' },
        durationNum: '15s',
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/google/gemini-omni-flash/v1.2/text-to-video',
    );
    expect(t2v?.durationSec).toBe(15);

    const frames = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-1.2-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { veoFramesMode: true },
        durationNum: 12,
        ratio: '9:16',
        imageCount: 0,
        hasStart: true,
        hasEnd: true,
    });
    expect(frames?.mode).toBe('i2v');
    expect(frames?.durationSec).toBe(10);
    expect(frames?.endpoint).toContain('/v1.2/image-to-video');

    const extend = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-1.2-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { geminiOmniFlashWorkflowMode: 'extend', resolution: '720p' },
        durationNum: 15,
        ratio: '16:9',
        imageCount: 2,
        hasStart: false,
        hasEnd: false,
    });
    expect(extend?.mode).toBe('extend');
    expect(extend?.durationSec).toBe(10);
    expect(extend?.needsSourceVideo).toBe(true);
    expect(extend?.endpoint).toContain('/v1.2/extend');

    const upscale = planGeminiOmniFlashFalRequest({
        currentModel: 'gemini-omini-flash-1.2-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { geminiOmniFlashWorkflowMode: 'upscale', resolution: '360p' },
        durationNum: 8,
        ratio: '16:9',
        imageCount: 0,
        hasStart: false,
        hasEnd: false,
    });
    expect(upscale?.mode).toBe('upscale');
    expect(upscale?.resolutionStr).toBe('1080p');
    expect(upscale?.endpoint).toContain('/v1.2/upscale');

    expect(
        sliceGeminiOmniFlashFalR2vRefs(
            Array.from({ length: 12 }, (_, i) => `img-${i}`),
            ['v1', 'v2', 'v3', 'v4'],
            'gemini-omini-flash-1.2-fal',
        ).imgSlice,
    ).toHaveLength(10);
});

it('picks i2v frames only in frames mode', () => {
    expect(pickGeminiOmniFlashFalFrameSources({
        mode: 'i2v',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/start.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickGeminiOmniFlashFalFrameSources({
        mode: 'i2v',
        isFramesMode: true,
        startFrame: null,
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickGeminiOmniFlashFalFrameSources({
        mode: 'i2v',
        isFramesMode: false,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickGeminiOmniFlashFalFrameSources({
        mode: 'i2v',
        isFramesMode: false,
        startFrame: null,
        endFrame: null,
        imageRefs: [],
    })).toEqual({});
    expect(pickGeminiOmniFlashFalFrameSources({
        mode: 'r2v',
        isFramesMode: true,
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual({});
});

it('useGeneration wires Gemini Omni Flash Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/geminiOmniFlashFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveGeminiOmniFlashFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGeminiOmniFlashFalRequest');
    expect(source).toContain('collectGeminiOmniFlashFalRefs');
    expect(source).toContain('pickGeminiOmniFlashFalFrameSources');
    expect(source).toContain('buildGeminiOmniFlashFalVideoPayload');
    expect(source).not.toMatch(/const falApiPath = apiPathForGeminiOmniFlashFalMode\(mode\)/);
});
