import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    MAX_PLAUSIBLE_DISPLAY_INTERVAL_MS,
    medianNumbers,
    sanitizeMeasuredFrameInterval,
    getDisplayFrameIntervalAsync,
    __resetDisplayRefreshRateForTest,
} from '../displayRefreshRate';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); __resetDisplayRefreshRateForTest(); });

describe('displayRefreshRate', () => {
    it('uses rAF timestamps even when callback delivery is delayed', async () => {
        let callback: FrameRequestCallback = () => {};
        vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => { callback = next; return 1; });
        vi.stubGlobal('cancelAnimationFrame', vi.fn());
        vi.spyOn(performance, 'now').mockImplementation(() => 10000 + Math.random() * 200);
        const result = getDisplayFrameIntervalAsync();
        for (let frame = 0; frame <= 10; frame++) callback(frame * 1000 / 60);
        expect(await result).toBeCloseTo(16.67, 2);
    });
    it('uses median so a few jank frames do not pull the average to 30Hz', () => {
        const samples = [16.6, 16.7, 16.5, 33.2, 16.8, 16.4, 16.9, 40.1, 16.6, 16.7];
        const median = medianNumbers(samples);
        expect(median).toBeGreaterThan(16);
        expect(median).toBeLessThan(17);
    });

    it('rejects measured intervals slower than ~48Hz as display rate', () => {
        expect(MAX_PLAUSIBLE_DISPLAY_INTERVAL_MS).toBeLessThan(21);
        expect(sanitizeMeasuredFrameInterval(33.3, 16.67)).toBe(16.67);
        expect(sanitizeMeasuredFrameInterval(50, null)).toBeCloseTo(1000 / 60, 2);
        expect(sanitizeMeasuredFrameInterval(8.33, null)).toBe(8.33);
        expect(sanitizeMeasuredFrameInterval(16.67, null)).toBe(16.67);
    });
});
