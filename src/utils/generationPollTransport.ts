import {
  canFetchJsonWithNativeProxy,
  fetchJsonWithNativeProxy,
  fetchWithTauriProxy,
  isNativeJsonProxyUnavailableError,
} from './tauriProxy';
import { readGenerationPollJson } from './pollRequestGate';

/** Transport only: no canvas nodes, history writers or provider status policy. */
export async function fetchGenerationPollPayload(url: string, options: RequestInit) {
  if (canFetchJsonWithNativeProxy(url, options)) {
    try {
      const response = await fetchJsonWithNativeProxy(url, options);
      return {
        status: response.status,
        parsed: response.parsed,
        data: response.data && typeof response.data === 'object' ? response.data as Record<string, unknown> : {},
      };
    } catch (error) {
      if (!isNativeJsonProxyUnavailableError(error)) throw error;
    }
  }
  const response = await fetchWithTauriProxy(url, options);
  try {
    // Read/parse inside the request lifetime, so a stalled body cannot outlive its gate timeout.
    return { status: response.status, parsed: true, data: await readGenerationPollJson(response) };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return { status: response.status, parsed: false, data: {} };
  }
}
