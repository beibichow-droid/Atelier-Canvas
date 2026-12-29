import { apiConfigManager } from '../config';
import { clearEndpointConnectionKey, normalizeEndpointKey } from '../config/endpointConnections';
import { API_PROVIDERS_STORAGE_KEY, type AccessProvider } from '../features/apiAccess/providerConfig';
import { scheduleApiSettingsDiskSync } from './apiSettingsDiskCache';
import { loadPlatformGroupTokens, savePlatformGroupTokens } from './platformGroupTokens';
import {
    DELETED_API_KEY_IDS_STORAGE_KEY, loadDeletedApiKeyIds, loadSavedApiKeys,
    notifySavedApiKeysChanged, SAVED_API_KEYS_STORAGE_KEY, type SavedApiKeyItem,
} from './savedApiKeys';

/** 删除同一密钥的本地副本；保留无密钥的失效选择，让旧节点必须重新选 Key。 */
export function deleteSavedApiKey(item: SavedApiKeyItem): void {
    const saved = loadSavedApiKeys();
    const tokens = loadPlatformGroupTokens();
    const matches = (key: string | undefined) => normalizeEndpointKey(key) === normalizeEndpointKey(item.key);
    const ids = new Set([item.id, ...saved.filter((row) => matches(row.key)).map((row) => row.id)]);
    for (const token of tokens) {
        if (matches(token.key) || ids.has(`platform-group-${token.group}`)) {
            ids.add(`platform-group-${token.group}`);
        }
    }
    // 先读配置，读取失败时不开始删除。
    const providers: AccessProvider[] = JSON.parse(localStorage.getItem(API_PROVIDERS_STORAGE_KEY) || '[]');
    const clear = <T extends { key?: string; savedApiKeyId?: string }>(config: T): T =>
        matches(config.key) || ids.has(config.savedApiKeyId || '')
            ? { ...config, key: '', savedApiKeyId: item.id }
            : config;

    localStorage.setItem(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify([...new Set([...loadDeletedApiKeyIds(), ...ids])]));
    localStorage.setItem(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify(saved.filter((row) => !ids.has(row.id))));
    savePlatformGroupTokens(tokens.filter((token) => !ids.has(`platform-group-${token.group}`)));
    localStorage.setItem(API_PROVIDERS_STORAGE_KEY, JSON.stringify(providers.map(clear)));
    if (matches(apiConfigManager.getGlobalApiKey())) apiConfigManager.setGlobalApiKey('');
    if (matches(apiConfigManager.getJimengSuperResApiKey())) apiConfigManager.setJimengSuperResApiKey('');
    apiConfigManager.updateConfigs(apiConfigManager.getConfigs().map(clear));
    clearEndpointConnectionKey(item.key, ids);
    notifySavedApiKeysChanged();
    scheduleApiSettingsDiskSync();
}
