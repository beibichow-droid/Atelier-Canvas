import { expect, it } from 'vitest';
import {
    applySelectionBoxDivStyle,
    cancelSelectionBoxLiveRaf,
    resolveSelectionBoxLiveFallback,
    scheduleSelectionBoxLiveDom,
    writeSelectionBoxLiveFrame,
} from './selectionBoxDom';

it('writes world-space box from min/abs so inverted drags still cover the rect', () => {
    const el = { style: { left: '', top: '', width: '', height: '' } } as HTMLDivElement;
    applySelectionBoxDivStyle(el, { startX: 40, startY: 30 }, { endX: 10, endY: 12 });
    expect(el.style.left).toBe('10px');
    expect(el.style.top).toBe('12px');
    expect(el.style.width).toBe('30px');
    expect(el.style.height).toBe('18px');
});

it('coalesces live DOM writes and applies the latest start/end on the frame', () => {
    const queued: Array<() => void> = [];
    const rafIdRef = { current: null as number | null };
    const startRef = { current: { startX: 0, startY: 0 } };
    const endRef = { current: { endX: 1, endY: 1 } };
    const el = { style: { left: '', top: '', width: '', height: '' } } as HTMLDivElement;
    const requestFrame = (cb: () => void) => {
        queued.push(cb);
        return queued.length;
    };
    expect(scheduleSelectionBoxLiveDom({
        rafIdRef, getStart: () => startRef.current, getEnd: () => endRef.current,
        getEl: () => el, requestFrame,
    })).toBe(true);
    expect(scheduleSelectionBoxLiveDom({
        rafIdRef, getStart: () => startRef.current, getEnd: () => endRef.current,
        getEl: () => el, requestFrame,
    })).toBe(true);
    expect(queued).toHaveLength(1);
    endRef.current = { endX: 25, endY: 8 };
    queued[0]();
    expect(rafIdRef.current).toBeNull();
    expect(el.style.width).toBe('25px');
    expect(el.style.height).toBe('8px');
});

it('falls back to React box start, then live start, and skips when neither exists', () => {
    const worldEnd = { x: 9, y: 4 };
    expect(resolveSelectionBoxLiveFallback({
        selectionBox: { startX: 1, startY: 2, endX: 3, endY: 5 },
        start: { startX: 80, startY: 90 },
        worldEnd,
    })).toEqual({ startX: 1, startY: 2, endX: 9, endY: 4 });
    expect(resolveSelectionBoxLiveFallback({
        selectionBox: null,
        start: { startX: 80, startY: 90 },
        worldEnd,
    })).toEqual({ startX: 80, startY: 90, endX: 9, endY: 4 });
    expect(resolveSelectionBoxLiveFallback({
        selectionBox: null,
        start: null,
        worldEnd,
    })).toBeNull();
});

it('writes the live end ref, skips setState when overlay exists, and cancels a pending frame', () => {
    const endRef = { current: null as { endX: number; endY: number } | null };
    const startRef = { current: { startX: 0, startY: 0 } };
    const rafIdRef = { current: null as number | null };
    const el = { style: { left: '', top: '', width: '', height: '' } } as HTMLDivElement;
    const cancelled: number[] = [];
    const live = writeSelectionBoxLiveFrame({
        worldEnd: { x: 11, y: 7 },
        endRef, startRef, rafIdRef,
        getEl: () => el,
        selectionBox: { startX: 0, startY: 0, endX: 1, endY: 1 },
        requestFrame: () => 42,
    });
    expect(endRef.current).toEqual({ endX: 11, endY: 7 });
    expect(live).toBeNull();
    expect(rafIdRef.current).toBe(42);
    cancelSelectionBoxLiveRaf(rafIdRef, (id) => cancelled.push(id));
    expect(cancelled).toEqual([42]);
    expect(rafIdRef.current).toBeNull();

    const fallback = writeSelectionBoxLiveFrame({
        worldEnd: { x: 3, y: 4 },
        endRef, startRef, rafIdRef: { current: null },
        getEl: () => null,
        selectionBox: null,
    });
    expect(fallback).toEqual({ startX: 0, startY: 0, endX: 3, endY: 4 });
});
