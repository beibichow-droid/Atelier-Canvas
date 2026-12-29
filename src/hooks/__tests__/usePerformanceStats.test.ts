import { expect, it } from 'vitest';
import { fpsFromWindows } from '../usePerformanceStats';

it('weights FPS by actual elapsed time, including long stalls', () => {
    expect(fpsFromWindows([{ frames: 6, elapsedMs: 100 }, { frames: 1, elapsedMs: 1000 }])).toBeCloseTo(70 / 11);
    expect(fpsFromWindows([{ frames: 24, elapsedMs: 100 }])).toBe(240);
    expect(fpsFromWindows([])).toBe(0);
});
