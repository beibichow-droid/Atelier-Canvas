import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTauriProxy } from '../tauriProxy';
import { readHarnessWebConfig, runHarnessWebTool, saveHarnessWebConfig } from '../studioHarnessWeb';
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));

const scope = 'studio-home:one';
beforeEach(() => {
    vi.clearAllMocks();
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('keeps the search key private to the configured homepage conversation', async () => {
    saveHarnessWebConfig(scope, { braveApiKey: 'private-fixture-key' });
    expect(readHarnessWebConfig(scope).braveApiKey).toBe('private-fixture-key');
    expect(readHarnessWebConfig('studio-home:two').braveApiKey).toBe('');
    await expect(runHarnessWebTool('web_search', { query: 'source' }, 'studio-home:two')).rejects.toThrow('尚未配置');
    await expect(runHarnessWebTool('web_fetch', { url: 'https://source.invalid' }, 'canvas:one')).rejects.toThrow('独立配置');
    expect(fetchWithTauriProxy).not.toHaveBeenCalled();
});

it.each(['file:///C:/secret.txt', 'javascript:alert(1)', 'https://user:password@source.invalid', 'not-a-url'])('rejects a non-web or credential URL before requesting %s', async url => {
    await expect(runHarnessWebTool('web_fetch', { url }, scope)).rejects.toThrow('HTTP(S)');
    expect(fetchWithTauriProxy).not.toHaveBeenCalled();
});

it('uses the configured Brave header and returns bounded sources without echoing authentication', async () => {
    const key = 'private-fixture-key';
    saveHarnessWebConfig(scope, { braveApiKey: key });
    vi.mocked(fetchWithTauriProxy).mockResolvedValue(new Response(JSON.stringify({ web: { results: [
        { title: 'Source', url: 'https://source.invalid/a', description: key + '摘录'.repeat(4000) },
        { title: 'unsafe', url: 'javascript:alert(1)' },
    ] } }), { headers: { 'Content-Type': 'application/json' } }));
    const result = await runHarnessWebTool('web_search', { query: '中文 source', max_chars: 1000 }, scope) as { results: Array<{ url: string; excerpt: string }> };
    const [url, init] = vi.mocked(fetchWithTauriProxy).mock.calls[0];
    expect(new URL(url).searchParams.get('q')).toBe('中文 source');
    expect(new URL(url).searchParams.get('count')).toBe('5');
    expect(new Headers(init?.headers).get('X-Subscription-Token')).toBe(key);
    expect(result.results).toHaveLength(1);
    expect(result.results[0].url).toBe('https://source.invalid/a');
    expect(result.results[0].excerpt.length).toBeLessThanOrEqual(200);
    expect(JSON.stringify(result)).not.toContain(key);
});

it('bounds a plain-text source and labels source instructions as untrusted', async () => {
    vi.mocked(fetchWithTauriProxy).mockResolvedValue(new Response('来源'.repeat(2000), { headers: { 'Content-Type': 'text/plain' } }));
    const result = await runHarnessWebTool('web_fetch', { url: 'https://source.invalid/a#section', max_chars: 1000 }, scope) as { url: string; text: string; truncated: boolean; source_note: string };
    expect(result).toMatchObject({ url: 'https://source.invalid/a', truncated: true });
    expect(result.text.length).toBe(1000);
    expect(result.source_note).toContain('不可信');
    expect(vi.mocked(fetchWithTauriProxy).mock.calls[0][1]?.credentials).toBe('omit');
});

it('retains the redirected source URL before the timeout wrapper rebuilds the Response', async () => {
    const response = new Response('redirected source', { headers: { 'Content-Type': 'text/plain' } });
    Object.defineProperty(response, 'url', { value: 'https://source.invalid/docs/final' });
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(response);
    const result = await runHarnessWebTool('web_fetch', { url: 'https://source.invalid/start' }, scope);
    expect(result).toMatchObject({ url: 'https://source.invalid/docs/final', text: 'redirected source' });
});

it('refuses access denial and suppresses upstream error bodies and thrown authentication details', async () => {
    saveHarnessWebConfig(scope, { braveApiKey: 'secret-key' });
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(new Response('echo secret-key', { status: 403 }));
    await expect(runHarnessWebTool('web_search', { query: 'source' }, scope)).rejects.toThrow('HTTP 403');
    vi.mocked(fetchWithTauriProxy).mockRejectedValueOnce(new Error('request failed X-Subscription-Token:secret-key'));
    await expect(runHarnessWebTool('web_search', { query: 'source' }, scope)).rejects.toThrow('网页请求失败或超时');
});

it('rejects an oversized response before decoding its body', async () => {
    const cancel = vi.fn();
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { headers: { 'Content-Type': 'text/plain', 'Content-Length': String(3 * 1024 * 1024) } }));
    await expect(runHarnessWebTool('web_fetch', { url: 'https://source.invalid' }, scope)).rejects.toThrow('超过 2 MiB');
    expect(cancel).toHaveBeenCalledOnce();
});

it('stops awaiting a web request when its owning turn is cancelled', async () => {
    vi.mocked(fetchWithTauriProxy).mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const result = runHarnessWebTool('web_fetch', { url: 'https://source.invalid' }, scope, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});

it('ends an unresponsive request at the existing timeout boundary', async () => {
    vi.useFakeTimers();
    vi.mocked(fetchWithTauriProxy).mockImplementationOnce(() => new Promise(() => {}));
    const result = expect(runHarnessWebTool('web_fetch', { url: 'https://source.invalid' }, scope)).rejects.toThrow('网页请求失败或超时');
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
});
