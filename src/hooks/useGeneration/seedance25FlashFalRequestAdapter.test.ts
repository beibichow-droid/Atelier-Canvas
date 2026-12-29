import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applySeedance25FlashFalR2vDefaultPrompt,
    buildSeedance25FlashFalPayload,
    planSeedance25FlashFalRequest,
    resolveSeedance25FlashFalSubmitPrompt,
    SEEDANCE_25_FLASH_FAL_AUDIO_ONLY_ERROR,
    SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT,
    SEEDANCE_25_FLASH_FAL_I2V_NEED_IMAGE_ERROR,
    SEEDANCE_25_FLASH_FAL_R2V_NEED_REF_ERROR,
} from './seedance25FlashFalRequestAdapter';

it('plans t2v / i2v / r2v without inventing generate()', () => {
    const t2v = planSeedance25FlashFalRequest({
        currentModel: 'seedance-2.5-flash-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '8s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.5/flash/text-to-video');
    expect(t2v?.duration).toBe('8');
    expect(t2v?.resolutionStr).toBe('720p');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.generateAudio).toBe(false);
    expect(t2v?.bitrateMode).toBe('high');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planSeedance25FlashFalRequest({
        currentModel: 'seedance-2.5-flash-fal',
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
    expect(i2v?.endpoint).toContain('/bytedance/seedance-2.5/flash/image-to-video');
    expect(i2v?.duration).toBe('auto');
    expect(i2v?.resolutionStr).toBe('480p');
    expect(i2v?.aspectRatio).toBe('auto');
    expect(i2v?.generateAudio).toBe(true);
    expect(i2v?.bitrateMode).toBe('standard');

    const r2v = planSeedance25FlashFalRequest({
        currentModel: 'seedance-2.5-flash-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 2,
        videoCount: 1,
        audioCount: 0,
        durationUi: '10s',
        resolutionUi: '720p',
        ratioUi: 'Auto',
        settings: { seedance25WorkflowMode: 'reference', seed: 7 },
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.task).toBe('reference');
    expect(r2v?.endpoint).toContain('/bytedance/seedance-2.5/flash/reference-to-video');
    expect(r2v?.duration).toBe('10');
    expect(r2v?.aspectRatio).toBe('auto');
    expect(r2v?.seed).toBe(7);

    expect(
        planSeedance25FlashFalRequest({
            currentModel: 'seedance-2.5-fal',
            baseUrl: 'https://comfly.invalid',
            framesMode: false,
            hasStart: false,
            imageCount: 0,
            videoCount: 0,
            audioCount: 0,
            durationUi: '8s',
            resolutionUi: '720p',
            ratioUi: '16:9',
        }),
    ).toBeNull();
});

it('builds Fal JSON and default r2v prompt without setNodes', () => {
    const t2v = buildSeedance25FlashFalPayload({
        prompt: '',
        duration: '8',
        resolutionStr: '720p',
        aspectRatio: '16:9',
        generateAudio: true,
        bitrateMode: 'standard',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT,
        resolution: '720p',
        aspect_ratio: '16:9',
        duration: '8',
        generate_audio: true,
        bitrate_mode: 'standard',
    });
    expect(t2v).not.toHaveProperty('image_url');
    expect(t2v).not.toHaveProperty('image_urls');
    expect(t2v).not.toHaveProperty('seed');

    const i2v = buildSeedance25FlashFalPayload({
        prompt: 'walks past',
        duration: 'auto',
        resolutionStr: '720p',
        aspectRatio: '9:16',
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
        aspect_ratio: 'auto',
        bitrate_mode: 'high',
    });
    expect(i2v).not.toHaveProperty('image_urls');

    const r2v = applySeedance25FlashFalR2vDefaultPrompt(
        buildSeedance25FlashFalPayload({
            prompt: 'walks past',
            duration: 'auto',
            resolutionStr: '720p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'standard',
            mode: 'r2v',
            task: 'reference',
            seed: 42,
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.duration).toBe('auto');
    expect(r2v.task).toBe('reference');
    expect(r2v.seed).toBe(42);
    expect(r2v.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(r2v.video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(String(r2v.prompt)).toContain('@Image1');
    expect(String(r2v.prompt)).toContain('@Video1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect('setNodes' in r2v).toBe(false);
    expect(SEEDANCE_25_FLASH_FAL_R2V_NEED_REF_ERROR).toMatch(/参考/);
    expect(SEEDANCE_25_FLASH_FAL_AUDIO_ONLY_ERROR).toMatch(/音频/);
    expect(SEEDANCE_25_FLASH_FAL_I2V_NEED_IMAGE_ERROR).toMatch(/首帧/);
});

it('converts canvas @ tags for r2v and keeps t2v fallback prompt', () => {
    expect(
        resolveSeedance25FlashFalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('@Image1 walks past @Video1');
    expect(
        resolveSeedance25FlashFalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT);
    expect(
        resolveSeedance25FlashFalSubmitPrompt({
            prompt: '',
            mode: 'r2v',
            strip: [{ type: 'image' }],
        }),
    ).toBe('');
    expect(
        buildSeedance25FlashFalPayload({
            prompt: 'keep walking',
            duration: 'auto',
            resolutionStr: '720p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'standard',
            mode: 'r2v',
            task: 'editing',
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }).prompt,
    ).toBe('编辑视频：keep walking');
});

it('useGeneration wires Seedance 2.5 Flash Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/seedance25FlashFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveSeedance25FlashFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('} else if (isSeedance25FlashFalModel(currentModel))');
    expect(source).toContain('planSeedance25FlashFalRequest');
    expect(source).toContain('buildSeedance25FlashFalPayload');
    expect(source).toContain('collectSeedance25FlashFalMaterials');
    expect(source).toContain('[Seedance 2.5 Flash Fal]');
    expect(source).not.toMatch(/const falApiPath = apiPathForSeedance25FlashFal/);
});
