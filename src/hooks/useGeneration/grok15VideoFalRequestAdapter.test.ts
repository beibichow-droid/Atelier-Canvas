import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GROK_15_FAL_I2V_NEED_IMAGE_ERROR,
    GROK_15_FAL_R2V_NEED_IMAGE_ERROR,
    buildGrok15VideoFalPayload,
    pickGrok15FalSourceImages,
    planGrok15VideoFalRequest,
    resolveGrok15VideoFalPrompt,
} from './grok15VideoFalRequestAdapter';

it('plans Fal t2v / i2v / r2v endpoints without inventing generate() or official /xai paths', () => {
    const t2v = planGrok15VideoFalRequest({
        currentModel: 'grok-1.5-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: '8s',
        ratio: '16:9',
        imageCount: 0,
        resolution: '720p',
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/xai/grok-imagine-video/v1.5/text-to-video',
    );
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planGrok15VideoFalRequest({
        currentModel: 'grok-1.5-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'i2v' },
        durationNum: 20,
        ratio: '9:16',
        imageCount: 1,
        resolution: '1080p',
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.durationSec).toBe(15);
    expect(i2v?.resolutionStr).toBe('1080p');

    const promoted = planGrok15VideoFalRequest({
        currentModel: 'grok-1.5-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'i2v' },
        durationNum: 5,
        ratio: '9:16',
        imageCount: 2,
        resolution: '1080p',
    });
    expect(promoted?.requestedMode).toBe('t2v');
    expect(promoted?.mode).toBe('r2v');
    expect(promoted?.promotedFromI2v).toBe(true);
    expect(promoted?.resolutionStr).toBe('720p');
    expect(promoted?.endpoint).toContain('/reference-to-video');

    expect(
        planGrok15VideoFalRequest({
            currentModel: 'grok-1.5-video',
            baseUrl: 'https://comfly.invalid',
            settings: {},
            durationNum: 5,
            ratio: '16:9',
            imageCount: 0,
        }),
    ).toBeNull();
    expect(
        planGrok15VideoFalRequest({
            currentModel: 'grok-3-fal',
            baseUrl: 'https://comfly.invalid',
            settings: {},
            durationNum: 5,
            ratio: '16:9',
            imageCount: 0,
        }),
    ).toBeNull();
});

it('builds Fal JSON: 0-based tags, i2v without aspect_ratio', () => {
    expect(
        resolveGrok15VideoFalPrompt({
            prompt: '@1 walks',
            grokRefCount: 1,
            mode: 'r2v',
        }),
    ).toBe('<IMAGE_0> walks');
    expect(
        resolveGrok15VideoFalPrompt({
            prompt: '',
            grokRefCount: 2,
            mode: 'r2v',
        }),
    ).toBe('<IMAGE_0> <IMAGE_1> ');

    const t2v = buildGrok15VideoFalPayload({
        prompt: 'city',
        durationSec: 6,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        mode: 't2v',
    });
    expect(t2v).toMatchObject({
        prompt: 'city',
        duration: 6,
        aspect_ratio: '16:9',
        resolution: '720p',
    });
    expect('setNodes' in t2v).toBe(false);
    expect(t2v.image_url).toBeUndefined();

    const i2v = buildGrok15VideoFalPayload({
        prompt: 'walk',
        durationSec: 6,
        aspectRatio: '9:16',
        resolutionStr: '1080p',
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(i2v).toMatchObject({
        prompt: 'walk',
        duration: 6,
        resolution: '1080p',
        image_url: 'https://cdn.invalid/a.png',
    });
    expect(i2v.aspect_ratio).toBeUndefined();

    const r2v = buildGrok15VideoFalPayload({
        prompt: '',
        durationSec: 8,
        aspectRatio: '9:16',
        resolutionStr: '480p',
        mode: 'r2v',
        grokRefCount: 2,
        referenceImageUrls: ['https://a', 'https://b'],
    });
    expect(r2v.reference_image_urls).toEqual(['https://a', 'https://b']);
    expect(r2v.aspect_ratio).toBe('9:16');
    expect(String(r2v.prompt)).toBe('<IMAGE_0> <IMAGE_1> ');
    expect(GROK_15_FAL_R2V_NEED_IMAGE_ERROR).toMatch(/1 张/);
    expect(GROK_15_FAL_I2V_NEED_IMAGE_ERROR).toMatch(/1 张/);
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
    expect(pickGrok15FalSourceImages({ mode: 'i2v', imageRefs: refs })).toEqual([refs[0]]);
    expect(pickGrok15FalSourceImages({ mode: 'r2v', imageRefs: refs })).toEqual(refs.slice(0, 7));
    expect(pickGrok15FalSourceImages({ mode: 't2v', imageRefs: refs })).toEqual([]);
});

it('useGeneration wires Grok 1.5 Video Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/grok15VideoFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('resolveGrok15VideoFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrok15VideoFalRequest');
    expect(source).toContain('buildGrok15VideoFalPayload');
    expect(source).toContain('pickGrok15FalSourceImages');
    expect(source).not.toMatch(/const falApiPath = apiPathForGrok15VideoFalMode/);
});
