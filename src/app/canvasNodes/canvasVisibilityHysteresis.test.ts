import { describe, expect, it } from 'vitest';
import {
    CANVAS_PRELOAD_MARGIN_PAN,
    CANVAS_PRELOAD_MARGIN_STRICT,
    decideHoldAfterLeave,
    decideVisibilityHysteresis,
    resolveCanvasNodePreloadMarginScreens,
    reuseIdSet,
    reuseNodeArray,
    shouldCullCanvasOffscreen,
    shouldUseVisibilityHysteresis,
} from './canvasVisibilityHysteresis';

describe('canvasVisibilityHysteresis', () => {
    it('culls offscreen nodes and wires only above 100 by default', () => {
        expect(shouldCullCanvasOffscreen(82)).toBe(false);
        expect(shouldCullCanvasOffscreen(100)).toBe(false);
        expect(shouldCullCanvasOffscreen(101)).toBe(true);
    });

    it('culls earlier in global OSS mode or on dense connection graphs', () => {
        expect(shouldCullCanvasOffscreen(24, { ossMode: true })).toBe(false);
        expect(shouldCullCanvasOffscreen(25, { ossMode: true })).toBe(true);
        expect(shouldCullCanvasOffscreen(47, { ossMode: true, connectionCount: 132 })).toBe(true);
        expect(shouldCullCanvasOffscreen(47, { ossMode: false, connectionCount: 80 })).toBe(false);
        expect(shouldCullCanvasOffscreen(47, { ossMode: false, connectionCount: 81 })).toBe(true);
        expect(shouldCullCanvasOffscreen(40, { localCacheMode: true })).toBe(false);
        expect(shouldCullCanvasOffscreen(41, { localCacheMode: true })).toBe(true);
    });

    it('enables only above the Aq-style node threshold', () => {
        expect(shouldUseVisibilityHysteresis(40)).toBe(false);
        expect(shouldUseVisibilityHysteresis(41)).toBe(true);
    });

    it('mounts first-seen and forced nodes immediately', () => {
        expect(decideVisibilityHysteresis({
            rawOn: true, mounted: false, forced: false, seen: false, hasTimer: false,
        })).toBe('mount');
        expect(decideVisibilityHysteresis({
            rawOn: true, mounted: false, forced: true, seen: true, hasTimer: false,
        })).toBe('mount');
    });

    it('holds hover video until leave delay, and drops immediately on reset', () => {
        expect(decideHoldAfterLeave({ active: true, held: false, reset: false })).toBe('on');
        expect(decideHoldAfterLeave({ active: true, held: true, reset: false })).toBe('noop');
        expect(decideHoldAfterLeave({ active: false, held: true, reset: false })).toBe('schedule-off');
        expect(decideHoldAfterLeave({ active: false, held: false, reset: false })).toBe('noop');
        expect(decideHoldAfterLeave({ active: true, held: true, reset: true })).toBe('off');
    });

    it('mounts a node already in the viewport immediately, and delays leave', () => {
        expect(decideVisibilityHysteresis({
            rawOn: true, mounted: false, forced: false, seen: true, hasTimer: false,
        })).toBe('mount');
        expect(decideVisibilityHysteresis({
            rawOn: false, mounted: true, forced: false, seen: true, hasTimer: false,
        })).toBe('schedule-leave');
        expect(decideVisibilityHysteresis({
            rawOn: true, mounted: true, forced: false, seen: true, hasTimer: true,
        })).toBe('cancel-timer');
    });

    it('reuses the same Set when membership is unchanged', () => {
        const prev = new Set(['a', 'b']);
        expect(reuseIdSet(prev, new Set(['b', 'a']))).toBe(prev);
        expect(reuseIdSet(prev, new Set(['a']))).not.toBe(prev);
    });

    it('reuses the same node list when item refs are unchanged', () => {
        const a = { id: 'a' };
        const b = { id: 'b' };
        const prev = [a, b];
        expect(reuseNodeArray(prev, [a, b])).toBe(prev);
        expect(reuseNodeArray(prev, [a, { id: 'b' }])).not.toBe(prev);
    });

    it('keeps a pan ring when zoomed out, and stays strict only for tiny zoom or huge projects', () => {
        expect(resolveCanvasNodePreloadMarginScreens(30, 0.8, 1.75, 1.75)).toBe(CANVAS_PRELOAD_MARGIN_PAN);
        expect(resolveCanvasNodePreloadMarginScreens(90, 1, 1.75, 1.75)).toBe(1.2);
        expect(resolveCanvasNodePreloadMarginScreens(20, 0.4, 1.75, 1.75)).toBe(CANVAS_PRELOAD_MARGIN_STRICT);
        expect(resolveCanvasNodePreloadMarginScreens(160, 1.2, 1.75, 1.75)).toBe(1.2);
        expect(resolveCanvasNodePreloadMarginScreens(20, 1.2, 1.75, 1.75)).toBe(1.2);
        expect(resolveCanvasNodePreloadMarginScreens(50, 1.2, 1.75, 1.75)).toBe(1.2);
    });
});
