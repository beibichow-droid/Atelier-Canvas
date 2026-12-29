import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { platformApiFetch } from '../platformApi';
import { hasRustProxyFetchBackend, isTauriEnvironment } from '../tauriProxy';
import { loadPlatformGroupTokens, refreshPricingCacheFromPlatform, syncPlatformGroupTokens } from '../platformGroupTokens';
import { DELETED_API_KEY_IDS_STORAGE_KEY, loadSavedApiKeys, SAVED_API_KEYS_STORAGE_KEY } from '../savedApiKeys';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../tauriProxy', () => ({ hasRustProxyFetchBackend: vi.fn(), isTauriEnvironment: vi.fn(() => false) }));
vi.mock('../apiSettingsDiskCache', () => ({ scheduleApiSettingsDiskSync: vi.fn() }));

const auth = { baseUrl: 'https://api.soonstudio.ai/v1', userId: 'fixture-account', systemToken: 'sk-soon-integration_fixture' };
const keyFor = (group: string) => `sk-soon_fixture-${group}-abcdefghijklmnop`;
const row = (group: string) => ({
    group: { id: group, label_zh: `${group} label` },
    key: { id: '9007199254740993123', name: group, status: 'enabled', apiKeyMasked: 'sk-soon_***' },
    apiKey: keyFor(group), needsRotation: false,
});
const payload = () => ({ ok: true, createdCount: 1, existingCount: 1, unavailableCount: 0, data: [row('default'), row('origin')] });
const catalog = { modelGroups: { fixture: ['default'] }, pricing: { groups: { default: 1 }, models: { fixture: { groupPricing: { default: { quotaType: 1, modelPrice: 0.18 } } } } } };
const response = (url: unknown, body: unknown) => new Response(JSON.stringify(String(url).includes('catalog-overrides') ? catalog : body), { status: 200 });
let store: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    store = new Map([
        ['qiaodoumayi_global_base_url', auth.baseUrl],
        ['qiaodoumayi_platform_user_id', auth.userId],
        ['qiaodoumayi_platform_system_token', auth.systemToken],
    ]);
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
        removeItem: (key: string) => { store.delete(key); },
    });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.mocked(hasRustProxyFetchBackend).mockReturnValue(false);
    vi.mocked(isTauriEnvironment).mockReturnValue(false);
    fetchMock = vi.fn(async (url: unknown) => response(url, payload()));
    vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('Soon public group integration', () => {
    it('uses the documented management endpoint and imports raw apiKey values into existing storage', async () => {
        const result = await syncPlatformGroupTokens(auth, { syncFromPlatform: true, canvasModelNames: ['unrelated-model'] });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('/api/platform-proxy/api/integrations/public-group-keys/sync');
        expect(init.method).toBe('POST');
        expect(init.body).toBe('{}');
        const headers = new Headers(init.headers);
        expect(headers.get('authorization')).toBe(`Bearer ${auth.systemToken}`);
        expect(headers.get('x-soonstudio-user-id')).toBe(auth.userId);
        expect(headers.get('new-api-user')).toBeNull();
        expect(headers.get('x-platform-proxy-target')).toBe('https://soonstudio.ai');
        expect(result.createdCount).toBe(1);
        expect(result.canvasReady).toBe(2);
        expect(result.items.map(item => [item.group, item.key, item.tokenId])).toEqual([
            ['default', keyFor('default'), undefined], ['origin', keyFor('origin'), undefined],
        ]);
        expect(loadSavedApiKeys().map(item => [item.id, item.key, item.endpointId])).toEqual([
            ['platform-group-default', keyFor('default'), 'soonstudio'],
            ['platform-group-origin', keyFor('origin'), 'soonstudio'],
        ]);
        expect(JSON.parse(store.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)!).soonstudio.platform.groupTokens).toHaveLength(2);
        expect(store.get(SAVED_API_KEYS_STORAGE_KEY)).not.toContain(auth.systemToken);
    });

    it('creates missing public group keys only when generating, using the documented empty body', async () => {
        await syncPlatformGroupTokens(auth, { syncFromPlatform: false });
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(init.method).toBe('POST');
        expect(init.body).toBe('{}');
    });

    it('refreshes rotated keys without duplicating groups and preserves manual keys and other channels', async () => {
        const other = { baseUrl: 'https://ai.comfly.org', globalApiKey: 'other-key', modelKeys: {}, knownKeys: [] };
        store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({ comfly: other }));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'manual', key: 'manual-fixture-key-abcdefghijklmnop', label: 'Manual', color: '#fff' }]));
        await syncPlatformGroupTokens(auth);
        fetchMock.mockImplementation(async (url: unknown) => response(url, { ...payload(), createdCount: 0,
            data: [row('default'), { ...row('origin'), apiKey: `${keyFor('origin')}-rotated` }],
        }));
        const result = await syncPlatformGroupTokens(auth, { syncFromPlatform: true });
        expect(result.createdCount).toBe(0);
        expect(result.skippedExisting).toEqual(['default']);
        expect(result.imported).toEqual(['origin']);
        expect(loadPlatformGroupTokens()).toHaveLength(2);
        expect(loadPlatformGroupTokens().find(item => item.group === 'origin')?.key).toBe(`${keyFor('origin')}-rotated`);
        expect(loadSavedApiKeys()).toHaveLength(3);
        expect(JSON.parse(store.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)!).comfly).toEqual(other);
    });

    it('does not restore locally deleted groups or import unavailable or masked keys', async () => {
        store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['platform-group-origin']));
        fetchMock.mockImplementation(async (url: unknown) => response(url, { ...payload(), data: [
            row('default'), row('origin'), { ...row('rotation'), apiKey: null, needsRotation: true },
            { ...row('masked'), apiKey: 'sk-soon_***************' },
            { ...row('disabled'), key: { status: 'disabled' } },
        ] }));
        const result = await syncPlatformGroupTokens(auth);
        expect(result.items.map(item => item.group)).toEqual(['default']);
        expect(result.failed.map(item => item.group)).toEqual(['rotation', 'masked', 'disabled']);
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['platform-group-default']);
    });

    it('keeps saved group keys when Soon returns null apiKey and needsRotation', async () => {
        const savedAt = 1_700_000_000_000;
        store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([
            { group: 'default', key: keyFor('default'), name: 'default', updatedAt: savedAt },
            { group: 'origin', key: keyFor('origin'), name: 'origin', updatedAt: savedAt },
        ]));
        fetchMock.mockImplementation(async (url: unknown) => response(url, {
            ok: true, createdCount: 1, existingCount: 2, unavailableCount: 2,
            data: [
                { ...row('default'), apiKey: null, needsRotation: true },
                { ...row('origin'), apiKey: null, needsRotation: true },
                row('fresh'),
            ],
        }));
        const result = await syncPlatformGroupTokens(auth, { syncFromPlatform: true });
        expect(result.failed).toEqual([]);
        expect(result.skippedExisting).toEqual(['default', 'origin']);
        expect(result.imported).toEqual(['fresh']);
        expect(loadPlatformGroupTokens().map(item => [item.group, item.key, item.updatedAt])).toEqual([
            ['default', keyFor('default'), savedAt],
            ['fresh', keyFor('fresh'), expect.any(Number)],
            ['origin', keyFor('origin'), savedAt],
        ]);
        expect(loadSavedApiKeys().map(item => [item.id, item.key])).toEqual([
            ['platform-group-default', keyFor('default')],
            ['platform-group-fresh', keyFor('fresh')],
            ['platform-group-origin', keyFor('origin')],
        ]);
    });

    it('still rejects a Soon sync that returns no secret when nothing is saved locally', async () => {
        fetchMock.mockImplementation(async (url: unknown) => response(url, {
            ok: true, createdCount: 0, unavailableCount: 2,
            data: [
                { ...row('default'), apiKey: null, needsRotation: true },
                { ...row('origin'), apiKey: null, needsRotation: true },
            ],
        }));
        await expect(syncPlatformGroupTokens(auth)).rejects.toThrow('Soon 未返回可用的分组密钥');
        expect(store.has('qiaodoumayi_platform_group_tokens')).toBe(false);
    });

    it.each(['account', 'channel', 'abort'])('rejects a late response after %s changes', async change => {
        const controller = new AbortController();
        fetchMock.mockImplementation(async () => {
            if (change === 'account') store.set('qiaodoumayi_platform_user_id', 'another-account');
            if (change === 'channel') store.set('qiaodoumayi_global_base_url', 'https://ai.comfly.org');
            if (change === 'abort') controller.abort();
            return new Response(JSON.stringify(payload()));
        });
        await expect(syncPlatformGroupTokens(auth, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(store.has('qiaodoumayi_platform_group_tokens')).toBe(false);
        expect(store.has(SAVED_API_KEYS_STORAGE_KEY)).toBe(false);
    });

    it.each([
        { ok: false, message: '集成令牌已过期' },
        { ok: true, data: 'invalid' },
        { ok: true, data: [] },
    ])('preserves local data when the response is unsuccessful or empty: %j', async response => {
        await syncPlatformGroupTokens(auth);
        const groups = store.get('qiaodoumayi_platform_group_tokens');
        const saved = store.get(SAVED_API_KEYS_STORAGE_KEY);
        fetchMock.mockImplementation(async () => new Response(JSON.stringify(response)));
        await expect(syncPlatformGroupTokens(auth)).rejects.toThrow();
        expect(store.get('qiaodoumayi_platform_group_tokens')).toBe(groups);
        expect(store.get(SAVED_API_KEYS_STORAGE_KEY)).toBe(saved);
    });

    it('refreshes Soon prices from the public catalog without account authentication', async () => {
        expect((await refreshPricingCacheFromPlatform(auth.baseUrl, auth))?.source).toBe('soonstudio');
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toContain('/api/web/catalog-overrides');
        expect(new Headers(init.headers).get('authorization')).toBeNull();
        expect(new Headers(init.headers).get('x-soonstudio-user-id')).toBeNull();
    });

    it('propagates Soon expiry errors through direct fetch without treating them as successful text', async () => {
        vi.stubGlobal('window', undefined);
        fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ok: false, message: '集成令牌已过期' })));
        await expect(syncPlatformGroupTokens(auth)).rejects.toThrow('集成令牌已过期');
        const [url] = fetchMock.mock.calls[0] as unknown as [string];
        expect(url).toBe('https://soonstudio.ai/api/integrations/public-group-keys/sync');
        expect(store.has('qiaodoumayi_platform_group_tokens')).toBe(false);
    });

    it('passes Soon authentication through the native transport', async () => {
        vi.mocked(hasRustProxyFetchBackend).mockReturnValue(true);
        vi.mocked(isTauriEnvironment).mockReturnValue(true);
        vi.mocked(invoke).mockImplementation(async (_command, args: any) => JSON.stringify(args.args.url.includes('catalog-overrides') ? catalog : payload()));
        store.set('qiaodoumayi_platform_system_token', `Bearer ${auth.systemToken}`);
        const result = await syncPlatformGroupTokens({ ...auth, systemToken: `Bearer ${auth.systemToken}` });
        expect(result.items).toHaveLength(2);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(invoke).toHaveBeenCalledWith('proxy_fetch', expect.objectContaining({ args: expect.objectContaining({
            url: 'https://soonstudio.ai/api/integrations/public-group-keys/sync',
            method: 'POST', body: '{}', headers: {
                'Content-Type': 'application/json', Authorization: `Bearer ${auth.systemToken}`, 'X-SoonStudio-User-Id': auth.userId,
            },
        }) }));
    });

    it('keeps New API authentication for other platforms, including lookalike domains', async () => {
        for (const baseUrl of ['https://ai.comfly.org', 'https://ai.t8star.org', 'https://soonstudio.ai.attacker.invalid']) {
            await platformApiFetch({ auth: { ...auth, baseUrl }, path: '/api/token/' });
            const [, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
            const headers = new Headers(init.headers);
            expect(headers.get('new-api-user')).toBe(auth.userId);
            expect(headers.get('x-soonstudio-user-id')).toBeNull();
        }
    });
});
