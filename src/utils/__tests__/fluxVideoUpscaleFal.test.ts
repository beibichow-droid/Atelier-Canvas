import { describe, expect, it } from 'vitest';
import {
    buildFluxVideoUpscaleInput,
    clampFluxVideoUpscaleFactor,
    FLUX_VIDEO_UPSCALE_API_PATH,
    FLUX_VIDEO_UPSCALE_MODEL_ID,
    isFluxVideoUpscaleModel,
    mapFluxVideoUpscaleFactor,
    normalizeFluxVideoUpscaleCreativity,
    normalizeFluxVideoUpscaleResolution,
    normalizeFluxVideoUpscaleSafetyTolerance,
} from '../fluxVideoUpscaleFal';

describe('fluxVideoUpscaleFal', () => {
    it('identifies the canvas tool config id and Fal path', () => {
        expect(isFluxVideoUpscaleModel(FLUX_VIDEO_UPSCALE_MODEL_ID)).toBe(true);
        expect(isFluxVideoUpscaleModel('topaz-upscale-video')).toBe(false);
        expect(FLUX_VIDEO_UPSCALE_API_PATH).toBe('blackforestlabs/flux-video-upscale');
    });

    it('normalizes UI resolution and creativity mode', () => {
        expect(normalizeFluxVideoUpscaleResolution('720P')).toBe('1080P');
        expect(normalizeFluxVideoUpscaleResolution('1080P')).toBe('1080P');
        expect(normalizeFluxVideoUpscaleResolution('2K')).toBe('2K');
        expect(normalizeFluxVideoUpscaleResolution('4k')).toBe('4K');
        expect(normalizeFluxVideoUpscaleCreativity(0)).toBe(0);
        expect(normalizeFluxVideoUpscaleCreativity('1')).toBe(1);
        expect(normalizeFluxVideoUpscaleCreativity(undefined)).toBe(1);
        expect(normalizeFluxVideoUpscaleSafetyTolerance(9)).toBe(4);
        expect(normalizeFluxVideoUpscaleSafetyTolerance(-1)).toBe(0);
        expect(normalizeFluxVideoUpscaleSafetyTolerance(undefined)).toBe(2);
    });

    it('maps 720p source to 1080p / 2K / 4K factors within 1.5–3', () => {
        expect(mapFluxVideoUpscaleFactor('1080P', 1280, 720)).toBe(1.5);
        expect(mapFluxVideoUpscaleFactor('2K', 1280, 720)).toBe(2);
        expect(mapFluxVideoUpscaleFactor('4K', 1280, 720)).toBe(3);
    });

    it('maps 1080p source and clamps below-min factors to 1.5', () => {
        expect(mapFluxVideoUpscaleFactor('1080P', 1920, 1080)).toBe(1.5);
        expect(mapFluxVideoUpscaleFactor('2K', 1920, 1080)).toBe(1.5);
        expect(mapFluxVideoUpscaleFactor('4K', 1920, 1080)).toBe(2);
    });

    it('uses portrait long-edge and fallbacks when size is unknown', () => {
        expect(mapFluxVideoUpscaleFactor('1080P', 720, 1280)).toBe(1.5);
        expect(mapFluxVideoUpscaleFactor('4K', 720, 1280)).toBe(3);
        expect(mapFluxVideoUpscaleFactor('1080P')).toBe(1.5);
        expect(mapFluxVideoUpscaleFactor('2K')).toBe(2);
        expect(mapFluxVideoUpscaleFactor('4K')).toBe(3);
        expect(clampFluxVideoUpscaleFactor(4)).toBe(3);
        expect(clampFluxVideoUpscaleFactor(1)).toBe(1.5);
    });

    it('builds Fal body with creativity mode and optional prompt', () => {
        expect(
            buildFluxVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                upscaleFactor: 2,
                creativity: 0,
                safetyTolerance: 2,
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 2,
            creativity: 0,
            safety_tolerance: 2,
        });
        expect(
            buildFluxVideoUpscaleInput({
                videoUrl: 'https://example.com/a.mp4',
                upscaleFactor: 2.25,
                creativity: 1,
                prompt: '  cinematic film grain  ',
                safetyTolerance: 3,
            }),
        ).toEqual({
            video_url: 'https://example.com/a.mp4',
            upscale_factor: 2.25,
            creativity: 1,
            safety_tolerance: 3,
            prompt: 'cinematic film grain',
        });
    });
});
