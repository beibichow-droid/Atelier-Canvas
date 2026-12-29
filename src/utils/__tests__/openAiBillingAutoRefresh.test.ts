import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: send }));
let billing: typeof import('../openAiBilling');
const now = Date.parse('2026-11-11T08:00:00Z');
const costs = () => new Response(JSON.stringify({ data: [{ results: [{ amount: { value: 2.75, currency: 'usd' } }] }], has_more: false }));

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    billing = await import('../openAiBilling');
    send.mockReset().mockImplementation(async () => costs());
    billing.saveOpenAiBillingRecord(billing.createOpenAiBillingRecord('72', '2026-12-03', 'org-test', now - 60000));
    billing.saveOpenAiBillingAdminKey('admin-test');
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('stores the admin key separately on this device and removes it when cleared', () => {
    expect(billing.loadOpenAiBillingAdminKey()).toBe('admin-test');
    expect(JSON.stringify(billing.loadOpenAiBillingRecord())).not.toContain('admin-test');
    billing.saveOpenAiBillingAdminKey('');
    expect(billing.loadOpenAiBillingAdminKey()).toBe('');
    billing.scheduleOpenAiBillingRefresh();
    expect(vi.getTimerCount()).toBe(0);
});

it('coalesces tasks, throttles settlement retries and stops after the bounded window', async () => {
    for (let i = 0; i < 5; i++) billing.scheduleOpenAiBillingRefresh();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(29999);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(billing.loadOpenAiBillingRecord()?.spent).toBe(2.75);
    billing.scheduleOpenAiBillingRefresh();
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(299999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(send).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
});

it('updates 72 to 71.86 when the first query predates the official cost entry', async () => {
    send.mockImplementation(async () => new Response(JSON.stringify({ data: [{ results: [{ amount: {
        value: send.mock.calls.length === 1 ? 0 : 0.14, currency: 'usd',
    } }] }], has_more: false })));
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(30000);
    expect(billing.openAiEstimatedBalance(billing.loadOpenAiBillingRecord()!)).toBe(72);
    await vi.advanceTimersByTimeAsync(300000);
    expect(billing.openAiEstimatedBalance(billing.loadOpenAiBillingRecord()!)).toBe(71.86);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
});

it('resumes pending activity after a restart without losing the five minute rate limit', async () => {
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(30000);
    vi.clearAllTimers();
    vi.resetModules();
    billing = await import('../openAiBilling');
    vi.setSystemTime(now + 30000);
    billing.resumeOpenAiBillingRefresh(true);
    await vi.advanceTimersByTimeAsync(299999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(send).toHaveBeenCalledTimes(3);
});

it('checks a stale legacy record once on entering the canvas and coalesces repeated focus events', async () => {
    for (let i = 0; i < 5; i++) billing.resumeOpenAiBillingRefresh(true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(send).toHaveBeenCalledTimes(1);
    billing.resumeOpenAiBillingRefresh(true);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
});

it('keeps a task completed during an in-flight costs query queued for later settlement', async () => {
    let finish!: (response: Response) => void;
    send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(30000);
    billing.scheduleOpenAiBillingRefresh();
    finish(costs());
    await vi.advanceTimersByTimeAsync(1);
    expect(billing.loadOpenAiBillingRecord()?.refreshesRemaining).toBe(3);
    await vi.advanceTimersByTimeAsync(3600000);
    expect(send).toHaveBeenCalledTimes(4);
});

it('ignores third-party models, billing requests and failed model requests', async () => {
    for (const [url, method, status] of [
        ['https://example.com/v1/responses', 'POST', 200],
        ['https://api.openai.com/v1/organization/costs', 'GET', 200],
        ['https://api.openai.com/v1/responses', 'POST', 403],
    ] as const) {
        const response = new Response('test', { status });
        expect(billing.trackOpenAiBillingResponse(url, { method }, response)).toBe(response);
        await response.text();
    }
    expect(vi.getTimerCount()).toBe(0);
});

it('keeps the previous balance after query failure and throttles retries', async () => {
    send.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Missing scope' } }), { status: 403 }));
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(30000);
    expect(billing.loadOpenAiBillingRecord()?.spent).toBeNull();
    expect(billing.getOpenAiBillingRefreshError()).toContain('HTTP 403');
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(299999);
    expect(send).toHaveBeenCalledTimes(1);
});

it('does not overwrite a recalibrated record or use a cleared key when a refresh is pending', async () => {
    let finish!: (response: Response) => void;
    send.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    billing.scheduleOpenAiBillingRefresh();
    await vi.advanceTimersByTimeAsync(30000);
    billing.saveOpenAiBillingRecord(billing.createOpenAiBillingRecord('90', '2026-12-03', 'org-new', Date.now()));
    finish(costs());
    await vi.advanceTimersByTimeAsync(1);
    expect(billing.loadOpenAiBillingRecord()?.balance).toBe(90);
    expect(billing.loadOpenAiBillingRecord()?.spent).toBeNull();
    billing.scheduleOpenAiBillingRefresh();
    billing.saveOpenAiBillingAdminKey('');
    await vi.advanceTimersByTimeAsync(300000);
    expect(send).toHaveBeenCalledTimes(1);
});
