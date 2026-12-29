import { ENDPOINT_CONNECTIONS_STORAGE_KEY, loadEndpointConnections, normalizeEndpointKey, sharedEndpointId } from '../config/endpointConnections';
import { DELETED_API_KEY_IDS_STORAGE_KEY, loadDeletedApiKeyIds } from './deletedApiKeyIds';
import { scheduleApiSettingsDiskSync } from './apiSettingsDiskCache';
import { getDiskMirroredValue, isDiskLsMarker } from './cacheDirLocalStorage';
import type { PlatformAuth } from './platformApi';
import type { PlatformGroupTokenItem, PricingCache } from './platformGroupTokens';
import { loadSavedApiKeys, isPlatformSyncedSavedApiKey, type SavedApiKeyItem } from './savedApiKeys';

export const PLATFORM_AUTH_CHANGED_EVENT = 'qiaodoumayi_platform_auth_changed';
const GROUP_PREFIX = 'platform-group-';
const KEYS = {
    token: 'qiaodoumayi_platform_system_token', user: 'qiaodoumayi_platform_user_id',
    groups: 'qiaodoumayi_platform_group_tokens', pricing: 'qiaodoumayi_platform_pricing_cache_v1',
    balance: 'qiaodoumayi_platform_user_self_cache', saved: 'qiaodoumayi_saved_api_keys',
    revision: 'qiaodoumayi_platform_state_revision',
};
export type PlatformEndpointState = {
    systemToken: string;
    userId: string;
    groupTokens: PlatformGroupTokenItem[];
    pricing: PricingCache | null;
    userSelf: Record<string, unknown> | null;
    savedKeys: SavedApiKeyItem[];
    deletedGroupKeyIds: string[];
};

function readJson<T>(key: string, fallback: T): T {
    try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
}

export function readPlatformEndpointState(baseUrl?: string): PlatformEndpointState {
    const groups = readJson<PlatformGroupTokenItem[]>(KEYS.groups, []);
    return {
        systemToken: localStorage.getItem(KEYS.token) || '', userId: localStorage.getItem(KEYS.user) || '',
        groupTokens: Array.isArray(groups) ? groups.filter(item => item && typeof item.key === 'string' && typeof item.group === 'string') : [],
        pricing: readJson(KEYS.pricing, null), userSelf: readJson(KEYS.balance, null),
        savedKeys: loadSavedApiKeys(baseUrl).filter(isPlatformSyncedSavedApiKey),
        deletedGroupKeyIds: loadDeletedApiKeyIds().filter(id => id.startsWith(GROUP_PREFIX)),
    };
}

/** Active storage remains the compatibility view consumed by existing pickers. */
export function restorePlatformEndpointState(state?: PlatformEndpointState): void {
    localStorage.setItem(KEYS.token, state?.systemToken || '');
    localStorage.setItem(KEYS.user, state?.userId || '');
    localStorage.setItem(KEYS.groups, JSON.stringify(state?.groupTokens || []));
    localStorage.setItem(KEYS.pricing, JSON.stringify(state?.pricing || null));
    localStorage.setItem(KEYS.balance, JSON.stringify(state?.userSelf || null));
    const saved = readJson<SavedApiKeyItem[]>(KEYS.saved, []);
    localStorage.setItem(KEYS.saved, JSON.stringify([
        ...(Array.isArray(saved) ? saved.filter(item => !item?.id?.startsWith(GROUP_PREFIX)) : []),
        ...(state?.savedKeys || []),
    ]));
    localStorage.setItem(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify([
        ...loadDeletedApiKeyIds().filter(id => !id.startsWith(GROUP_PREFIX)), ...(state?.deletedGroupKeyIds || []),
    ]));
}

export function persistPlatformEndpointState(): void {
    const baseUrl = localStorage.getItem('qiaodoumayi_global_base_url') || '';
    const id = sharedEndpointId(baseUrl);
    if (!id) return;
    if (isDiskLsMarker(localStorage.getItem(ENDPOINT_CONNECTIONS_STORAGE_KEY)) && getDiskMirroredValue(ENDPOINT_CONNECTIONS_STORAGE_KEY) === undefined) return;
    const connections = loadEndpointConnections();
    const connection = connections[id] || { baseUrl, globalApiKey: localStorage.getItem('qiaodoumayi_global_key') || '', modelKeys: {} };
    connection.platform = readPlatformEndpointState();
    connection.knownKeys = [...new Set([...(connection.knownKeys || []), ...connection.platform.groupTokens.map(item => normalizeEndpointKey(item.key))].filter(Boolean))];
    connections[id] = connection;
    localStorage.setItem(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));
    scheduleApiSettingsDiskSync();
}

export function notifyPlatformEndpointChanged(): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(KEYS.revision, String(Number(localStorage.getItem(KEYS.revision) || 0) + 1));
    for (const event of [PLATFORM_AUTH_CHANGED_EVENT, 'qiaodoumayi_platform_group_tokens_changed', 'qiaodoumayi_saved_api_keys_changed']) {
        window.dispatchEvent(new Event(event));
    }
}

export function platformAuthSnapshot(): string {
    return JSON.stringify([localStorage.getItem('qiaodoumayi_global_base_url') || '', localStorage.getItem(KEYS.user) || '', localStorage.getItem(KEYS.token) || '', localStorage.getItem(KEYS.revision) || '']);
}

export function subscribePlatformAuth(listener: () => void): () => void {
    window.addEventListener(PLATFORM_AUTH_CHANGED_EVENT, listener);
    window.addEventListener('storage', listener);
    return () => { window.removeEventListener(PLATFORM_AUTH_CHANGED_EVENT, listener); window.removeEventListener('storage', listener); };
}

export function savePlatformAuth(patch: Partial<Pick<PlatformEndpointState, 'userId' | 'systemToken'>>): void {
    if (patch.userId !== undefined) localStorage.setItem(KEYS.user, patch.userId);
    if (patch.systemToken !== undefined) localStorage.setItem(KEYS.token, patch.systemToken);
    localStorage.setItem(KEYS.balance, 'null');
    persistPlatformEndpointState();
    notifyPlatformEndpointChanged();
}

/** A native proxy may complete after abort; never commit an earlier site's response. */
export function platformRequestGuard(auth: PlatformAuth, signal?: AbortSignal): () => void {
    const snapshot = platformAuthSnapshot();
    const activeBase = localStorage.getItem('qiaodoumayi_global_base_url');
    const wrongEndpoint = activeBase && sharedEndpointId(activeBase) && sharedEndpointId(activeBase) !== sharedEndpointId(auth.baseUrl);
    const wrongAuth = activeBase && (auth.systemToken || auth.userId)
        && (auth.systemToken !== (localStorage.getItem(KEYS.token) || '') || auth.userId !== (localStorage.getItem(KEYS.user) || ''));
    return () => {
        if (signal?.aborted || wrongEndpoint || wrongAuth || snapshot !== platformAuthSnapshot()) {
            throw new DOMException('Platform changed', 'AbortError');
        }
    };
}
