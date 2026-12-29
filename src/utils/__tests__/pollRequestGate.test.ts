import { describe, expect, it, vi } from 'vitest';
import {
  GenerationPollQueryTimeoutError,
  getStablePollDelay,
  PollRequestGate,
  readGenerationPollJson,
  runGenerationPollRequest,
} from '../pollRequestGate';

describe('PollRequestGate', () => {
  it('limits active status requests without limiting remote task count', async () => {
    const gate = new PollRequestGate({ maxConcurrent: 2, minStartGapMs: 0 });
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];

    const runs = Array.from({ length: 6 }, () => gate.run(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
    }));

    await vi.waitFor(() => expect(gate.getStatus()).toEqual({ active: 2, queued: 4 }));
    while (releases.length > 0 || gate.getStatus().queued > 0) {
      releases.splice(0).forEach((release) => release());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all(runs);

    expect(maxActive).toBe(2);
    expect(gate.getStatus()).toEqual({ active: 0, queued: 0 });
  });

  it('starts queued requests at least the configured distance apart', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    try {
      const gate = new PollRequestGate({ maxConcurrent: 4, minStartGapMs: 80 });
      const starts: number[] = [];
      const runs = Array.from({ length: 3 }, () => gate.run(async () => {
        starts.push(Date.now());
      }));

      await vi.advanceTimersByTimeAsync(200);
      await Promise.all(runs);

      expect(starts).toEqual([10_000, 10_080, 10_160]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reduces poll concurrency while the canvas is busy without pausing completion checks', async () => {
    let busy = true;
    const releases: Array<() => void> = [];
    const gate = new PollRequestGate({
      maxConcurrent: 3,
      minStartGapMs: 0,
      maxConcurrentWhenBusy: 1,
      minStartGapWhenBusyMs: 0,
      isBusy: () => busy,
    });
    const runs = Array.from({ length: 4 }, () =>
      gate.run(async () => new Promise<void>((resolve) => releases.push(resolve))),
    );

    await vi.waitFor(() => expect(gate.getStatus()).toEqual({ active: 1, queued: 3 }));
    busy = false;
    releases.shift()?.();
    await vi.waitFor(() => expect(gate.getStatus().active).toBe(3));
    releases.splice(0).forEach((release) => release());
    await Promise.all(runs);
  });

  it('waits for the priority barrier before starting a queued request', async () => {
    let releaseBarrier: (() => void) | undefined;
    const beforeStart = vi.fn(() => new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    }));
    const operation = vi.fn(async () => 'done');
    const gate = new PollRequestGate({
      maxConcurrent: 2,
      minStartGapMs: 0,
      beforeStart,
    });

    const result = gate.run(operation);
    await vi.waitFor(() => expect(beforeStart).toHaveBeenCalledTimes(1));
    expect(operation).not.toHaveBeenCalled();
    expect(gate.getStatus()).toEqual({ active: 0, queued: 1 });

    releaseBarrier?.();
    await expect(result).resolves.toBe('done');
    expect(operation).toHaveBeenCalledTimes(1);
    expect(gate.getStatus()).toEqual({ active: 0, queued: 0 });
  });

  it('applies the priority barrier to every queued request', async () => {
    const beforeStart = vi.fn(async () => undefined);
    const gate = new PollRequestGate({
      maxConcurrent: 3,
      minStartGapMs: 0,
      beforeStart,
    });

    await Promise.all([
      gate.run(async () => 1),
      gate.run(async () => 2),
      gate.run(async () => 3),
    ]);

    expect(beforeStart).toHaveBeenCalledTimes(3);
  });

  it('times out a hung status query and frees the fast lane slot', async () => {
    vi.useFakeTimers();
    try {
      const hung = runGenerationPollRequest(() => new Promise(() => {}));
      const timedOut = expect(hung).rejects.toBeInstanceOf(GenerationPollQueryTimeoutError);
      await vi.advanceTimersByTimeAsync(12_000);
      await timedOut;
      await expect(runGenerationPollRequest(async () => 'ok')).resolves.toBe('ok');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('getStablePollDelay', () => {
  it('is stable and stays within the requested jitter range', () => {
    const first = getStablePollDelay(1_000, 'task-a', 3);
    const second = getStablePollDelay(1_000, 'task-a', 3);

    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(850);
    expect(first).toBeLessThanOrEqual(1_150);
    expect(getStablePollDelay(1_000, 'task-a', 3, 0)).toBe(1_000);
  });
});

describe('readGenerationPollJson', () => {
  it('parses status JSON and treats an empty body as an empty object', async () => {
    await expect(readGenerationPollJson(new Response('{"status":"running"}')))
      .resolves.toEqual({ status: 'running' });
    await expect(readGenerationPollJson(new Response(''))).resolves.toEqual({});
  });
});
