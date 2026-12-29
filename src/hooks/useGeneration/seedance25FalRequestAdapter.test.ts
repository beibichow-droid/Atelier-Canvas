import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applySeedance25FalR2vDefaultPrompt,
    buildSeedance25FalDraftCompletePayload,
    buildSeedance25FalPayload,
    planSeedance25FalDraftComplete,
    planSeedance25FalRequest,
    resolveSeedance25FalSubmitPrompt,
    SEEDANCE_25_FAL_DRAFT_NEED_ID_ERROR,
    SEEDANCE_25_FAL_EMPTY_PROMPT,
} from './seedance25FalRequestAdapter';

it.each(['auto', 'edit', 'extend', 'reference'] as const)('maps the %s workflow to Fal task fields', (workflowMode) => {
    const plan = planSeedance25FalRequest({
        currentModel: 'seedance-2.5-fal', baseUrl: 'https://comfly.invalid',
        imageCount: 1, videoCount: 1, audioCount: 0, durationUi: '30s', resolutionUi: '720p', ratioUi: '16:9',
        settings: { seedance25WorkflowMode: workflowMode },
    })!;
    const expectedTask = { auto: 'auto', edit: 'editing', extend: 'extension', reference: 'reference' }[workflowMode];
    expect(plan.task).toBe(expectedTask);
    const payload = buildSeedance25FalPayload({ ...plan, prompt: '替换主体', referenceVideoUrls: ['https://cdn.invalid/a.mp4'] });
    expect(payload.task).toBe(expectedTask);
    expect(payload.aspect_ratio).toBe(workflowMode === 'reference' ? '16:9' : 'auto');
    expect(payload.duration).toBe(workflowMode === 'auto' || workflowMode === 'edit' ? 'auto' : '30');
});

it('accepts audio-only references and rejects excess references without silently dropping them', () => {
    const plan = planSeedance25FalRequest({ currentModel: 'seedance-2.5-fal', baseUrl: 'https://comfly.invalid',
        imageCount: 0, videoCount: 0, audioCount: 1, durationUi: '8s', resolutionUi: '720p', ratioUi: '16:9' })!;
    expect(plan.mode).toBe('r2v');
    expect(buildSeedance25FalPayload({ ...plan, prompt: '', referenceAudioUrls: ['https://cdn.invalid/a.mp3'] }))
        .toMatchObject({ audio_urls: ['https://cdn.invalid/a.mp3'] });
    expect(() => buildSeedance25FalPayload({ ...plan, prompt: '测试', referenceImageUrls: Array(31).fill('https://cdn.invalid/a.png') }))
        .toThrow(/30 张图片/);
});

it('plans t2v / r2v without inventing generate()', () => {
    const t2v = planSeedance25FalRequest({
        currentModel: 'seedance-2.5-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '8s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedanceGenerateAudio: false, seedanceBitrateMode: 'high', seed: 7 },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.task).toBe('auto');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.5/text-to-video');
    expect(t2v?.duration).toBe('8');
    expect(t2v?.resolutionStr).toBe('720p');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.generateAudio).toBe(false);
    expect(t2v?.bitrateMode).toBe('high');
    expect(t2v?.seed).toBe(7);
    expect(t2v?.draft).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const r2v = planSeedance25FalRequest({
        currentModel: 'seedance-2.5-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 2,
        videoCount: 1,
        audioCount: 0,
        durationUi: '10s',
        resolutionUi: '1080p',
        ratioUi: '9:16',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.task).toBe('auto');
    expect(r2v?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seedance-2.5/reference-to-video');
    expect(r2v?.duration).toBe('10');
    expect(r2v?.aspectRatio).toBe('9:16');
    expect(r2v?.generateAudio).toBe(true);
    expect(r2v?.bitrateMode).toBe('standard');

    expect(
        planSeedance25FalRequest({
            currentModel: 'seedance-2.5-sdols',
            baseUrl: 'https://comfly.invalid',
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
    const t2v = buildSeedance25FalPayload({
        prompt: '',
        duration: '8',
        resolutionStr: '720p',
        aspectRatio: '16:9',
        generateAudio: true,
        bitrateMode: 'standard',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: SEEDANCE_25_FAL_EMPTY_PROMPT,
        resolution: '720p',
        aspect_ratio: '16:9',
        duration: '8',
        generate_audio: true,
        bitrate_mode: 'standard',
    });
    expect(t2v).not.toHaveProperty('image_urls');
    expect(t2v).not.toHaveProperty('task');
    expect(t2v).not.toHaveProperty('draft');

    const r2v = applySeedance25FalR2vDefaultPrompt(
        buildSeedance25FalPayload({
            prompt: 'walks past',
            duration: 'auto',
            resolutionStr: '720p',
            aspectRatio: 'auto',
            generateAudio: true,
            bitrateMode: 'high',
            mode: 'r2v',
            task: 'editing',
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.duration).toBe('auto');
    expect(r2v.task).toBe('editing');
    expect(r2v.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(r2v.video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(String(r2v.prompt)).toContain('@Image1');
    expect(String(r2v.prompt)).toContain('@Video1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect('setNodes' in r2v).toBe(false);
});

it.each(['4s', '30s', '自适应'])('submits %s for Fal 2.5 video references', (durationUi) => {
    const plan = planSeedance25FalRequest({
        currentModel: 'seedance-2.5-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
        videoCount: 1,
        audioCount: 0,
        durationUi,
        resolutionUi: '720p',
        ratioUi: '16:9',
        settings: { seedance25WorkflowMode: 'reference' },
    })!;
    const payload = buildSeedance25FalPayload({
        ...plan,
        prompt: '参考 @Video1 的运镜生成新视频',
        referenceVideoUrls: ['https://cdn.invalid/reference.mp4'],
    });
    expect(payload).toMatchObject({
        task: 'reference',
        duration: durationUi === '自适应' ? 'auto' : durationUi.replace('s', ''),
        aspect_ratio: '16:9',
        video_urls: ['https://cdn.invalid/reference.mp4'],
    });
});

it('converts canvas @ tags for r2v and keeps t2v fallback prompt', () => {
    expect(
        resolveSeedance25FalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('@Image1 walks past @Video1');
    expect(
        resolveSeedance25FalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(SEEDANCE_25_FAL_EMPTY_PROMPT);
    expect(
        resolveSeedance25FalSubmitPrompt({
            prompt: '',
            mode: 'r2v',
            strip: [{ type: 'image' }],
        }),
    ).toBe('');
});

it('draft model sends draft=true at 480p and completes an existing draft at 1080p', () => {
    const draft = planSeedance25FalRequest({
        currentModel: 'seedance-2.5-fal-draft',
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '8s',
        resolutionUi: '720p',
        ratioUi: '16:9',
    });
    expect(draft?.draft).toBe(true);
    expect(draft?.resolutionStr).toBe('480p');
    expect(draft?.endpoint).toContain('/bytedance/seedance-2.5/text-to-video');
    const payload = buildSeedance25FalPayload({
        prompt: 'a cat',
        duration: draft!.duration,
        resolutionStr: draft!.resolutionStr,
        aspectRatio: draft!.aspectRatio,
        generateAudio: true,
        bitrateMode: 'standard',
        mode: 't2v',
        draft: true,
    });
    expect(payload.draft).toBe(true);
    expect(payload.resolution).toBe('480p');

    expect(
        planSeedance25FalDraftComplete({
            currentModel: 'seedance-2.5-fal-draft',
            baseUrl: 'https://comfly.invalid',
            resolutionUi: '1080p',
            settings: {},
        }),
    ).toBe('missing-draft');
    expect(SEEDANCE_25_FAL_DRAFT_NEED_ID_ERROR).toMatch(/480p/);

    const complete = planSeedance25FalDraftComplete({
        currentModel: 'seedance-2.5-fal-draft',
        baseUrl: 'https://comfly.invalid',
        resolutionUi: '1080p',
        settings: { seedance25FalDraftId: 'draft-1' },
    });
    expect(complete).toEqual({
        endpoint: 'https://comfly.invalid/fal/bytedance/seedance-2.5/draft/complete',
        payload: buildSeedance25FalDraftCompletePayload('draft-1'),
    });
    expect(
        planSeedance25FalDraftComplete({
            currentModel: 'seedance-2.5-fal',
            baseUrl: 'https://comfly.invalid',
            resolutionUi: '1080p',
            settings: { seedance25FalDraftId: 'draft-1' },
        }),
    ).toBeNull();
});

it('useGeneration wires Seedance 2.5 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/seedance25FalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveSeedance25FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedance25FalRequest');
    expect(source).toContain('planSeedance25FalDraftComplete');
    expect(source).toContain('buildSeedance25FalPayload');
    expect(source).toContain('collectSeedance25FalMaterials');
    expect(source).not.toMatch(/const falApiPath = apiPathForSeedance25Fal/);
});
