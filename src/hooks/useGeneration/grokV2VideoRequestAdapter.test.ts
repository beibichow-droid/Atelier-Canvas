import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGrokV2VideoPayload,
    planGrokV2VideoRequest,
    resolveGrokV2SubmitPrompt,
    sliceGrokV2RefImages,
    GROK_V2_IMAGE_CONVERT_ERROR,
} from './grokV2VideoRequestAdapter';

it('plans /v2 generations without inventing generate() or 1.5 paths', () => {
    const t2v = planGrokV2VideoRequest({
        currentModel: 'grok-3',
        baseUrl: 'https://comfly.invalid',
        durationNum: '8s',
        ratio: 'Auto',
        resolution: '1080p',
        refImageCount: 0,
    });
    expect(t2v?.endpoint).toBe('https://comfly.invalid/v2/videos/generations');
    expect(t2v?.durationInt).toBe(8);
    expect(t2v?.aspectRatioStr).toBe('3:2');
    expect(t2v?.resolutionStr).toBe('720p');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planGrokV2VideoRequest({
        currentModel: 'grok-3',
        baseUrl: 'https://comfly.invalid',
        durationNum: 12,
        ratio: '9:16',
        resolution: '480P',
        refImageCount: 9,
    });
    expect(i2v?.aspectRatioStr).toBe('9:16');
    expect(i2v?.resolutionStr).toBe('480p');
    expect(i2v?.grokRefCount).toBe(7);

    expect(planGrokV2VideoRequest({
        currentModel: 'grok-1.5-video',
        baseUrl: 'https://comfly.invalid',
        durationNum: 8,
        ratio: '16:9',
        refImageCount: 0,
    })).toBeNull();
    expect(planGrokV2VideoRequest({
        currentModel: 'grok-3-video-fal',
        baseUrl: 'https://comfly.invalid',
        durationNum: 8,
        ratio: '16:9',
        refImageCount: 0,
    })).toBeNull();
});

it('builds /v2 JSON with @imgN defaults and images array', () => {
    const t2v = buildGrokV2VideoPayload({
        prompt: '  walk  ',
        apiModel: 'grok-video-3',
        durationInt: 8,
        aspectRatioStr: '3:2',
        resolutionStr: '720p',
        grokRefCount: 0,
    });
    expect(t2v).toMatchObject({
        model: 'grok-video-3',
        prompt: '  walk  ',
        ratio: '3:2',
        resolution: '720p',
        duration: 8,
    });
    expect('setNodes' in t2v).toBe(false);
    expect(t2v.images).toBeUndefined();
    expect(t2v.image).toBeUndefined();

    const emptyDuration = buildGrokV2VideoPayload({
        prompt: 'x',
        apiModel: '',
        durationInt: Number.NaN,
        aspectRatioStr: '16:9',
        resolutionStr: '720p',
        grokRefCount: 0,
    });
    expect(emptyDuration.model).toBe('grok-video-3');
    expect(emptyDuration.duration).toBeUndefined();

    const i2v = buildGrokV2VideoPayload({
        prompt: '',
        apiModel: 'grok-video-3',
        durationInt: 10,
        aspectRatioStr: '9:16',
        resolutionStr: '480p',
        grokRefCount: 2,
        images: ['data:a', 'data:b'],
    });
    expect(i2v.prompt).toBe('@img1 @img2 ');
    expect(i2v.images).toEqual(['data:a', 'data:b']);
    expect(resolveGrokV2SubmitPrompt('@1 walk', 1)).toContain('@img1');
    expect(sliceGrokV2RefImages(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])).toHaveLength(7);
    expect(GROK_V2_IMAGE_CONVERT_ERROR).toMatch(/图片处理失败/);
});

it('useGeneration wires Grok v2 protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrokV2VideoRequest');
    expect(source).toContain('buildGrokV2VideoPayload');
    expect(source).not.toMatch(/const normalizeGrokVideoResolution = \(res: unknown\): '480p' \| '720p' =>/);
});
