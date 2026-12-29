import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GROK_IMAGINE_FAL_EDIT_NEED_VIDEO_ERROR,
    GROK_IMAGINE_FAL_I2V_NEED_IMAGE_ERROR,
    GROK_IMAGINE_FAL_R2V_NEED_IMAGE_ERROR,
    buildGrokImagineVideoFalPayload,
    pickGrokImagineFalSourceImages,
    planGrokImagineVideoFalRequest,
    resolveGrokImagineVideoFalPrompt,
    resolveGrokImagineVideoFalSourceVideoError,
} from './grokImagineVideoFalRequestAdapter';

it('plans Fal t2v / i2v / r2v / edit / extend without inventing generate() or official /xai paths', () => {
    const t2v = planGrokImagineVideoFalRequest({
        currentModel: 'grok-imagine-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: {},
        durationNum: '8s',
        ratio: '16:9',
        imageCount: 0,
        resolution: '720p',
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.endpoint).toBe(
        'https://comfly.invalid/fal/xai/grok-imagine-video/text-to-video',
    );
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.aspectRatio).toBe('16:9');
    expect('generate' in (t2v || {})).toBe(false);

    const i2v = planGrokImagineVideoFalRequest({
        currentModel: 'grok-imagine-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'i2v' },
        durationNum: 20,
        ratio: '9:16',
        imageCount: 1,
        resolution: '480p',
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/image-to-video');
    expect(i2v?.durationSec).toBe(15);
    expect(i2v?.resolutionStr).toBe('480p');

    const promoted = planGrokImagineVideoFalRequest({
        currentModel: 'grok-imagine-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'i2v' },
        durationNum: 5,
        ratio: '9:16',
        imageCount: 2,
        resolution: '720p',
    });
    expect(promoted?.requestedMode).toBe('t2v');
    expect(promoted?.mode).toBe('r2v');
    expect(promoted?.promotedFromI2v).toBe(true);
    expect(promoted?.endpoint).toContain('/reference-to-video');

    const edit = planGrokImagineVideoFalRequest({
        currentModel: 'grok-imagine-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'edit', resolution: 'auto' },
        durationNum: '6s',
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: true,
    });
    expect(edit?.mode).toBe('edit');
    expect(edit?.needsSourceVideo).toBe(true);
    expect(edit?.endpoint).toContain('/edit-video');
    expect(edit?.resolutionStr).toBe('auto');
    expect(resolveGrokImagineVideoFalSourceVideoError('edit')).toBe(
        GROK_IMAGINE_FAL_EDIT_NEED_VIDEO_ERROR,
    );

    const extend = planGrokImagineVideoFalRequest({
        currentModel: 'grok-imagine-video-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { grok15WorkflowMode: 'extend' },
        durationNum: 1,
        ratio: '16:9',
        imageCount: 0,
        hasSourceVideo: true,
    });
    expect(extend?.mode).toBe('extend');
    expect(extend?.durationSec).toBe(6);
    expect(extend?.endpoint).toContain('/extend-video');

    expect(
        planGrokImagineVideoFalRequest({
            currentModel: 'grok-1.5-video-fal',
            baseUrl: 'https://comfly.invalid',
            settings: {},
            durationNum: 5,
            ratio: '16:9',
            imageCount: 0,
        }),
    ).toBeNull();
    expect(
        planGrokImagineVideoFalRequest({
            currentModel: 'grok-3-fal',
            baseUrl: 'https://comfly.invalid',
            settings: {},
            durationNum: 5,
            ratio: '16:9',
            imageCount: 0,
        }),
    ).toBeNull();
});

it('builds Fal JSON: @Image tags, edit without duration, extend without resolution', () => {
    expect(
        resolveGrokImagineVideoFalPrompt({
            prompt: '@1 walks',
            grokRefCount: 1,
            mode: 'r2v',
        }),
    ).toBe('@Image1 walks');
    expect(
        resolveGrokImagineVideoFalPrompt({
            prompt: '',
            grokRefCount: 2,
            mode: 'r2v',
        }),
    ).toBe('@Image1 @Image2 ');

    const t2v = buildGrokImagineVideoFalPayload({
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

    const i2v = buildGrokImagineVideoFalPayload({
        prompt: 'walk',
        durationSec: 6,
        aspectRatio: 'auto',
        resolutionStr: '720p',
        mode: 'i2v',
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(i2v).toMatchObject({
        prompt: 'walk',
        duration: 6,
        aspect_ratio: 'auto',
        resolution: '720p',
        image_url: 'https://cdn.invalid/a.png',
    });

    const r2v = buildGrokImagineVideoFalPayload({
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
    expect(String(r2v.prompt)).toBe('@Image1 @Image2 ');

    const edit = buildGrokImagineVideoFalPayload({
        prompt: 'Colorize the video',
        durationSec: 6,
        aspectRatio: '16:9',
        resolutionStr: 'auto',
        mode: 'edit',
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(edit).toMatchObject({
        prompt: 'Colorize the video',
        resolution: 'auto',
        video_url: 'https://cdn.invalid/src.mp4',
    });
    expect(edit.duration).toBeUndefined();
    expect(edit.aspect_ratio).toBeUndefined();

    const extend = buildGrokImagineVideoFalPayload({
        prompt: 'zoom out',
        durationSec: 6,
        aspectRatio: '16:9',
        resolutionStr: '720p',
        mode: 'extend',
        videoUrl: 'https://cdn.invalid/src.mp4',
    });
    expect(extend).toMatchObject({
        prompt: 'zoom out',
        duration: 6,
        video_url: 'https://cdn.invalid/src.mp4',
    });
    expect(extend.resolution).toBeUndefined();
    expect(extend.aspect_ratio).toBeUndefined();
    expect(GROK_IMAGINE_FAL_R2V_NEED_IMAGE_ERROR).toMatch(/1 张/);
    expect(GROK_IMAGINE_FAL_I2V_NEED_IMAGE_ERROR).toMatch(/1 张/);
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
    expect(pickGrokImagineFalSourceImages({ mode: 'i2v', imageRefs: refs })).toEqual([refs[0]]);
    expect(pickGrokImagineFalSourceImages({ mode: 'r2v', imageRefs: refs })).toEqual(refs.slice(0, 7));
    expect(pickGrokImagineFalSourceImages({ mode: 't2v', imageRefs: refs })).toEqual([]);
    expect(pickGrokImagineFalSourceImages({ mode: 'edit', imageRefs: refs })).toEqual([]);
});

it('useGeneration wires Grok Imagine Video Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/grokImagineVideoFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('resolveGrokImagineVideoFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrokImagineVideoFalRequest');
    expect(source).toContain('buildGrokImagineVideoFalPayload');
    expect(source).toContain('pickGrokImagineFalSourceImages');
    expect(source).not.toMatch(/const falApiPath = apiPathForGrokImagineVideoFalMode/);
});
