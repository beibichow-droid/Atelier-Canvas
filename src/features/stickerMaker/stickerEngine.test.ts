import { describe, expect, it } from 'vitest';
import {
    packStickerSheet,
    peelProgressAtPhase,
    squaredDistanceTransform,
} from './stickerEngine';
import { buildStickerPrompt } from './stickerService';

describe('stickerMaker engine', () => {
    it('computes exact 2D squared Euclidean distance transform', () => {
        // 5x5 grid with a single foreground pixel at center (2, 2)
        const mask = new Uint8Array(25);
        mask[2 * 5 + 2] = 1;
        const distSq = squaredDistanceTransform(mask, 5, 5);
        expect(distSq[2 * 5 + 2]).toBe(0);
        expect(distSq[2 * 5 + 3]).toBe(1);
        expect(distSq[0]).toBe(8); // (2^2 + 2^2) = 8
        expect(distSq[4 * 5 + 4]).toBe(8);
    });

    it('packs multi-copy stickers across pages without overlapping via MaxRects', () => {
        const res = packStickerSheet(
            [
                { stickerId: 'a', aspect: 1, sizeMm: 70, copies: 4 },
                { stickerId: 'b', aspect: 1, sizeMm: 60, copies: 4 },
            ],
            'a4',
            10,
            4,
        );
        expect(res.placements).toHaveLength(8);
        expect(res.pages).toBeGreaterThanOrEqual(1);
        // Verify no two placements on the same page overlap
        for (let i = 0; i < res.placements.length; i++) {
            for (let j = i + 1; j < res.placements.length; j++) {
                const a = res.placements[i];
                const b = res.placements[j];
                if (a.page !== b.page) continue;
                const overlap = !(a.xMm + a.wMm <= b.xMm + 0.01 || b.xMm + b.wMm <= a.xMm + 0.01 || a.yMm + a.hMm <= b.yMm + 0.01 || b.yMm + b.hMm <= a.yMm + 0.01);
                expect(overlap).toBe(false);
            }
        }
    });

    it('evaluates smooth cyclic peel progress and builds transparent style prompts', () => {
        expect(peelProgressAtPhase(0)).toBeCloseTo(0, 4);
        expect(peelProgressAtPhase(0.5)).toBeCloseTo(1, 4);
        expect(peelProgressAtPhase(0.999)).toBeLessThan(0.01);

        const prompt = buildStickerPrompt({
            mode: 'prompt',
            text: 'a cute orange cat on a white background',
            styleId: 'vinyl',
        });
        expect(prompt.toLowerCase()).not.toContain('on a white background');
        expect(prompt).toContain('tactile vinyl sticker illustration');
        expect(prompt).toContain('completely transparent background (PNG alpha channel)');
    });
});
