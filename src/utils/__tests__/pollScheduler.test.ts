import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PollScheduler } from '../pollScheduler';

describe('PollScheduler', () => {
  let scheduler: PollScheduler;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    scheduler = new PollScheduler();
  });

  afterEach(() => {
    scheduler.dispose();
    vi.useRealTimers();
  });

  it('removes an aborted wait immediately without cancelling other tasks', async () => {
    const controller = new AbortController();
    const pending = scheduler.wait(20_000, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const other = scheduler.wait(30);
    controller.abort();
    await rejected;
    expect(scheduler.getStatus().scheduled).toBe(1);
    await vi.advanceTimersByTimeAsync(30);
    await other;
    expect(scheduler.getStatus().scheduled).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(() => scheduler.wait(100, controller.signal)).toThrow();
  });

  it('uses one wake-up timer and runs callbacks by due time', async () => {
    const calls: string[] = [];
    scheduler.schedule('late', 300, () => { calls.push('late'); });
    scheduler.schedule('first', 100, () => { calls.push('first'); });
    scheduler.schedule('middle', 200, () => { calls.push('middle'); });

    expect(scheduler.getStatus().scheduled).toBe(3);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(300);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['first', 'middle', 'late']);
    expect(scheduler.getStatus()).toEqual({ scheduled: 0, timerArmed: false, nextDueAt: null });
  });

  it('replaces an existing key instead of running both entries', async () => {
    const calls: string[] = [];
    scheduler.schedule('same-task', 50, () => { calls.push('stale'); });
    scheduler.schedule('same-task', 150, () => { calls.push('current'); });

    await vi.advanceTimersByTimeAsync(60);
    expect(calls).toEqual([]);
    expect(scheduler.getStatus().scheduled).toBe(1);

    await vi.advanceTimersByTimeAsync(90);
    expect(calls).toEqual(['current']);
  });

  it('cancels a pending task without affecting other tasks', async () => {
    const calls: string[] = [];
    scheduler.schedule('cancelled', 100, () => { calls.push('cancelled'); });
    scheduler.schedule('kept', 120, () => { calls.push('kept'); });

    expect(scheduler.cancel('cancelled')).toBe(true);
    expect(scheduler.cancel('missing')).toBe(false);
    expect(scheduler.has('cancelled')).toBe(false);

    await vi.advanceTimersByTimeAsync(120);
    expect(calls).toEqual(['kept']);
  });

  it('wakes an existing task without creating a duplicate callback', async () => {
    const calls: string[] = [];
    scheduler.schedule('sleeping', 5_000, () => { calls.push('awake'); });

    expect(scheduler.wake('sleeping')).toBe(true);
    expect(scheduler.wake('missing')).toBe(false);
    expect(scheduler.getStatus().scheduled).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['awake']);
  });

  it('keeps FIFO order when tasks have the same due time', async () => {
    const calls: string[] = [];
    scheduler.schedule('a', 100, () => { calls.push('a'); });
    scheduler.schedule('b', 100, () => { calls.push('b'); });
    scheduler.schedule('c', 100, () => { calls.push('c'); });

    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(['a', 'b']);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['a', 'b', 'c']);
  });

  it('shares one timer across promise-based polling loop waits', async () => {
    const first = scheduler.wait(100);
    const second = scheduler.wait(200);

    expect(vi.getTimerCount()).toBe(1);
    expect(scheduler.getStatus().scheduled).toBe(2);

    await vi.advanceTimersByTimeAsync(200);
    await Promise.all([first, second]);
    expect(scheduler.getStatus().scheduled).toBe(0);
  });

  it('pauses the timer without dropping entries, then resumes overdue work', async () => {
    const calls: string[] = [];
    scheduler.schedule('kept', 100, () => { calls.push('kept'); });

    scheduler.pause();
    expect(scheduler.isPaused()).toBe(true);
    expect(scheduler.getStatus()).toEqual({ scheduled: 1, timerArmed: false, nextDueAt: 1_100 });
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toEqual([]);

    scheduler.resume();
    expect(scheduler.isPaused()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(['kept']);
    expect(scheduler.getStatus().scheduled).toBe(0);
  });
});
