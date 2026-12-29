import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from './api.types';
import type { ApiConfigManager } from './api.manager';
import { API_ENDPOINT_WILL_CHANGE_EVENT, clearEndpointConnectionKey, ENDPOINT_CONNECTIONS_STORAGE_KEY, loadEndpointConnections, sharedEndpointId } from './endpointConnections';
import { DELETED_API_KEY_IDS_STORAGE_KEY, SAVED_API_KEYS_STORAGE_KEY } from '../utils/savedApiKeys';

vi.mock('./api.constants', async importOriginal => ({ ...await importOriginal<typeof import('./api.constants')>(),
    DEFAULT_API_CONFIGS: ['shared', 'inherited', 'independent'].map(id => ({ id, type: 'Chat', provider: 'Test', modelName: `wire-${id}`, key: '', url: id === 'independent' ? 'https://api.deepseek.com' : 'https://ai.comfly.org', followGlobalBaseUrl: true })),
}));
vi.mock('../utils/cacheDirLocalStorage', () => ({ getDiskMirroredValue: () => undefined, isDiskLsMarker: (value: string) => value === '__QDMY_DISK_V1__' }));
vi.mock('../utils/localStorageShortCache', () => ({ readLocalStorageCached: (key: string) => localStorage.getItem(key) }));

const model = (id: string, patch: Partial<ApiConfig> = {}): ApiConfig => ({ id, type: 'Chat', provider: 'Test', modelName: `wire-${id}`, url: 'https://ai.comfly.org', key: '', followGlobalBaseUrl: true, ...patch });
let store: Map<string, string>;
let manager: ApiConfigManager;
let ManagerClass: typeof import('./api.manager').ApiConfigManager;
let events: EventTarget;

beforeEach(async () => {
    store = new Map();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
    events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    ({ ApiConfigManager: ManagerClass } = await import('./api.manager'));
    manager = new ManagerClass();
    manager.updateConfigs([
        model('shared'), model('inherited'),
        model('independent', { url: 'https://api.deepseek.com', key: 'official-key' }),
        model('custom-fixed', { isCustom: true, url: 'https://provider.invalid/v1', key: 'provider-key', followGlobalBaseUrl: false }),
    ]);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Comfly and T8 connection profiles', () => {
    it('shows only the active platform synced keys while retaining manual keys', async () => {
        const { loadSavedApiKeys } = await import('../utils/savedApiKeys');
        manager.setGlobalApiKey('comfly-global');
        const manual = { id: 'manual', key: 'manual-key', label: 'My key', color: '#fff' };
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            manual,
            { id: 'platform-group-current', key: 'comfly-current', label: 'current', endpointId: 'comfly' },
            { id: 'platform-group-foreign', key: 't8-foreign', label: 'foreign', endpointId: 't8star' },
        ]));
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual', 'platform-group-current']);
        const { readPlatformEndpointState } = await import('../utils/platformEndpointState');
        expect(readPlatformEndpointState().savedKeys.map(item => item.id)).toEqual(['platform-group-current']);
        expect(loadSavedApiKeys().find(item => item.id === 'platform-group-current')).toMatchObject({ endpointId: 'comfly' });
        manager.switchEndpoint('t8star');
        manager.setGlobalApiKey('legacy-t8-key');
        manager.switchEndpoint('comfly');
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { ...manual, key: 'legacy-t8-key' },
            { id: 'platform-group-current', key: 'comfly-current', label: 'current', endpointId: 'comfly' },
            { id: 'platform-group-legacy', key: 'legacy-t8-key', label: 'legacy foreign row' },
        ]));
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual', 'platform-group-current']);
    });

    it('restores the active platform from its persisted profile when compatibility fields are missing at startup', async () => {
        const { savePlatformAuth, readPlatformEndpointState, persistPlatformEndpointState } = await import('../utils/platformEndpointState');
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        const key = 'sk-comfly-group-abcdefghijklmnopqrstuvwxyz';
        store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([{ group: 'default', key, name: 'default', updatedAt: 1 }]));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'platform-group-default', key, label: 'default' }]));
        store.set('qiaodoumayi_platform_user_self_cache', JSON.stringify({ name: 'comfly', quota: 123 }));
        persistPlatformEndpointState();
        for (const name of ['system_token', 'user_id', 'group_tokens', 'user_self_cache']) store.delete(`qiaodoumayi_platform_${name}`);
        store.set(SAVED_API_KEYS_STORAGE_KEY, '[]');
        manager = new ManagerClass();
        expect(readPlatformEndpointState()).toMatchObject({ userId: 'comfly-user', systemToken: 'comfly-system', userSelf: { quota: 123 }, groupTokens: [{ group: 'default', key }] });
        expect(manager.getGlobalBaseUrl()).toBe('https://ai.comfly.org');
    });

    it('preserves a manual key with the same value when importing platform keys', async () => {
        const { savePlatformAuth } = await import('../utils/platformEndpointState');
        const { syncPlatformGroupTokens } = await import('../utils/platformGroupTokens');
        const { loadSavedApiKeys } = await import('../utils/savedApiKeys');
        const platformApi = await import('../utils/platformApi');
        const key = 'sk-comfly-group-abcdefghijklmnopqrstuvwxyz';
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'manual', key, label: 'Manual', color: '#fff' }]));
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        vi.spyOn(platformApi, 'platformApiFetch').mockImplementation(async ({ path }) => {
            if (path === '/api/pricing') return { success: true, data: [], usable_group: { default: 'default' }, group_ratio: { default: 1 } };
            if (path === '/api/user/self/groups') return { success: true, data: { default: 'default' } };
            if (path === '/api/token/batch/keys') return { success: true, data: { keys: { 7: key } } };
            return { success: true, data: { items: [{ id: 7, group: 'default', name: 'qdm-default' }], total: 1 } };
        });
        await syncPlatformGroupTokens({ baseUrl: manager.getGlobalBaseUrl(), userId: 'comfly-user', systemToken: 'comfly-system' }, { syncFromPlatform: true });
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual', 'platform-group-default']);
        expect(loadSavedApiKeys()[1]).toMatchObject({ endpointId: 'comfly' });
        manager.switchEndpoint('t8star');
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual']);
        manager.switchEndpoint('comfly');
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual', 'platform-group-default']);
        manager.switchEndpoint('t8star');
        manager.switchEndpoint('comfly');
        manager = new ManagerClass();
        expect(loadSavedApiKeys().map(item => item.id)).toEqual(['manual', 'platform-group-default']);
    });

    it('waits for the disk profile to hydrate before updating it and restores the active platform afterward', async () => {
        const { savePlatformAuth, readPlatformEndpointState, persistPlatformEndpointState } = await import('../utils/platformEndpointState');
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        const snapshot = store.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)!;
        store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, '__QDMY_DISK_V1__');
        store.delete('qiaodoumayi_platform_system_token');
        store.delete('qiaodoumayi_platform_user_id');
        manager = new ManagerClass();
        persistPlatformEndpointState();
        expect(store.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)).toBe('__QDMY_DISK_V1__');
        store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, snapshot);
        manager.reloadFromStorage();
        expect(readPlatformEndpointState()).toMatchObject({ userId: 'comfly-user', systemToken: 'comfly-system' });
    });

    it('restores platform accounts, equal group IDs, pricing and balance with their own channel', async () => {
        const { savePlatformAuth, persistPlatformEndpointState, readPlatformEndpointState } = await import('../utils/platformEndpointState');
        const { resolveNodeApiKey } = await import('../utils/nodeApiKeyResolver');
        const savedId = 'platform-group-default';
        for (const [id, prefix] of [['comfly', 'comfly'], ['t8star', 't8'], ['soonstudio', 'soon']]) {
            manager.switchEndpoint(id);
            expect(readPlatformEndpointState().systemToken).toBe('');
            savePlatformAuth({ userId: `${prefix}-user`, systemToken: `${prefix}-system` });
            const key = `sk-${prefix}-group-abcdefghijklmnopqrstuvwxyz`;
            store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([{ group: 'default', key, name: 'default', updatedAt: 1 }]));
            store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: savedId, key, label: 'default' }, { id: 'user-key', key: 'independent-key' }]));
            store.set('qiaodoumayi_platform_pricing_cache_v1', JSON.stringify({ models: [], allGroups: ['default'], groupRatio: { default: prefix.length } }));
            store.set('qiaodoumayi_platform_user_self_cache', JSON.stringify({ name: prefix, quota: prefix.length }));
            manager.updateConfig('shared', { key, savedApiKeyId: savedId });
            persistPlatformEndpointState();
        }
        manager = new ManagerClass();
        for (const [id, prefix] of [['comfly', 'comfly'], ['t8star', 't8'], ['soonstudio', 'soon']]) {
            manager.switchEndpoint(id);
            const state = readPlatformEndpointState();
            expect(state).toMatchObject({ userId: `${prefix}-user`, systemToken: `${prefix}-system`, userSelf: { name: prefix, quota: prefix.length }, pricing: { groupRatio: { default: prefix.length } } });
            const key = `sk-${prefix}-group-abcdefghijklmnopqrstuvwxyz`;
            expect(manager.getEffectiveApiKey('shared')).toBe(key);
            expect(resolveNodeApiKey('', '', undefined, { platformGroup: 'default', baseUrl: manager.getGlobalBaseUrl() })).toBe(key);
            expect(JSON.parse(store.get(SAVED_API_KEYS_STORAGE_KEY)!)).toEqual(expect.arrayContaining([{ id: 'user-key', key: 'independent-key' }]));
        }
        manager.switchEndpoint('comfly');
        store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify([savedId]));
        clearEndpointConnectionKey('sk-comfly-group-abcdefghijklmnopqrstuvwxyz', new Set([savedId]));
        manager.updateConfig('shared', { key: '', savedApiKeyId: savedId });
        manager.switchEndpoint('t8star');
        expect(manager.getEffectiveApiKey('shared')).toBe('sk-t8-group-abcdefghijklmnopqrstuvwxyz');
        expect(resolveNodeApiKey('', '', undefined, { platformGroup: 'default', baseUrl: manager.getGlobalBaseUrl() })).toBe('sk-t8-group-abcdefghijklmnopqrstuvwxyz');
        manager.switchEndpoint('comfly');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
    });

    it('rejects pending platform responses after switching away and back or changing auth', async () => {
        const { platformRequestGuard, savePlatformAuth } = await import('../utils/platformEndpointState');
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        const guard = platformRequestGuard({ baseUrl: manager.getGlobalBaseUrl(), userId: 'comfly-user', systemToken: 'comfly-system' });
        guard();
        manager.switchEndpoint('t8star');
        manager.switchEndpoint('comfly');
        expect(guard).toThrow('Platform changed');
        const next = platformRequestGuard({ baseUrl: manager.getGlobalBaseUrl(), userId: 'comfly-user', systemToken: 'comfly-system' });
        savePlatformAuth({ systemToken: 'comfly-new' });
        expect(next).toThrow('Platform changed');
    });

    it('does not persist pricing returned late from the previous platform', async () => {
        const { savePlatformAuth } = await import('../utils/platformEndpointState');
        const { fetchPricingGroups, loadPricingCache } = await import('../utils/platformGroupTokens');
        const platformApi = await import('../utils/platformApi');
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        let release!: (response: unknown) => void;
        vi.spyOn(platformApi, 'platformApiFetch').mockImplementation(() => new Promise(resolve => { release = resolve; }));
        const pending = fetchPricingGroups({ baseUrl: manager.getGlobalBaseUrl(), userId: 'comfly-user', systemToken: 'comfly-system' });
        manager.switchEndpoint('t8star');
        release({ success: true, data: [{ model_name: 'source-model', enable_groups: ['default'] }], group_ratio: { default: 999 } });
        await expect(pending).rejects.toThrow('Platform changed');
        expect(loadPricingCache()).toBeNull();
    });

    it('uses the original platform account when reading old Fal tasks after switching', async () => {
        const { savePlatformAuth } = await import('../utils/platformEndpointState');
        const { listComflyFalTasks } = await import('../utils/comflyFalTask');
        const platformApi = await import('../utils/platformApi');
        savePlatformAuth({ userId: 'comfly-user', systemToken: 'comfly-system' });
        manager.switchEndpoint('t8star');
        savePlatformAuth({ userId: 't8-user', systemToken: 't8-system' });
        const fetch = vi.spyOn(platformApi, 'platformApiFetch').mockResolvedValue({ success: true, data: [] });
        await listComflyFalTasks({ baseUrl: 'https://ai.comfly.org', apiKey: 'old-task-key' });
        expect(fetch).toHaveBeenCalled();
        expect(fetch.mock.calls.every(([request]) => request.auth.systemToken === 'comfly-system' && request.auth.userId === 'comfly-user')).toBe(true);
    });

    it('isolates Soon URL, global and model keys from both existing gateways across reloads', async () => {
        const { resolveNodeApiKey } = await import('../utils/nodeApiKeyResolver');
        manager.setGlobalApiKey('comfly-global');
        manager.updateConfig('shared', { key: 'comfly-model' });
        manager.switchEndpoint('t8star');
        manager.setGlobalApiKey('t8-global');
        manager.updateConfig('shared', { key: 't8-model' });
        manager.switchEndpoint('soonstudio');
        expect(manager.getGlobalBaseUrl()).toBe('https://soonstudio.ai');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
        manager.setGlobalApiKey('soon-global');
        manager.updateConfig('shared', { key: 'soon-model' });
        manager = new ManagerClass();
        for (const [endpoint, key] of [['comfly', 'comfly'], ['t8star', 't8'], ['soonstudio', 'soon']]) {
            manager.switchEndpoint(endpoint);
            expect(manager.getGlobalApiKey()).toBe(`${key}-global`);
            expect(manager.getEffectiveApiKey('shared')).toBe(`${key}-model`);
            for (const stale of ['comfly', 't8', 'soon'].filter(value => value !== key)) {
                expect(resolveNodeApiKey(`${stale}-model`, `${stale}-global`, undefined, {
                    modelId: 'shared', baseUrl: manager.getGlobalBaseUrl(), platformGroup: '__model_key__',
                })).toBe(`${key}-model`);
            }
        }
        manager.setGlobalBaseUrl('https://api.soonstudio.ai/v1');
        manager.switchEndpoint('comfly');
        manager.switchEndpoint('soonstudio');
        expect(manager.getGlobalBaseUrl()).toBe('https://api.soonstudio.ai/v1');
        expect(manager.getConfigById('independent')?.key).toBe('official-key');
        expect(manager.getConfigById('custom-fixed')?.key).toBe('provider-key');
        expect(sharedEndpointId('https://soonstudio.ai.attacker.invalid')).toBeUndefined();
        expect(sharedEndpointId('https://notsoonstudio.ai')).toBeUndefined();
    });

    it('does not let old node selections or platform group tokens override the destination channel', async () => {
        const { resolveNodeApiKey } = await import('../utils/nodeApiKeyResolver');
        const { platformGroupForSavedApiKey } = await import('../utils/savedApiKeys');
        manager.setGlobalApiKey('comfly-global');
        manager.updateConfig('shared', { key: 'comfly-model', savedApiKeyId: 'comfly-saved' });
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'comfly-saved', key: 'comfly-model' }]));
        store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([{ group: 'default', key: 'sk-comfly-group-abcdefghijklmnopqrstuvwxyz', name: 'default', updatedAt: 1 }]));
        manager.switchEndpoint('t8star');
        manager.setGlobalApiKey('t8-global');
        manager.updateConfig('shared', { key: 't8-model' });
        for (const platformGroup of [undefined, '__auto__', 'default', '__model_key__', platformGroupForSavedApiKey('comfly-saved')]) {
            expect(resolveNodeApiKey('t8-model', 't8-global', 'comfly-saved', {
                modelId: 'shared', modelName: 'wire-shared', baseUrl: manager.getGlobalBaseUrl(), platformGroup,
            })).toBe('t8-model');
        }
        expect(resolveNodeApiKey('comfly-model', 'comfly-global', 'comfly-saved', {
            modelId: 'shared', baseUrl: manager.getGlobalBaseUrl(), modelSavedApiKeyId: 'comfly-saved', platformGroup: 'default',
        })).toBe('t8-model');
        manager.setGlobalApiKey('');
        manager.updateConfig('shared', { key: '' });
        expect(resolveNodeApiKey('', '', 'comfly-saved', { modelId: 'shared', baseUrl: manager.getGlobalBaseUrl() })).toBe('');
        manager.switchEndpoint('comfly');
        expect(resolveNodeApiKey('comfly-model', 'comfly-global', undefined, { modelId: 'shared', baseUrl: manager.getGlobalBaseUrl(), platformGroup: 'default' })).toBe('sk-comfly-group-abcdefghijklmnopqrstuvwxyz');
    });

    it('does not let a saved group ID reused by another gateway overwrite restored model keys', () => {
        const id = 'platform-group-default';
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id, key: 'comfly-key' }]));
        manager.updateConfig('shared', { key: 'comfly-key', savedApiKeyId: id });
        manager.switchEndpoint('t8star');
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id, key: 't8-key' }]));
        manager.updateConfig('shared', { key: 't8-key', savedApiKeyId: id });
        manager.switchEndpoint('comfly');
        expect(manager.getConfigById('shared')?.key).toBe('comfly-key');
        expect(manager.getEffectiveApiKey('shared')).toBe('comfly-key');
        manager.switchEndpoint('t8star');
        expect(manager.getEffectiveApiKey('shared')).toBe('t8-key');
    });

    it('keeps global and model keys separate and leaves a new channel empty', () => {
        manager.setGlobalApiKey('comfly-global');
        manager.updateConfig('shared', { key: 'comfly-model' });
        manager.switchEndpoint('t8star');
        expect(manager.getGlobalApiKey()).toBe('');
        expect(manager.getConfigById('shared')?.key).toBe('');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
        manager.setGlobalApiKey('t8-global');
        manager.updateConfig('shared', { key: 't8-model' });
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalApiKey()).toBe('comfly-global');
        expect(manager.getEffectiveApiKey('shared')).toBe('comfly-model');
        expect(manager.getEffectiveApiKey('inherited')).toBe('comfly-global');
        manager.switchEndpoint('t8star');
        expect(manager.getGlobalApiKey()).toBe('t8-global');
        expect(manager.getConfigById('shared')).toMatchObject({ key: 't8-model', url: 'https://ai.t8star.org', modelName: 'wire-shared' });
        expect(manager.getConfigById('independent')).toMatchObject({ key: 'official-key', url: 'https://api.deepseek.com' });
        expect(manager.getConfigById('custom-fixed')).toMatchObject({ key: 'provider-key', url: 'https://provider.invalid/v1' });
    });

    it('restores per-model saved key selections and cleared keys across reloads', () => {
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'comfly-saved', key: 'comfly-saved-key' }, { id: 't8-saved', key: 't8-saved-key' }]));
        manager.setGlobalApiKey('comfly-global');
        manager.updateConfig('shared', { key: 'comfly-saved-key', savedApiKeyId: 'comfly-saved' });
        manager.switchEndpoint('t8star');
        manager.setGlobalApiKey('t8-global');
        manager.updateConfig('shared', { key: 't8-saved-key', savedApiKeyId: 't8-saved' });
        manager = new ManagerClass();
        manager.switchEndpoint('comfly');
        expect(manager.getConfigById('shared')?.savedApiKeyId).toBe('comfly-saved');
        expect(manager.getEffectiveApiKey('shared')).toBe('comfly-saved-key');
        manager.switchEndpoint('t8star');
        expect(manager.getConfigById('shared')?.savedApiKeyId).toBe('t8-saved');
        manager.updateConfig('shared', { key: '', savedApiKeyId: undefined });
        manager.setGlobalApiKey('');
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalApiKey()).toBe('comfly-global');
        manager.switchEndpoint('t8star');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
        expect(manager.getGlobalApiKey()).toBe('');
    });

    it('remembers each gateway URL and switches keys from either settings URL entry point', () => {
        manager.setGlobalBaseUrl('https://ai.comfly.chat/v1');
        manager.setGlobalApiKey('comfly-global');
        manager.applyGlobalBaseUrlFromPicker('https://ai.t8star.cn/v1');
        expect(manager.getGlobalApiKey()).toBe('');
        manager.setGlobalApiKey('t8-global');
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalBaseUrl()).toBe('https://ai.comfly.chat/v1');
        expect(manager.getGlobalApiKey()).toBe('comfly-global');
        manager.setGlobalBaseUrl('https://ai.t8star.org');
        expect(manager.getGlobalApiKey()).toBe('t8-global');
        expect(manager.getConfigById('shared')?.url).toBe('https://ai.t8star.org');
        manager.switchEndpoint('comfly');
        manager.switchEndpoint('t8star');
        expect(manager.getGlobalBaseUrl()).toBe('https://ai.t8star.org');
    });

    it('commits pending settings edits before taking the source channel snapshot', () => {
        let pending = true;
        events.addEventListener(API_ENDPOINT_WILL_CHANGE_EVENT, () => {
            if (!pending) return;
            pending = false;
            manager.setGlobalApiKey('just-typed-comfly');
            manager.updateConfig('shared', { key: 'just-typed-model-key' });
        });
        manager.switchEndpoint('t8star');
        expect(manager.getGlobalApiKey()).toBe('');
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalApiKey()).toBe('just-typed-comfly');
        expect(manager.getEffectiveApiKey('shared')).toBe('just-typed-model-key');
    });

    it('migrates the old single key only into its current URL channel', () => {
        manager.setGlobalApiKey('legacy-comfly');
        manager.updateConfig('shared', { key: 'legacy-model' });
        store.delete(ENDPOINT_CONNECTIONS_STORAGE_KEY);
        manager = new ManagerClass();
        manager.switchEndpoint('t8star');
        expect(manager.getGlobalApiKey()).toBe('');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalApiKey()).toBe('legacy-comfly');
        expect(manager.getEffectiveApiKey('shared')).toBe('legacy-model');
    });

    it('removes deleted keys from inactive channels without restoring them on switching', () => {
        manager.setGlobalApiKey('removed-key');
        manager.updateConfig('shared', { key: 'removed-key', savedApiKeyId: 'removed-id' });
        manager.switchEndpoint('t8star');
        manager.setGlobalApiKey('t8-retained');
        store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['removed-id']));
        clearEndpointConnectionKey('removed-key', new Set(['removed-id']));
        expect(store.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)).not.toContain('removed-key');
        manager.switchEndpoint('comfly');
        expect(manager.getGlobalApiKey()).toBe('');
        expect(manager.getEffectiveApiKey('shared')).toBe('');
        expect(loadEndpointConnections().t8star?.globalApiKey).toBe('t8-retained');
    });
});
