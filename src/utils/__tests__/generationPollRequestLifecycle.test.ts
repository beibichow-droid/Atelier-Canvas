import { afterEach, expect, it, vi } from 'vitest';
import { PollRequestStillRunningError, runGenerationPollOperation } from '../generationPollRequestLifecycle';

afterEach(() => vi.useRealTimers());

it('aborts supported transports and keeps an uncancellable native request tracked after timeout', async () => {
  vi.useFakeTimers();
  const key = {}, operation = vi.fn((signal: AbortSignal) => {
    originalSignal = signal;
    return new Promise<string>(resolve => { finish = resolve; });
  });
  let originalSignal: AbortSignal | undefined, finish!: (value: string) => void;
  const timedOut = expect(runGenerationPollOperation(operation, 12_000, key)).rejects.toThrow('请求超时');
  await vi.advanceTimersByTimeAsync(12_000);
  await timedOut;
  expect(originalSignal?.aborted).toBe(true);
  await expect(runGenerationPollOperation(operation, 25_000, key)).rejects.toBeInstanceOf(PollRequestStillRunningError);
  expect(operation).toHaveBeenCalledOnce();
  await expect(runGenerationPollOperation(async () => 'other task', 12_000, {})).resolves.toBe('other task');
  finish('late result');
  await vi.advanceTimersByTimeAsync(0);
  await expect(runGenerationPollOperation(async () => 'fresh query', 12_000, key)).resolves.toBe('fresh query');
});

it('releases task identity on transport failure and synchronous throws', async () => {
  const key = {};
  await expect(runGenerationPollOperation(() => { throw new Error('failed'); }, 100, key)).rejects.toThrow('failed');
  await expect(runGenerationPollOperation(async () => 'retry', 100, key)).resolves.toBe('retry');
});

it('does not timeout a queued operation until its gate actually starts it', async () => {
  const { PollRequestGate } = await import('../pollRequestGate');
  vi.useFakeTimers();
  const gate = new PollRequestGate({ maxConcurrent: 1, minStartGapMs: 0 });
  let release!: () => void;
  const first = gate.run(() => new Promise<void>(resolve => { release = resolve; }));
  const operation = vi.fn(async () => 'done');
  const second = gate.run(() => runGenerationPollOperation(operation, 100, {}));
  await vi.advanceTimersByTimeAsync(200);
  expect(operation).not.toHaveBeenCalled();
  release();
  await first;
  await expect(second).resolves.toBe('done');
});
