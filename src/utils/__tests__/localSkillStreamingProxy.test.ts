import { afterEach, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
import { invoke } from '@tauri-apps/api/core';
import { fetchStreamingWithTauriProxy } from '../tauriProxy';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
it('returns live response bytes without waiting for completion and forwards cancellation', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    const abort = new AbortController();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
    const upstream = new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('ok')).mockResolvedValueOnce(upstream);
    vi.stubGlobal('fetch', fetchMock);
    const response = await fetchStreamingWithTauriProxy('https://fixture.invalid/v1/responses', { method: 'POST', headers: { Authorization: 'Bearer fixture-key' }, body: '{"stream":true}', signal: abort.signal });
    expect(response).toBe(upstream);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe('http://127.0.0.1:41600/proxy');
    expect(init.signal).toBe(abort.signal);
    expect(JSON.parse(init.body)).toMatchObject({ streamResponse: true, headers: { Authorization: 'Bearer fixture-key' } });
    expect(invoke).toHaveBeenCalledWith('ensure_builtin_proxy');
    expect(invoke).not.toHaveBeenCalledWith('proxy_fetch_raw', expect.anything());
    controller.enqueue(new TextEncoder().encode('data: first\n\n'));
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: first\n\n');
    controller.close();
    reader.releaseLock();
});
