import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildWan30ApiPayload,
    planWan30Request,
    resolveWan30ApiPrompt,
    WAN30_API_EMPTY_PROMPT,
    WAN30_API_REF_PROMPT,
} from './wan30RequestAdapter';

it('plans Wan 3.0 /v1/videos and ignores Wan 2.6', () => {
    const t2v = planWan30Request({
        currentModel: 'wan-3.0',
        baseUrl: 'https://gpt-best.invalid',
        ratio: '16:9',
        resolution: '1080P',
        duration: '5s',
    });
    expect(t2v?.endpoint).toBe('https://gpt-best.invalid/v1/videos');
    expect(t2v?.framesMode).toBe(false);
    expect(t2v?.prime).toBe(false);
    expect(t2v?.audio).toBe(true);
    expect(t2v?.promptExtend).toBe(false);
    expect(t2v?.watermark).toBe(false);
    expect(t2v?.seed).toBeNull();
    expect('generate' in (t2v || {})).toBe(false);

    const prime = planWan30Request({
        currentModel: 'wan-3.0-prime',
        baseUrl: 'https://gpt-best.invalid',
        ratio: '9:16',
        resolution: '720P',
        duration: '8s',
        settings: {
            veoFramesMode: true,
            ratio: '21:9',
            resolution: '720P',
            duration: '10s',
            wan30Prime: false,
            wanAudio: false,
            promptExtend: true,
            wanWatermark: true,
            seed: 42,
        },
    });
    expect(prime?.framesMode).toBe(true);
    expect(prime?.prime).toBe(true);
    expect(prime?.ratioUi).toBe('21:9');
    expect(prime?.resolutionUi).toBe('720P');
    expect(prime?.durationUi).toBe('10s');
    expect(prime?.audio).toBe(false);
    expect(prime?.promptExtend).toBe(true);
    expect(prime?.watermark).toBe(true);
    expect(prime?.seed).toBe(42);

    const primeFromFlag = planWan30Request({
        currentModel: 'wan-3.0',
        baseUrl: 'https://gpt-best.invalid',
        ratio: '16:9',
        resolution: '1080P',
        duration: '5s',
        settings: { wan30Prime: true, promptExtend: true },
    });
    expect(primeFromFlag?.prime).toBe(true);
    expect(primeFromFlag?.promptExtend).toBe(true);

    expect(planWan30Request({
        currentModel: 'wan-2.6',
        baseUrl: 'https://gpt-best.invalid',
        ratio: '16:9',
        resolution: '1080P',
        duration: '5s',
    })).toBeNull();
    expect(planWan30Request({
        currentModel: 'wan-2.6-official',
        baseUrl: 'https://gpt-best.invalid',
        ratio: '16:9',
        resolution: '1080P',
        duration: '5s',
    })).toBeNull();
});

it('reuses Wan 3.0 JSON payload without setNodes / generate()', () => {
    expect(resolveWan30ApiPrompt('  ', false)).toBe(WAN30_API_EMPTY_PROMPT);
    expect(resolveWan30ApiPrompt('', true)).toBe(WAN30_API_REF_PROMPT);
    expect(resolveWan30ApiPrompt(' walk ', true)).toBe('walk');

    const t2v = buildWan30ApiPayload({
        modelId: 'wan-3.0',
        framesMode: false,
        prompt: WAN30_API_EMPTY_PROMPT,
        durationUi: '5s',
        resolutionUi: '1080P',
        ratioUi: '16:9',
    });
    expect(t2v).toMatchObject({
        model: 'wan3.0-video',
        prompt: WAN30_API_EMPTY_PROMPT,
        resolution: '1080P',
        duration: 5,
        audio: true,
        prompt_extend: false,
        watermark: false,
        aspect_ratio: '16:9',
    });
    expect(t2v.mode).toBeUndefined();
    expect('setNodes' in t2v).toBe(false);

    const r2v = buildWan30ApiPayload({
        modelId: 'wan-3.0',
        modelName: 'wan3.0-video',
        prime: true,
        framesMode: false,
        prompt: 'run',
        durationUi: '8s',
        resolutionUi: '720P',
        ratioUi: '9:16',
        imageUrls: ['https://cdn.invalid/a.png'],
        videoUrls: ['https://cdn.invalid/a.mp4'],
        seed: 7,
    });
    expect(r2v).toMatchObject({
        model: 'wan3.0-video-prime',
        mode: 'reference-to-video',
        image_urls: ['https://cdn.invalid/a.png'],
        video_urls: ['https://cdn.invalid/a.mp4'],
        seed: 7,
        aspect_ratio: '9:16',
    });

    const frames = buildWan30ApiPayload({
        modelId: 'wan-3.0',
        framesMode: true,
        prompt: 'walk',
        durationUi: '5s',
        resolutionUi: '1080P',
        ratioUi: '16:9',
        startImage: 'https://cdn.invalid/start.png',
        endImage: 'https://cdn.invalid/end.png',
    });
    expect(frames).toMatchObject({
        mode: 'image-to-video',
        aspect_ratio: 'adaptive',
        image_urls: ['https://cdn.invalid/start.png', 'https://cdn.invalid/end.png'],
    });
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/wan30RequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('resolveMiniMaxH3MediaUrl');
});

it('useGeneration wires Wan 3.0 protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planWan30Request');
    expect(source).toContain('buildWan30ApiPayload');
    expect(source).toContain('resolveWan30ApiPrompt');
    expect(source).not.toMatch(/await import\('\.\.\/\.\.\/utils\/wan30Api'\)/);
});
