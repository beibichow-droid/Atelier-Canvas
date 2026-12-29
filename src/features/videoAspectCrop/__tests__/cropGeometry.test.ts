import { describe, expect, it } from 'vitest';
import {
    DEFAULT_BOX,
    HANDLES,
    MIN_RATIO,
    PLATFORM_PRESET_GROUPS,
    RATIO_PRESETS,
    applyPlatformOption,
    clamp,
    computeCropPlan,
    computeImageCropPlan,
    containNormalized,
    even,
    fitCropBoxToRatio,
    pixelSizeToNormalized,
    placeCropBoxAt,
    solveMove,
    solveResize,
} from '../cropGeometry';

const R169 = 1920 / 1080;

function near(a: number, b: number, eps = 1e-6) {
    return Math.abs(a - b) < eps;
}

describe('cropGeometry', () => {
    it('clamps and evens like the source tool', () => {
        expect(clamp(-1, 0, 1)).toBe(0);
        expect(clamp(2, 0, 1)).toBe(1);
        expect(even(863)).toBe(862);
        expect(even(1)).toBe(2);
    });

    it('fits the free box as a centered 80% square', () => {
        expect(fitCropBoxToRatio({ ratio: null }, R169)).toEqual({
            x: 0.1,
            y: 0.1,
            width: DEFAULT_BOX,
            height: DEFAULT_BOX,
        });
    });

    it('converts pixel ratio through videoRatio for 1:1 on 16:9', () => {
        const box = fitCropBoxToRatio({ ratio: 1 }, R169);
        expect(near(box.x, 0.275)).toBe(true);
        expect(near(box.y, 0.1)).toBe(true);
        expect(near(box.width, 0.45)).toBe(true);
        expect(near(box.height, 0.8)).toBe(true);
        const plan = computeCropPlan(
            fitCropBoxToRatio({ ratio: 1 }, R169),
            { width: 1920, height: 1080 },
            RATIO_PRESETS.find((item) => item.key === '1:1'),
            false,
        );
        expect(plan.cropW).toBe(plan.cropH);
        expect(plan.outW).toBe(1080);
        expect(plan.outH).toBe(1080);
    });

    it('places a box on empty stage clicks without changing size', () => {
        expect(placeCropBoxAt(0.5, 0.5, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })).toBeNull();
        expect(placeCropBoxAt(0.05, 0.05, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })).toEqual({
            x: 0,
            y: 0,
            width: 0.8,
            height: 0.8,
        });
    });

    it('moves and clamps the box inside the stage', () => {
        expect(solveMove({ x: 0.5, y: 0.5, width: 0.3, height: 0.3 }, 0.9, 0.9)).toEqual({
            x: 0.7,
            y: 0.7,
            width: 0.3,
            height: 0.3,
        });
    });

    it('keeps free-mode reverse drag from flipping the box', () => {
        const r0 = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
        const rev = solveResize(r0, 'e', -0.5, 0, null, R169);
        expect(near(rev.width, MIN_RATIO)).toBe(true);
        expect(near(rev.x, r0.x)).toBe(true);
    });

    it('keeps locked-ratio resize on aspect and inside bounds', () => {
        const aspect = 1 / R169;
        const r0 = fitCropBoxToRatio({ ratio: 1 }, R169);
        const e1 = solveResize(r0, 'e', 0.05, 0, 1, R169);
        expect(near(e1.width / e1.height, aspect)).toBe(true);
        expect(near(e1.y + e1.height / 2, r0.y + r0.height / 2)).toBe(true);

        const se1 = solveResize(r0, 'se', 0.05, 0.05, 1, R169);
        expect(near(se1.x, r0.x)).toBe(true);
        expect(near(se1.y, r0.y)).toBe(true);
        expect(se1.width).toBeGreaterThan(r0.width);
    });

    it('keeps all 8 handles in-bounds for 4:3', () => {
        const r0 = fitCropBoxToRatio({ ratio: 4 / 3 }, R169);
        const deltas = [
            [0.05, 0],
            [-0.05, 0],
            [0, 0.05],
            [0, -0.05],
            [0.08, 0.08],
            [-0.08, -0.08],
            [0.5, 0.5],
            [-0.5, -0.5],
        ] as const;
        for (const handle of HANDLES) {
            for (const [dx, dy] of deltas) {
                const r = solveResize(r0, handle, dx, dy, 4 / 3, R169);
                expect(Math.abs(r.width / r.height - 4 / 3 / R169)).toBeLessThan(1e-6);
                expect(r.x).toBeGreaterThanOrEqual(-1e-9);
                expect(r.y).toBeGreaterThanOrEqual(-1e-9);
                expect(r.x + r.width).toBeLessThanOrEqual(1 + 1e-9);
                expect(r.y + r.height).toBeLessThanOrEqual(1 + 1e-9);
            }
        }
    });

    it('image crop keeps native pixels instead of stretching to a preset size', () => {
        const plan = computeImageCropPlan(
            { x: 0.25, y: 0.1, width: 0.5, height: 0.8 },
            { width: 1920, height: 1080 },
            false,
        );
        expect(plan.outW).toBe(960);
        expect(plan.outH).toBe(864);
        expect(plan.stretch).toBe(false);
    });

    it('does not cap image crop output to the video 1920 long edge', () => {
        const plan = computeImageCropPlan(
            { x: 0, y: 0, width: 1, height: 1 },
            { width: 4000, height: 3000 },
            false,
        );
        expect(plan.cropW).toBe(4000);
        expect(plan.cropH).toBe(3000);
        expect(plan.outW).toBe(4000);
        expect(plan.outH).toBe(3000);
    });

    it('mirrors cropX for horizontal flip', () => {
        const plan = computeCropPlan(
            { x: 0.1, y: 0.2, width: 0.2, height: 0.3 },
            { width: 1000, height: 1000 },
            { ratio: null, width: 0, height: 0 },
            true,
        );
        expect(plan.cropW).toBe(200);
        expect(plan.cropH).toBe(300);
        expect(plan.cropX).toBe(700);
        expect(plan.cropY).toBe(200);
        expect(plan.outW).toBe(200);
        expect(plan.outH).toBe(300);
    });

    it('containNormalized fills a 16:9 frame with a centered 1:1 box', () => {
        const box = containNormalized(1, R169);
        expect(near(box.height, 1)).toBe(true);
        expect(near(box.width, 9 / 16)).toBe(true);
        expect(near(box.x, (1 - 9 / 16) / 2)).toBe(true);
        expect(near(box.y, 0)).toBe(true);
    });

    it('pixelSizeToNormalized keeps exact pixels when they fit', () => {
        const box = pixelSizeToNormalized(320, 320, 1920, 1080);
        expect(near(box.width, 320 / 1920)).toBe(true);
        expect(near(box.height, 320 / 1080)).toBe(true);
        expect(near(box.x + box.width / 2, 0.5)).toBe(true);
        expect(near(box.y + box.height / 2, 0.5)).toBe(true);
    });

    it('pixelSizeToNormalized falls back to contain when the target is larger than the image', () => {
        const box = pixelSizeToNormalized(1080, 1920, 1920, 1080);
        const contained = containNormalized(1080 / 1920, R169);
        expect(near(box.width, contained.width)).toBe(true);
        expect(near(box.height, contained.height)).toBe(true);
    });

    it('maps general 16:9 to a full-width contain box', () => {
        const option = PLATFORM_PRESET_GROUPS[0].options.find((item) => item.label === '16:9');
        expect(option).toBeTruthy();
        const box = applyPlatformOption(option!, 1920, 1080);
        expect(near(box.width, 1)).toBe(true);
        expect(near(box.height, 1)).toBe(true);
    });

    it('caps 21:9 output to a 1920 long edge', () => {
        const preset = RATIO_PRESETS.find((item) => item.key === '21:9');
        const plan = computeCropPlan(
            fitCropBoxToRatio(preset, R169),
            { width: 1920, height: 1080 },
            preset,
            false,
        );
        expect(plan.outW).toBe(1920);
        expect(plan.outH).toBe(822);
    });
});
