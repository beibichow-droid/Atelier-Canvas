import { expect, it } from 'vitest';
import {
    buildHappyWanPrimeFalPayload,
    planHappyWanPrimeFalRequest,
    resolveHappyWanPrimeFalSubmitPrompt,
} from './happyWanPrimeFalRequestAdapter';

const base = {
    currentModel: 'happy-wan-prime-fal',
    baseUrl: 'https://comfly.invalid',
    framesMode: false,
    hasStartFrame: false,
    hasEndFrame: false,
    imageCount: 0,
    videoCount: 0,
    audioCount: 0,
    durationUi: '45s',
    resolutionUi: '720P',
    ratioUi: '21:9',
};

it('routes text / frames / reference to the matching endpoint', () => {
    const t2v = planHappyWanPrimeFalRequest(base)!;
    expect(t2v.mode).toBe('t2v');
    expect(t2v.endpoint).toBe('https://comfly.invalid/fal/alibaba/happy-wan/prime/text-to-video');
    expect(t2v.durationSec).toBe(45);
    expect(t2v.aspectRatio).toBe('21:9');
    expect(t2v.resolutionStr).toBe('720p');

    const i2v = planHappyWanPrimeFalRequest({ ...base, framesMode: true, hasStartFrame: true, imageCount: 1 })!;
    expect(i2v.endpoint).toBe('https://comfly.invalid/fal/alibaba/happy-wan/prime/image-to-video');

    const r2v = planHappyWanPrimeFalRequest({ ...base, imageCount: 1, videoCount: 1, ratioUi: 'Auto', durationUi: '自适应' })!;
    expect(r2v.endpoint).toBe('https://comfly.invalid/fal/alibaba/happy-wan/prime/reference-to-video');
    expect(r2v.aspectRatio).toBe('adaptive');
    expect(r2v.durationSec).toBeNull();

    expect(planHappyWanPrimeFalRequest({ ...base, currentModel: 'wan-3.0-fal' })).toBeNull();
});

it('labels reference prompts as Image / Video N', () => {
    const strip = [{ type: 'image' as const }, { type: 'video' as const }];
    expect(resolveHappyWanPrimeFalSubmitPrompt({ prompt: '@1 走进 @2 的场景', mode: 'r2v', strip, imageCount: 1, videoCount: 1, audioCount: 0 }))
        .toBe('Image 1 走进 Video 1 的场景');
    expect(resolveHappyWanPrimeFalSubmitPrompt({ prompt: '挥手', mode: 'r2v', strip, imageCount: 1, videoCount: 1, audioCount: 0 }))
        .toBe('Image 1. Video 1. 挥手');
});

it('builds the documented fields per mode', () => {
    const common = { prompt: 'go', durationSec: 5, resolutionStr: '1080p' as const, aspectRatio: '16:9', audio: true };
    expect(buildHappyWanPrimeFalPayload({ ...common, mode: 'i2v', startImageUrl: 'https://x/a.png', endImageUrl: 'https://x/b.png' })).toEqual({
        prompt: 'go', resolution: '1080p', aspect_ratio: '16:9', duration: 5, audio: true, enable_safety_checker: true,
        start_image_url: 'https://x/a.png', end_image_url: 'https://x/b.png',
    });
    const r2v = buildHappyWanPrimeFalPayload({ ...common, mode: 'r2v', referenceImageUrls: ['https://x/a.png'], referenceAudioUrls: ['https://x/a.mp3'] });
    expect(r2v.reference_image_urls).toEqual(['https://x/a.png']);
    expect(r2v.reference_audio_urls).toEqual(['https://x/a.mp3']);
    expect(r2v).not.toHaveProperty('reference_video_urls');
    expect(buildHappyWanPrimeFalPayload({ ...common, mode: 't2v' })).not.toHaveProperty('start_image_url');
});
