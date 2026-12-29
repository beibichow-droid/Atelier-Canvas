import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenAiBillingRecord, fetchOpenAiCosts, loadOpenAiBillingRecord, openAiEstimatedBalance, saveOpenAiBillingRecord } from '../openAiBilling';
import { fetchWithTauriProxy } from '../tauriProxy';

vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
const fetchMock = vi.mocked(fetchWithTauriProxy);
const now = Date.parse('2026-11-11T07:00:00Z');
const response = (values: number[], has_more = false, next_page: string | null = null) => new Response(JSON.stringify({
    data: [{ results: values.map(value => ({ amount: { value, currency: 'usd' } })) }], has_more, next_page,
}));

beforeEach(() => {
    fetchMock.mockReset();
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
});
afterEach(() => vi.unstubAllGlobals());

describe('OpenAI billing estimates', () => {
    it('keeps manual records distinct from queried estimates, resets on calibration and stops at expiry', () => {
        expect(loadOpenAiBillingRecord()).toBeNull();
        const record = createOpenAiBillingRecord('72', '2026-12-03', 'org-test', now);
        saveOpenAiBillingRecord(record);
        expect(loadOpenAiBillingRecord()).toEqual(record);
        expect(openAiEstimatedBalance(record, now)).toBeNull();
        expect(openAiEstimatedBalance({ ...record, spent: 2.75 }, now)).toBe(69.25);
        expect(openAiEstimatedBalance({ ...record, spent: 90 }, now)).toBe(0);
        expect(openAiEstimatedBalance({ ...record, spent: -1 }, now)).toBe(72);
        expect(openAiEstimatedBalance({ ...record, spent: 2 }, new Date('2026-12-03T00:00:00').getTime())).toBeNull();
        const recalibrated = createOpenAiBillingRecord('200', '2027-01-03', 'org-new', now + 1000);
        expect(recalibrated.spent).toBeNull();
        expect(recalibrated.recordedAt).toBe(now + 1000);
        saveOpenAiBillingRecord(null);
        expect(loadOpenAiBillingRecord()).toBeNull();
    });

    it.each([
        ['', '2026-12-03', 'org-test'], ['-1', '2026-12-03', 'org-test'], ['Infinity', '2026-12-03', 'org-test'],
        ['72', '', 'org-test'], ['72', '2026-13-03', 'org-test'], ['72', '2027-02-30', 'org-test'],
        ['72', '2026-11-10', 'org-test'], ['72', '2026-12-03', 'invalid'],
    ])('rejects invalid calibration (%s, %s, %s)', (balance, expiry, org) => {
        expect(() => createOpenAiBillingRecord(balance, expiry, org, now)).toThrow();
    });

    it('reads every costs page at the official endpoint using the separate admin key and fixed time window', async () => {
        fetchMock.mockResolvedValueOnce(response([1.25, 2], true, 'page-two')).mockResolvedValueOnce(response([0.25]));
        expect(await fetchOpenAiCosts(' admin-secret ', 'org-test', now, now + 120000)).toBe(3.5);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        for (const [target, init] of fetchMock.mock.calls) {
            const url = new URL(target);
            expect(url.origin + url.pathname).toBe('https://api.openai.com/v1/organization/costs');
            expect(url.searchParams.get('start_time')).toBe(String(now / 1000));
            expect(url.searchParams.get('end_time')).toBe(String(now / 1000 + 120));
            expect(url.searchParams.has('project_ids')).toBe(false);
            expect(init?.method).toBe('GET');
            expect(init?.headers).toEqual({ Authorization: 'Bearer admin-secret', 'OpenAI-Organization': 'org-test' });
        }
        expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('page')).toBe('page-two');
    });

    it('returns zero only for a successful empty result, rejects malformed currency and pagination', async () => {
        fetchMock.mockResolvedValueOnce(response([]));
        expect(await fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).toBe(0);
        for (const payload of [
            { data: [] },
            { data: [{ results: [{ amount: { value: 1, currency: 'eur' } }] }], has_more: false },
            { data: [{ results: [{ amount: { value: null, currency: 'usd' } }] }], has_more: false },
            { data: [], has_more: true, next_page: null },
        ]) {
            fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload)));
            await expect(fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).rejects.toThrow();
        }
        fetchMock.mockImplementation(async () => response([1], true, 'same-page'));
        await expect(fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).rejects.toThrow('分页');
    });

    it('does not treat permission errors or a failed later page as zero spend or overwrite saved results', async () => {
        const record = { ...createOpenAiBillingRecord('72', '2026-12-03', 'org-test', now), spent: 2, checkedAt: now + 1000 };
        saveOpenAiBillingRecord(record);
        fetchMock.mockResolvedValueOnce(new Response('secret upstream detail', { status: 403 }));
        await expect(fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).rejects.toThrow('未获授权');
        fetchMock.mockResolvedValueOnce(response([2], true, 'page-two')).mockResolvedValueOnce(new Response('', { status: 500 }));
        await expect(fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).rejects.toThrow('HTTP 500');
        expect(loadOpenAiBillingRecord()).toEqual(record);
    });

    it('distinguishes authentication failures and retains permission details without exposing keys', async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Incorrect API key: sk-proj-secret' } }), { status: 401 }));
        const error = await fetchOpenAiCosts('sk-proj-secret', 'org-test', now, now + 60000).catch(e => e);
        expect(error.message).toContain('HTTP 401');
        expect(error.message).toContain('Admin keys');
        expect(error.message).not.toContain('sk-proj-secret');
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'Missing scopes: api.usage.read' } }), { status: 403 }));
        await expect(fetchOpenAiCosts('admin', 'org-test', now, now + 60000)).rejects.toThrow('api.usage.read');
    });

    it('notifies the balance badge when the record is saved or cleared', () => {
        const dispatchEvent = vi.fn();
        vi.stubGlobal('window', { dispatchEvent });
        saveOpenAiBillingRecord(createOpenAiBillingRecord('72', '2026-12-03', '', now));
        saveOpenAiBillingRecord(null);
        expect(dispatchEvent).toHaveBeenCalledTimes(2);
        expect(dispatchEvent.mock.calls[0][0].type).toBe('qiaodoumayi-openai-billing-changed');
    });
});
