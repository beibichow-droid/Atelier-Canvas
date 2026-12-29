import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildViduQ3FalPayload,
    pickViduQ3FalSourceImages,
    planViduQ3FalRequest,
    resolveViduQ3FalMode,
    VIDU_Q3_FAL_EMPTY_PROMPT,
    VIDU_Q3_FAL_NEED_START_ERROR,
} from './viduQ3FalRequestAdapter';

it('plans Fal Turbo t2v / i2v without inventing generate()', () => {
    const t2v = planViduQ3FalRequest({
        currentModel: 'vidu-q3-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        durationUi: '8s',
        resolutionUi: '1080p',
        ratioUi: '9:16',
        framesMode: false,
        refImageCount: 0,
        settings: { viduQ3FalAudio: false, seed: 7 },
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/vidu/q3/text-to-video/turbo');
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.resolutionStr).toBe('1080p');
    expect(t2v?.aspectRatio).toBe('9:16');
    expect(t2v?.audio).toBe(false);
    expect(t2v?.seed).toBe(7);
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planViduQ3FalRequest({
        currentModel: 'vidu-q3-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        durationUi: '5s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        framesMode: false,
        refImageCount: 1,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/vidu/q3/image-to-video/turbo');

    const pro = planViduQ3FalRequest({
        currentModel: 'vidu-q3-pro-fal',
        baseUrl: 'https://comfly.invalid',
        durationUi: '5s',
        resolutionUi: '720p',
        ratioUi: '16:9',
        framesMode: true,
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        refImageCount: 0,
    });
    expect(pro?.mode).toBe('i2v');
    expect(pro?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/vidu/q3/image-to-video');
    expect(pro?.resolutionStr).toBe('720p');

    expect(
        planViduQ3FalRequest({
            currentModel: 'vidu-q3-turbo',
            baseUrl: 'https://comfly.invalid',
            durationUi: '5s',
            resolutionUi: '720p',
            ratioUi: '16:9',
            framesMode: false,
            refImageCount: 0,
        }),
    ).toBeNull();
});

it('builds Fal JSON for t2v / i2v / start-end', () => {
    const t2v = buildViduQ3FalPayload({
        mode: 't2v',
        prompt: '',
        durationSec: 5,
        resolutionStr: '720p',
        aspectRatio: '16:9',
        audio: true,
    });
    expect(t2v).toMatchObject({
        prompt: VIDU_Q3_FAL_EMPTY_PROMPT,
        duration: 5,
        resolution: '720p',
        aspect_ratio: '16:9',
        audio: true,
    });
    expect(t2v).not.toHaveProperty('image_url');
    expect(t2v).not.toHaveProperty('movement_amplitude');

    const i2v = buildViduQ3FalPayload({
        mode: 'i2v',
        prompt: 'wave',
        durationSec: 5,
        resolutionStr: '540p',
        aspectRatio: '16:9',
        audio: false,
        imageUrl: 'https://cdn.invalid/a.png',
        endImageUrl: 'https://cdn.invalid/b.png',
    });
    expect(i2v).toMatchObject({
        prompt: 'wave',
        duration: 5,
        resolution: '540p',
        audio: false,
        image_url: 'https://cdn.invalid/a.png',
        end_image_url: 'https://cdn.invalid/b.png',
    });
    expect(i2v).not.toHaveProperty('aspect_ratio');
    expect('setNodes' in i2v).toBe(false);
    expect(VIDU_Q3_FAL_NEED_START_ERROR).toMatch(/首帧/);
});

it('picks start/end from frames or first two refs', () => {
    expect(resolveViduQ3FalMode({ framesMode: false, refImageCount: 0 })).toBe('t2v');
    expect(resolveViduQ3FalMode({ framesMode: false, refImageCount: 1 })).toBe('i2v');
    expect(resolveViduQ3FalMode({ framesMode: true, startUrl: 's', refImageCount: 0 })).toBe('i2v');
    expect(
        pickViduQ3FalSourceImages({
            framesMode: true,
            startUrl: 's',
            endUrl: 'e',
            refImages: ['a', 'b'],
        }),
    ).toEqual({ start: 's', end: 'e' });
    expect(
        pickViduQ3FalSourceImages({
            framesMode: false,
            refImages: ['a', 'b', 'c'],
        }),
    ).toEqual({ start: 'a', end: 'b' });
});

it('useGeneration wires Vidu Q3 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/viduQ3FalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveViduQ3FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planViduQ3FalRequest');
    expect(source).toContain('buildViduQ3FalPayload');
    expect(source).not.toMatch(/const falApiPath = apiPathForViduQ3Fal/);
});
