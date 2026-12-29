import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applySeedance20FalR2vDefaultPrompt,
    buildSeedance20FalPayload,
    planSeedance20FalRequest,
    resolveSeedance20FalSubmitPrompt,
    SEEDANCE_20_FAL_AUDIO_ONLY_ERROR,
    SEEDANCE_20_FAL_EMPTY_PROMPT,
    SEEDANCE_20_FAL_R2V_NEED_REF_ERROR,
} from './seedance20FalRequestAdapter';

it('plans t2v / r2v on the single reference-to-video endpoint', () => {
    const t2v = planSeedance20FalRequest({
        currentModel: 'seedance-2.0-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '5s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedanceGenerateAudio: false, seedanceBitrateMode: 'high' },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.0/reference-to-video');
    expect(t2v?.duration).toBe('5');
    expect(t2v?.resolutionStr).toBe('720p');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.generateAudio).toBe(false);
    expect(t2v?.bitrateMode).toBe('high');
    expect(t2v && 'task' in t2v).toBe(false);
    expect(t2v && 'seed' in t2v).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const r2v = planSeedance20FalRequest({
        currentModel: 'seedance-2.0-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 2,
        videoCount: 1,
        audioCount: 0,
        durationUi: '10s',
        resolutionUi: '4k',
        ratioUi: '9:16',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/bytedance/seedance-2.0/reference-to-video');
    expect(r2v?.duration).toBe('10');
    expect(r2v?.resolutionStr).toBe('4k');
    expect(r2v?.aspectRatio).toBe('9:16');
    expect(r2v?.generateAudio).toBe(true);
    expect(r2v?.bitrateMode).toBe('standard');

    expect(
        planSeedance20FalRequest({
            currentModel: 'seedance-2.0-sdols',
            baseUrl: 'https://comfly.invalid',
            imageCount: 0,
            videoCount: 0,
            audioCount: 0,
            durationUi: '5s',
            resolutionUi: '720p',
            ratioUi: '16:9',
        }),
    ).toBeNull();
});

it('builds Fal JSON and default r2v prompt without setNodes or task', () => {
    const t2v = buildSeedance20FalPayload({
        prompt: '',
        duration: '5',
        resolutionStr: '720p',
        aspectRatio: '16:9',
        generateAudio: true,
        bitrateMode: 'standard',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: SEEDANCE_20_FAL_EMPTY_PROMPT,
        resolution: '720p',
        aspect_ratio: '16:9',
        duration: '5',
        generate_audio: true,
        bitrate_mode: 'standard',
    });
    expect(t2v).not.toHaveProperty('image_urls');
    expect(t2v).not.toHaveProperty('task');
    expect(t2v).not.toHaveProperty('seed');

    const r2v = applySeedance20FalR2vDefaultPrompt(
        buildSeedance20FalPayload({
            prompt: 'walks past',
            duration: 'auto',
            resolutionStr: '4k',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'high',
            mode: 'r2v',
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.duration).toBe('auto');
    expect(r2v.resolution).toBe('4k');
    expect(r2v).not.toHaveProperty('task');
    expect(r2v.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(r2v.video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(String(r2v.prompt)).toContain('@Image1');
    expect(String(r2v.prompt)).toContain('@Video1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect('setNodes' in r2v).toBe(false);
    expect(SEEDANCE_20_FAL_R2V_NEED_REF_ERROR).toMatch(/参考/);
    expect(SEEDANCE_20_FAL_AUDIO_ONLY_ERROR).toMatch(/音频/);
});

it('converts canvas @ tags for r2v and keeps t2v fallback prompt', () => {
    expect(
        resolveSeedance20FalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('@Image1 walks past @Video1');
    expect(
        resolveSeedance20FalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(SEEDANCE_20_FAL_EMPTY_PROMPT);
    expect(
        resolveSeedance20FalSubmitPrompt({
            prompt: '',
            mode: 'r2v',
            strip: [{ type: 'image' }],
        }),
    ).toBe('');
});

it('useGeneration wires Seedance 2.0 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/seedance20FalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveSeedance20FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedance20FalRequest');
    expect(source).toContain('buildSeedance20FalPayload');
    expect(source).toContain('collectSeedance20FalMaterials');
    expect(source).not.toMatch(/const falApiPath = apiPathForSeedance20Fal/);
});
