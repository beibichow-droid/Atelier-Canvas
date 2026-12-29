import { withTimeout } from './fetchWithTimeout';

export class PollRequestStillRunningError extends Error {}

// Logical timeout may precede native invoke completion. Keep its identity until the transport settles.
const running = new Map<string | object, Promise<unknown>>();

export function runGenerationPollOperation<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  key?: string | object,
): Promise<T> {
  if (key !== undefined && running.has(key)) return Promise.reject(new PollRequestStillRunningError());
  const controller = new AbortController();
  const pending = Promise.resolve().then(() => operation(controller.signal));
  if (key !== undefined) {
    running.set(key, pending);
    const release = () => { if (running.get(key) === pending) running.delete(key); };
    void pending.then(release, release);
  }
  return withTimeout(pending, timeoutMs, 'generation-poll').catch((error) => {
    controller.abort();
    throw error;
  });
}
