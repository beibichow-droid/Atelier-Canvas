import { describe, expect, it } from 'vitest';
import { clusterBrushStrokes, type BrushStrokeBox } from './collageEffects';
import { computeCollageAnimDuration, evaluateCollageItemAnim } from './collageAnimation';
import { buildCollageExtractPrompt } from './collageService';
import { DEFAULT_COLLAGE_ANIM, type CollageItem } from './collageTypes';

const mockItem: CollageItem = {
    id: 'item-1',
    name: 'Test',
    srcUrl: 'data:image/png;base64,abc',
    kind: 'cutout',
    x: 400,
    y: 400,
    width: 200,
    height: 200,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    opacity: 1,
    flipH: false,
    flipV: false,
    hasBorder: false,
    borderSeed: 42,
};

describe('collageStudio engine', () => {
    it('clusters overlapping brush strokes with Union-Find and separates distant objects', () => {
        const strokes: BrushStrokeBox[] = [
            { id: 1, points: [{ x: 0.1, y: 0.1 }], minX: 0.1, minY: 0.1, maxX: 0.2, maxY: 0.2 },
            { id: 2, points: [{ x: 0.21, y: 0.15 }], minX: 0.21, minY: 0.12, maxX: 0.28, maxY: 0.22 },
            { id: 3, points: [{ x: 0.75, y: 0.75 }], minX: 0.7, minY: 0.7, maxX: 0.85, maxY: 0.85 },
        ];
        const clusters = clusterBrushStrokes(strokes, 0.04);
        expect(clusters).toHaveLength(2);
        expect(clusters[0].strokeIds).toEqual([1, 2]);
        expect(clusters[0].index).toBe(1);
        expect(clusters[1].strokeIds).toEqual([3]);
        expect(clusters[1].index).toBe(2);
    });

    it('evaluates Wiggle and Staccato animations accurately over time', () => {
        const wiggleCfg = { ...DEFAULT_COLLAGE_ANIM, mode: 'wiggle' as const, wiggleSpeed: 20, wiggleIntensity: 10 };
        const durW = computeCollageAnimDuration(wiggleCfg, 4);
        const f0 = evaluateCollageItemAnim(mockItem, 0, wiggleCfg, 0.01, durW);
        const f1 = evaluateCollageItemAnim(mockItem, 0, wiggleCfg, 0.15, durW);
        expect(f0.visible).toBe(true);
        expect(f0.dRotDeg).not.toBe(f1.dRotDeg);

        const stacCfg = { ...DEFAULT_COLLAGE_ANIM, mode: 'staccato' as const, staccatoInterval: 0.5, staccatoStyle: 'slap' as const };
        const durS = computeCollageAnimDuration(stacCfg, 3);
        // 2nd item (index 1) starts at 0.5s, so at 0.2s it must be hidden
        expect(evaluateCollageItemAnim(mockItem, 1, stacCfg, 0.2, durS).visible).toBe(false);
        expect(evaluateCollageItemAnim(mockItem, 1, stacCfg, 0.9, durS).visible).toBe(true);
    });

    it('builds the transparent cutout prompt matching official Google Flow Collage rules', () => {
        const prompt = buildCollageExtractPrompt('ONLY the "yellow house" from the reference image');
        expect(prompt).toContain('yellow house');
        expect(prompt).toContain('completely transparent background (PNG alpha channel)');
        expect(prompt).toContain('no ground shadow');
    });
});
