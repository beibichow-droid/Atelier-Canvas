import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyHappyHorseFalEditDefaultPrompt,
    applyHappyHorseFalI2vDefaultPrompt,
    applyHappyHorseFalR2vDefaultPrompt,
    buildHappyHorseFalPayload,
    collectHappyHorseFalRefs,
    planHappyHorseFalRequest,
    resolveHappyHorseFalSubmitPrompt,
    sliceHappyHorseFalEditImages,
    sliceHappyHorseFalR2vImages,
    HAPPY_HORSE_FAL_EDIT_DEFAULT_PROMPT,
    HAPPY_HORSE_FAL_EDIT_NEED_VIDEO_ERROR,
    HAPPY_HORSE_FAL_I2V_DEFAULT_PROMPT,
} from './happyHorseFalRequestAdapter';

it('plans t2v / i2v / r2v / edit without inventing generate()', () => {
    const t2v = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '8s', resolution: '720p' },
        durationNum: '5s',
        ratio: '16:9',
        imageCount: 0,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/alibaba/happy-horse/text-to-video',
    );
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.resolutionStr).toBe('720p');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { happyHorseWorkflowMode: 't2v' },
        durationNum: 5,
        ratio: '9:16',
        resolution: '1080p',
        imageCount: 1,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.aspectRatio).toBe('9:16');

    const autoR2v = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { happyHorseWorkflowMode: 't2v' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 2,
    });
    expect(autoR2v?.mode).toBe('r2v');
    expect(autoR2v?.endpoint).toContain('/reference-to-video');

    const legacyI2v = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { happyHorseWorkflowMode: 'i2v' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 0,
    });
    expect(legacyI2v?.mode).toBe('t2v');

    const r2v = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { happyHorseWorkflowMode: 'r2v', duration: '10s' },
        durationNum: 6,
        ratio: '1:1',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/reference-to-video');
    expect(r2v?.durationSec).toBe(10);

    const edit = planHappyHorseFalRequest({
        currentModel: 'happy-horse-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { happyHorseWorkflowMode: 'edit', happyHorseAudioSetting: 'origin' },
        durationNum: 5,
        ratio: '16:9',
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(edit?.audioSetting).toBe('origin');
    expect(edit?.endpoint).toContain('/video-edit');
    expect(HAPPY_HORSE_FAL_EDIT_NEED_VIDEO_ERROR).toMatch(/源视频/);

    expect(
        planHappyHorseFalRequest({
            currentModel: 'kling-native-4k-fal',
            baseUrl: 'https://comfly.invalid',
            settings: {},
            durationNum: 5,
            ratio: '16:9',
        }),
    ).toBeNull();
});

it('collects image/video and skips audio; strip ignores meta extras', () => {
    const refs = collectHappyHorseFalRefs({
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
    expect(sliceHappyHorseFalR2vImages(Array.from({ length: 12 }, (_, i) => `${i}`))).toHaveLength(9);
    expect(sliceHappyHorseFalEditImages(Array.from({ length: 8 }, (_, i) => `${i}`))).toHaveLength(5);
});

it('builds Fal JSON with image_urls / audio_setting and default tags', () => {
    const t2v = buildHappyHorseFalPayload({
        prompt: '  walk  ',
        mode: 't2v',
        durationSec: 8,
        aspectRatio: '16:9',
        resolutionStr: '1080p',
        audioSetting: 'auto',
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        duration: 8,
        aspect_ratio: '16:9',
        resolution: '1080p',
        enable_safety_checker: true,
    });
    expect(t2v.audio_setting).toBeUndefined();
    expect('setNodes' in t2v).toBe(false);

    const i2v = applyHappyHorseFalI2vDefaultPrompt(
        buildHappyHorseFalPayload({
            prompt: '',
            mode: 'i2v',
            durationSec: 5,
            aspectRatio: '9:16',
            resolutionStr: '720p',
            audioSetting: 'auto',
            imageUrl: 'https://cdn.invalid/a.png',
        }),
    );
    expect(i2v.prompt).toBe(HAPPY_HORSE_FAL_I2V_DEFAULT_PROMPT);
    expect(i2v.aspect_ratio).toBeUndefined();
    expect(i2v.image_url).toBe('https://cdn.invalid/a.png');

    const r2v = applyHappyHorseFalR2vDefaultPrompt(
        buildHappyHorseFalPayload({
            prompt: 'keep walking',
            mode: 'r2v',
            durationSec: 6,
            aspectRatio: '16:9',
            resolutionStr: '1080p',
            audioSetting: 'auto',
            imageUrls: ['https://cdn.invalid/a.png'],
        }),
        1,
    );
    expect(r2v.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(String(r2v.prompt)).toMatch(/^character1 /);
    expect(resolveHappyHorseFalSubmitPrompt({
        prompt: '@图片1 walk',
        strip: [{ type: 'image' }],
        mode: 'r2v',
    })).toContain('character1');

    const edit = applyHappyHorseFalEditDefaultPrompt(
        buildHappyHorseFalPayload({
            prompt: '   ',
            mode: 'edit',
            durationSec: 5,
            aspectRatio: '16:9',
            resolutionStr: '1080p',
            audioSetting: 'origin',
            videoUrl: 'https://cdn.invalid/src.mp4',
        }),
        0,
    );
    expect(edit.audio_setting).toBe('origin');
    expect(edit.duration).toBeUndefined();
    expect(edit.aspect_ratio).toBeUndefined();
    expect(edit.video_url).toBe('https://cdn.invalid/src.mp4');
    expect(edit.prompt).toBe(HAPPY_HORSE_FAL_EDIT_DEFAULT_PROMPT);
});

it('useGeneration wires Happy Horse Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/happyHorseFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveHappyHorseFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planHappyHorseFalRequest');
    expect(source).toContain('collectHappyHorseFalRefs');
    expect(source).toContain('buildHappyHorseFalPayload');
    expect(source).not.toMatch(/const falApiPath = apiPathForHappyHorseFalMode\(mode\)/);
});
