import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchGenerationPollPayload } from '../generationPollTransport';
import { runGenerationPollRequest, GenerationPollQueryTimeoutError } from '../pollRequestGate';
import { canFetchJsonWithNativeProxy, fetchJsonWithNativeProxy, fetchWithTauriProxy } from '../tauriProxy';

vi.mock('../tauriProxy', () => ({
  canFetchJsonWithNativeProxy: vi.fn(),
  fetchJsonWithNativeProxy: vi.fn(),
  fetchWithTauriProxy: vi.fn(),
  isNativeJsonProxyUnavailableError: (error: Error) => error.message === 'unavailable',
}));
beforeEach(() => vi.resetAllMocks());
afterEach(() => vi.useRealTimers());

it('uses native JSON and falls back only when the native command is unavailable', async () => {
  vi.mocked(canFetchJsonWithNativeProxy).mockReturnValue(true);
  vi.mocked(fetchJsonWithNativeProxy).mockResolvedValue({ status: 200, headers: {}, parsed: true, data: { status: 'running' }, bodyBytes: 20 });
  expect((await fetchGenerationPollPayload('/poll', {})).data.status).toBe('running');
  expect(fetchWithTauriProxy).not.toHaveBeenCalled();
  vi.mocked(fetchJsonWithNativeProxy).mockRejectedValue(new Error('401'));
  await expect(fetchGenerationPollPayload('/poll', {})).rejects.toThrow('401');
  expect(fetchWithTauriProxy).not.toHaveBeenCalled();
  vi.mocked(fetchJsonWithNativeProxy).mockRejectedValue(new Error('unavailable'));
  vi.mocked(fetchWithTauriProxy).mockResolvedValue(new Response('{"status":"completed"}'));
  expect((await fetchGenerationPollPayload('/poll', {})).data.status).toBe('completed');
});

it('keeps HTTP status and parse failures available to the existing provider policy', async () => {
  vi.mocked(fetchWithTauriProxy).mockResolvedValue(new Response('<html>failure</html>', { status: 502 }));
  await expect(fetchGenerationPollPayload('/poll', {})).resolves.toEqual({ status: 502, parsed: false, data: {} });
});

it('times out and aborts a response whose headers arrived but body stalled', async () => {
  vi.useFakeTimers();
  let signal: AbortSignal | undefined;
  vi.mocked(fetchWithTauriProxy).mockImplementation(async (_url, options) => {
    signal = options?.signal as AbortSignal;
    return new Response(new ReadableStream({
      start(controller) { signal!.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true }); },
    }));
  });
  const timedOut = expect(runGenerationPollRequest(
    signal => fetchGenerationPollPayload('/poll', { signal }), 'fast', {},
  )).rejects.toBeInstanceOf(GenerationPollQueryTimeoutError);
  await vi.advanceTimersByTimeAsync(12_000);
  await timedOut;
  expect(signal?.aborted).toBe(true);
});
