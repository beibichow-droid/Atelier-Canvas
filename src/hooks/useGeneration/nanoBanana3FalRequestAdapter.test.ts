import { describe, expect, it } from 'vitest';
import {
    buildNanoBanana3FalPayload,
    pickNanoBanana3FalSourceImages,
    planNanoBanana3FalRequest,
} from './nanoBanana3FalRequestAdapter';
import { normalizeNanoBanana3FalNodeSettings } from '../../utils/nanoBanana3Fal';

const base = { currentModel: 'nano-banana-3-fal', baseUrl: 'https://example.test', ratio: '16:9', resolution: '8K' };

describe('nanoBanana3FalRequestAdapter', () => {
    it('ignores other models', () => {
        expect(planNanoBanana3FalRequest({ ...base, currentModel: 'gemini-nano-banana-2.1-fal', isEdit: false })).toBeNull();
    });

    it('uses text-to-image endpoint without references', () => {
        const plan = planNanoBanana3FalRequest({ ...base, isEdit: false })!;
        expect(plan.endpoint.endsWith('/google/nano-banana-3')).toBe(true);
        expect(buildNanoBanana3FalPayload({ prompt: ' cat ', plan })).toEqual({
            prompt: 'cat',
            num_images: 1,
            aspect_ratio: '16:9',
            output_format: 'png',
            resolution: '8K',
            background: 'auto',
            safety_tolerance: '4',
            sync_mode: false,
            limit_generations: true,
            enable_web_search: false,
            enable_image_search: false,
            thinking_level: 'medium',
        });
    });

    it('uses edit endpoint with references and caps at 14', () => {
        const refs = Array.from({ length: 20 }, (_, i) => `https://a/${i}.png`);
        const picked = pickNanoBanana3FalSourceImages({ hasReferenceImage: true, refImages: refs });
        expect(picked).toHaveLength(14);
        const plan = planNanoBanana3FalRequest({ ...base, isEdit: true })!;
        expect(plan.endpoint.endsWith('/google/nano-banana-3/edit')).toBe(true);
        expect(buildNanoBanana3FalPayload({ prompt: 'x', plan, imageUrls: picked }).image_urls).toHaveLength(14);
    });

    it('maps settings and drops transparent background for non-png', () => {
        const plan = planNanoBanana3FalRequest({
            ...base,
            ratio: 'Auto',
            resolution: 'Auto',
            isEdit: false,
            settings: { batchSize: 9, nb3ThinkingLevel: 'high', nb3Background: 'transparent', gptImageOutputFormat: 'jpeg', falSafetyTolerance: '6' },
        })!;
        expect(plan).toMatchObject({ aspectRatio: 'auto', resolution: '1K', numImages: 4, thinkingLevel: 'high', background: 'auto', safetyTolerance: '6' });
    });

    it('normalizes node settings', () => {
        const s: Record<string, unknown> = { ratio: '7:3', resolution: '16K', batchSize: 0, nb3ThinkingLevel: 'x' };
        normalizeNanoBanana3FalNodeSettings(s);
        expect(s).toMatchObject({ ratio: 'Auto', resolution: 'Auto', batchSize: 1, nb3ThinkingLevel: 'medium', nb3Background: 'auto', gptImageOutputFormat: 'png' });
    });
});
