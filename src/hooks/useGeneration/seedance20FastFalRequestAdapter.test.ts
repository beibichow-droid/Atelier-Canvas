import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applySeedance20FastFalR2vDefaultPrompt,
    buildSeedance20FastFalPayload,
    planSeedance20FastFalRequest,
    resolveSeedance20FastFalSubmitPrompt,
    SEEDANCE_20_FAST_FAL_AUDIO_ONLY_ERROR,
    SEEDANCE_20_FAST_FAL_EMPTY_PROMPT,
    SEEDANCE_20_FAST_FAL_I2V_NEED_IMAGE_ERROR,
    SEEDANCE_20_FAST_FAL_R2V_NEED_REF_ERROR,
} from './seedance20FastFalRequestAdapter';

it('plans t2v / i2v / r2v without inventing generate()', () => {
    const t2v = planSeedance20FastFalRequest({
        currentModel: 'seedance-2.0-fast-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '5s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.0/fast/text-to-video');
    expect(t2v?.duration).toBe('5');
    expect(t2v?.resolutionStr).toBe('720p');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.generateAudio).toBe(false);
    expect(t2v?.bitrateMode).toBe('high');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planSeedance20FastFalRequest({
        currentModel: 'seedance-2.0-fast-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: true,
        hasStart: true,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '自适应',
        resolutionUi: '480p',
        ratioUi: '9:16',
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/bytedance/seedance-2.0/fast/image-to-video');
    expect(i2v?.duration).toBe('auto');
    expect(i2v?.resolutionStr).toBe('480p');
    expect(i2v?.generateAudio).toBe(true);
    expect(i2v?.bitrateMode).toBe('standard');

    const r2v = planSeedance20FastFalRequest({
        currentModel: 'seedance-2.0-fast-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 2,
        videoCount: 1,
        audioCount: 0,
        durationUi: '10s',
        resolutionUi: '720p',
        ratioUi: 'Auto',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/bytedance/seedance-2.0/fast/reference-to-video');
    expect(r2v?.duration).toBe('10');
    expect(r2v?.aspectRatio).toBe('auto');

    expect(
        planSeedance20FastFalRequest({
            currentModel: 'seedance-2.0-fast-sdols',
            baseUrl: 'https://comfly.invalid',
            framesMode: false,
            hasStart: false,
            imageCount: 0,
            videoCount: 0,
            audioCount: 0,
            durationUi: '5s',
            resolutionUi: '720p',
            ratioUi: '16:9',
        }),
    ).toBeNull();
});

it('builds Fal JSON and default r2v prompt without setNodes', () => {
    const t2v = buildSeedance20FastFalPayload({
        prompt: '',
        duration: '5',
        resolutionStr: '720p',
        aspectRatio: '16:9',
        generateAudio: true,
        bitrateMode: 'standard',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: SEEDANCE_20_FAST_FAL_EMPTY_PROMPT,
        resolution: '720p',
        aspect_ratio: '16:9',
        duration: '5',
        generate_audio: true,
        bitrate_mode: 'standard',
    });
    expect(t2v).not.toHaveProperty('image_url');
    expect(t2v).not.toHaveProperty('image_urls');

    const i2v = buildSeedance20FastFalPayload({
        prompt: 'walks past',
        duration: 'auto',
        resolutionStr: '720p',
        aspectRatio: 'auto',
        generateAudio: true,
        bitrateMode: 'high',
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/start.png',
        endImageUrl: 'https://cdn.invalid/end.png',
    });
    expect(i2v).toMatchObject({
        prompt: 'walks past',
        image_url: 'https://cdn.invalid/start.png',
        end_image_url: 'https://cdn.invalid/end.png',
        bitrate_mode: 'high',
    });
    expect(i2v).not.toHaveProperty('image_urls');

    const r2v = applySeedance20FastFalR2vDefaultPrompt(
        buildSeedance20FastFalPayload({
            prompt: 'walks past',
            duration: 'auto',
            resolutionStr: '720p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'standard',
            mode: 'r2v',
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.duration).toBe('auto');
    expect(r2v.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(r2v.video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(String(r2v.prompt)).toContain('@Image1');
    expect(String(r2v.prompt)).toContain('@Video1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect('setNodes' in r2v).toBe(false);
    expect(SEEDANCE_20_FAST_FAL_R2V_NEED_REF_ERROR).toMatch(/参考/);
    expect(SEEDANCE_20_FAST_FAL_AUDIO_ONLY_ERROR).toMatch(/音频/);
    expect(SEEDANCE_20_FAST_FAL_I2V_NEED_IMAGE_ERROR).toMatch(/首帧/);
});

it('converts canvas @ tags for r2v and keeps t2v fallback prompt', () => {
    expect(
        resolveSeedance20FastFalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('@Image1 walks past @Video1');
    expect(
        resolveSeedance20FastFalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(SEEDANCE_20_FAST_FAL_EMPTY_PROMPT);
    expect(
        resolveSeedance20FastFalSubmitPrompt({
            prompt: '',
            mode: 'r2v',
            strip: [{ type: 'image' }],
        }),
    ).toBe('');
});

it('useGeneration wires Seedance 2.0 Flash Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/seedance20FastFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveSeedance20FastFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('} else if (isSeedance20FastFalModel(currentModel))');
    expect(source).toContain('planSeedance20FastFalRequest');
    expect(source).toContain('buildSeedance20FastFalPayload');
    expect(source).toContain('collectSeedance20FastFalMaterials');
    expect(source).toContain('[Seedance 2.0 Flash Fal]');
    expect(source).not.toMatch(/const falApiPath = apiPathForSeedance20FastFal/);
});
