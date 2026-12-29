import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CANVAS_WINDOW_RESIZE_SETTLE_MS,
    isCanvasWindowResizing,
    noteCanvasWindowResize,
    resetCanvasWindowResizeForTests,
    subscribeCanvasWindowResizeRelease,
    subscribeCanvasWindowResizeSettle,
} from '../canvasWindowResize';

describe('canvas window resize burst', () => {
    afterEach(() => {
        resetCanvasWindowResizeForTests();
        vi.useRealTimers();
    });

    it('holds resize work until the size stops changing, then releases on the next frame', () => {
        vi.useFakeTimers();
        const settle = vi.fn();
        const release = vi.fn();
        const unsubscribeSettle = subscribeCanvasWindowResizeSettle(settle);
        const unsubscribeRelease = subscribeCanvasWindowResizeRelease(release);

        noteCanvasWindowResize();
        vi.advanceTimersByTime(CANVAS_WINDOW_RESIZE_SETTLE_MS - 1);
        noteCanvasWindowResize();
        vi.advanceTimersByTime(CANVAS_WINDOW_RESIZE_SETTLE_MS - 1);

        expect(settle).not.toHaveBeenCalled();
        expect(isCanvasWindowResizing()).toBe(true);

        vi.advanceTimersByTime(1);
        expect(settle).toHaveBeenCalledTimes(1);
        expect(release).not.toHaveBeenCalled();
        expect(isCanvasWindowResizing()).toBe(true);

        vi.advanceTimersByTime(20);
        expect(release).toHaveBeenCalledTimes(1);
        expect(isCanvasWindowResizing()).toBe(false);
        unsubscribeSettle();
        unsubscribeRelease();
    });

    it('does not release if another resize starts before the follow-up frame', () => {
        vi.useFakeTimers();
        const release = vi.fn();
        const unsubscribeRelease = subscribeCanvasWindowResizeRelease(release);

        noteCanvasWindowResize();
        vi.advanceTimersByTime(CANVAS_WINDOW_RESIZE_SETTLE_MS);
        noteCanvasWindowResize();
        vi.advanceTimersByTime(20);

        expect(release).not.toHaveBeenCalled();
        expect(isCanvasWindowResizing()).toBe(true);
        unsubscribeRelease();
    });
});
