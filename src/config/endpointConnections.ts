import type { ApiConfig } from './api.types';
import { isDeletedApiKeyId, loadDeletedApiKeyIds } from '../utils/deletedApiKeyIds';
import type { PlatformEndpointState } from '../utils/platformEndpointState';

export const ENDPOINT_CONNECTIONS_STORAGE_KEY = 'qiaodoumayi_endpoint_connections_v1';
export const API_ENDPOINT_WILL_CHANGE_EVENT = 'qiaodoumayi_api_endpoint_will_change';
export type SharedEndpointId = 'comfly' | 't8star' | 'soonstudio';
export type ModelEndpointKey = Pick<ApiConfig, 'key' | 'savedApiKeyId'>;
export type EndpointConnection = { baseUrl: string; globalApiKey: string; modelKeys: Record<string, ModelEndpointKey>; knownKeys?: string[]; platform?: PlatformEndpointState };
export type EndpointConnections = Partial<Record<SharedEndpointId, EndpointConnection>>;

export function normalizeEndpointKey(key: string | undefined | null): string {
    let value = String(key || '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1).trim();
    return value.replace(/^bearer\s+/i, '').trim();
}

export function isOtherEndpointKey(key: string | undefined | null, baseUrl: string, connections = loadEndpointConnections()): boolean {
    const id = sharedEndpointId(baseUrl);
    const value = normalizeEndpointKey(key);
    if (!id || !value) return false;
    const keys = (connection?: EndpointConnection) => connection
        ? [connection.globalApiKey, ...Object.values(connection.modelKeys).map(item => item.key), ...(connection.platform?.groupTokens || []).map(item => item.key)].map(normalizeEndpointKey)
        : [];
    if (keys(connections[id]).includes(value)) return false;
    const others = Object.entries(connections).filter(([otherId]) => otherId !== id);
    if (others.some(([, connection]) => keys(connection).includes(value))) return true;
    const known = (connection?: EndpointConnection) => (connection?.knownKeys || []).map(normalizeEndpointKey);
    if (known(connections[id]).includes(value)) return false;
    return others.some(([, connection]) => known(connection).includes(value));
}

export function sharedEndpointId(baseUrl: string): SharedEndpointId | undefined {
    let host: string;
    try { host = new URL(baseUrl).hostname.toLowerCase(); } catch { return; }
    if (['comfly.org', 'comfly.chat'].some(domain => host === domain || host.endsWith(`.${domain}`))) return 'comfly';
    if (['t8star.org', 't8star.cn'].some(domain => host === domain || host.endsWith(`.${domain}`))) return 't8star';
    if (host === 'soonstudio.ai' || host.endsWith('.soonstudio.ai')) return 'soonstudio';
}

export function loadEndpointConnections(): EndpointConnections {
    try {
        const stored = JSON.parse(localStorage.getItem(ENDPOINT_CONNECTIONS_STORAGE_KEY) || '{}');
        const result: EndpointConnections = {};
        for (const id of ['comfly', 't8star', 'soonstudio'] as const) {
            const entry = stored?.[id];
            if (!entry || typeof entry.baseUrl !== 'string' || sharedEndpointId(entry.baseUrl) !== id || typeof entry.globalApiKey !== 'string') continue;
            const deletedGroupIds: string[] = Array.isArray(entry.platform?.deletedGroupKeyIds) ? entry.platform.deletedGroupKeyIds
                : sharedEndpointId(localStorage.getItem('qiaodoumayi_global_base_url') || '') === id ? loadDeletedApiKeyIds().filter(savedId => savedId.startsWith('platform-group-')) : [];
            const deleted = (savedId?: string) => savedId?.startsWith('platform-group-') ? deletedGroupIds.includes(savedId) : isDeletedApiKeyId(savedId);
            const modelKeys = Object.fromEntries(Object.entries(entry.modelKeys || {}).flatMap(([modelId, raw]) => {
                const key = raw as ModelEndpointKey | null;
                if (!key || typeof key.key !== 'string') return [];
                const savedApiKeyId = typeof key.savedApiKeyId === 'string' ? key.savedApiKeyId : undefined;
                return [[modelId, { key: deleted(savedApiKeyId) ? '' : key.key, savedApiKeyId }]];
            }));
            result[id] = { baseUrl: entry.baseUrl, globalApiKey: entry.globalApiKey, modelKeys,
                knownKeys: Array.isArray(entry.knownKeys) ? entry.knownKeys.filter((key: unknown): key is string => typeof key === 'string') : [],
                platform: entry.platform && typeof entry.platform.systemToken === 'string' && typeof entry.platform.userId === 'string'
                    && Array.isArray(entry.platform.groupTokens) && Array.isArray(entry.platform.savedKeys) && Array.isArray(entry.platform.deletedGroupKeyIds) ? entry.platform : undefined,
            };
        }
        return result;
    } catch { return {}; }
}

/** Deleting a saved key must also remove inactive channel copies. */
export function clearEndpointConnectionKey(key: string, deletedIds: Set<string>): void {
    const connections = loadEndpointConnections();
    for (const connection of Object.values(connections)) {
        if (normalizeEndpointKey(connection.globalApiKey) === normalizeEndpointKey(key)) connection.globalApiKey = '';
        connection.knownKeys = connection.knownKeys?.filter(value => normalizeEndpointKey(value) !== normalizeEndpointKey(key));
        for (const [id, credential] of Object.entries(connection.modelKeys)) {
            if (normalizeEndpointKey(credential.key) === normalizeEndpointKey(key) || (!credential.savedApiKeyId?.startsWith('platform-group-') && deletedIds.has(credential.savedApiKeyId || ''))) {
                connection.modelKeys[id] = { key: '', savedApiKeyId: [...deletedIds][0] };
            }
        }
        if (connection.platform) {
            const state = connection.platform;
            const removed = state.groupTokens.filter(item => normalizeEndpointKey(item.key) === normalizeEndpointKey(key));
            state.deletedGroupKeyIds = [...new Set([...state.deletedGroupKeyIds, ...removed.map(item => `platform-group-${item.group}`),
                ...state.savedKeys.filter(item => normalizeEndpointKey(item.key) === normalizeEndpointKey(key)).map(item => item.id)])];
            state.groupTokens = state.groupTokens.filter(item => normalizeEndpointKey(item.key) !== normalizeEndpointKey(key));
            state.savedKeys = state.savedKeys.filter(item => normalizeEndpointKey(item.key) !== normalizeEndpointKey(key));
        }
    }
    localStorage.setItem(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));
}
