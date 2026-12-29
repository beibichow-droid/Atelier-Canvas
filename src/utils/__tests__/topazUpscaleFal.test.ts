import { describe, expect, it } from 'vitest';
import {
    buildTopazImageUpscaleInput,
    clampTopazBloomCreativity,
    getTopazImageFamily,
    resolveTopazImageApiPath,
    resolveTopazImageModel,
    TOPAZ_IMAGE_CREATIVE_API_PATH,
    TOPAZ_IMAGE_GENERATIVE_API_PATH,
    TOPAZ_IMAGE_PRECISION_API_PATH,
    TOPAZ_IMAGE_TRANSPARENT_API_PATH,
} from '../topazUpscaleFal';

describe('topazUpscaleFal', () => {
    it('routes image models onto the split Fal endpoints', () => {
        expect(resolveTopazImageApiPath('Standard V2')).toBe(TOPAZ_IMAGE_PRECISION_API_PATH);
        expect(resolveTopazImageApiPath('High Fidelity V3')).toBe(TOPAZ_IMAGE_PRECISION_API_PATH);
        expect(resolveTopazImageApiPath('Wonder 3.5')).toBe(TOPAZ_IMAGE_GENERATIVE_API_PATH);
        expect(resolveTopazImageApiPath('Redefine')).toBe(TOPAZ_IMAGE_GENERATIVE_API_PATH);
        expect(resolveTopazImageApiPath('Bloom 2')).toBe(TOPAZ_IMAGE_CREATIVE_API_PATH);
        expect(resolveTopazImageApiPath('Transparent')).toBe(TOPAZ_IMAGE_TRANSPARENT_API_PATH);
        expect(getTopazImageFamily('unknown')).toBe('precision');
        expect(resolveTopazImageModel('Bloom 2')).toBe('Bloom 2');
        expect(resolveTopazImageModel('nope')).toBe('Standard V2');
    });

    it('builds precision image body without creative-only fields', () => {
        expect(
            buildTopazImageUpscaleInput({
                imageUrl: 'https://example.com/a.jpg',
                model: 'Standard V2',
                upscaleFactor: 6,
                outputFormat: 'jpeg',
            }),
        ).toEqual({
            image_url: 'https://example.com/a.jpg',
            model: 'Standard V2',
            upscale_factor: 4,
            output_format: 'jpeg',
            face_enhancement: true,
            face_enhancement_strength: 0.8,
            subject_detection: 'All',
        });
    });

    it('builds Bloom 2 / transparent / Wonder 3.5 / Redefine bodies', () => {
        expect(
            buildTopazImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                model: 'Bloom 2',
                upscaleFactor: 2,
                bloomCreativity: 8,
                colorPreservation: true,
            }),
        ).toEqual({
            image_url: 'https://example.com/a.png',
            model: 'Bloom 2',
            upscale_factor: 2,
            output_format: 'jpeg',
            creativity: 8,
            color_preservation: true,
        });
        expect(
            buildTopazImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                model: 'Transparent',
                upscaleFactor: 2,
                outputFormat: 'jpeg',
            }),
        ).toEqual({
            image_url: 'https://example.com/a.png',
            output_format: 'png',
        });
        expect(
            buildTopazImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                model: 'Wonder 3.5',
                upscaleFactor: 2,
                enhancementStrength: 'high',
            }),
        ).toMatchObject({
            model: 'Wonder 3.5',
            enhancement_strength: 'high',
            face_enhancement: true,
        });
        expect(
            buildTopazImageUpscaleInput({
                imageUrl: 'https://example.com/a.png',
                model: 'Redefine',
                redefinePrompt: '  cinematic film grain  ',
            }).prompt,
        ).toBe('cinematic film grain');
        expect(clampTopazBloomCreativity(12)).toBe(9);
        expect(clampTopazBloomCreativity(0)).toBe(1);
    });
});
