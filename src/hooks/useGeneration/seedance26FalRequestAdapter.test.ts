import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applySeedance26FalR2vDefaultPrompt,
    buildSeedance26FalPayload,
    planSeedance26FalRequest,
    resolveSeedance26FalSubmitPrompt,
    SEEDANCE_26_FAL_AUDIO_ONLY_ERROR,
    SEEDANCE_26_FAL_EMPTY_PROMPT,
    SEEDANCE_26_FAL_I2V_NEED_IMAGE_ERROR,
    SEEDANCE_26_FAL_R2V_NEED_REF_ERROR,
} from './seedance26FalRequestAdapter';

it('plans t2v / i2v / r2v without inventing generate()', () => {
    const t2v = planSeedance26FalRequest({
        currentModel: 'seedance-2.6-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '8s',
        resolutionUi: '4K',
        ratioUi: '16:9',
        settings: {
            seedanceGenerateAudio: false,
            seedanceBitrateMode: 'high',
            seedanceCodec: 'H265',
            seedanceOutputFormat: 'mov',
            seedanceReturnLastFrame: true,
            seedanceEndUserId: 'user-1',
        },
    });
    expect(t2v).toMatchObject({
        mode: 't2v',
        endpoint: 'https://comfly.invalid/fal/bytedance/seedance-2.6/text-to-video',
        duration: '8',
        resolutionStr: '4k',
        aspectRatio: '16:9',
        generateAudio: false,
        bitrateMode: 'high',
        codec: 'H265',
        outputFormat: 'mov',
        returnLastFrame: true,
        endUserId: 'user-1',
    });
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planSeedance26FalRequest({
        currentModel: 'seedance-2.6-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: true,
        hasStart: true,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '自适应',
        resolutionUi: '1080p',
        ratioUi: '9:16',
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.6/image-to-video');
    expect(i2v?.duration).toBe('auto');
    expect(i2v?.resolutionStr).toBe('1080p');
    expect(i2v?.aspectRatio).toBe('auto');
    expect(i2v?.generateAudio).toBe(true);
    expect(i2v?.bitrateMode).toBe('standard');

    const r2vEdit = planSeedance26FalRequest({
        currentModel: 'seedance-2.6-fal',
        baseUrl: 'https://comfly.invalid',
        framesMode: false,
        hasStart: false,
        imageCount: 2,
        videoCount: 1,
        audioCount: 1,
        durationUi: '10s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedance25WorkflowMode: 'edit', seed: 7 },
    });
    expect(r2vEdit?.mode).toBe('r2v');
    expect(r2vEdit?.task).toBe('editing');
    expect(r2vEdit?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.6/reference-to-video');
    expect(r2vEdit?.duration).toBe('auto');
    expect(r2vEdit?.aspectRatio).toBe('auto');
    expect(r2vEdit?.seed).toBe(7);

    expect(
        planSeedance26FalRequest({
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
        }),
    ).toBeNull();
});

it('builds Fal JSON matching each Seedance 2.6 endpoint schema', () => {
    const t2v = buildSeedance26FalPayload({
        prompt: '',
        duration: '8',
        resolutionStr: '4k',
        aspectRatio: '16:9',
        generateAudio: true,
        bitrateMode: 'standard',
        codec: 'H264',
        outputFormat: 'mov',
        returnLastFrame: true,
        endUserId: 'user-42',
        seed: 99,
        mode: 't2v',
    });
    expect(t2v).toEqual({
        prompt: SEEDANCE_26_FAL_EMPTY_PROMPT,
        resolution: '4k',
        aspect_ratio: '16:9',
        duration: '8',
        generate_audio: true,
        bitrate_mode: 'standard',
        codec: 'H264',
        output_format: 'mov',
        return_last_frame: true,
        end_user_id: 'user-42',
    });
    expect(t2v).not.toHaveProperty('seed');
    expect(t2v).not.toHaveProperty('task');
    expect(t2v).not.toHaveProperty('image_url');
    expect(t2v).not.toHaveProperty('image_urls');

    const i2v = buildSeedance26FalPayload({
        prompt: '',
        duration: 'auto',
        resolutionStr: '1080p',
        aspectRatio: '9:16',
        generateAudio: true,
        bitrateMode: 'high',
        seed: 99,
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/start.png',
        endImageUrl: 'https://cdn.invalid/end.png',
    });
    expect(i2v).toEqual({
        resolution: '1080p',
        aspect_ratio: 'auto',
        duration: 'auto',
        generate_audio: true,
        bitrate_mode: 'high',
        image_url: 'https://cdn.invalid/start.png',
        end_image_url: 'https://cdn.invalid/end.png',
    });
    expect(i2v).not.toHaveProperty('prompt');
    expect(i2v).not.toHaveProperty('seed');
    expect(i2v).not.toHaveProperty('task');
    expect(i2v).not.toHaveProperty('image_urls');

    const r2v = applySeedance26FalR2vDefaultPrompt(
        buildSeedance26FalPayload({
            prompt: 'walks past',
            duration: 'auto',
            resolutionStr: '720p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'standard',
            mode: 'r2v',
            task: 'reference',
            seed: 42,
            referenceImageUrls: Array.from({ length: 32 }, (_, i) => `https://cdn.invalid/${i}.png`),
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
            referenceAudioUrls: ['https://cdn.invalid/a.mp3'],
        }),
        30,
        1,
        1,
    );
    expect(r2v.duration).toBe('auto');
    expect(r2v.task).toBe('reference');
    expect(r2v.seed).toBe(42);
    expect((r2v.image_urls as string[]).length).toBe(30);
    expect(r2v.video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(r2v.audio_urls).toEqual(['https://cdn.invalid/a.mp3']);
    expect(String(r2v.prompt)).toContain('@Image1');
    expect(String(r2v.prompt)).toContain('@Video1');
    expect(String(r2v.prompt)).toContain('@Audio1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect(SEEDANCE_26_FAL_R2V_NEED_REF_ERROR).toMatch(/参考/);
    expect(SEEDANCE_26_FAL_AUDIO_ONLY_ERROR).toMatch(/音频/);
    expect(SEEDANCE_26_FAL_I2V_NEED_IMAGE_ERROR).toMatch(/首帧/);
});

it('converts canvas @ tags for r2v and preserves editing/extension prompt prefixes', () => {
    expect(
        resolveSeedance26FalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('@Image1 walks past @Video1');
    expect(
        resolveSeedance26FalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(SEEDANCE_26_FAL_EMPTY_PROMPT);
    expect(
        resolveSeedance26FalSubmitPrompt({
            prompt: '',
            mode: 'i2v',
            strip: [],
        }),
    ).toBe('');
    expect(
        buildSeedance26FalPayload({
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
    expect(
        buildSeedance26FalPayload({
            prompt: 'enter the hallway',
            duration: '12',
            resolutionStr: '1080p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'standard',
            mode: 'r2v',
            task: 'extension',
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }).prompt,
    ).toBe('延续视频：enter the hallway');
});

it('wires Seedance 2.6 Fal cleanly in useGeneration', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/seedance26FalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveSeedance26FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('} else if (isSeedance26FalModel(currentModel))');
    expect(source).toContain('planSeedance26FalRequest');
    expect(source).toContain('buildSeedance26FalPayload');
    expect(source).toContain('collectSeedance26FalMaterials');
    expect(source).toContain('assertSeedance26FalReferenceVideoLimits');
    expect(source).toContain('assertSeedance26FalReferenceAudioLimits');
    expect(source).toContain('[Seedance 2.6 Fal]');
});
