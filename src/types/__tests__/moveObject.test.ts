import { describe, expect, it } from 'vitest';
import {
    buildMoveObjectDataWithoutLlm,
    buildMoveObjectRelocationConstraintLines,
    buildMoveObjectScaleConstraintLine,
    computeContainedDestRectPx,
    computeContainedTargetRect01,
    computeMoveObjectPasteFeatherPx,
    computeMoveObjectUniformScale,
    inflateMoveObjectRectPx,
    isMoveObjectInPlaceLike,
    lassoPoints01ToRectPx,
    rect01ToPx,
    rectPxTo01,
    simplifyLassoPoints01,
} from '../moveObject';
import { mapMoveObjectPointToTarget01 } from '../../utils/moveObjectPlacementGuide';

describe('moveObject geometry', () => {
    it('round-trips normalized rectangles without accumulating an edge shift', () => {
        const original = { x: 137, y: 91, w: 503, h: 287 };
        expect(rect01ToPx(rectPxTo01(original, 1920, 1080), 1920, 1080)).toEqual(original);
    });

    it('derives the lasso bounding box in natural image pixels', () => {
        const rect = lassoPoints01ToRectPx(
            [
                { x: 0.1, y: 0.2 },
                { x: 0.45, y: 0.25 },
                { x: 0.4, y: 0.7 },
                { x: 0.12, y: 0.65 },
            ],
            1000,
            800,
        );
        expect(rect).toEqual({ x: 100, y: 160, w: 350, h: 400 });
    });

    it('simplifies dense lasso input while retaining the outer contour', () => {
        const points = Array.from({ length: 501 }, (_, index) => ({
            x: index / 500,
            y: 0.5 + Math.sin((index / 500) * Math.PI) * 0.2,
        }));
        const simplified = simplifyLassoPoints01(points, 0.001, 80);
        expect(simplified.length).toBeLessThanOrEqual(80);
        expect(simplified[0]).toEqual(points[0]);
        expect(simplified[simplified.length - 1]).toEqual(points[points.length - 1]);
    });

    it('persists lasso shape and points without allowing a model to replace geometry', () => {
        const points = [
            { x: 0.1, y: 0.2 },
            { x: 0.3, y: 0.2 },
            { x: 0.28, y: 0.5 },
        ];
        const data = buildMoveObjectDataWithoutLlm(
            1000,
            800,
            { x: 100, y: 160, w: 200, h: 240 },
            { x: 500, y: 300, w: 260, h: 300 },
            '',
            '角色',
            { shape: 'lasso', lassoPoints01: points },
        );
        expect(data.source.shape).toBe('lasso');
        expect(data.source.lassoPoints01).toEqual(points);
        expect(data.target.rect).toEqual({ x: 500, y: 300, w: 260, h: 300 });
    });

    it('maps the lasso contour into the exact target box coordinate system', () => {
        const source = { x: 0.1, y: 0.2, w: 0.4, h: 0.5 };
        const target = { x: 0.55, y: 0.6, w: 0.2, h: 0.25 };

        expect(mapMoveObjectPointToTarget01({ x: 0.1, y: 0.2 }, source, target)).toEqual({
            x: 0.55,
            y: 0.6,
        });
        expect(mapMoveObjectPointToTarget01({ x: 0.5, y: 0.7 }, source, target)).toEqual({
            x: 0.75,
            y: 0.85,
        });
        expect(mapMoveObjectPointToTarget01({ x: 0.3, y: 0.45 }, source, target)).toEqual({
            x: 0.65,
            y: 0.725,
        });
    });

    it('fits a wide source into a square target without stretching', () => {
        const source = { x: 0, y: 0, w: 0.4, h: 0.2 };
        const target = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 };
        const fit = computeContainedTargetRect01(source, target);
        expect(fit.w).toBeCloseTo(0.2);
        expect(fit.h).toBeCloseTo(0.1);
        expect(fit.x).toBeCloseTo(0.5);
        expect(fit.y).toBeCloseTo(0.55);

        const mapped = mapMoveObjectPointToTarget01({ x: 0.2, y: 0.1 }, source, fit);
        expect(mapped.x).toBeCloseTo(0.6);
        expect(mapped.y).toBeCloseTo(0.6);
    });

    it('inflates a pixel rect and clamps it to the image', () => {
        expect(inflateMoveObjectRectPx({ x: 10, y: 10, w: 20, h: 20 }, 5, 100, 100)).toEqual({
            x: 5,
            y: 5,
            w: 30,
            h: 30,
        });
        expect(inflateMoveObjectRectPx({ x: 0, y: 0, w: 10, h: 10 }, 8, 100, 80)).toEqual({
            x: 0,
            y: 0,
            w: 26,
            h: 26,
        });
    });

    it('keeps a matching-aspect move identical to a stretch mapping', () => {
        const source = { x: 100, y: 160, w: 200, h: 100 };
        const target = { x: 500, y: 300, w: 260, h: 130 };
        expect(computeContainedDestRectPx(source, target)).toEqual(target);
    });

    it('describes relocation constraints with scale, contact, and no new geometry', () => {
        const lines = buildMoveObjectRelocationConstraintLines({
            label: '仓鼠',
            sourcePx: { x: 100, y: 398, w: 287, h: 228 },
            targetPx: { x: 579, y: 62, w: 422, h: 404 },
            containedPx: computeContainedDestRectPx(
                { x: 100, y: 398, w: 287, h: 228 },
                { x: 579, y: 62, w: 422, h: 404 },
            ),
            imageW: 1152,
            imageH: 1153,
        });
        const text = lines.join('\n');
        expect(text).toContain('仓鼠');
        expect(text).toContain('均匀缩放');
        expect(text).toContain('禁止发明');
        expect(text).toContain('已有物体');
        expect(text).toContain('附近空白处');
        expect(text).toContain('黄框');
        expect(text).toContain('只是坐标描述');
        expect(text).toContain('矩形色块');
        expect(text).toContain('竖直接缝');
    });

    it('uses a larger paste feather when the subject is scaled up', () => {
        const downscaled = computeMoveObjectPasteFeatherPx(200, 400, 0.5);
        const base = computeMoveObjectPasteFeatherPx(200, 400, 1);
        const upscaled = computeMoveObjectPasteFeatherPx(200, 400, 1.6);
        expect(downscaled).toBeLessThan(base);
        expect(upscaled).toBeGreaterThan(base);
    });

    it('treats a nearby shrink as a scale change, not an in-place redraw', () => {
        const source = { x: 400, y: 300, w: 200, h: 400 };
        const target = { x: 220, y: 340, w: 100, h: 280 };
        expect(computeMoveObjectUniformScale(source, target)).toBeCloseTo(0.5);
        expect(isMoveObjectInPlaceLike(source, target, 1000, 1000)).toBe(false);
        expect(
            buildMoveObjectScaleConstraintLine({
                label: '防晒霜',
                scale: 0.5,
                containedPx: computeContainedDestRectPx(source, target),
            }),
        ).toMatch(/缩小到原尺寸的 50%/);
    });
});
