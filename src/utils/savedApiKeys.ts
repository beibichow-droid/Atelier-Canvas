/**
 * 常用 API KEY 列表：与设置面板 GLOBAL API KEY 共用 localStorage
 */

import { isOtherEndpointKey, loadEndpointConnections, sharedEndpointId, type SharedEndpointId } from '../config/endpointConnections';
import { isDeletedApiKeyId } from './deletedApiKeyIds';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isOpenAiOfficialModel } from '../config/openAiOfficialModels';
import { isGoogleOfficialModel } from '../config/googleOfficialModels';
import { isSoonStudioOpenRouterSend, resolveOpenRouterSoonApiKey } from './openRouterSoon';
import { getRunwareSendPlatform, isRunwareModel, resolveSoonRunwareApiKey } from './runwareSoon';
import { isReplicateModel } from './replicate';
import { isRunningHubModel, readSharedRunningHubKey } from './runningHubApi';
export { DELETED_API_KEY_IDS_STORAGE_KEY, loadDeletedApiKeyIds, isDeletedApiKeyId } from './deletedApiKeyIds';

export const SAVED_API_KEYS_STORAGE_KEY = 'qiaodoumayi_saved_api_keys';
export const SAVED_API_KEYS_CHANGED_EVENT = 'qiaodoumayi_saved_api_keys_changed';
/** 一键拉取的系统令牌写入常用 Key 时使用的 id 前缀，底栏不重复展示 */
export const PLATFORM_SYNCED_SAVED_API_KEY_PREFIX = 'platform-group-';
/** 底栏选中用户自定义 Key 时写入 platformGroup 的前缀 */
export const SAVED_API_KEY_PLATFORM_GROUP_PREFIX = '__saved_key__:';

export type SavedApiKeyItem = {
    id: string;
    key: string;
    label: string;
    color: string;
    textColor?: string;
    endpointId?: SharedEndpointId;
};

export function loadSavedApiKeys(baseUrl?: string): SavedApiKeyItem[] {
    try {
        const raw = localStorage.getItem(SAVED_API_KEYS_STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as SavedApiKeyItem[]) : [];
        if (!Array.isArray(parsed)) return [];
        const activeBaseUrl = baseUrl ?? localStorage.getItem('qiaodoumayi_global_base_url') ?? '';
        const endpointId = sharedEndpointId(activeBaseUrl);
        const connections = activeBaseUrl ? loadEndpointConnections() : {};
        return parsed
            .filter((x) => x && typeof x === 'object' && String(x.key || '').trim() && !isDeletedApiKeyId(x.id))
            .filter(item => !activeBaseUrl || !isPlatformSyncedSavedApiKey(item)
                || (item.endpointId ? item.endpointId === endpointId : !isOtherEndpointKey(item.key, activeBaseUrl, connections)))
            .map((x) => ({
                id: String(x.id || `saved-key-${x.key}`),
                key: String(x.key || '').trim(),
                label: String(x.label || 'default').trim() || 'default',
                color: String(x.color || '#e5e7eb').trim() || '#e5e7eb',
                textColor: String(x.textColor || '').trim() || '#374151',
                ...(isPlatformSyncedSavedApiKey(x) && x.endpointId ? { endpointId: x.endpointId } : {}),
            }));
    } catch {
        return [];
    }
}

export function getSavedApiKeyById(id: string | undefined | null): SavedApiKeyItem | undefined {
    const trimmed = String(id || '').trim();
    if (!trimmed) return undefined;
    return loadSavedApiKeys().find((item) => item.id === trimmed);
}

export function isPlatformSyncedSavedApiKey(item: { id?: string } | null | undefined): boolean {
    return String(item?.id || '').startsWith(PLATFORM_SYNCED_SAVED_API_KEY_PREFIX);
}

/** 用户在设置里自行保存的 Key，不含系统令牌一键拉取写入的项 */
export function listUserCustomSavedApiKeys(): SavedApiKeyItem[] {
    return loadSavedApiKeys().filter((item) => !isPlatformSyncedSavedApiKey(item));
}

export function platformGroupForSavedApiKey(id: string): string {
    return `${SAVED_API_KEY_PLATFORM_GROUP_PREFIX}${String(id || '').trim()}`;
}

export function savedApiKeyIdFromPlatformGroup(group: string | null | undefined): string {
    const raw = String(group || '').trim();
    if (!raw.startsWith(SAVED_API_KEY_PLATFORM_GROUP_PREFIX)) return '';
    return raw.slice(SAVED_API_KEY_PLATFORM_GROUP_PREFIX.length).trim();
}

export function maskApiKey(key: string): string {
    if (!key) return '';
    if (key.length <= 8) return '********';
    return `${key.slice(0, 4)}******${key.slice(-4)}`;
}

export function resolveEffectiveApiKey(
    configKey: string | undefined | null,
    globalApiKey: string | undefined | null,
    nodeSavedApiKeyId?: string | null,
): string {
    if (isDeletedApiKeyId(nodeSavedApiKeyId)) return '';
    const fromSaved = getSavedApiKeyById(nodeSavedApiKeyId);
    if (fromSaved?.key) return fromSaved.key;
    return String(configKey || '').trim() || String(globalApiKey || '').trim();
}

/** 模型接口配置：优先 savedApiKeyId，其次模型 key，最后全局 key */
export function resolveModelConfigApiKey(
    config: { id?: string; key?: string; savedApiKeyId?: string; url?: string; followGlobalBaseUrl?: boolean } | undefined | null,
    globalApiKey: string | undefined | null,
): string {
    if (isRunwareModel(config?.id) && getRunwareSendPlatform() === 'soon') return resolveSoonRunwareApiKey();
    if (isDeletedApiKeyId(config?.savedApiKeyId)) return '';
    const fromSaved = getSavedApiKeyById(config?.savedApiKeyId);
    if (isOpenAiOfficialModel(config?.id) || isGoogleOfficialModel(config?.id)) return String(fromSaved?.key || config?.key || '').trim();
    if (isRunwareModel(config?.id) || isReplicateModel(config?.id)) return String(fromSaved?.key || config?.key || '').trim();
    // RunningHub：模型 Key → RH 工作流节点已保存的 Key；不使用全局中转 Key
    if (isRunningHubModel(config?.id)) return String(fromSaved?.key || config?.key || '').trim() || readSharedRunningHubKey();
    if (isOpenRouterModel(config?.id)) {
        if (isSoonStudioOpenRouterSend()) return resolveOpenRouterSoonApiKey();
        return String(fromSaved?.key || config?.key || '').trim();
    }
    const endpoint = sharedEndpointId(config?.url || '');
    const connections = endpoint ? loadEndpointConnections() : {};
    if (endpoint && Object.values(connections).some(connection => connection.modelKeys[config?.id || ''])) {
        const accepts = (key: string | undefined) => !isOtherEndpointKey(key, config?.url || '', connections);
        if (fromSaved?.key && accepts(fromSaved.key)) return fromSaved.key;
        if (config?.key && accepts(config.key)) return config.key.trim();
        if (globalApiKey && accepts(globalApiKey)) return globalApiKey.trim();
        const remembered = connections[endpoint]?.modelKeys[config?.id || ''];
        if (isDeletedApiKeyId(remembered?.savedApiKeyId)) return '';
        return remembered?.key || connections[endpoint]?.globalApiKey || '';
    }
    if (fromSaved?.key) return fromSaved.key;
    return String(config?.key || '').trim() || String(globalApiKey || '').trim();
}

export function isModelConfigUsingGlobalKey(
    config: { key?: string; savedApiKeyId?: string } | undefined | null,
): boolean {
    return !String(config?.savedApiKeyId || '').trim() && !String(config?.key || '').trim();
}

export function isModelConfigSavedApiKeySelected(
    config: { key?: string; savedApiKeyId?: string } | undefined | null,
    item: SavedApiKeyItem,
): boolean {
    const savedId = String(config?.savedApiKeyId || '').trim();
    if (savedId) return savedId === item.id;
    const key = String(config?.key || '').trim();
    return !!key && key === item.key;
}

export function notifySavedApiKeysChanged(): void {
    try {
        window.dispatchEvent(new CustomEvent(SAVED_API_KEYS_CHANGED_EVENT));
    } catch {
        /* ignore */
    }
}
