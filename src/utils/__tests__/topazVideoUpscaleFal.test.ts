import { describe, expect, it } from 'vitest';
import {
    buildTopazVideoUpscaleInput,
    getDefaultTopazVideoModelForLine,
    resolveTopazVideoApiPath,
    resolveTopazVideoLine,
    resolveTopazVideoModel,
    TOPAZ_VIDEO_CREATIVE_API_PATH,
    TOPAZ_VIDEO_DENOISE_API_PATH,
    TOPAZ_VIDEO_GENERATIVE_API_PATH,
    TOPAZ_VIDEO_PRECISION_API_PATH,
} from '../topazVideoUpscaleFal';

describe('topazVideoUpscaleFal', () => {
    it('routes video models onto precision / generative / creative / denoise', () => {
        expect(resolveTopazVideoApiPath('Proteus')).toBe(TOPAZ_VIDEO_PRECISION_API_PATH);
        expect(resolveTopazVideoApiPath('Rhea')).toBe(TOPAZ_VIDEO_PRECISION_API_PATH);
        expect(resolveTopazVideoApiPath('Starlight Precise 2.6')).toBe(TOPAZ_VIDEO_GENERATIVE_API_PATH);
        expect(resolveTopazVideoApiPath('Astra 2')).toBe(TOPAZ_VIDEO_CREATIVE_API_PATH);
        expect(resolveTopazVideoApiPath('Nyx')).toBe(TOPAZ_VIDEO_DENOISE_API_PATH);
    });

    it('maps legacy unified-endpoint video names', () => {
        expect(resolveTopazVideoModel('Artemis HQ')).toBe('Artemis High Quality');
        expect(resolveTopazVideoModel('Artemis MQ')).toBe('Artemis Medium Quality');
        expect(resolveTopazVideoModel('Artemis LQ')).toBe('Artemis Low Quality');
        expect(resolveTopazVideoModel('Starlight Precise 2.5')).toBe('Starlight Precise 2.6');
        expect(resolveTopazVideoModel('Starlight Fast 1')).toBe('Starlight Fast 2');
        expect(resolveTopazVideoApiPath('Starlight Precise 1')).toBe(TOPAZ_VIDEO_GENERATIVE_API_PATH);
        expect(resolveTopazVideoLine(undefined, 'Astra 2')).toBe('creative');
        expect(getDefaultTopazVideoModelForLine('denoise')).toBe('Nyx');
    });

    it('builds Astra 2 without a model field and Nyx on denoise', () => {
        expect(
            buildTopazVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                model: 'Astra 2',
                upscaleFactor: 2,
                astraCreativity: 0.7,
                astraPrompt: 'cinematic',
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 2,
            H264_output: true,
            creativity: 0.7,
            prompt: 'cinematic',
        });
        expect(
            buildTopazVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                model: 'Nyx',
                upscaleFactor: 1,
                noise: 0.4,
                compression: 0.8,
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 1,
            H264_output: true,
            model: 'Nyx',
            noise: 0.4,
        });
        expect(
            buildTopazVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                model: 'Starlight Precise 2.6',
                upscaleFactor: 2,
                targetFps: 60,
                softness: 3,
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 2,
            H264_output: true,
            target_fps: 60,
            model: 'Starlight Precise 2.6',
            softness: 3,
        });
        expect(
            buildTopazVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                model: 'Artemis HQ',
                upscaleFactor: 2,
                compression: 0.4,
                grain: 0.08,
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 2,
            H264_output: true,
            model: 'Artemis High Quality',
            compression: 0.4,
            grain: 0.08,
        });
    });
});
