import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGrok15VideoPayload,
    collectGrok15VideoRefs,
    pickGrok15SourceImages,
    planGrok15VideoRequest,
    resolveGrok15R2vNeedRefError,
    resolveGrok15SourceVideoError,
    resolveGrok15SubmitPrompt,
    sliceGrok15R2vImages,
    GROK_15_EDIT_DEFAULT_PROMPT,
    GROK_15_EDIT_NEED_VIDEO_ERROR,
    GROK_15_I2V_DEFAULT_PROMPT,
    GROK_15_I2V_NEED_IMAGE_ERROR,
    GROK_15_R2V_VIDEO_LINK_ERROR,
    GROK_15_T2V_DEFAULT_PROMPT,
} from './grok15VideoRequestAdapter';

it('plans official workflows without inventing generate() or Fal paths', () => {
    const t2v = planGrok15VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://xai.invalid',
        settings: {},
        durationNum: '8s',
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: false,
        resolvedPlatformGroup: 'other',
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://xai.invalid/xai/v1/videos/generations');
    expect(t2v?.apiModel).toBe('grok-imagine-video-1.5');
    expect(t2v?.durationInt).toBe(8);
    expect(t2v?.openAiCompat).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const promoted = planGrok15VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://xai.invalid',
        settings: { grok15WorkflowMode: 'i2v' },
        durationNum: 5,
        ratio: '9:16',
        imageCount: 2,
        hasSourceVideo: false,
        resolvedPlatformGroup: 'other',
    });
    expect(promoted?.requestedMode).toBe('t2v');
    expect(promoted?.mode).toBe('r2v');
    expect(promoted?.promotedFromI2v).toBe(true);
    expect(promoted?.resolutionStr).toBe('720p');

    const edit = planGrok15VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://xai.invalid',
        settings: { grok15WorkflowMode: 'edit' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: true,
        resolvedPlatformGroup: 'other',
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.apiModel).toBe('grok-imagine-video');
    expect(edit?.endpoint).toContain('/videos/edits');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(resolveGrok15SourceVideoError('edit')).toBe(GROK_15_EDIT_NEED_VIDEO_ERROR);

    const extend = planGrok15VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://xai.invalid',
        settings: { grok15WorkflowMode: 'extend' },
        durationNum: 20,
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: true,
        resolvedPlatformGroup: 'other',
    });
    expect(extend?.mode).toBe('extend');
    expect(extend?.durationInt).toBe(10);
    expect(extend?.endpoint).toContain('/videos/extensions');

    const compat = planGrok15VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: 10,
        ratio: 'Auto',
        imageCount: 0,
        hasSourceVideo: false,
        resolvedPlatformGroup: 'default',
    });
    expect(compat?.openAiCompat).toBe(true);
    expect(compat?.endpoint).toBe('https://comfly.invalid/v1/videos');
    expect(compat?.aspectRatioStr).toBe('16:9');

    expect(planGrok15VideoRequest({
        currentModel: 'grok-3-video-fal',
        baseUrl: 'https://xai.invalid',
        settings: {},
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: false,
    })).toBeNull();
});

it('collects image/video and skips audio', () => {
    const refs = collectGrok15VideoRefs({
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
    expect(sliceGrok15R2vImages(refs.imageRefs)).toEqual(refs.imageRefs);
    expect(resolveGrok15R2vNeedRefError(true)).toBe(GROK_15_R2V_VIDEO_LINK_ERROR);
    expect(GROK_15_I2V_NEED_IMAGE_ERROR).toMatch(/1 张/);
});

it('builds official JSON and OpenAI compat unwrap', () => {
    const t2v = buildGrok15VideoPayload({
        grokPrompt: '',
        mode: 't2v',
        apiModel: 'grok-imagine-video-1.5',
        durationInt: 8,
        aspectRatioStr: '16:9',
        resolutionStr: '720p',
        openAiCompat: false,
    });
    expect(t2v).toMatchObject({
        model: 'grok-imagine-video-1.5',
        prompt: GROK_15_T2V_DEFAULT_PROMPT,
        duration: 8,
        aspect_ratio: '16:9',
        resolution: '720p',
    });
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildGrok15VideoPayload({
        grokPrompt: '',
        mode: 'i2v',
        apiModel: 'grok-imagine-video-1.5',
        durationInt: 5,
        aspectRatioStr: '9:16',
        resolutionStr: '720p',
        openAiCompat: false,
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(i2v.prompt).toBe(GROK_15_I2V_DEFAULT_PROMPT);
    expect(i2v.image).toEqual({ url: 'https://cdn.invalid/a.png' });

    const r2v = buildGrok15VideoPayload({
        grokPrompt: '',
        mode: 'r2v',
        apiModel: 'grok-imagine-video-1.5',
        durationInt: 6,
        aspectRatioStr: '16:9',
        resolutionStr: '720p',
        openAiCompat: false,
        grokRefCount: 2,
        referenceImageUrls: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
        voices: ['eve'],
    });
    expect(String(r2v.prompt)).toBe('<IMAGE_1> <IMAGE_2> ');
    expect(r2v.reference_images).toEqual([
        { url: 'https://cdn.invalid/a.png' },
        { url: 'https://cdn.invalid/b.png' },
    ]);
    expect(r2v.reference_audios).toEqual([{ voice_id: 'eve' }]);
    expect(resolveGrok15SubmitPrompt('@图片1 walk')).toContain('<IMAGE_1>');

    const edit = buildGrok15VideoPayload({
        grokPrompt: '   ',
        mode: 'edit',
        apiModel: 'grok-imagine-video',
        durationInt: 5,
        aspectRatioStr: '16:9',
        resolutionStr: '720p',
        openAiCompat: false,
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(edit.prompt).toBe(GROK_15_EDIT_DEFAULT_PROMPT);
    expect(edit.duration).toBeUndefined();
    expect(edit.aspect_ratio).toBeUndefined();
    expect(edit.video).toEqual({ url: 'https://cdn.invalid/src.mp4' });

    const compat = buildGrok15VideoPayload({
        grokPrompt: 'walk',
        mode: 'i2v',
        apiModel: 'grok-imagine-video-1.5',
        durationInt: 8,
        aspectRatioStr: '16:9',
        resolutionStr: '720p',
        openAiCompat: true,
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(compat.seconds).toBe('8');
    expect(compat.duration).toBeUndefined();
    expect(compat.image).toBe('https://cdn.invalid/a.png');
});

it('picks the first collected image only for i2v', () => {
    expect(pickGrok15SourceImages({
        mode: 'i2v',
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual(['https://cdn.invalid/a.png']);
    expect(pickGrok15SourceImages({
        mode: 'r2v',
        imageRefs: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual([]);
    expect(pickGrok15SourceImages({
        mode: 't2v',
        imageRefs: ['https://cdn.invalid/a.png'],
    })).toEqual([]);
    expect(pickGrok15SourceImages({
        mode: 'i2v',
        imageRefs: [],
    })).toEqual([]);
});

it('useGeneration wires Grok 1.5 official protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/grok15VideoRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('processImageForVideoAPI');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrok15VideoRequest');
    expect(source).toContain('collectGrok15VideoRefs');
    expect(source).toContain('pickGrok15SourceImages');
    expect(source).toContain('buildGrok15VideoPayload');
    expect(source).not.toMatch(/endpoint = grok15VideoSubmitPath\(baseUrl, mode,/);
});
