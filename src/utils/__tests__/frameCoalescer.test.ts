import { afterEach, expect, it, vi } from 'vitest';
import { createFrameCoalescer } from '../frameCoalescer';

afterEach(() => { vi.useRealTimers(); });

it('runs once per frame no matter how often it is scheduled', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const frame = createFrameCoalescer(run);
    for (let index = 0; index < 100; index++) frame.schedule();
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(run).toHaveBeenCalledTimes(1);
    frame.schedule();
    vi.advanceTimersByTime(20);
    expect(run).toHaveBeenCalledTimes(2);
});

it('drops a pending run when cancelled', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const frame = createFrameCoalescer(run);
    frame.schedule();
    frame.cancel();
    vi.advanceTimersByTime(20);
    expect(run).not.toHaveBeenCalled();
});
