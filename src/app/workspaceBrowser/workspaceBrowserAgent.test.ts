import { afterEach, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { browserActionScript, readOpenedBrowserPage, registerBrowserAgent, runBrowserTool } from './workspaceBrowserAgent';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it('explains how to preview a local artifact before opening a tab, and forwards the resulting loopback URL', async () => {
    const handler = vi.fn(async () => ({ title: '日落' }));
    const remove = registerBrowserAgent('home-browser:studio-home:preview', handler);
    try {
        for (const url of ['outputs/sunset-ocean.html', 'file:///C:/work/outputs/sunset-ocean.html']) {
            await expect(runBrowserTool('studio-home:preview', { action: 'open', url })).rejects.toThrow('start_process');
        }
        expect(handler).not.toHaveBeenCalled();
        await expect(runBrowserTool('studio-home:preview', { action: 'open', url: 'http://127.0.0.1:8765/sunset-ocean.html' })).resolves.toEqual({ title: '日落' });
    } finally { remove(); }
});
it('dispatches only to the owning conversation and aborts unopened conversations', async () => {
    const a = vi.fn(async () => ({ title: 'A' })), b = vi.fn(async () => ({ title: 'B' }));
    const removeA = registerBrowserAgent('home-browser:studio-home:A', a), removeB = registerBrowserAgent('home-browser:studio-home:B', b);
    try {
        await expect(runBrowserTool('studio-home:A', { action: 'tabs' })).resolves.toEqual({ title: 'A' });
        expect(b).not.toHaveBeenCalled();
        await expect(runBrowserTool('canvas:A', { action: 'tabs' })).rejects.toThrow('独立会话');
        const controller = new AbortController(); controller.abort();
        await expect(runBrowserTool('studio-home:A', { action: 'click', ref: 'x' }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(a).toHaveBeenCalledOnce();
    } finally { removeA(); removeB(); }
});
it('does not execute injected fill text and rejects stale or sensitive elements', () => {
    class Input {
        type = 'text'; disabled = false; readOnly = false; isConnected = true; stored = ''; events: unknown[] = [];
        set value(value: string) { this.stored = value; }
        dispatchEvent(event: unknown) { this.events.push(event); }
    }
    const input = new Input(), location = { href: 'https://example.com', protocol: 'https:' };
    const host = { __atelierBrowserRefs: { url: location.href, elements: new Map([['r1', input]]) } };
    const context = { window: host, location, HTMLInputElement: Input, HTMLTextAreaElement: class {}, Event: class { constructor(public type: string) {} } };
    const malicious = '\"); globalThis.pwned=true; //';
    runInNewContext(browserActionScript({ action: 'fill', ref: 'r1', text: malicious }), context);
    expect(input.stored).toBe(malicious); expect(context).not.toHaveProperty('pwned');
    expect(() => runInNewContext(browserActionScript({ action: 'click', ref: 'r1' }), context)).toThrow('引用已失效');
    host.__atelierBrowserRefs = { url: location.href, elements: new Map([['r1', input]]) }; input.type = 'password';
    expect(() => runInNewContext(browserActionScript({ action: 'fill', ref: 'r1', text: 'secret' }), context)).toThrow('不支持');
    location.href += '/changed';
    expect(() => runInNewContext(browserActionScript({ action: 'click', ref: 'r1' }), context)).toThrow('引用已失效');
});
it('uses the normal approval policy for browser interactions', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const { decideAgentToolApproval } = await import('../../utils/agentRuntimePermission');
    const base = { tool: 'browser', agent: 'local-skill' as const, fileMode: 'ask' as const };
    expect(decideAgentToolApproval({ ...base, action: 'snapshot' }).decision).toBe('allow');
    for (const action of ['scroll', 'console', 'network']) expect(decideAgentToolApproval({ ...base, action }).decision).toBe('allow');
    for (const action of ['press', 'close']) expect(decideAgentToolApproval({ ...base, action }).decision).toBe('ask');
    expect(decideAgentToolApproval({ ...base, action: 'click' }).decision).toBe('ask');
    expect(decideAgentToolApproval({ ...base, action: 'fill', fileMode: 'full' }).decision).toBe('allow');
});

it('scrolls real pages or referenced containers and focuses a fresh reference before native keypress', () => {
    const scrollBy = vi.fn(), focus = vi.fn();
    const element = { isConnected: true, scrollBy, focus };
    const host = { scrollBy, __atelierBrowserRefs: { url: 'https://example.com', elements: new Map([['r1', element]]) } };
    const context = { window: host, location: { href: 'https://example.com', protocol: 'https:' } };
    runInNewContext(browserActionScript({ action: 'scroll', direction: 'down', pixels: 450, ref: 'r1' }), context);
    expect(scrollBy).toHaveBeenCalledWith({ top: 450, left: 0, behavior: 'instant' });
    expect(() => runInNewContext(browserActionScript({ action: 'press', ref: 'r1', key: 'Enter' }), context)).toThrow('失效');
    host.__atelierBrowserRefs = { url: 'https://example.com', elements: new Map([['r1', element]]) };
    runInNewContext(browserActionScript({ action: 'press', ref: 'r1', key: 'Enter' }), context);
    expect(focus).toHaveBeenCalledOnce();
    expect(() => runInNewContext(browserActionScript({ action: 'scroll', pixels: 999999 }), context)).toThrow('滚动方向');
});

it('bounds page logs, preserves fetch results and excludes query credentials and request bodies', async () => {
    const observer = readFileSync('src/app/workspaceBrowser/workspaceBrowserObserver.js', 'utf8');
    const response = { status: 201 }, fetch = vi.fn(async () => response);
    const host: Record<string, any> = { URL, location: { href: 'https://example.com/page', protocol: 'https:' }, console: Object.fromEntries(['log', 'info', 'warn', 'error', 'debug'].map(level => [level, vi.fn()])), fetch, addEventListener: vi.fn() };
    host.window = host; host.top = host;
    runInNewContext(observer, host);
    const wrapped = host.fetch;
    runInNewContext(observer, host);
    expect(host.fetch).toBe(wrapped);
    for (let index = 0; index < 120; index++) host.console.warn(`log-${index}`);
    const logs = runInNewContext(browserActionScript({ action: 'console', limit: 100 }), host);
    expect(logs.entries).toHaveLength(100); expect(logs.entries[0].text).toBe('log-20');
    expect(await host.fetch('https://user:password@example.com/api?token=secret', { method: 'POST', body: 'secret-body' })).toBe(response);
    const network = runInNewContext(browserActionScript({ action: 'network' }), host);
    expect(network.entries[0]).toMatchObject({ url: 'https://example.com/api', method: 'POST', status: 201, pending: false });
    expect(JSON.stringify(network)).not.toMatch(/password|secret|secret-body/);
    expect(() => runInNewContext(browserActionScript({ action: 'console' }), { window: {}, location: host.location })).toThrow('重新打开');
});
it('keeps reading until the opened page has text', async () => {
    const read = vi.fn()
        .mockRejectedValueOnce(new Error('还没加载'))
        .mockResolvedValueOnce({ text: '短' })
        .mockResolvedValueOnce({ title: 'BLG', url: 'https://www.ithome.com/a', text: '一穿四的正文'.repeat(20) });
    const page = await readOpenedBrowserPage(read, async () => {});
    expect(read).toHaveBeenCalledTimes(3);
    expect(page).toMatchObject({ title: 'BLG', url: 'https://www.ithome.com/a' });
    expect(String(page.text)).toContain('一穿四的正文');
});
