import { describe, expect, it } from 'vitest';
import {
    applyMakeupPreset,
    createDefaultParams,
    hasRetouchChanges,
    isMakeupPresetActive,
    MAKEUP_PRESETS,
    normalizeParams,
} from './catalog';
import { bellWeight, buildFaceOps, faceFrame, sampleSource, toLocal } from './warp';

function syntheticFace(width = 200, height = 280): Float32Array {
    const points = new Float32Array(478 * 2);
    const put = (index: number, x: number, y: number) => {
        points[index * 2] = x;
        points[index * 2 + 1] = y;
    };
    put(33, 70, 110);
    put(263, 130, 110);
    put(133, 90, 112);
    put(362, 110, 112);
    put(10, 100, 40);
    put(152, 100, 230);
    put(234, 60, 150);
    put(454, 140, 150);
    put(4, 100, 150);
    put(2, 100, 160);
    put(6, 100, 140);
    put(0, 100, 180);
    put(13, 100, 190);
    put(14, 100, 200);
    put(17, 100, 205);
    put(168, 100, 125);
    put(172, 75, 200);
    put(397, 125, 200);
    put(127, 68, 80);
    put(356, 132, 80);
    put(61, 82, 195);
    put(291, 118, 195);
    for (const index of [70, 105, 107]) put(index, 80, 90);
    for (const index of [300, 334, 336]) put(index, 120, 90);
    return points;
}

describe('face retouch params', () => {
    it('starts clean and normalizes shape sliders into -1..1', () => {
        const params = createDefaultParams();
        expect(hasRetouchChanges(params)).toBe(false);
        const gpu = normalizeParams({ ...params, faceWidth: 50, smooth: 80 });
        expect(gpu.faceWidth).toBeCloseTo(0.5);
        expect(gpu.smooth).toBeCloseTo(0.8);
    });

    it('applies a makeup preset only to the four tint keys', () => {
        const daily = MAKEUP_PRESETS.find((preset) => preset.id === 'daily')!;
        const next = applyMakeupPreset(createDefaultParams(), daily);
        expect(isMakeupPresetActive(next, daily)).toBe(true);
        expect(next.irisTint).toBe(0);
        expect(hasRetouchChanges(next)).toBe(true);
    });
});

describe('face retouch warp', () => {
    const points = syntheticFace();

    it('builds an identity map when every slider is at default', () => {
        const frame = faceFrame(points);
        expect(buildFaceOps(points, normalizeParams(createDefaultParams()))).toEqual([]);
        const [x, y] = sampleSource(40, 80, [{ frame, bound: [1.6, 1.6], ops: [] }]);
        expect(x).toBe(40);
        expect(y).toBe(80);
    });

    it('uses a bell weight that is flat at the ellipse edge', () => {
        expect(bellWeight(0)).toBe(1);
        expect(bellWeight(1)).toBe(0);
        expect(bellWeight(0.99)).toBeLessThan(0.001);
    });

    it('moves pixels toward the face center when 小脸 is raised, and leaves the outside alone', () => {
        const frame = faceFrame(points);
        const ops = buildFaceOps(points, normalizeParams({ ...createDefaultParams(), faceSlim: 100 }));
        expect(ops.some((op) => op.type === 1)).toBe(true);
        const sampleX = frame.ox + 30;
        const [warped] = sampleSource(sampleX, frame.oy, [{ frame, bound: [1.6, 1.6], ops }]);
        expect(Math.abs(toLocal(frame, sampleX, frame.oy)[0])).toBeGreaterThan(0);
        expect(warped).toBeGreaterThan(sampleX);
        const outside = sampleSource(2, 2, [{ frame, bound: [1.6, 1.6], ops }]);
        expect(outside).toEqual([2, 2]);
    });
});
