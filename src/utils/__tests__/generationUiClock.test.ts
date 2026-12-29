import { afterEach, describe, expect, it, vi } from 'vitest';
import { GenerationUiClock } from '../generationUiClock';

describe('GenerationUiClock', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('uses one timer for subscribers with different intervals', () => {
        vi.useFakeTimers();
        let paused = false;
        const clock = new GenerationUiClock({ tickMs: 200, shouldPause: () => paused });
        const fast = vi.fn();
        const slow = vi.fn();

        const stopFast = clock.subscribe(200, fast);
        const stopSlow = clock.subscribe(1500, slow);

        expect(clock.getStatus()).toEqual({ subscribers: 2, timerArmed: true });
        vi.advanceTimersByTime(1600);
        expect(fast).toHaveBeenCalledTimes(8);
        expect(slow).toHaveBeenCalledTimes(1);

        paused = true;
        vi.advanceTimersByTime(1600);
        expect(fast).toHaveBeenCalledTimes(8);
        expect(slow).toHaveBeenCalledTimes(1);

        paused = false;
        vi.advanceTimersByTime(200);
        expect(fast).toHaveBeenCalledTimes(9);
        expect(slow).toHaveBeenCalledTimes(2);

        stopFast();
        stopSlow();
        expect(clock.getStatus()).toEqual({ subscribers: 0, timerArmed: false });
    });
});
