import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGrok3VideoFalPayload,
    GROK3_FAL_R2V_MIN_IMAGES_ERROR,
    pickGrok3FalSourceImages,
    planGrok3VideoFalRequest,
    resolveGrok3VideoFalPrompt,
} from './grok3VideoFalRequestAdapter';

it('plans t2v / i2v / r2v endpoints without inventing generate()', () => {
    const t2v = planGrok3VideoFalRequest({
        currentModel: 'grok-3-fal',
        baseUrl: 'https://comfly.invalid',
        refImageCount: 0,
        durationNum: '6s',
        ratio: '16:9',
        resolution: '720p',
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/xai/grok-imagine-video/text-to-video');
    expect(t2v?.durationSec).toBe(6);
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planGrok3VideoFalRequest({
        currentModel: 'grok-3-fal',
        baseUrl: 'https://comfly.invalid',
        refImageCount: 1,
        durationNum: 20,
        ratio: 'Auto',
        resolution: '480p',
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.durationSec).toBe(15);
    expect(i2v?.aspectRatio).toBe('auto');
    expect(i2v?.resolutionStr).toBe('480p');

    const r2v = planGrok3VideoFalRequest({
        currentModel: 'grok-3-fal',
        baseUrl: 'https://comfly.invalid',
        refImageCount: 9,
        durationNum: 12,
        ratio: '9:16',
    });
    expect(r2v?.mode).toBe('r2v');
    expect(r2v?.grokRefCount).toBe(7);
    expect(r2v?.durationSec).toBe(10);
    expect(planGrok3VideoFalRequest({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        refImageCount: 0,
        durationNum: 6,
        ratio: '16:9',
    })).toBeNull();
});

it('builds default @img prompts and Fal JSON without setNodes', () => {
    expect(resolveGrok3VideoFalPrompt({
        prompt: '',
        grokRefCount: 2,
        mode: 'r2v',
        aspectRatio: 'auto',
    })).toBe('@Image1 @Image2 ');

    const hinted = resolveGrok3VideoFalPrompt({
        prompt: 'walk',
        grokRefCount: 0,
        mode: 't2v',
        aspectRatio: '9:16',
    });
    expect(hinted).toContain('walk');
    expect(hinted).toContain('9:16');

    const i2v = buildGrok3VideoFalPayload({
        prompt: 'city',
        durationSec: 6,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(i2v).toMatchObject({
        prompt: 'city',
        duration: 6,
        aspect_ratio: '16:9',
        resolution: '720p',
        image_url: 'https://cdn.invalid/a.png',
    });
    expect('setNodes' in i2v).toBe(false);

    const r2v = buildGrok3VideoFalPayload({
        prompt: '@Image1',
        durationSec: 8,
        aspectRatio: '9:16',
        resolutionStr: '480p',
        mode: 'r2v',
        referenceImageUrls: ['https://a', 'https://b'],
    });
    expect(r2v.reference_image_urls).toEqual(['https://a', 'https://b']);
    expect(GROK3_FAL_R2V_MIN_IMAGES_ERROR).toMatch(/2 张/);
});

it('picks i2v first strip image and r2v up to 7', () => {
    const refs = [
        'https://cdn.invalid/1.png',
        'https://cdn.invalid/2.png',
        'https://cdn.invalid/3.png',
        'https://cdn.invalid/4.png',
        'https://cdn.invalid/5.png',
        'https://cdn.invalid/6.png',
        'https://cdn.invalid/7.png',
        'https://cdn.invalid/8.png',
    ];
    expect(pickGrok3FalSourceImages({ mode: 'i2v', refImages: refs })).toEqual([refs[0]]);
    expect(pickGrok3FalSourceImages({ mode: 'r2v', refImages: refs })).toEqual(refs.slice(0, 7));
    expect(pickGrok3FalSourceImages({ mode: 't2v', refImages: refs })).toEqual([]);
    expect(pickGrok3FalSourceImages({ mode: 'r2v', refImages: refs.slice(0, 2) })).toEqual(refs.slice(0, 2));
});

it('useGeneration wires Grok3 Video Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/grok3VideoFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('resolveGrok3VideoFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrok3VideoFalRequest');
    expect(source).toContain('buildGrok3VideoFalPayload');
    expect(source).toContain('pickGrok3FalSourceImages');
    expect(source).not.toMatch(/const falApiPath = apiPathForGrok3VideoFalMode/);
});
