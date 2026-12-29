import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { runHarnessWebTool } from '../studioHarnessWeb';
import {
  canFetchJsonWithNativeProxy,
  fetchWithTauriProxy,
  isNativeJsonProxyUnavailableError,
  isOfficialApiUrl,
  isRemoteCrossOriginApiUrl,
  shouldProxyRemoteFromDesktopWebView,
} from '../tauriProxy';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

const originalWindow = globalThis.window;

function setDesktopWindow(overrides: Record<string, unknown> = {}): void {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __TAURI__: {},
      location: { hostname: 'localhost', protocol: 'http:' },
      ...overrides,
    },
  });
}

afterEach(() => {
  vi.mocked(invoke).mockReset();
  vi.restoreAllMocks();
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, 'window');
  } else {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: originalWindow,
    });
  }
});

describe('desktop proxy replay policy', () => {
  it.each(['responses', 'chat/completions'])('delivers official %s chunks before the upstream closes', async endpoint => {
    setDesktopWindow();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
    vi.mocked(invoke).mockResolvedValue(undefined);
    const controller = new AbortController();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
      String(input).endsWith('/health') ? new Response('ok') : new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    const response = await fetchWithTauriProxy(`https://api.openai.com/v1/${endpoint}`, {
      method: 'POST', body: JSON.stringify({ model: 'gpt-6-luna', stream: true }), signal: controller.signal,
    });
    const reader = response.body!.getReader();
    stream.enqueue(encoder.encode('data: first\n\n'));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: first\n\n');
    stream.enqueue(encoder.encode('data: second\n\n'));
    stream.close();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: second\n\n');
    expect((await reader.read()).done).toBe(true);
    const proxyCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/proxy'))!;
    expect(JSON.parse(String(proxyCall[1]?.body))).toMatchObject({ streamResponse: true, url: `https://api.openai.com/v1/${endpoint}` });
    expect(proxyCall[1]?.signal).toBe(controller.signal);
    expect(vi.mocked(invoke).mock.calls.every(([command]) => command === 'ensure_builtin_proxy')).toBe(true);
  });

  it('streams Soon chat/completions through the live proxy', async () => {
    setDesktopWindow();
    vi.mocked(invoke).mockResolvedValue(undefined);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
      String(input).endsWith('/health') ? new Response('ok') : new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    await fetchWithTauriProxy('https://api.soonstudio.ai/v1/chat/completions', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-4-hydrogen', stream: true }),
    });
    const proxyCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/proxy'))!;
    expect(JSON.parse(String(proxyCall[1]?.body))).toMatchObject({ streamResponse: true, url: 'https://api.soonstudio.ai/v1/chat/completions' });
    expect(invoke).not.toHaveBeenCalledWith('proxy_fetch_raw', expect.anything());
  });

  it('keeps non-streaming official requests on the existing JSON transport', async () => {
    setDesktopWindow();
    vi.mocked(invoke).mockResolvedValue({ status: 200, body: '{"output_text":"done"}' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await fetchWithTauriProxy('https://api.openai.com/v1/responses', { method: 'POST', body: '{"stream":false}' });
    expect(await response.json()).toEqual({ output_text: 'done' });
    expect(invoke).toHaveBeenCalledWith('proxy_fetch_raw', expect.anything());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not resubmit concurrent writes when the native response is interrupted', async () => {
    setDesktopWindow();
    const urls = [
      'https://api.example.com/vidu/v1/tasks',
      'https://ai.comfly.org/v1/images/generations',
      'https://soonstudio.ai/v1/videos',
    ];
    const healthyUrl = 'https://api.openai.com/v1/images/generations';
    vi.mocked(invoke).mockImplementation(async (command, payload) => {
      const args = payload?.args as { url?: string } | undefined;
      if (args?.url === healthyUrl) return { status: 202, body: '{"id":"healthy-task"}' };
      if (command === 'proxy_fetch_raw') throw new Error('Read body failed: connection reset');
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));

    const responses = await Promise.all([...urls, healthyUrl].map((url, index) =>
      fetchWithTauriProxy(url, { method: 'POST', headers: { Authorization: `Bearer fixture-${index}` }, body: '{}' }),
    ));

    expect(responses.map(response => response.status)).toEqual([500, 502, 502, 202]);
    expect(await responses[3].json()).toEqual({ id: 'healthy-task' });
    expect(invoke).toHaveBeenCalledTimes(responses.length);
    [...urls, healthyUrl].forEach((url, index) => {
      expect(invoke).toHaveBeenCalledWith('proxy_fetch_raw', { args: expect.objectContaining({
        url, method: 'POST', headers: { Authorization: `Bearer fixture-${index}` },
      }) });
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['GET', 'POST'])('uses the builtin proxy when safe for %s', async method => {
    setDesktopWindow();
    vi.mocked(invoke).mockImplementation(async command => {
      if (command === 'proxy_fetch_raw') {
        throw new Error(method === 'GET' ? 'Request failed: timeout' : 'proxy_fetch_raw not allowed. Command not found');
      }
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
      String(input).endsWith('/health') ? new Response('ok') : new Response('{"status":"upstream"}', { status: 429 }),
    );

    const response = await fetchWithTauriProxy('https://api.example.com/vidu/v1/tasks', { method });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ status: 'upstream' });
    expect(fetchSpy.mock.calls.filter(([input]) => String(input).endsWith('/proxy'))).toHaveLength(1);
  });

  it('sends a write through the builtin proxy only once when its response is interrupted', async () => {
    setDesktopWindow();
    vi.mocked(invoke).mockImplementation(async command => {
      if (command === 'proxy_fetch_raw') throw new Error('Command proxy_fetch_raw not found');
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input =>
      String(input).endsWith('/health') ? new Response('ok') : new Response('{}'),
    );
    fetchSpy.mockImplementationOnce(async () => new Response('ok'));
    fetchSpy.mockImplementationOnce(async () => {
      const response = new Response();
      vi.spyOn(response, 'text').mockRejectedValue(new Error('connection reset'));
      return response;
    });

    const response = await fetchWithTauriProxy('https://ai.comfly.org/v1/images/generations', { method: 'POST' });
    expect(response.ok).toBe(false);
    expect(fetchSpy.mock.calls.filter(([input]) => String(input).endsWith('/proxy'))).toHaveLength(1);
  });
});

describe('native polling JSON proxy selection', () => {
  it('selects existing native proxy targets', () => {
    setDesktopWindow();

    expect(canFetchJsonWithNativeProxy('https://api.example.com/vidu/v1/tasks/1')).toBe(true);
    expect(canFetchJsonWithNativeProxy('https://generativelanguage.googleapis.com/v1beta/files/1')).toBe(true);
    expect(canFetchJsonWithNativeProxy('https://shop.comfly.chat/v1/tasks/1')).toBe(true);
    expect(canFetchJsonWithNativeProxy('https://api.openai.com/v1/videos/1')).toBe(true);
    expect(canFetchJsonWithNativeProxy('https://api.example.com/v1/tasks/1')).toBe(true);
    // dev 与打包后一致：Tauri 里 Comfly 同样走原生代理
    expect(canFetchJsonWithNativeProxy('https://ai.comfly.org/v1/tasks/1')).toBe(true);
  });

  it('does not select multipart requests', () => {
    setDesktopWindow();
    expect(canFetchJsonWithNativeProxy('https://api.example.com/vidu/v1/tasks/1', {
      method: 'POST',
      body: new FormData(),
    })).toBe(false);
  });

  it('only treats missing command errors as safe fallback cases', () => {
    expect(isNativeJsonProxyUnavailableError(new Error('Command proxy_fetch_json not found'))).toBe(true);
    expect(
      isNativeJsonProxyUnavailableError(new Error('proxy_fetch_json not allowed. Command not found')),
    ).toBe(true);
    expect(isNativeJsonProxyUnavailableError(new Error("No handler registered for 'lingo-electron-proxy-fetch-json'"))).toBe(true);
    expect(isNativeJsonProxyUnavailableError(new Error('Request failed: timeout after 60s'))).toBe(false);
  });
});

describe('desktop official API proxy routing', () => {
  it.each([
    ['https://dashscope.aliyuncs.com', 200, { output: { task_status: 'UNKNOWN' } }],
    ['https://dashscope.aliyuncs.com', 401, { code: 'InvalidApiKey' }],
    ['https://dashscope-intl.aliyuncs.com', 200, { output: { task_status: 'UNKNOWN' } }],
    ['https://workspace.cn-beijing.maas.aliyuncs.com', 403, { code: 'Endpoint.AccessDenied' }],
  ] as const)('preserves Aliyun host and upstream HTTP status: %s %s', async (base, status, body) => {
    setDesktopWindow();
    vi.mocked(invoke).mockImplementation(async command => {
      if (command === 'proxy_dashscope_request') throw new Error('proxy_dashscope_request not allowed. Command not found');
      return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    });
    const url = `${base}/api/v1/tasks/00000000-0000-4000-8000-000000000000`;
    const response = await fetchWithTauriProxy(url, { headers: { Authorization: 'Bearer fixture-key' } });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('proxy_fetch_raw', expect.objectContaining({
      args: expect.objectContaining({ url, method: 'GET', headers: { Authorization: 'Bearer fixture-key' } }),
    }));
  });

  it.each([
    { finalURL: 'https://source.invalid/docs/final', expectedURL: 'https://source.invalid/docs/final' },
    { finalURL: undefined, expectedURL: 'https://source.invalid/start' },
  ])('preserves native redirect metadata and supports older hosts: $finalURL', async ({ finalURL, expectedURL }) => {
    setDesktopWindow({ location: { hostname: 'tauri.localhost', protocol: 'http:' } });
    vi.mocked(invoke).mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'text/plain', 'x-source': 'native' },
      body: 'source content',
      ...(finalURL ? { finalURL } : {}),
    });
    const response = await fetchWithTauriProxy('https://source.invalid/start');
    expect(response.url).toBe(finalURL || '');
    expect(response.headers.get('x-source')).toBe('native');
    expect(await response.text()).toBe('source content');
    const result = await runHarnessWebTool('web_fetch', { url: 'https://source.invalid/start' }, 'studio-home:redirect-test');
    expect(result).toMatchObject({ url: expectedURL, text: 'source content' });
  });

  it('classifies official hosts and skips local/relative URLs', () => {
    expect(isOfficialApiUrl('https://api.openai.com/v1/images/generations')).toBe(true);
    expect(isOfficialApiUrl('https://api.deepseek.com/chat/completions')).toBe(true);
    expect(isOfficialApiUrl('https://api.xiaomimimo.com/v1/chat/completions')).toBe(true);
    expect(isOfficialApiUrl('https://token-plan-cn.xiaomimimo.com/v1/chat/completions')).toBe(true);
    expect(isOfficialApiUrl('https://api.x.ai/v1/images/generations')).toBe(true);
    expect(isOfficialApiUrl('https://queue.fal.run/x')).toBe(true);
    expect(isOfficialApiUrl('https://ai.comfly.org/v1/images/generations')).toBe(false);
    expect(isRemoteCrossOriginApiUrl('https://api.openai.com/v1/images/generations')).toBe(true);
    expect(isRemoteCrossOriginApiUrl('http://127.0.0.1:9530/api/v3/tasks')).toBe(false);
    expect(isRemoteCrossOriginApiUrl('/api/vidu-proxy/v1/tasks')).toBe(false);
  });

  it('forces packaged tauri.localhost remotes through the desktop proxy', () => {
    setDesktopWindow({
      location: { hostname: 'tauri.localhost', protocol: 'http:' },
    });
    expect(shouldProxyRemoteFromDesktopWebView('https://api.openai.com/v1/images/generations')).toBe(true);
    expect(shouldProxyRemoteFromDesktopWebView('https://ai.comfly.org/v1/images/generations')).toBe(true);
    expect(shouldProxyRemoteFromDesktopWebView('http://127.0.0.1:41600/health')).toBe(false);
  });

  it('proxies every remote API in tauri dev the same way as the packaged app', () => {
    setDesktopWindow();
    expect(shouldProxyRemoteFromDesktopWebView('https://api.soomstudio.ai/v1/images/generations')).toBe(true);
    expect(shouldProxyRemoteFromDesktopWebView('https://api.example.com/v1/images/generations')).toBe(true);
    expect(shouldProxyRemoteFromDesktopWebView('https://ai.comfly.org/v1/images/generations')).toBe(true);
    expect(shouldProxyRemoteFromDesktopWebView('https://ai.t8star.org/v1/images/generations')).toBe(true);
  });

  it('does not let packaged WebView fetch official APIs directly', async () => {
    setDesktopWindow({
      location: { hostname: 'tauri.localhost', protocol: 'http:' },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      throw new Error('WebView must not hit official APIs');
    });
    vi.mocked(invoke).mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    });

    const response = await fetchWithTauriProxy('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: 'Bearer sk-test', 'Content-Type': 'application/json' },
      body: '{"prompt":"test"}',
    });

    expect(await response.json()).toEqual({ ok: true });
    expect(invoke).toHaveBeenCalledWith('proxy_fetch_raw', expect.objectContaining({
      args: expect.objectContaining({
        url: 'https://api.openai.com/v1/images/generations',
        method: 'POST',
      }),
    }));
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
