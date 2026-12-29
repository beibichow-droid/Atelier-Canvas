import { describe, expect, it } from 'vitest';
import {
    computeActivePlacements,
    findHitPlacementsAlongSegment,
    generatePlacementsAlongSegment,
    hitTestPlacementOBB,
    pickNextStampIndex,
    sanitizeStampPrompt,
} from './imageBrushEngine';
import { DEFAULT_BRUSH_PARAMS, type BrushHistoryOp, type BrushStamp, type StampPlacement } from './imageBrushTypes';

const mockStamps: BrushStamp[] = [
    { id: 's1', name: 'A', baseUrl: 'a', displayUrl: 'a', finish: 'clean', width: 200, height: 200, source: 'starter', createdAt: 1 },
    { id: 's2', name: 'B', baseUrl: 'b', displayUrl: 'b', finish: 'clean', width: 200, height: 100, source: 'starter', createdAt: 2 },
    { id: 's3', name: 'C', baseUrl: 'c', displayUrl: 'c', finish: 'clean', width: 100, height: 200, source: 'starter', createdAt: 3 },
];

describe('imageBrushEngine', () => {
    it('strips conflicting background wording and appends transparent PNG directive', () => {
        const res = sanitizeStampPrompt('a pink rose on a white background with dark backdrop');
        expect(res.toLowerCase()).not.toContain('on a white background');
        expect(res.toLowerCase()).not.toContain('dark backdrop');
        expect(res).toContain('completely transparent background (PNG alpha channel)');
    });

    it('cycles stamps in sequence and avoids immediate repeats in shuffle mode', () => {
        expect(pickNextStampIndex(3, 'sequence', 0, -1).index).toBe(0);
        expect(pickNextStampIndex(3, 'sequence', 1, 0).index).toBe(1);
        expect(pickNextStampIndex(3, 'sequence', 4, 0).index).toBe(1);

        // Even with constant rng=0, shuffle must not repeat lastIndex
        const picked = pickNextStampIndex(3, 'shuffle', 2, 0, () => 0);
        expect(picked.index).not.toBe(0);
    });

    it('accumulates distance along pointer segments according to size and spacing', () => {
        let seq = 0;
        const params = {
            ...DEFAULT_BRUSH_PARAMS,
            size: 100,
            spacing: 50, // step = 50px
            scatter: 0,
            sizeJitter: 0,
            rotationJitter: 0,
            opacityJitter: 0,
            order: 'sequence' as const,
        };
        const out = generatePlacementsAlongSegment({
            x0: 0,
            y0: 0,
            x1: 120,
            y1: 0,
            remainderDist: 0,
            smoothAngle: 0,
            hasSmoothAngle: false,
            cursor: 0,
            lastStampIdx: -1,
            stamps: mockStamps,
            params,
            rng: () => 0.5,
            idFactory: () => `id-${++seq}`,
        });
        // 120px / 50px = 2 stamps (at x=50 and x=100), remainder = 20px
        expect(out.placements.length).toBe(2);
        expect(out.placements[0].x).toBeCloseTo(50, 2);
        expect(out.placements[1].x).toBeCloseTo(100, 2);
        expect(out.remainderDist).toBeCloseTo(20, 2);
        expect(out.placements[0].stampId).toBe('s1');
        expect(out.placements[1].stampId).toBe('s2');
    });

    it('performs accurate OBB hit-testing and non-destructive history replay for stamp eraser', () => {
        const p1: StampPlacement = {
            id: 'p1',
            stampId: 's1',
            x: 100,
            y: 100,
            width: 80,
            height: 40,
            rotation: Math.PI / 2, // rotated 90 deg: now spans 40px wide, 80px tall
            flipX: false,
            opacity: 1,
            hueShift: 0,
            blend: 'normal',
            paperShadow: false,
        };
        expect(hitTestPlacementOBB(100, 135, p1)).toBe(true);
        expect(hitTestPlacementOBB(135, 100, p1)).toBe(false);

        const hits = findHitPlacementsAlongSegment(90, 60, 110, 140, 10, [p1], new Set());
        expect(hits).toEqual(['p1']);

        const ops: BrushHistoryOp[] = [
            { kind: 'paint', placements: [p1] },
            { kind: 'remove-stamps', removedIds: ['p1'] },
        ];
        expect(computeActivePlacements(ops, 1)).toHaveLength(1);
        expect(computeActivePlacements(ops, 2)).toHaveLength(0);
    });
});
