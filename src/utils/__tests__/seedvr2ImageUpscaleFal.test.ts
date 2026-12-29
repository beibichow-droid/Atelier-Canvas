import { describe, expect, it } from 'vitest';
import {
    buildSeedvr2ImageUpscaleInput,
    clampSeedvr2NoiseScale,
    clampSeedvr2UpscaleFactor,
    isSeedvr2ImageUpscaleModel,
    normalizeSeedvr2OutputFormat,
    normalizeSeedvr2Seed,
    normalizeSeedvr2TargetResolution,
    normalizeSeedvr2UpscaleMode,
    SEEDVR2_IMAGE_UPSCALE_API_PATH,
    SEEDVR2_IMAGE_UPSCALE_MODEL_ID,
} from '../seedvr2ImageUpscaleFal';

describe('seedvr2ImageUpscaleFal', () => {
    it('identifies the canvas tool config id and Fal path', () => {
        expect(isSeedvr2ImageUpscaleModel(SEEDVR2_IMAGE_UPSCALE_MODEL_ID)).toBe(true);
        expect(isSeedvr2ImageUpscaleModel('topaz-upscale-image')).toBe(false);
        expect(SEEDVR2_IMAGE_UPSCALE_API_PATH).toBe('fal-ai/seedvr/upscale/image');
    });

    it('normalizes mode, target resolution, format and seed', () => {
        expect(normalizeSeedvr2UpscaleMode('target')).toBe('target');
        expect(normalizeSeedvr2UpscaleMode('factor')).toBe('factor');
        expect(normalizeSeedvr2UpscaleMode(undefined)).toBe('factor');
        expect(normalizeSeedvr2TargetResolution('2160p')).toBe('2160p');
        expect(normalizeSeedvr2TargetResolution('4K')).toBe('2160p');
        expect(normalizeSeedvr2TargetResolution('bad')).toBe('1080p');
        expect(normalizeSeedvr2OutputFormat('PNG')).toBe('png');
        expect(normalizeSeedvr2OutputFormat('jpeg')).toBe('jpg');
        expect(normalizeSeedvr2Seed('')).toBeUndefined();
        expect(normalizeSeedvr2Seed(42)).toBe(42);
        expect(normalizeSeedvr2Seed(1.5)).toBeUndefined();
        expect(clampSeedvr2UpscaleFactor(12)).toBe(10);
        expect(clampSeedvr2UpscaleFactor(0.2)).toBe(1);
        expect(clampSeedvr2NoiseScale(2)).toBe(1);
        expect(clampSeedvr2NoiseScale(-1)).toBe(0);
    });

    it('builds Fal body for factor mode without unused target fields', () => {
        expect(
            buildSeedvr2ImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                upscaleMode: 'factor',
                upscaleFactor: 2,
                noiseScale: 0.1,
                outputFormat: 'jpg',
            }),
        ).toEqual({
            image_url: 'https://example.com/a.png',
            upscale_mode: 'factor',
            upscale_factor: 2,
            noise_scale: 0.1,
            output_format: 'jpg',
        });
    });

    it('builds Fal body for target mode and optional seed', () => {
        expect(
            buildSeedvr2ImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                upscaleMode: 'target',
                targetResolution: '2160p',
                noiseScale: 0.25,
                outputFormat: 'webp',
                seed: 7,
            }),
        ).toEqual({
            image_url: 'https://example.com/a.png',
            upscale_mode: 'target',
            target_resolution: '2160p',
            noise_scale: 0.25,
            output_format: 'webp',
            seed: 7,
        });
    });
});
