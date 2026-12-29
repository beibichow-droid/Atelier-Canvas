import { describe, expect, it } from 'vitest';
import { buildConnectionPathGeom, getCubicBezierControlOffset } from '../connectionPathConfig';
import {
    buildStaticConnectionHitIndex,
    hitTestStaticConnectionIndex,
    makeStaticConnectionHitGeom,
    staticConnectionHitThresholdWorld,
    STATIC_CONNECTION_HIT_SCREEN_PX,
} from '../staticConnectionHit';

describe('staticConnectionHit', () => {
    it('converts screen slop to world radius', () => {
        expect(staticConnectionHitThresholdWorld(1)).toBe(STATIC_CONNECTION_HIT_SCREEN_PX);
        expect(staticConnectionHitThresholdWorld(0.5)).toBe(STATIC_CONNECTION_HIT_SCREEN_PX * 2);
        expect(staticConnectionHitThresholdWorld(2)).toBe(STATIC_CONNECTION_HIT_SCREEN_PX / 2);
        expect(staticConnectionHitThresholdWorld(1, 24)).toBe(24);
        expect(staticConnectionHitThresholdWorld(2, 24)).toBe(12);
    });

    it('hits a straight segment and misses far away', () => {
        const geom = makeStaticConnectionHitGeom('ab', 0, 0, 0, 0, 100, 0, 100, 0);
        const index = buildStaticConnectionHitIndex([geom]);
        expect(hitTestStaticConnectionIndex(index, 50, 0, 8)).toBe('ab');
        expect(hitTestStaticConnectionIndex(index, 50, 6, 8)).toBe('ab');
        expect(hitTestStaticConnectionIndex(index, 50, 20, 8)).toBeNull();
    });

    it('hits a cubic near the curve, not only the chord', () => {
        // 控制点抬高：弧顶约在 (50, 60)，弦在 y=0
        const geom = makeStaticConnectionHitGeom('curve', 0, 0, 0, 80, 100, 80, 100, 0);
        const index = buildStaticConnectionHitIndex([geom]);
        expect(hitTestStaticConnectionIndex(index, 50, 60, 8)).toBe('curve');
        expect(hitTestStaticConnectionIndex(index, 50, 0, 8)).toBeNull();
        expect(getCubicBezierControlOffset(100)).toBeGreaterThan(0);
        expect(buildConnectionPathGeom(0, 0, 100, 0).pathD).toContain(' C ');
    });

    it('picks the closest of two overlapping candidates', () => {
        const a = makeStaticConnectionHitGeom('near', 0, 0, 0, 0, 100, 0, 100, 0);
        const b = makeStaticConnectionHitGeom('far', 0, 10, 0, 10, 100, 10, 100, 10);
        const index = buildStaticConnectionHitIndex([a, b]);
        expect(hitTestStaticConnectionIndex(index, 40, 2, 12)).toBe('near');
        expect(hitTestStaticConnectionIndex(index, 40, 9, 12)).toBe('far');
    });

    it('spatial grid still finds a long edge that spans many cells', () => {
        const geom = makeStaticConnectionHitGeom('long', -10, 0, -10, 0, 900, 0, 900, 0);
        const index = buildStaticConnectionHitIndex([geom], 256);
        expect(hitTestStaticConnectionIndex(index, 800, 1, 8)).toBe('long');
        expect(hitTestStaticConnectionIndex(index, 800, 40, 8)).toBeNull();
    });

    it('empty index never hits', () => {
        const index = buildStaticConnectionHitIndex([]);
        expect(hitTestStaticConnectionIndex(index, 0, 0, 20)).toBeNull();
    });
});
