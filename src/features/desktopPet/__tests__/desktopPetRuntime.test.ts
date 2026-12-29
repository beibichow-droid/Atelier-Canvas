import { describe, expect, it } from 'vitest';
import {
    advanceFrame,
    BUSY_FIDGET_ACTIONS,
    BUSY_REST_MAX_MS,
    BUSY_REST_MIN_MS,
    clampPetPos,
    dragDirectionOf,
    IDLE_FIDGET_ACTIONS,
    IDLE_HOVER_REST_MAX_MS,
    IDLE_HOVER_REST_MIN_MS,
    IDLE_REST_MAX_MS,
    IDLE_REST_MIN_MS,
    nextBusyFidgetAction,
    nextIdleFidgetAction,
    nextIdleRestMs,
    resolvePetPresentation,
} from '../desktopPetRuntime';

describe('desktopPetRuntime', () => {
    it('prioritizes drag and canvas moods over idle look', () => {
        expect(
            resolvePetPresentation({
                mood: 'generating',
                dragging: true,
                dragDir: 'left',
                lookIndex: 4,
                transient: 'waving',
                hasLookRows: true,
            }).action,
        ).toBe('running-left');
        expect(
            resolvePetPresentation({
                mood: 'generating',
                dragging: false,
                dragDir: 'none',
                lookIndex: 4,
                transient: null,
                hasLookRows: true,
            }).action,
        ).toBe('idle');
        expect(
            resolvePetPresentation({
                mood: 'waiting',
                dragging: false,
                dragDir: 'none',
                lookIndex: null,
                transient: null,
                hasLookRows: true,
            }).action,
        ).toBe('waiting');
        expect(
            resolvePetPresentation({
                mood: 'idle',
                dragging: false,
                dragDir: 'none',
                lookIndex: 12,
                transient: null,
                hasLookRows: true,
            }),
        ).toMatchObject({ action: 'look', row: 10, col: 4 });
        expect(
            resolvePetPresentation({
                mood: 'thinking',
                dragging: false,
                dragDir: 'none',
                lookIndex: null,
                transient: null,
                hasLookRows: true,
                idleAction: 'jumping',
            }).action,
        ).toBe('jumping');
        expect(
            resolvePetPresentation({
                mood: 'generating',
                dragging: false,
                dragDir: 'none',
                lookIndex: null,
                transient: null,
                hasLookRows: true,
                idleAction: 'waving',
            }).loop,
        ).toBe(false);
    });

    it('holds a still pose between busy fidgets', () => {
        expect(
            resolvePetPresentation({
                mood: 'idle',
                dragging: false,
                dragDir: 'none',
                lookIndex: 12,
                transient: null,
                hasLookRows: true,
                idleAction: 'waving',
            }).action,
        ).toBe('waving');
    });

    it('advances loop and once frames without wrapping once clips', () => {
        expect(advanceFrame(5, 6, true)).toEqual({ frame: 0, done: false });
        expect(advanceFrame(4, 5, false)).toEqual({ frame: 4, done: true });
        expect(dragDirectionOf(-40, 2)).toBe('left');
        expect(clampPetPos(-20, 800, 80, 90, 400, 300)).toEqual({ x: 8, y: 202 });
    });

    it('picks a rest between idle loops in a short range', () => {
        expect(nextIdleRestMs(() => 0)).toBe(IDLE_REST_MIN_MS);
        expect(nextIdleRestMs(() => 1)).toBe(IDLE_REST_MAX_MS);
        expect(nextIdleRestMs(() => 0.5)).toBe((IDLE_REST_MIN_MS + IDLE_REST_MAX_MS) / 2);
        expect(nextIdleRestMs(() => 0, 'hover')).toBe(IDLE_HOVER_REST_MIN_MS);
        expect(nextIdleRestMs(() => 1, 'hover')).toBe(IDLE_HOVER_REST_MAX_MS);
        expect(nextIdleRestMs(() => 0, 'busy')).toBe(BUSY_REST_MIN_MS);
        expect(nextIdleRestMs(() => 1, 'busy')).toBe(BUSY_REST_MAX_MS);
    });

    it('picks a random idle fidget and avoids repeating the last one', () => {
        expect(nextIdleFidgetAction(null, () => 0)).toBe('idle');
        expect(nextIdleFidgetAction('idle', () => 0)).toBe('waving');
        expect(nextIdleFidgetAction('waving', () => 0)).not.toBe('waving');
        const seen = new Set<string>();
        let prev: (typeof IDLE_FIDGET_ACTIONS)[number] | null = null;
        for (let i = 0; i < 40; i += 1) {
            prev = nextIdleFidgetAction(prev);
            seen.add(prev);
            expect(IDLE_FIDGET_ACTIONS).toContain(prev);
        }
        expect(seen.size).toBeGreaterThan(1);
    });

    it('picks a random busy fidget and avoids repeating the last one', () => {
        expect(nextBusyFidgetAction(null, () => 0)).toBe('running');
        expect(nextBusyFidgetAction('running', () => 0)).toBe('waiting');
        expect(nextBusyFidgetAction('waiting', () => 0)).not.toBe('waiting');
        const seen = new Set<string>();
        let prev: (typeof BUSY_FIDGET_ACTIONS)[number] | null = null;
        for (let i = 0; i < 40; i += 1) {
            prev = nextBusyFidgetAction(prev);
            seen.add(prev);
            expect(BUSY_FIDGET_ACTIONS).toContain(prev);
        }
        expect(seen.size).toBeGreaterThan(1);
    });
});
