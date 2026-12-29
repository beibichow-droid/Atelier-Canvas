import { apiConfigManager } from '../config';
import {
    ENDPOINT_CONNECTIONS_STORAGE_KEY,
    loadEndpointConnections,
    normalizeEndpointKey,
    sharedEndpointId,
    type SharedEndpointId,
} from '../config/endpointConnections';
import { scheduleApiSettingsDiskSync } from './apiSettingsDiskCache';
import { DELETED_API_KEY_IDS_STORAGE_KEY, loadDeletedApiKeyIds } from './deletedApiKeyIds';
import { notifyPlatformEndpointChanged } from './platformEndpointState';
import {
    loadPlatformGroupTokens,
    PLATFORM_GROUP_TOKENS_STORAGE_KEY,
    PLATFORM_PRICING_CACHE_STORAGE_KEY,
    resetPlatformTokenMemoryCaches,
} from './platformGroupTokens';
import {
    isPlatformSyncedSavedApiKey,
    notifySavedApiKeysChanged,
    SAVED_API_KEYS_STORAGE_KEY,
    type SavedApiKeyItem,
} from './savedApiKeys';

const PLATFORM_STORAGE_KEYS = {
    systemToken: 'qiaodoumayi_platform_system_token',
    userId: 'qiaodoumayi_platform_user_id',
    balance: 'qiaodoumayi_platform_user_self_cache',
    legacyPricing: 'qiaodoumayi_platform_pricing_cache',
    legacyPricingV2: 'qiaodoumayi_platform_pricing_cache_v2',
} as const;

const GROUP_PREFIX = 'platform-group-';

export type ResetCurrentPlatformCacheResult = {
    endpointId?: SharedEndpointId;
    clearedGroupTokenCount: number;
    clearedSavedKeyCount: number;
    clearedModelKeyCount: number;
};

/**
 * 一键清除当前平台（Comfly / T8Star / Soon）的全部 API Key 与本地缓存，
 * 使其恢复到类似初始化的干净状态；不影响另外两个平台及独立官方模型配置。
 */
export function resetCurrentPlatformCache(baseUrl?: string): ResetCurrentPlatformCacheResult {
    const effectiveBaseUrl = String(
        baseUrl ?? localStorage.getItem('qiaodoumayi_global_base_url') ?? '',
    ).trim();
    const endpointId = sharedEndpointId(effectiveBaseUrl);
    const connections = loadEndpointConnections();
    const currentConnection = endpointId ? connections[endpointId] : undefined;

    // 1. 收集当前平台关联的所有 Key（用于精准清理 savedApiKeys 与模型级 Key，不误伤其他平台）
    const currentPlatformKeys = new Set<string>();
    const addKey = (raw: string | undefined | null) => {
        const normalized = normalizeEndpointKey(raw);
        if (normalized) currentPlatformKeys.add(normalized);
    };

    addKey(apiConfigManager.getGlobalApiKey());
    const currentGroupTokens = loadPlatformGroupTokens();
    for (const item of currentGroupTokens) addKey(item.key);
    if (currentConnection) {
        addKey(currentConnection.globalApiKey);
        for (const k of currentConnection.knownKeys || []) addKey(k);
        for (const mk of Object.values(currentConnection.modelKeys || {})) addKey(mk?.key);
        for (const gt of currentConnection.platform?.groupTokens || []) addKey(gt?.key);
        for (const sk of currentConnection.platform?.savedKeys || []) addKey(sk?.key);
    }

    // 收集其他平台仍在使用中的 Key，避免误删跨站复用的自定义 Key
    const otherEndpointKeys = new Set<string>();
    for (const [otherId, conn] of Object.entries(connections)) {
        if (!conn || otherId === endpointId) continue;
        const addOther = (raw: string | undefined | null) => {
            const normalized = normalizeEndpointKey(raw);
            if (normalized) otherEndpointKeys.add(normalized);
        };
        addOther(conn.globalApiKey);
        for (const mk of Object.values(conn.modelKeys || {})) addOther(mk?.key);
        for (const gt of conn.platform?.groupTokens || []) addOther(gt?.key);
    }

    // 2. 清空当前平台鉴权、分组令牌、价格缓存、余额缓存
    localStorage.setItem(PLATFORM_STORAGE_KEYS.systemToken, '');
    localStorage.setItem(PLATFORM_STORAGE_KEYS.userId, '');
    localStorage.setItem(PLATFORM_GROUP_TOKENS_STORAGE_KEY, '[]');
    localStorage.setItem(PLATFORM_PRICING_CACHE_STORAGE_KEY, 'null');
    localStorage.setItem(PLATFORM_STORAGE_KEYS.balance, 'null');
    try {
        localStorage.removeItem(PLATFORM_STORAGE_KEYS.legacyPricing);
        localStorage.removeItem(PLATFORM_STORAGE_KEYS.legacyPricingV2);
    } catch {
        /* ignore */
    }
    resetPlatformTokenMemoryCaches();

    // 3. 清除平台分组删除墓碑，确保初始化后可以正常重新同步或手动录入全部分组
    const nextDeletedIds = loadDeletedApiKeyIds().filter((id) => !id.startsWith(GROUP_PREFIX));
    localStorage.setItem(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(nextDeletedIds));

    // 4. 清理常用 Key 列表中属于当前平台的项
    let clearedSavedKeyCount = 0;
    try {
        const rawSaved = localStorage.getItem(SAVED_API_KEYS_STORAGE_KEY);
        const parsed = rawSaved ? (JSON.parse(rawSaved) as SavedApiKeyItem[]) : [];
        if (Array.isArray(parsed)) {
            const nextSaved = parsed.filter((item) => {
                if (!item || typeof item !== 'object') return false;
                if (isPlatformSyncedSavedApiKey(item)) {
                    if (!endpointId || !item.endpointId || item.endpointId === endpointId) {
                        clearedSavedKeyCount += 1;
                        return false;
                    }
                    return true;
                }
                const normalized = normalizeEndpointKey(item.key);
                if (normalized && currentPlatformKeys.has(normalized) && !otherEndpointKeys.has(normalized)) {
                    clearedSavedKeyCount += 1;
                    return false;
                }
                return true;
            });
            localStorage.setItem(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify(nextSaved));
        }
    } catch {
        /* ignore */
    }

    // 5. 清空全局 API Key 与当前平台模型的独立 Key / savedApiKeyId
    apiConfigManager.setGlobalApiKey('');
    let clearedModelKeyCount = 0;
    const nextConfigs = apiConfigManager.getConfigs().map((config) => {
        const configEndpoint = sharedEndpointId(config.url || '');
        const belongsToCurrentEndpoint = Boolean(endpointId && configEndpoint === endpointId);
        const usesPlatformGroupSavedId = String(config.savedApiKeyId || '').startsWith(GROUP_PREFIX);
        const keyNormalized = normalizeEndpointKey(config.key);
        const keyMatchesCurrent = Boolean(
            keyNormalized && currentPlatformKeys.has(keyNormalized) && !otherEndpointKeys.has(keyNormalized),
        );
        if (
            (belongsToCurrentEndpoint && (config.key || config.savedApiKeyId)) ||
            usesPlatformGroupSavedId ||
            keyMatchesCurrent
        ) {
            clearedModelKeyCount += 1;
            return {
                ...config,
                key: '',
                savedApiKeyId: undefined,
            };
        }
        return config;
    });
    if (clearedModelKeyCount > 0) {
        apiConfigManager.updateConfigs(nextConfigs);
    }

    // 6. 删除 endpointConnections 中当前平台的持久化记录（防止切站再切回时旧缓存复活）
    if (endpointId) {
        const latestConnections = loadEndpointConnections();
        delete latestConnections[endpointId];
        localStorage.setItem(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify(latestConnections));
    }

    // 7. 通知所有订阅组件并同步桌面端磁盘缓存快照
    notifyPlatformEndpointChanged();
    notifySavedApiKeysChanged();
    scheduleApiSettingsDiskSync();

    return {
        endpointId,
        clearedGroupTokenCount: currentGroupTokens.length,
        clearedSavedKeyCount,
        clearedModelKeyCount,
    };
}
