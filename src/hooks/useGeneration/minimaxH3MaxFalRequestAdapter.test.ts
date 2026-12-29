import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyMiniMaxH3MaxFalR2vDefaultPrompt,
    buildMiniMaxH3MaxFalVideoPayload,
    collectMiniMaxH3MaxFalOmniRefs,
    pickMiniMaxH3MaxFalFrameSources,
    planMiniMaxH3MaxFalRequest,
    resolveMiniMaxH3MaxFalRequestFlags,
    resolveMiniMaxH3MaxFalSubmitPrompt,
    MINIMAX_H3_MAX_FAL_AUDIO_ONLY_ERROR,
} from './minimaxH3MaxFalRequestAdapter';

it('plans t2v / turbo-i2v / camera / r2v without inventing generate()', () => {
    const t2v = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: false,
        isFramesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        hasReferenceImage: false,
        durationSetting: '8s',
        resolution: '768P',
        promptExpansionMode: 'quality',
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/minimax/h3-max/text-to-video');
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.expansion).toBe('quality');
    expect('generate' in (t2v || {})).toBe(false);

    const turboI2v = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: true,
        camera: false,
        isFramesMode: false,
        hasStart: false,
        imageCount: 1,
        videoCount: 0,
        audioCount: 0,
        hasReferenceImage: true,
        durationSetting: '5s',
        resolution: '480P',
    });
    expect(turboI2v?.mode).toBe('turbo-i2v');
    expect(turboI2v?.endpoint).toContain('/minimax/h3-max-turbo/image-to-video');

    const camera = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: true,
        isFramesMode: false,
        hasStart: false,
        imageCount: 1,
        videoCount: 0,
        audioCount: 0,
        hasReferenceImage: true,
        durationSetting: '6s',
        resolution: '1080P',
    });
    expect(camera?.mode).toBe('camera');
    expect(camera?.endpoint).toContain('/minimax/h3-max/camera-controls');
    expect(camera?.resolutionStr).toBe('1080P');

    const lipsync = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: false,
        lipsync: true,
        isFramesMode: false,
        hasStart: false,
        imageCount: 1,
        videoCount: 0,
        audioCount: 1,
        hasReferenceImage: true,
        durationSetting: '5s',
        resolution: '2K',
    });
    expect(lipsync?.mode).toBe('lipsync');
    expect(lipsync?.endpoint).toContain('/minimax/h3-max/lip-sync/image-to-video');
    expect(lipsync?.resolutionStr).toBe('2K');

    const reframe = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: false,
        reframe: true,
        isFramesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 1,
        audioCount: 0,
        hasReferenceImage: false,
        durationSetting: '15s',
        resolution: '1080P',
    });
    expect(reframe?.mode).toBe('reframe');
    expect(reframe?.endpoint).toContain('/minimax/h3-max/reframe-video');
    expect(reframe?.resolutionStr).toBe('1080P');

    const r2v = planMiniMaxH3MaxFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: false,
        isFramesMode: false,
        hasStart: false,
        imageCount: 1,
        videoCount: 1,
        audioCount: 0,
        hasReferenceImage: true,
        durationSetting: '10s',
        resolution: '768P',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/minimax/h3-max/reference-to-video');

    expect(planMiniMaxH3MaxFalRequest({
        currentModel: 'sora-2-fal',
        baseUrl: 'https://comfly.invalid',
        turbo: false,
        camera: false,
        isFramesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        hasReferenceImage: false,
        durationSetting: '5s',
        resolution: '768P',
    })).toBeNull();
});

it('collects turbo images only and leaves frames mode empty', () => {
    const flagsTurbo = resolveMiniMaxH3MaxFalRequestFlags({
        h3MaxFalTurbo: true,
        veoFramesMode: true,
    });
    expect(flagsTurbo).toEqual({ turbo: true, camera: false, lipsync: false, reframe: false, isFramesMode: false });

    const flagsFrames = resolveMiniMaxH3MaxFalRequestFlags({ veoFramesMode: true });
    expect(flagsFrames.isFramesMode).toBe(true);

    const turbo = collectMiniMaxH3MaxFalOmniRefs({
        isFramesMode: false,
        turbo: true,
        camera: false,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/clip.mp4'],
        refMetaByRawUrl: new Map([
            ['https://cdn.invalid/clip.mp4', { type: 'video' }],
            ['https://cdn.invalid/extra.png', { type: 'image' }],
        ]),
    });
    expect(turbo.imageRefs).toEqual(['https://cdn.invalid/a.png', 'https://cdn.invalid/extra.png']);
    expect(turbo.videoRefs).toEqual([]);

    const frames = collectMiniMaxH3MaxFalOmniRefs({
        isFramesMode: true,
        turbo: false,
        camera: false,
        refImages: ['https://cdn.invalid/a.png'],
        videoPortRef: 'https://cdn.invalid/clip.mp4',
    });
    expect(frames.imageRefs).toEqual([]);
    expect(frames.videoRefs).toEqual([]);

    const lipsync = collectMiniMaxH3MaxFalOmniRefs({
        isFramesMode: false,
        turbo: false,
        camera: false,
        lipsync: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/clip.mp4'],
        audioPortRef: 'https://cdn.invalid/voice.wav',
        refMetaByRawUrl: new Map([
            ['https://cdn.invalid/clip.mp4', { type: 'video' }],
            ['https://cdn.invalid/voice.wav', { type: 'audio' }],
        ]),
    });
    expect(lipsync.imageRefs).toEqual(['https://cdn.invalid/a.png']);
    expect(lipsync.audioRefs).toEqual(['https://cdn.invalid/voice.wav']);
    expect(lipsync.videoRefs).toEqual([]);

    const reframe = collectMiniMaxH3MaxFalOmniRefs({
        isFramesMode: false,
        turbo: false,
        camera: false,
        reframe: true,
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/clip.mp4'],
        videoPortRef: 'https://cdn.invalid/port.mp4',
        refMetaByRawUrl: new Map([
            ['https://cdn.invalid/clip.mp4', { type: 'video' }],
            ['https://cdn.invalid/extra.png', { type: 'image' }],
        ]),
    });
    expect(reframe.videoRefs).toEqual(['https://cdn.invalid/clip.mp4', 'https://cdn.invalid/port.mp4']);
    expect(reframe.imageRefs).toEqual([]);
    expect(reframe.audioRefs).toEqual([]);
});

it('builds Fal JSON and prefixes r2v labels', () => {
    const t2v = buildMiniMaxH3MaxFalVideoPayload({
        prompt: '  walk  ',
        ratio: 'Auto',
        durationSec: 8,
        resolutionStr: '768P',
        expansion: 'balanced',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        duration: 8,
        resolution: '768P',
        prompt_expansion_mode: 'balanced',
        enable_safety_checker: true,
        aspect_ratio: '16:9',
    });
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildMiniMaxH3MaxFalVideoPayload({
        prompt: '',
        ratio: '16:9',
        durationSec: 5,
        resolutionStr: '480P',
        expansion: 'quality',
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
    });
    expect(i2v.prompt).toBe(' ');
    expect(i2v.aspect_ratio).toBeUndefined();
    expect(i2v.image_url).toBe('https://cdn.invalid/a.png');
    expect(i2v.end_image_url).toBe('https://cdn.invalid/b.png');

    const lipsyncPayload = buildMiniMaxH3MaxFalVideoPayload({
        prompt: 'ignored',
        ratio: '16:9',
        durationSec: 8,
        resolutionStr: '2K',
        expansion: 'quality',
        mode: 'lipsync',
        imageUrl: 'https://cdn.invalid/a.png',
        audioUrl: 'https://cdn.invalid/a.wav',
        enableTranscription: false,
    });
    expect(lipsyncPayload).toEqual({
        image_url: 'https://cdn.invalid/a.png',
        audio_url: 'https://cdn.invalid/a.wav',
        resolution: '2K',
        enable_transcription: false,
        enable_safety_checker: true,
    });
    expect(lipsyncPayload.prompt).toBeUndefined();
    expect(lipsyncPayload.duration).toBeUndefined();

    const reframePayload = buildMiniMaxH3MaxFalVideoPayload({
        prompt: '  wider sky  ',
        ratio: '9:21',
        durationSec: 8,
        resolutionStr: '1080P',
        expansion: 'quality',
        mode: 'reframe',
        videoUrl: 'https://cdn.invalid/clip.mp4',
    });
    expect(reframePayload).toEqual({
        prompt: 'wider sky',
        video_url: 'https://cdn.invalid/clip.mp4',
        aspect_ratio: '9:21',
        resolution: '1080p',
        enable_safety_checker: true,
    });
    const bareReframe = buildMiniMaxH3MaxFalVideoPayload({
        prompt: '   ',
        ratio: 'Auto',
        durationSec: 5,
        resolutionStr: '480P',
        expansion: 'balanced',
        mode: 'reframe',
        videoUrl: 'https://cdn.invalid/clip.mp4',
    });
    expect(bareReframe.prompt).toBeUndefined();
    expect(bareReframe.duration).toBeUndefined();
    expect(bareReframe.aspect_ratio).toBe('16:9');
    expect(bareReframe.resolution).toBe('480p');

    const r2v = applyMiniMaxH3MaxFalR2vDefaultPrompt(
        buildMiniMaxH3MaxFalVideoPayload({
            prompt: 'keep walking',
            ratio: 'Auto',
            durationSec: 10,
            resolutionStr: '768P',
            expansion: 'balanced',
            mode: 'r2v',
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.aspect_ratio).toBe('adaptive');
    expect(String(r2v.prompt)).toMatch(/^Image 1\. Video 1\. /);
    expect(resolveMiniMaxH3MaxFalSubmitPrompt({
        prompt: '@图片1 walk',
        mode: 'r2v',
        strip: [{ type: 'image' }],
    })).toContain('Image 1');
    expect(MINIMAX_H3_MAX_FAL_AUDIO_ONLY_ERROR).toMatch(/音频/);
});

it('picks frame ports first and turbo second image as end', () => {
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'i2v',
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
        refImages: ['https://cdn.invalid/b.png'],
    })).toEqual({
        startSource: 'https://cdn.invalid/start.png',
        endSource: 'https://cdn.invalid/end.png',
    });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'i2v',
        startFrame: null,
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
        refImages: [],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'turbo-i2v',
        startFrame: null,
        endFrame: null,
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
        refImages: [],
    })).toEqual({
        startSource: 'https://cdn.invalid/a.png',
        endSource: 'https://cdn.invalid/b.png',
    });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'camera',
        startFrame: null,
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
        refImages: [],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'lipsync',
        startFrame: null,
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
        refImages: [],
    })).toEqual({ startSource: 'https://cdn.invalid/a.png' });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'i2v',
        startFrame: null,
        endFrame: null,
        imageRefs: [],
        refImages: ['https://cdn.invalid/strip.png'],
    })).toEqual({ startSource: 'https://cdn.invalid/strip.png' });
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 't2v',
        startFrame: 'https://cdn.invalid/start.png',
        endFrame: 'https://cdn.invalid/end.png',
        imageRefs: ['https://cdn.invalid/a.png'],
        refImages: [],
    })).toEqual({});
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'r2v',
        imageRefs: ['https://cdn.invalid/a.png'],
        refImages: [],
    })).toEqual({});
    expect(pickMiniMaxH3MaxFalFrameSources({
        mode: 'i2v',
        startFrame: null,
        endFrame: null,
        imageRefs: [],
        refImages: [],
    })).toEqual({});
});

it('useGeneration wires MiniMax H3 Max Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/minimaxH3MaxFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveMiniMaxH3MaxFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMiniMaxH3MaxFalRequest');
    expect(source).toContain('collectMiniMaxH3MaxFalOmniRefs');
    expect(source).toContain('pickMiniMaxH3MaxFalFrameSources');
    expect(source).toContain('buildMiniMaxH3MaxFalVideoPayload');
    expect(source).not.toMatch(/const falApiPath = apiPathForMiniMaxH3MaxFal\(mode\)/);
});
