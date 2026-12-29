import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { deleteSavedApiKey } from '../deleteSavedApiKey';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { apiConfigManager } from '../../config';
import { API_PROVIDERS_STORAGE_KEY, normalizeProvider } from '../../features/apiAccess/providerConfig';
import { loadPlatformGroupTokens, savePlatformGroupTokens, syncPlatformGroupTokens } from '../platformGroupTokens';
import { platformApiFetch } from '../platformApi';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';
import { syncCustomModelTemplates } from '../../config/customModelTemplates';
import {
    loadSavedApiKeys, SAVED_API_KEYS_STORAGE_KEY, DELETED_API_KEY_IDS_STORAGE_KEY,
    resolveModelConfigApiKey, platformGroupForSavedApiKey,
} from '../savedApiKeys';

vi.mock('../../config', () => ({ apiConfigManager: {
    getConfigs: vi.fn(), updateConfigs: vi.fn(), getGlobalApiKey: vi.fn(), setGlobalApiKey: vi.fn(),
    getJimengSuperResApiKey: vi.fn(), setJimengSuperResApiKey: vi.fn(),
} }));
vi.mock('../apiSettingsDiskCache', () => ({ scheduleApiSettingsDiskSync: vi.fn() }));
vi.mock('../platformApi', () => ({ platformApiFetch: vi.fn() }));

const key = 'sk-deleted-token-for-test-only';
const removed = { id: 'platform-group-default', key, label: 'default', color: '#fff' };
const retained = { id: 'user-other', key: 'sk-retained-token-for-test-only', label: 'other', color: '#fff', textColor: '#374151' };
const token = { group: 'default', key, tokenId: 10, name: 'qdm-default', updatedAt: 1 };
let store: Map<string, string>;

beforeEach(() => {
    vi.clearAllMocks();
    store = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
    });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([removed, { ...removed, id: 'duplicate' }, retained]));
    savePlatformGroupTokens([token]);
    vi.mocked(apiConfigManager.getConfigs).mockReturnValue([
        { id: 'bound', key, savedApiKeyId: removed.id },
        { id: 'copied', key }, { id: 'other', key: retained.key },
    ] as any);
    vi.mocked(apiConfigManager.getGlobalApiKey).mockReturnValue(key);
    vi.mocked(apiConfigManager.getJimengSuperResApiKey).mockReturnValue(key);
    store.set(API_PROVIDERS_STORAGE_KEY, JSON.stringify([{ id: 'provider', key }]));
    store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
        comfly: { baseUrl: 'https://ai.comfly.org', globalApiKey: key, modelKeys: { dormant: { key, savedApiKeyId: removed.id } } },
        t8star: { baseUrl: 'https://ai.t8star.org', globalApiKey: retained.key, modelKeys: {} },
    }));
});
afterEach(() => { syncCustomModelTemplates([]); vi.unstubAllGlobals(); });

describe('deleteSavedApiKey', () => {
    it('removes group tokens and duplicate keys, clears active credentials, and keeps unrelated keys', () => {
        deleteSavedApiKey(removed);
        expect(loadSavedApiKeys()).toEqual([retained]);
        expect(loadPlatformGroupTokens()).toEqual([]);
        expect(apiConfigManager.setGlobalApiKey).toHaveBeenCalledWith('');
        expect(apiConfigManager.setJimengSuperResApiKey).toHaveBeenCalledWith('');
        expect(apiConfigManager.updateConfigs).toHaveBeenCalledWith([
            { id: 'bound', key: '', savedApiKeyId: removed.id },
            { id: 'copied', key: '', savedApiKeyId: removed.id },
            { id: 'other', key: retained.key },
        ]);
        expect(JSON.parse(store.get(API_PROVIDERS_STORAGE_KEY)!)[0].key).toBe('');
        expect([...store.values()].join('\n')).not.toContain(key);
        expect(JSON.parse(store.get(DELETED_API_KEY_IDS_STORAGE_KEY)!)).toContain('duplicate');
    });

    it('blocks old node/model selections instead of falling back to another key', () => {
        deleteSavedApiKey(removed);
        expect(resolveNodeApiKey(key, retained.key, undefined, { platformGroup: 'default' })).toBe('');
        expect(resolveNodeApiKey(key, retained.key, undefined, { platformGroup: platformGroupForSavedApiKey('duplicate') })).toBe('');
        expect(resolveNodeApiKey(key, retained.key, removed.id, { platformGroup: '__model_key__' })).toBe('');
        expect(resolveModelConfigApiKey({ key, savedApiKeyId: removed.id }, retained.key)).toBe('');
        expect(resolveNodeApiKey('', '', undefined, { platformGroup: platformGroupForSavedApiKey(retained.id) })).toBe(retained.key);
        savePlatformGroupTokens([{ ...token, group: 'origin', key: retained.key }]);
        expect(resolveNodeApiKey('', retained.key, removed.id)).toBe('');
        expect(resolveNodeApiKey('', retained.key, removed.id, { platformGroup: 'origin' })).toBe(retained.key);
    });

    it('blocks stale custom provider credentials and supports repeated deletion without touching another global key', () => {
        vi.mocked(apiConfigManager.getGlobalApiKey).mockReturnValue(retained.key);
        syncCustomModelTemplates([{
            id: 'custom-deleted-provider', isCustom: true, provider: 'Test', apiProviderId: 'provider',
            type: 'Image', modelName: 'test-image', url: 'https://example.test', key,
        }]);
        deleteSavedApiKey(removed);
        deleteSavedApiKey(removed);
        expect(resolveNodeApiKey(key, retained.key, undefined, { modelId: 'custom-deleted-provider' })).toBe('');
        expect(apiConfigManager.setGlobalApiKey).not.toHaveBeenCalled();
        expect(loadSavedApiKeys()).toEqual([retained]);
        const restored = normalizeProvider({ id: 'provider', name: 'Test', kind: 'openai', url: 'https://example.test',
            key: retained.key, savedApiKeyId: removed.id, enabled: true, modelsPath: '/v1/models' });
        store.set(API_PROVIDERS_STORAGE_KEY, JSON.stringify([restored]));
        expect(resolveNodeApiKey(key, '', undefined, { modelId: 'custom-deleted-provider' })).toBe(retained.key);
    });

    it('does not resurrect a deletion from a late sync or an old storage snapshot', async () => {
        deleteSavedApiKey(removed);
        savePlatformGroupTokens([token]);
        expect(loadPlatformGroupTokens()).toEqual([]);
        store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([token]));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([removed, retained]));
        expect(loadPlatformGroupTokens()).toEqual([]);
        expect(loadSavedApiKeys()).toEqual([retained]);
        vi.mocked(platformApiFetch).mockImplementation(async ({ path }: any) => {
            if (path.startsWith('/api/token/')) return { success: true, data: { items: [{ ...token, id: 10 }] } } as any;
            return { success: true, data: [], usable_group: { default: 'default' } } as any;
        });
        const result = await syncPlatformGroupTokens({ baseUrl: 'https://example.test', userId: '1', systemToken: 'test' }, { syncFromPlatform: true });
        expect(result.items).toEqual([]);
        expect(loadSavedApiKeys()).toEqual([retained]);
        expect(vi.mocked(platformApiFetch).mock.calls.some(([args]) => args.method === 'POST')).toBe(false);
    });
});
