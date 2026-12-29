import { describe, expect, it, vi } from 'vitest';
import { createLatestPointFrameScheduler } from '../latestPointFrameScheduler';

describe('latestPointFrameScheduler', () => {
    it('coalesces many pointer events into one frame using the latest point', () => {
        const apply = vi.fn();
        let frame: FrameRequestCallback | null = null;
        const requestFrame = vi.fn((callback: FrameRequestCallback) => {
            frame = callback;
            return 7;
        });
        const scheduler = createLatestPointFrameScheduler(apply, { requestFrame });

        scheduler.schedule(10, 20);
        scheduler.schedule(30, 40);
        scheduler.schedule(50, 60);

        expect(requestFrame).toHaveBeenCalledTimes(1);
        expect(apply).not.toHaveBeenCalled();
        expect(scheduler.hasPending()).toBe(true);

        (frame as FrameRequestCallback)(16);

        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith(50, 60);
        expect(scheduler.hasPending()).toBe(false);
    });

    it('flushes the final point synchronously and cancels the queued frame', () => {
        const apply = vi.fn();
        const cancelFrame = vi.fn();
        const scheduler = createLatestPointFrameScheduler(apply, {
            requestFrame: () => 11,
            cancelFrame,
        });

        scheduler.schedule(90, 120);
        scheduler.flush();

        expect(cancelFrame).toHaveBeenCalledWith(11);
        expect(apply).toHaveBeenCalledWith(90, 120);
        expect(scheduler.hasPending()).toBe(false);
    });

    it('cancels without applying a stale point', () => {
        const apply = vi.fn();
        const cancelFrame = vi.fn();
        const scheduler = createLatestPointFrameScheduler(apply, {
            requestFrame: () => 13,
            cancelFrame,
        });

        scheduler.schedule(1, 2);
        scheduler.cancel();

        expect(cancelFrame).toHaveBeenCalledWith(13);
        expect(apply).not.toHaveBeenCalled();
        expect(scheduler.hasPending()).toBe(false);
    });
});
