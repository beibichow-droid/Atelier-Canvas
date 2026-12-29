import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
let billing: typeof import('../openAiWebsiteBilling');
const now = Date.parse('2026-11-12T08:00:00Z');
const snapshot = (balance = 71.7) => ({ balance, organizationId: 'org-test', checkedAt: Date.now(), nextExpiresOn: '2026-12-03', nextExpiringBalance: balance });
const syncCalls = () => invoke.mock.calls.filter(([command]) => command === 'openai_billing_sync');
beforeEach(async () => {
    vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(now);
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    invoke.mockReset().mockImplementation(async command => command === 'openai_billing_sync' ? snapshot() : undefined);
    billing = await import('../openAiWebsiteBilling');
    await billing.openOpenAiBillingLogin('org-test');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('does not poll while idle, including repeated focus and startup', async () => {
    for (let i = 0; i < 10; i++) billing.resumeOpenAiWebsiteBilling();
    await vi.advanceTimersByTimeAsync(3600000);
    expect(syncCalls()).toHaveLength(0);
});
it('coalesces tasks into one read and one follow-up, at least five minutes apart', async () => {
    for (let i = 0; i < 10; i++) billing.scheduleOpenAiWebsiteBilling();
    await vi.advanceTimersByTimeAsync(29999);
    expect(syncCalls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(syncCalls()).toHaveLength(1);
    expect(billing.loadOpenAiWebsiteBilling().snapshot?.balance).toBe(71.7);
    await vi.advanceTimersByTimeAsync(299999);
    expect(syncCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(syncCalls()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(syncCalls()).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
});
it('persists the cooldown and pending follow-up across a restart', async () => {
    billing.scheduleOpenAiWebsiteBilling();
    await vi.advanceTimersByTimeAsync(30000);
    vi.clearAllTimers(); vi.resetModules();
    billing = await import('../openAiWebsiteBilling');
    vi.setSystemTime(now + 30000);
    expect(billing.loadOpenAiWebsiteBilling().remaining).toBe(1);
    billing.resumeOpenAiWebsiteBilling();
    await vi.advanceTimersByTimeAsync(299999);
    expect(syncCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(syncCalls()).toHaveLength(2);
});
it('preserves the previous official balance on login failure or a different organization', async () => {
    await billing.syncOpenAiWebsiteBilling();
    await vi.advanceTimersByTimeAsync(30000);
    invoke.mockRejectedValueOnce('请重新登录');
    await expect(billing.syncOpenAiWebsiteBilling()).rejects.toBe('请重新登录');
    expect(billing.loadOpenAiWebsiteBilling().snapshot?.balance).toBe(71.7);
    await vi.advanceTimersByTimeAsync(30000);
    invoke.mockResolvedValueOnce({ ...snapshot(99), organizationId: 'org-other' });
    await expect(billing.syncOpenAiWebsiteBilling()).rejects.toThrow('组织');
    expect(billing.loadOpenAiWebsiteBilling().snapshot?.balance).toBe(71.7);
});
it('limits manual refreshes and never makes an idle follow-up after manual sync', async () => {
    await billing.syncOpenAiWebsiteBilling();
    await expect(billing.syncOpenAiWebsiteBilling()).rejects.toThrow('30 秒');
    await vi.advanceTimersByTimeAsync(3600000);
    expect(syncCalls()).toHaveLength(1);
});
it('allows quick manual retry after a failed sync and applies pushed snapshots', async () => {
    invoke.mockRejectedValueOnce(new Error('暂时失败'));
    await expect(billing.syncOpenAiWebsiteBilling()).rejects.toThrow('暂时失败');
    await vi.advanceTimersByTimeAsync(3000);
    await billing.syncOpenAiWebsiteBilling();
    expect(billing.loadOpenAiWebsiteBilling().snapshot?.balance).toBe(71.7);
    billing.applyPushedOpenAiWebsiteBilling(snapshot(12.34));
    expect(billing.loadOpenAiWebsiteBilling().snapshot?.balance).toBe(12.34);
});
it('does not restore a cleared account when an old request finishes', async () => {
    let finish!: (value: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = billing.syncOpenAiWebsiteBilling();
    await billing.disconnectOpenAiWebsiteBilling();
    finish(snapshot()); await pending;
    expect(billing.loadOpenAiWebsiteBilling()).toMatchObject({ enabled: false, snapshot: null, remaining: 0 });
});
it('retains a new task arriving during a sync and deduplicates concurrent manual calls', async () => {
    let finish!: (value: unknown) => void;
    invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = billing.syncOpenAiWebsiteBilling();
    expect(billing.syncOpenAiWebsiteBilling()).toBe(pending);
    billing.scheduleOpenAiWebsiteBilling();
    finish(snapshot()); await pending;
    expect(billing.loadOpenAiWebsiteBilling().remaining).toBe(2);
    await vi.advanceTimersByTimeAsync(300000);
    expect(syncCalls()).toHaveLength(2);
});
it.each(['responses', 'chat/completions', 'images/generations', 'images/edits'])('syncs after consuming official %s, with no Admin Key', async endpoint => {
    const { trackOpenAiBillingResponse } = await import('../openAiBilling');
    const raw = 'data: {"text":"你好"}\n\ndata: [DONE]\n\n';
    const response = trackOpenAiBillingResponse(`https://api.openai.com/v1/${endpoint}`, { method: 'POST' }, new Response(raw, { headers: { 'content-type': 'text/event-stream' } }));
    expect(vi.getTimerCount()).toBe(0);
    expect(await response.text()).toBe(raw);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    await vi.advanceTimersByTimeAsync(30000);
    expect(syncCalls()).toHaveLength(1);
});
