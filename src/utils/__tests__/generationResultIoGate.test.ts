import { describe, expect, it, vi } from 'vitest';
import { GenerationResultIoGate } from '../generationResultIoGate';

describe('GenerationResultIoGate', () => {
  it('removes canceled queued previews without stopping active writes', async () => {
    let finish!: () => void;
    const gate = new GenerationResultIoGate({ maxConcurrent: 1, minStartGapMs: 0 });
    const activeController = new AbortController();
    const active = gate.run(() => new Promise<string>((resolve) => { finish = () => resolve('saved'); }), activeController.signal);
    const queuedController = new AbortController();
    const skipped = vi.fn(async () => 'unused');
    const queued = gate.run(skipped, queuedController.signal);
    const rejected = expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    activeController.abort();
    queuedController.abort();
    await rejected;
    expect(gate.getStatus()).toEqual({ active: 1, queued: 0 });
    finish();
    await expect(active).resolves.toBe('saved');
    expect(skipped).not.toHaveBeenCalled();
  });

  it('starts queued work once the active operation releases its slot early', async () => {
    const gate = new GenerationResultIoGate({ maxConcurrent: 1, minStartGapMs: 0 });
    let finishFirst!: () => void;
    const second = vi.fn(async () => 'second');
    const first = gate.run((release) => new Promise<string>((resolve) => {
      finishFirst = () => resolve('first');
      release();
      release();
    }));
    await expect(gate.run(second)).resolves.toBe('second');
    expect(gate.getStatus()).toEqual({ active: 0, queued: 0 });
    finishFirst();
    await expect(first).resolves.toBe('first');
    expect(gate.getStatus()).toEqual({ active: 0, queued: 0 });
  });

  it('limits concurrent result materialization', async () => {
    const gate = new GenerationResultIoGate({
      maxConcurrent: 2,
      minStartGapMs: 0,
    });
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];

    const runs = Array.from({ length: 5 }, () => gate.run(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
    }));

    await vi.waitFor(() => expect(gate.getStatus()).toEqual({ active: 2, queued: 3 }));
    while (releases.length > 0 || gate.getStatus().queued > 0) {
      releases.splice(0).forEach((release) => release());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all(runs);

    expect(maxActive).toBe(2);
    expect(gate.getStatus()).toEqual({ active: 0, queued: 0 });
  });

  it('does not start queued work while canvas interaction is active', async () => {
    vi.useFakeTimers();
    let interacting = true;
    try {
      const operation = vi.fn(async () => undefined);
      const gate = new GenerationResultIoGate({
        maxConcurrent: 1,
        minStartGapMs: 0,
        pauseRetryMs: 40,
        shouldPause: () => interacting,
      });
      const run = gate.run(operation);

      await vi.advanceTimersByTimeAsync(120);
      expect(operation).not.toHaveBeenCalled();

      interacting = false;
      await vi.advanceTimersByTimeAsync(40);
      await run;
      expect(operation).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts queued work after the pause watchdog even if interaction stays stuck', async () => {
    vi.useFakeTimers();
    try {
      const operation = vi.fn(async () => undefined);
      const gate = new GenerationResultIoGate({
        maxConcurrent: 1,
        minStartGapMs: 0,
        pauseRetryMs: 40,
        maxPauseMs: 120,
        shouldPause: () => true,
      });
      const run = gate.run(operation);
      await vi.advanceTimersByTimeAsync(80);
      expect(operation).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80);
      await run;
      expect(operation).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

  it('runs higher priority queued work before lower priority', async () => {
    const gate = new GenerationResultIoGate({ maxConcurrent: 1, minStartGapMs: 0 });
    let release!: () => void;
    const blocker = gate.run(() => new Promise<void>((r) => { release = r; }));
    const order: string[] = [];
    const low = gate.run(async () => { order.push('low'); }, undefined, 0);
    const high = gate.run(async () => { order.push('high'); }, undefined, 5);
    release();
    await blocker;
    await Promise.all([low, high]);
    expect(order).toEqual(['high', 'low']);
  });

