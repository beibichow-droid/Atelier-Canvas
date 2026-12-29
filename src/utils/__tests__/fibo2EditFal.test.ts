import { describe, expect, it } from 'vitest';
import { buildFibo2EditFalPayload, clampFibo2EditSeed, resolveFibo2EditAspectRatio } from '../fibo2EditFal';

describe('Fibo 2.0 Edit payload', () => {
    it('keeps a single image at its own ratio and sends a mask', () => {
        expect(buildFibo2EditFalPayload({
            imageUrls: ['source.png'],
            instruction: '换一条雾面背景',
            aspectRatio: '16:9',
            seed: 7,
            maskUrl: 'mask.png',
        })).toEqual({
            image_urls: ['source.png'],
            instruction: '换一条雾面背景',
            seed: 7,
            sync_mode: false,
            mask_url: 'mask.png',
        });
    });

    it('sends ordered references, ratio and a parsed VGL document', () => {
        const payload = buildFibo2EditFalPayload({
            imageUrls: [' logo.png ', 'bottle.png', 'scene.png', 'extra.png', 'dropped.png'],
            instruction: '{"edit_instruction":"keep the bottle"}',
            aspectRatio: '16:9',
        });
        expect(payload.image_urls).toEqual(['logo.png', 'bottle.png', 'scene.png', 'extra.png']);
        expect(payload.aspect_ratio).toBe('16:9');
        expect(payload.vgl).toEqual({ edit_instruction: 'keep the bottle' });
        expect(payload).not.toHaveProperty('instruction');
        expect(payload).not.toHaveProperty('mask_url');
    });

    it('drops unknown ratios and clamps the seed', () => {
        expect(resolveFibo2EditAspectRatio('Auto')).toBeUndefined();
        expect(resolveFibo2EditAspectRatio('9:21')).toBe('9:21');
        expect(resolveFibo2EditAspectRatio('7:8')).toBeUndefined();
        expect(clampFibo2EditSeed(undefined)).toBe(5555);
        expect(clampFibo2EditSeed(-4)).toBe(0);
        expect(clampFibo2EditSeed(9999999999)).toBe(2147483647);
        expect(buildFibo2EditFalPayload({ imageUrls: ['a.png', 'b.png'], aspectRatio: 'Auto' })).not.toHaveProperty('aspect_ratio');
    });
});
