import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../config';
import {
    ENDPOINT_CONNECTIONS_STORAGE_KEY,
    loadEndpointConnections,
    type EndpointConnections,
} from '../../config/endpointConnections';
import { DELETED_API_KEY_IDS_STORAGE_KEY, loadDeletedApiKeyIds } from '../deletedApiKeyIds';
import {
    listExpectedCanvasPlatformGroups,
    loadPlatformGroupTokens,
    loadPricingCache,
    PLATFORM_GROUP_TOKENS_STORAGE_KEY,
    PLATFORM_PRICING_CACHE_STORAGE_KEY,
    removeManualPlatformGroupToken,
    resetPlatformTokenMemoryCaches,
    saveManualPlatformGroupToken,
    savePricingCache,
} from '../platformGroupTokens';
import { resetCurrentPlatformCache } from '../resetCurrentPlatformCache';
import { loadSavedApiKeys, SAVED_API_KEYS_STORAGE_KEY } from '../savedApiKeys';

describe('platform manual group tokens & resetCurrentPlatformCache', () => {
    let store: Map<string, string>;

    beforeEach(() => {
        store = new Map<string, string>();
        const storage = {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => {
                store.set(k, v);
            },
            removeItem: (k: string) => {
                store.delete(k);
            },
            clear: () => {
                store.clear();
            },
        };
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', {
            localStorage: storage,
            dispatchEvent: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });
        resetPlatformTokenMemoryCaches();
    });

    it('supports manual save & remove across Comfly, T8Star, and Soon and clears stale tombstones', () => {
        const comflyUrl = 'https://ai.comfly.org';
        localStorage.setItem('qiaodoumayi_global_base_url', comflyUrl);
        localStorage.setItem(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['platform-group-svip', 'custom-deleted']));

        const saved = saveManualPlatformGroupToken('svip', '  sk-comfly-1234567890abcdef1234  ', comflyUrl);
        expect(saved.group).toBe('svip');
        expect(saved.key).toBe('sk-comfly-1234567890abcdef1234');
        expect(loadPlatformGroupTokens().find((t) => t.group === 'svip')?.key).toBe('sk-comfly-1234567890abcdef1234');
        // 墓碑已自动清除，但非该分组的墓碑保留
        expect(loadDeletedApiKeyIds()).toEqual(['custom-deleted']);

        // 拒绝打码 key
        expect(() => saveManualPlatformGroupToken('svip', 'sk-comfly-1234******5678', comflyUrl)).toThrow();
        expect(() => saveManualPlatformGroupToken('svip', 'sk-comfly-1234567890...abcdef', comflyUrl)).toThrow();

        // 单个删除不影响墓碑，可再次手动添加
        removeManualPlatformGroupToken('svip', comflyUrl);
        expect(loadPlatformGroupTokens().find((t) => t.group === 'svip')).toBeUndefined();
        expect(loadDeletedApiKeyIds()).toEqual(['custom-deleted']);
    });

    it('merges pricing canvas groups, local tokens, and extra groups in priority order', () => {
        const comflyUrl = 'https://ai.comfly.org';
        localStorage.setItem('qiaodoumayi_global_base_url', comflyUrl);
        savePricingCache({
            endpointId: 'comfly',
            fetchedAt: Date.now(),
            autoGroups: ['default'],
            allGroups: ['azure特价组', 'default', 'svip'],
            usableGroups: ['azure特价组', 'default', 'svip'],
            usableGroupLabels: {},
            groupRatio: {},
            models: [{ model_name: 'gpt-4o', enable_groups: ['default', 'svip'] }],
        });
        saveManualPlatformGroupToken('origin', 'sk-origin-1234567890abcdef1234', comflyUrl);

        const groups = listExpectedCanvasPlatformGroups(comflyUrl, new Set(['gpt-4o']), ['azure特价组']);
        expect(groups).toEqual(['default', 'origin', 'svip', 'azure特价组']);
    });

    it('resets only the active platform credentials and caches without touching other platforms', () => {
        const comflyUrl = 'https://ai.comfly.org';
        localStorage.setItem('qiaodoumayi_global_base_url', comflyUrl);
        localStorage.setItem('qiaodoumayi_platform_user_id', '67109');
        localStorage.setItem('qiaodoumayi_platform_system_token', 'Bearer sys-comfly-secret');
        localStorage.setItem('qiaodoumayi_platform_user_self_cache', JSON.stringify({ quota: 999999 }));
        localStorage.setItem(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['platform-group-default', 'user-manual-deleted']));

        savePricingCache({
            endpointId: 'comfly',
            fetchedAt: Date.now(),
            autoGroups: ['default'],
            allGroups: ['default', 'svip'],
            usableGroups: ['default', 'svip'],
            usableGroupLabels: {},
            groupRatio: {},
            models: [],
        });

        saveManualPlatformGroupToken('default', 'sk-comfly-default-1234567890abcdef', comflyUrl);
        saveManualPlatformGroupToken('svip', 'sk-comfly-svip-1234567890abcdef', comflyUrl);
        apiConfigManager.setGlobalApiKey('sk-comfly-default-1234567890abcdef');

        // 预设另一个平台 (Soon) 的连接与保存 Key，确保不会被清掉
        const connections: EndpointConnections = {
            ...loadEndpointConnections(),
            soonstudio: {
                baseUrl: 'https://api.soonstudio.ai',
                globalApiKey: 'sk-soon_keep_1234567890abcdef1234',
                modelKeys: {
                    'test-model': { key: 'sk-soon_keep_1234567890abcdef1234' },
                },
                knownKeys: ['sk-soon_keep_1234567890abcdef1234'],
                platform: {
                    userId: 'soon-user-1',
                    systemToken: 'sk-soon-integration_keep',
                    groupTokens: [
                        { group: 'default', key: 'sk-soon_keep_1234567890abcdef1234', name: 'qdm-default', updatedAt: 1 },
                    ],
                    pricing: null,
                    userSelf: null,
                    savedKeys: [],
                    deletedGroupKeyIds: [],
                },
            },
        };
        localStorage.setItem(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));

        const existingSaved = loadSavedApiKeys(comflyUrl);
        localStorage.setItem(
            SAVED_API_KEYS_STORAGE_KEY,
            JSON.stringify([
                ...existingSaved,
                {
                    id: 'custom-user-key-other',
                    key: 'sk-independent-openai-1234567890abcdef',
                    label: '独立 Key',
                    color: '#dbeafe',
                    textColor: '#1e40af',
                },
            ]),
        );

        const result = resetCurrentPlatformCache(comflyUrl);

        expect(result.endpointId).toBe('comfly');
        expect(result.clearedGroupTokenCount).toBe(2);

        // 当前平台数据应全部归零
        expect(localStorage.getItem('qiaodoumayi_platform_user_id')).toBe('');
        expect(localStorage.getItem('qiaodoumayi_platform_system_token')).toBe('');
        expect(localStorage.getItem(PLATFORM_GROUP_TOKENS_STORAGE_KEY)).toBe('[]');
        expect(loadPlatformGroupTokens()).toEqual([]);
        expect(loadPricingCache()).toBeNull();
        expect(localStorage.getItem(PLATFORM_PRICING_CACHE_STORAGE_KEY)).toBe('null');
        expect(localStorage.getItem('qiaodoumayi_platform_user_self_cache')).toBe('null');
        expect(apiConfigManager.getGlobalApiKey()).toBe('');

        // 平台分组墓碑已清空，非平台墓碑保留
        expect(loadDeletedApiKeyIds()).toEqual(['user-manual-deleted']);

        // 独立自定义 Key 保留，当前平台分组 Key 已清除
        const remainingSaved = loadSavedApiKeys(comflyUrl);
        expect(remainingSaved.map((k) => k.id)).toEqual(['custom-user-key-other']);

        // endpointConnections 中 comfly 已删除，soonstudio 完好无损
        const nextConnections = loadEndpointConnections();
        expect(nextConnections.comfly).toBeUndefined();
        expect(nextConnections.soonstudio?.platform?.userId).toBe('soon-user-1');
        expect(nextConnections.soonstudio?.globalApiKey).toBe('sk-soon_keep_1234567890abcdef1234');
    });
});
