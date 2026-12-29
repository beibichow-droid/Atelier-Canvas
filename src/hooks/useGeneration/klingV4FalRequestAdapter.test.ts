import { expect, it } from 'vitest';
import {
    KLING_V4_FAL_EDIT_DEFAULT_PROMPT,
    applyKlingV4FalEditDefaultPrompt,
    applyKlingV4FalR2vDefaultPrompt,
    buildKlingV4FalPayload,
    planKlingV4FalRequest,
} from './klingV4FalRequestAdapter';

it('plans kling 4.0 fal endpoints and omits fields the schema does not take', () => {
    const t2v = planKlingV4FalRequest({
        currentModel: 'kling-4.0-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { duration: '8s', resolution: '720p', ratio: '21:9' },
        durationNum: '5s',
        ratio: '21:9',
        imageCount: 0,
    });
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/kling/v4/text-to-video');
    expect(t2v?.durationSec).toBe(8);
    expect(t2v?.aspectRatio).toBe('21:9');
    expect(buildKlingV4FalPayload({
        prompt: 'rain',
        mode: 't2v',
        durationSec: 8,
        aspectRatio: '21:9',
        resolutionStr: '720p',
    })).toEqual({
        prompt: 'rain',
        duration: 8,
        aspect_ratio: '21:9',
        resolution: '720p',
    });

    const i2v = planKlingV4FalRequest({
        currentModel: 'kling-4.0-fal',
        baseUrl: 'https://comfly.invalid',
        settings: { klingV4FalWorkflowMode: 't2v' },
        durationNum: 5,
        ratio: '16:9',
        imageCount: 1,
    });
    expect(i2v?.mode).toBe('i2v');
    expect(i2v?.endpoint).toContain('/kling/v4/image-to-video');
    const i2vPayload = buildKlingV4FalPayload({
        prompt: '',
        mode: 'i2v',
        durationSec: 5,
        aspectRatio: '16:9',
        resolutionStr: '1080p',
        imageUrl: 'https://img.example/start.png',
    });
    expect(i2vPayload.start_image_url).toBe('https://img.example/start.png');
    expect(i2vPayload).not.toHaveProperty('aspect_ratio');
    expect(i2vPayload).not.toHaveProperty('image_url');
    expect(i2vPayload).not.toHaveProperty('prompt');

    const edit = buildKlingV4FalPayload({
        prompt: '换背景',
        mode: 'edit',
        durationSec: 6,
        aspectRatio: '16:9',
        resolutionStr: '1080p',
        videoUrl: 'https://vid.example/src.mp4',
        imageUrls: ['https://img.example/a.png'],
    });
    expect(edit).not.toHaveProperty('aspect_ratio');
    expect(applyKlingV4FalEditDefaultPrompt(edit, 1).prompt).toBe(
        '@Video1 @Image1 换背景',
    );
    expect(applyKlingV4FalEditDefaultPrompt({ prompt: ' ' }, 0).prompt).toBe(
        KLING_V4_FAL_EDIT_DEFAULT_PROMPT,
    );

    const r2v = buildKlingV4FalPayload({
        prompt: '',
        mode: 'r2v',
        durationSec: 5,
        aspectRatio: 'auto',
        resolutionStr: '1080p',
        imageUrls: ['https://img.example/a.png'],
        videoUrls: ['https://vid.example/ref.mp4'],
    });
    expect(r2v.aspect_ratio).toBe('auto');
    expect(applyKlingV4FalR2vDefaultPrompt(r2v, 1, 1).prompt).toBe(
        '@Video1 @Image1 生成视频',
    );
    expect(planKlingV4FalRequest({
        currentModel: 'kling-v3-fal',
        baseUrl: 'https://comfly.invalid',
        durationNum: 5,
        ratio: '16:9',
    })).toBeNull();
});
