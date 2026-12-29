import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasRustProxyFetchBackend, isTauriEnvironment } from '../tauriProxy';
import { fetchSoonAccountBalance, parseSoonAccountBalance, resolveSoonBalanceToken, soonAccountApiOrigin } from '../platformApi';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../tauriProxy', () => ({ hasRustProxyFetchBackend: vi.fn(), isTauriEnvironment: vi.fn(() => false) }));

const accountBalance = { object: 'account_balance', unit: 'credits', balance: 125.5 };

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasRustProxyFetchBackend).mockReturnValue(false);
    vi.mocked(isTauriEnvironment).mockReturnValue(false);
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('Soon account balance', () => {
    it('keeps the documented API host and leaves credits unscaled', () => {
        expect(soonAccountApiOrigin('https://soonstudio.ai')).toBe('https://api.soonstudio.ai');
        expect(soonAccountApiOrigin('https://api-hk.soonstudio.ai/v1')).toBe('https://api-hk.soonstudio.ai');
        expect(parseSoonAccountBalance(accountBalance)).toBe(125.5);
        expect(parseSoonAccountBalance({ object: 'token_usage', total_available: 75 })).toBeNull();
    });

    it('uses a query token or ordinary key and skips the integration token', () => {
        expect(resolveSoonBalanceToken([
            'sk-soon-integration_fixture',
            'sk-soon_group-abcdefghijklmnop',
            'Bearer sk-soon-query_readonly',
        ])).toBe('sk-soon-query_readonly');
        expect(resolveSoonBalanceToken([
            'sk-soon-integration_fixture',
            'sk-soon-default-abcdefghijklmnop',
        ])).toBe('sk-soon-default-abcdefghijklmnop');
        expect(resolveSoonBalanceToken(['sk-soon-integration_fixture'])).toBe('');
    });

    it('calls GET /v1/account/balance with the balance credential only', async () => {
        vi.stubGlobal('window', { dispatchEvent: vi.fn() });
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(accountBalance), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(fetchSoonAccountBalance('https://api-us.soonstudio.ai/v1', 'sk-soon_group-abcdefghijklmnop')).resolves.toBe(125.5);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('/api/platform-proxy/v1/account/balance');
        expect(init.method).toBe('GET');
        const headers = new Headers(init.headers);
        expect(headers.get('authorization')).toBe('Bearer sk-soon_group-abcdefghijklmnop');
        expect(headers.get('x-soonstudio-user-id')).toBeNull();
        expect(headers.get('new-api-user')).toBeNull();
        expect(headers.get('x-platform-proxy-target')).toBe('https://api-us.soonstudio.ai');
    });
});
