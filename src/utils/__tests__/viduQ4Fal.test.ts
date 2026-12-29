import { expect, it } from 'vitest';
import {
    VIDU_Q4_FAL_DURATIONS,
    VIDU_Q4_FAL_I2V_PATH,
    VIDU_Q4_FAL_MODEL_ID,
    VIDU_Q4_FAL_RATIOS,
    VIDU_Q4_FAL_RESOLUTIONS,
    VIDU_Q4_FAL_R2V_PATH,
    collectViduQ4FalReferenceStrip,
    convertViduQ4FalPromptTags,
    isViduQ4FalModel,
    normalizeViduQ4FalNodeSettings,
    resolveViduQ4FalAspectRatio,
    resolveViduQ4FalDuration,
    resolveViduQ4FalMode,
    resolveViduQ4FalResolution,
    sliceViduQ4FalRefs,
} from '../viduQ4Fal';
import {
    getDefaultDurationForModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isViduModel,
    isViduQ3Model,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import {
    buildViduQ4FalPayload,
    planViduQ4FalRequest,
    resolveViduQ4FalSubmitPrompt,
    VIDU_Q4_FAL_EMPTY_PROMPT,
    VIDU_Q4_FAL_NEED_START_ERROR,
} from '../../hooks/useGeneration/viduQ4FalRequestAdapter';

it('maps Fal Vidu Q4 duration / resolution / ratio and routes by the canvas frame switch', () => {
    expect(isViduQ4FalModel(VIDU_Q4_FAL_MODEL_ID)).toBe(true);
    expect(isViduQ4FalModel('vidu-q3-mix-fal')).toBe(false);
    expect(resolveViduQ4FalMode(false)).toBe('r2v');
    expect(resolveViduQ4FalMode(true)).toBe('i2v');
    expect(resolveViduQ4FalDuration('5s')).toBe(5);
    expect(resolveViduQ4FalDuration('3s')).toBe(3);
    expect(resolveViduQ4FalDuration('16s')).toBe(16);
    expect(resolveViduQ4FalDuration('1s')).toBe(5);
    expect(resolveViduQ4FalResolution('2k')).toBe('2K');
    expect(resolveViduQ4FalResolution('4K')).toBe('4K');
    expect(resolveViduQ4FalResolution('540P')).toBe('540p');
    expect(resolveViduQ4FalResolution('360p')).toBe('720p');
    expect(resolveViduQ4FalAspectRatio('9:16')).toBe('9:16');
    expect(resolveViduQ4FalAspectRatio('21:9')).toBe('16:9');
});

it('shares Vidu Q4 canvas controls and stays off official Vidu', () => {
    expect(isViduModel(VIDU_Q4_FAL_MODEL_ID)).toBe(false);
    expect(isViduQ3Model(VIDU_Q4_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(VIDU_Q4_FAL_MODEL_ID)).toBe(true);
    expect(getRatiosForModel(VIDU_Q4_FAL_MODEL_ID)).toEqual([...VIDU_Q4_FAL_RATIOS]);
    expect(getDurationsForModel(VIDU_Q4_FAL_MODEL_ID)).toEqual([...VIDU_Q4_FAL_DURATIONS]);
    expect(getResolutionsForModel(VIDU_Q4_FAL_MODEL_ID)).toEqual([...VIDU_Q4_FAL_RESOLUTIONS]);
    expect(getDefaultDurationForModel(VIDU_Q4_FAL_MODEL_ID)).toBe('5s');
    const reference = resolveVideoToolbarParamOptions(VIDU_Q4_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
    });
    expect(reference.showGenMode).toBe(true);
    expect(reference.grok15ModeOptions).toEqual([]);
    expect(reference.showRatioSection).toBe(true);
    expect(reference.showAudio).toBe(true);
    expect(reference.audioField).toBe('viduQ4FalAudio');
    expect(reference.audioEnabled).toBe(false);
    expect(reference.ratioHint).toMatch(/12/);
    const frames = resolveVideoToolbarParamOptions(VIDU_Q4_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        veoFramesMode: true,
    });
    expect(frames.framesMode).toBe(true);
    expect(frames.showRatioSection).toBe(false);
    expect(frames.showAudio).toBe(false);
    expect(frames.ratioHint).toMatch(/首帧/);
});

it('normalizes node settings to Fal Q4 defaults', () => {
    const settings: Record<string, unknown> = { ratio: '21:9', duration: '1s', resolution: '360p' };
    normalizeViduQ4FalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        viduQ4FalAudio: false,
    });
});

it('converts canvas @ slots and slices 12 images plus 3 audios', () => {
    const strip = collectViduQ4FalReferenceStrip({
        refImages: ['a.png', 'b.mp3', 'c.png', 'd.mp4'],
        refMetaByRawUrl: new Map([
            ['b.mp3', { type: 'audio' }],
            ['d.mp4', { type: 'video' }],
        ]),
    });
    expect(strip.map((item) => item.type)).toEqual(['image', 'audio', 'image']);
    expect(convertViduQ4FalPromptTags('@1 holds @3 and speaks [voice] @2', strip)).toBe(
        '[@reference_image_1] holds [@reference_image_2] and speaks [voice] [reference_audio_1]',
    );
    expect(convertViduQ4FalPromptTags('[@reference_image_1]', [])).toBe('[@reference_image_1]');
    const many = sliceViduQ4FalRefs([
        ...Array.from({ length: 13 }, (_, i) => ({ type: 'image' as const, url: `i${i}` })),
        ...Array.from({ length: 4 }, (_, i) => ({ type: 'audio' as const, url: `a${i}` })),
    ]);
    expect(many.images).toHaveLength(12);
    expect(many.audios).toHaveLength(3);
});

it('plans reference-to-video and image-to-video without a workflow switch', () => {
    const r2v = planViduQ4FalRequest({
        currentModel: VIDU_Q4_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        durationUi: '8s',
        resolutionUi: '2K',
        ratioUi: '9:16',
        framesMode: false,
        settings: { viduQ4FalAudio: true, seed: 7 },
    });
    expect(r2v?.endpoint).toBe(`https://comfly.invalid/fal/${VIDU_Q4_FAL_R2V_PATH}`);
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.audio).toBe(true);
    expect(r2v?.resolutionStr).toBe('2K');
    const i2v = planViduQ4FalRequest({
        currentModel: VIDU_Q4_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        durationUi: '5s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        framesMode: true,
    });
    expect(i2v?.endpoint).toBe(`https://comfly.invalid/fal/${VIDU_Q4_FAL_I2V_PATH}`);
    expect(i2v?.audio).toBe(false);
    expect(
        planViduQ4FalRequest({
            currentModel: 'vidu-q3-pro-fal',
            baseUrl: 'https://comfly.invalid',
            durationUi: '5s',
            resolutionUi: '720p',
            ratioUi: '16:9',
            framesMode: false,
        }),
    ).toBeNull();

    const prompt = resolveViduQ4FalSubmitPrompt({
        prompt: '@1 walks',
        mode: 'r2v',
        strip: [{ type: 'image' }],
    });
    expect(prompt).toBe('[@reference_image_1] walks');
    expect(resolveViduQ4FalSubmitPrompt({ prompt: '', mode: 'r2v', strip: [] })).toBe(VIDU_Q4_FAL_EMPTY_PROMPT);
    expect(resolveViduQ4FalSubmitPrompt({ prompt: '', mode: 'i2v', strip: [] })).toBe('');

    expect(
        buildViduQ4FalPayload({
            mode: 'r2v',
            prompt,
            durationSec: 8,
            resolutionStr: '2K',
            aspectRatio: '9:16',
            audio: true,
            seed: 7,
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceAudioUrls: ['https://cdn.invalid/v.mp3'],
        }),
    ).toEqual({
        prompt: '[@reference_image_1] walks',
        duration: 8,
        resolution: '2K',
        aspect_ratio: '9:16',
        audio: true,
        seed: 7,
        reference_image_urls: ['https://cdn.invalid/a.png'],
        reference_audio_urls: ['https://cdn.invalid/v.mp3'],
    });
    const imagePayload = buildViduQ4FalPayload({
        mode: 'i2v',
        prompt: '',
        durationSec: 5,
        resolutionStr: '720p',
        aspectRatio: '16:9',
        audio: true,
        imageUrl: 'https://cdn.invalid/start.png',
    });
    expect(imagePayload).toEqual({
        duration: 5,
        resolution: '720p',
        image_url: 'https://cdn.invalid/start.png',
    });
    expect(imagePayload).not.toHaveProperty('aspect_ratio');
    expect(imagePayload).not.toHaveProperty('audio');
    expect(imagePayload).not.toHaveProperty('end_image_url');
    expect(VIDU_Q4_FAL_NEED_START_ERROR).toMatch(/首帧/);
});
