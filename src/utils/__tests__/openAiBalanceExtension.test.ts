import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
const source = readFileSync(new URL('../../../browser-extensions/openai-balance/background.js', import.meta.url), 'utf8');
const home = 'https://platform.openai.com/settings/organization/billing/overview';
const general = 'https://platform.openai.com/settings/organization/general';

function extension(job: unknown, pageUrl = home, connected = true, scriptResults?: unknown[]) {
    let clock = 0;
    let currentUrl = pageUrl;
    let callIndex = 0;
    const posted: unknown[] = [];
    const chrome = {
        runtime: { id: 'test-extension', onInstalled: { addListener: vi.fn() }, onStartup: { addListener: vi.fn() }, onMessage: { addListener: vi.fn() } },
        alarms: { get: vi.fn(), create: vi.fn(), onAlarm: { addListener: vi.fn() } },
        storage: { local: { get: vi.fn(async () => ({ token: connected ? 'local-test-token' : null })) } },
        tabs: {
            create: vi.fn(async () => ({ id: 42 })),
            get: vi.fn(async () => ({ status: 'complete', url: currentUrl })),
            update: vi.fn(async (_id: number, props: { url?: string }) => { if (props.url) currentUrl = props.url; return { id: 42, url: currentUrl }; }),
            remove: vi.fn(async () => {}),
        },
        scripting: {
            executeScript: vi.fn(async () => {
                const next = scriptResults ? scriptResults[Math.min(callIndex++, scriptResults.length - 1)] : { balance: 71.7, organizationId: 'org-test' };
                return [{ result: next }];
            }),
        },
    };
    const fetch = vi.fn(async (url: string, options: RequestInit) => {
        if (options.body) posted.push(JSON.parse(String(options.body)));
        return { ok: true, json: async () => url.endsWith('/pending') ? { job } : { ok: true } };
    });
    const context = { chrome, fetch, AbortSignal, Date: { now: () => clock }, setTimeout: (callback: () => void, delay: number) => { clock += delay; callback(); } };
    const poll = runInNewContext(`${source}\ncheckPending`, context) as () => Promise<void>;
    return { chrome, fetch, poll, posted };
}

it('does not access the website when idle, and never connects before pairing', async () => {
    const idle = extension(null); await idle.poll();
    expect(idle.chrome.tabs.create).not.toHaveBeenCalled();
    expect(idle.fetch.mock.calls[0][0]).toBe('http://127.0.0.1:47328/openai-billing/pending');
    const unpaired = extension(null, home, false); await unpaired.poll();
    expect(unpaired.fetch).not.toHaveBeenCalled();
});

it('reads in an inactive tab of the existing browser and closes only that tab', async () => {
    const active = extension({ id: 'job-one' }); await active.poll();
    expect(active.chrome.tabs.create).toHaveBeenCalledWith({ url: home, active: false });
    expect(active.posted).toEqual([{ id: 'job-one', balance: 71.7, organizationId: 'org-test' }]);
    expect(active.chrome.tabs.remove).toHaveBeenCalledWith(42);
    expect(active.fetch.mock.calls.every(([url]) => url.startsWith('http://127.0.0.1:47328/openai-billing/'))).toBe(true);
});

it('falls back to Organization General in the same tab when billing overview has no org link', async () => {
    const active = extension({ id: 'job-fallback' }, home, true, [
        { balance: 9.72, organizationId: null, needsOrganizationCheck: true, nextExpiresOn: '2026-12-03', nextExpiringBalance: 9.72 },
        { organizationId: 'org-vgHD9s87JqWjGSIH2HqseZ35' },
    ]);
    await active.poll();
    expect(active.chrome.tabs.update).toHaveBeenCalledWith(42, { url: general });
    expect(active.posted).toEqual([{
        id: 'job-fallback',
        balance: 9.72,
        organizationId: 'org-vgHD9s87JqWjGSIH2HqseZ35',
        nextExpiresOn: '2026-12-03',
        nextExpiringBalance: 9.72,
    }]);
    expect(active.chrome.tabs.remove).toHaveBeenCalledWith(42);
});

it('returns a login error instead of injecting into the authentication page', async () => {
    const active = extension({ id: 'job-one' }, 'https://auth.openai.com/log-in'); await active.poll();
    expect(active.chrome.scripting.executeScript).not.toHaveBeenCalled();
    expect(active.posted[0]).toMatchObject({ id: 'job-one', error: expect.stringContaining('登录') });
    expect(active.chrome.tabs.remove).toHaveBeenCalledWith(42);
});

it('does not request cookie, debugger, history or all-site permissions', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../browser-extensions/openai-balance/manifest.json', import.meta.url), 'utf8'));
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'scripting']);
    expect(manifest.host_permissions).toEqual(['https://platform.openai.com/*', 'http://127.0.0.1/*']);
});
