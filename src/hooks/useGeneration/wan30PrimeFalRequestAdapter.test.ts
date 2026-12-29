import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    applyWan30PrimeFalR2vDefaultPrompt,
    buildWan30PrimeFalPayload,
    planWan30PrimeFalRequest,
    resolveWan30PrimeFalSubmitPrompt,
    WAN30_PRIME_FAL_EMPTY_PROMPT,
    WAN30_PRIME_FAL_R2V_NEED_REF_ERROR,
} from './wan30PrimeFalRequestAdapter';

it('plans t2v / r2v without inventing generate()', () => {
    const t2v = planWan30PrimeFalRequest({
        currentModel: 'wan-3.0-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        durationUi: '5s',
        resolutionUi: '1080P',
        ratioUi: '16:9',
        settings: { promptExtend: true, wanAudio: false, enableThinking: true, seed: 7 },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/alibaba/wan-3.0-prime/text-to-video');
    expect(t2v?.durationSec).toBe(5);
    expect(t2v?.resolutionStr).toBe('1080p');
    expect(t2v?.aspectRatio).toBe('16:9');
    expect(t2v?.audio).toBe(false);
    expect(t2v?.promptExtend).toBe(true);
    expect(t2v?.enableThinking).toBe(true);
    expect(t2v?.seed).toBe(7);
    expect('generate' in (t2v || {})).toBe(false);

    const r2v = planWan30PrimeFalRequest({
        currentModel: 'wan-3.0-fal',
        baseUrl: 'https://comfly.invalid',
        imageCount: 2,
        videoCount: 1,
        audioCount: 0,
        durationUi: '自适应',
        resolutionUi: '720P',
        ratioUi: 'Auto',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.endpoint).toContain('/alibaba/wan-3.0-prime/reference-to-video');
    expect(r2v?.durationSec).toBeNull();
    expect(r2v?.aspectRatio).toBe('adaptive');
    expect(r2v?.audio).toBe(true);
    expect(r2v?.promptExtend).toBe(false);

    expect(
        planWan30PrimeFalRequest({
            currentModel: 'wan-3.0',
            baseUrl: 'https://comfly.invalid',
            imageCount: 0,
            videoCount: 0,
            audioCount: 0,
            durationUi: '5s',
            resolutionUi: '1080P',
            ratioUi: '16:9',
        }),
    ).toBeNull();
});

it('builds Fal JSON and default r2v prompt without setNodes', () => {
    const t2v = buildWan30PrimeFalPayload({
        prompt: '',
        durationSec: 5,
        resolutionStr: '1080p',
        aspectRatio: '16:9',
        audio: true,
        promptExtend: false,
        enableThinking: false,
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: WAN30_PRIME_FAL_EMPTY_PROMPT,
        resolution: '1080p',
        aspect_ratio: '16:9',
        duration: 5,
        audio: true,
        enable_prompt_expansion: false,
        enable_thinking: false,
        enable_safety_checker: true,
    });
    expect(t2v).not.toHaveProperty('reference_image_urls');

    const r2v = applyWan30PrimeFalR2vDefaultPrompt(
        buildWan30PrimeFalPayload({
            prompt: 'walks past',
            durationSec: null,
            resolutionStr: '720p',
            aspectRatio: 'adaptive',
            audio: true,
            promptExtend: true,
            enableThinking: false,
            mode: 'r2v',
            referenceImageUrls: ['https://cdn.invalid/a.png'],
            referenceVideoUrls: ['https://cdn.invalid/v.mp4'],
        }),
        1,
        1,
        0,
    );
    expect(r2v.duration).toBeNull();
    expect(r2v.reference_image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(r2v.reference_video_urls).toEqual(['https://cdn.invalid/v.mp4']);
    expect(String(r2v.prompt)).toContain('Image 1');
    expect(String(r2v.prompt)).toContain('Video 1');
    expect(String(r2v.prompt)).toContain('walks past');
    expect('setNodes' in r2v).toBe(false);
    expect(WAN30_PRIME_FAL_R2V_NEED_REF_ERROR).toMatch(/参考/);
});

it('converts canvas @ tags for r2v and keeps t2v fallback prompt', () => {
    expect(
        resolveWan30PrimeFalSubmitPrompt({
            prompt: '@1 walks past @2',
            mode: 'r2v',
            strip: [{ type: 'image' }, { type: 'video' }],
        }),
    ).toBe('Image 1 walks past Video 1');
    expect(
        resolveWan30PrimeFalSubmitPrompt({
            prompt: '  ',
            mode: 't2v',
            strip: [],
        }),
    ).toBe(WAN30_PRIME_FAL_EMPTY_PROMPT);
    expect(
        resolveWan30PrimeFalSubmitPrompt({
            prompt: '',
            mode: 'r2v',
            strip: [{ type: 'image' }],
        }),
    ).toBe('');
});

it('useGeneration wires Wan 3.0 Prime Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/wan30PrimeFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveWan30PrimeFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planWan30PrimeFalRequest');
    expect(source).toContain('buildWan30PrimeFalPayload');
    expect(source).toContain('collectOmniCanvasMediaRefs');
    expect(source).not.toMatch(/const falApiPath = apiPathForWan30PrimeFal/);
});
