import { describe, expect, it, vi } from 'vitest';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';
import { listUserCustomSavedApiKeys, platformGroupForSavedApiKey, SAVED_API_KEYS_STORAGE_KEY, DELETED_API_KEY_IDS_STORAGE_KEY } from '../savedApiKeys';
import { PLATFORM_GROUP_TOKENS_STORAGE_KEY, resolvePlatformGroupApiKey } from '../platformGroupTokens';
import { DEEPSEEK_OFFICIAL_BASE_URL } from '../deepseekOfficial';
import { MIMO_OFFICIAL_BASE_URL } from '../mimoOfficial';
import { setOpenRouterSendPlatform } from '../openRouterSoon';
import { syncCustomModelTemplates } from '../../config/customModelTemplates';
import { DEFAULT_API_CONFIGS, isMetasoModel } from '../../config/api.constants';
import { resolveGenModelChannel } from '../genModelChannel';

describe('官方模型设置页与画布 Key 一致', () => {
    it.each(DEFAULT_API_CONFIGS.filter(config => resolveGenModelChannel(config) === 'official'))('$id 使用设置页 Key，忽略节点旧 Key 和分组', config => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
        store.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([{ group: 'default', key: 'sk-platform-only-abcdefghijklmnopqrstuvwxyz', name: 'qdm-default' }]));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { id: 'official-model-key', key: 'official-selected', label: '设置页 Key' },
            { id: 'old-node-key', key: 'stale-node-key', label: '节点旧 Key' },
        ]));
        try {
            for (const platformGroup of ['default', '__auto__', undefined, platformGroupForSavedApiKey('old-node-key')]) {
                const options = { modelId: config.id, modelName: config.modelName, baseUrl: config.url, platformGroup };
                expect(resolveNodeApiKey('official-typed', 'global-key', 'old-node-key', options)).toBe('official-typed');
                expect(resolveNodeApiKey('official-typed', 'global-key', 'old-node-key', { ...options, modelSavedApiKeyId: 'official-model-key' })).toBe('official-selected');
                expect(resolveNodeApiKey('', 'global-key', 'old-node-key', options)).toBe('');
            }
            store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['official-model-key']));
            expect(resolveNodeApiKey('old-typed-key', 'global-key', 'old-node-key', { modelId: config.id, modelSavedApiKeyId: 'official-model-key' })).toBe('');
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('resolveNodeApiKey DeepSeek official', () => {
    it.each(['wan-3.0-official', 'wan-2.6-official', 'happyhorse-1.1-r2v-official', 'qwen-image-3.0-pro-official'])('百炼 %s 的长 Key 不被画布平台令牌覆盖', modelId => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
        const modelKey = `sk-ws-fixture.${'long-key_'.repeat(18)}`;
        store.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([{ group: 'default', key: 'sk-platform-only-abcdefghijklmnopqrstuvwxyz', name: 'qdm-default' }]));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'user-aliyun', key: `${modelKey}-selected`, label: '百炼' }]));
        try {
            expect(resolvePlatformGroupApiKey('default')).toBe('sk-platform-only-abcdefghijklmnopqrstuvwxyz');
            for (const platformGroup of ['default', '__auto__', undefined]) {
                const options = { modelId, baseUrl: 'https://dashscope.aliyuncs.com', platformGroup };
                expect(resolveNodeApiKey(modelKey, 'sk-global', undefined, options)).toBe(modelKey);
                expect(resolveNodeApiKey('', 'sk-global', undefined, options)).toBe('');
                expect(resolveNodeApiKey(modelKey, 'sk-global', 'user-aliyun', options)).toBe(modelKey);
                expect(resolveNodeApiKey('', 'sk-global', undefined, { ...options, modelSavedApiKeyId: 'user-aliyun' })).toBe(`${modelKey}-selected`);
            }
        } finally { vi.unstubAllGlobals(); }
    });

    it.each(DEFAULT_API_CONFIGS.filter(config => isMetasoModel(config.id)))('$id 只用设置页模型 Key，忽略旧节点 Key 和分组', config => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null });
        store.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([{ group: 'default', key: 'sk-platform-fixture', name: 'qdm-default' }]));
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { id: 'model-metaso', key: 'mk-model-selected', label: '秘塔模型' },
            { id: 'old-node-key', key: 'stale-node-key', label: '旧节点' },
        ]));
        try {
            for (const platformGroup of ['default', '__auto__', undefined, platformGroupForSavedApiKey('old-node-key')]) {
                const options = { modelId: config.id, baseUrl: config.url, platformGroup };
                expect(resolveNodeApiKey('Bearer mk-model', 'sk-global', 'old-node-key', options)).toBe('mk-model');
                expect(resolveNodeApiKey('', 'sk-global', 'old-node-key', options)).toBe('');
                expect(resolveNodeApiKey('old-model-key', 'sk-global', 'old-node-key', { ...options, modelSavedApiKeyId: 'model-metaso' })).toBe('mk-model-selected');
            }
            store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['old-node-key']));
            expect(resolveNodeApiKey('mk-model', 'sk-global', 'old-node-key', { modelId: config.id })).toBe('mk-model');
            store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['model-metaso']));
            expect(resolveNodeApiKey('old-model-key', 'sk-global', undefined, { modelId: config.id, modelSavedApiKeyId: 'model-metaso' })).toBe('');
        } finally { vi.unstubAllGlobals(); }
    });
    it('自定义服务商凭据优先于节点历史 Key、平台分组和全局 Key，并及时跟随服务商更新', () => {
        const model = { id: 'custom-key-test', isCustom: true, provider: 'Test', apiProviderId: 'provider-test', type: 'Image' as const, modelName: 'gpt-image-2.5-flare', url: 'https://example.test', key: 'provider-key' };
        try {
            syncCustomModelTemplates([model]);
            expect(resolveNodeApiKey('old-key', 'global-key', 'old-node-key', { modelId: model.id, platformGroup: 'default' })).toBe('provider-key');
            syncCustomModelTemplates([{ ...model, key: 'Bearer updated-provider-key' }]);
            expect(resolveNodeApiKey('old-key', 'global-key', undefined, { modelId: model.id, platformGroup: 'origin' })).toBe('updated-provider-key');
            syncCustomModelTemplates([{ ...model, key: '' }]);
            expect(resolveNodeApiKey('', 'global-key', undefined, { modelId: model.id })).toBe('');
            syncCustomModelTemplates([{ ...model, key: '', url: 'https://ai.comfly.org' }]);
            expect(resolveNodeApiKey('', 'global-key', undefined, { modelId: model.id })).toBe('global-key');
        } finally { syncCustomModelTemplates([]); }
    });
    it('uses the live provider key when the inherited model key is still empty', () => {
        const model = { id: 'custom-live-key', isCustom: true, provider: 'Soom', apiProviderId: 'provider-soom', type: 'Image' as const, modelName: 'gpt-image-2.5-flare', url: 'https://api.soomstudio.ai', key: '' };
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, String(value)); },
            removeItem: (key: string) => { store.delete(key); },
        });
        store.set('qiaodoumayi_api_providers_v1', JSON.stringify([{ id: 'provider-soom', name: 'Soom', kind: 'openai', url: 'https://api.soomstudio.ai', key: 'soom-key', enabled: true, modelsPath: '/v1/models' }]));
        try {
            syncCustomModelTemplates([model]);
            expect(resolveNodeApiKey('', 'global-key', undefined, { modelId: model.id })).toBe('soom-key');
        } finally {
            syncCustomModelTemplates([]);
            vi.unstubAllGlobals();
        }
    });
    it('uses the model key and ignores platform group / global key', () => {
        expect(
            resolveNodeApiKey('sk-official', 'sk-global', undefined, {
                platformGroup: 'Default',
                modelId: 'deepseek-v4-flash-official',
                modelName: 'deepseek-flash',
                baseUrl: DEEPSEEK_OFFICIAL_BASE_URL,
            }),
        ).toBe('sk-official');
    });

    it('uses a user-saved key chosen in the picker and ignores the model key', () => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, String(value)); },
            removeItem: (key: string) => { store.delete(key); },
        });
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { id: 'user-soon', key: 'sk-user-soonstudio-key1', label: 'Soonstudio', color: '#dbeafe', textColor: '#1d4ed8' },
            { id: 'platform-group-default', key: 'sk-platform-default-token', label: 'default', color: '#e5e7eb', textColor: '#374151' },
        ]));
        try {
            expect(listUserCustomSavedApiKeys().map((item) => item.label)).toEqual(['Soonstudio']);
            expect(resolveNodeApiKey('model-key', 'global-key', undefined, {
                platformGroup: platformGroupForSavedApiKey('user-soon'),
                modelName: 'gpt-image-2',
            })).toBe('sk-user-soonstudio-key1');
            expect(resolveNodeApiKey('model-key', 'global-key', undefined, {
                platformGroup: platformGroupForSavedApiKey('missing'),
            })).toBe('model-key');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('Soon OpenRouter send uses the picker Key instead of the official model Key', () => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, String(value)); },
            removeItem: (key: string) => { store.delete(key); },
        });
        vi.stubGlobal('window', {
            localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, String(value)); } },
            dispatchEvent: () => true,
            addEventListener: () => {},
            removeEventListener: () => {},
        });
        store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { id: 'user-soon', key: 'sk-user-soonstudio-key1', label: 'Soonstudio', color: '#dbeafe', textColor: '#1d4ed8' },
        ]));
        store.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
            soonstudio: {
                baseUrl: 'https://api.soonstudio.ai/v1',
                globalApiKey: 'sk-soon_global',
                modelKeys: {},
                platform: {
                    systemToken: 'sys',
                    userId: '1',
                    groupTokens: [{ group: 'origin', key: 'sk-soon_origin', name: 'qdm-origin', updatedAt: 1 }],
                    pricing: null,
                    userSelf: null,
                    savedKeys: [],
                    deletedGroupKeyIds: [],
                },
            },
        }));
        try {
            setOpenRouterSendPlatform('soon');
            const modelId = 'openrouter:anthropic/claude-opus-5.5';
            expect(resolveNodeApiKey('sk-official-or', 'sk-comfly', undefined, {
                modelId,
                platformGroup: platformGroupForSavedApiKey('user-soon'),
            })).toBe('sk-user-soonstudio-key1');
            expect(resolveNodeApiKey('sk-official-or', 'sk-comfly', undefined, {
                modelId,
                platformGroup: 'origin',
            })).toBe('sk-soon_origin');
            expect(resolveNodeApiKey('sk-official-or', 'sk-comfly', undefined, {
                modelId,
                platformGroup: '__auto__',
            })).toBe('sk-soon_global');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('uses the MiMo official model key and ignores platform group / global key', () => {
        expect(
            resolveNodeApiKey('sk-mimo', 'sk-global', undefined, {
                platformGroup: 'Default',
                modelId: 'mimo-v2.6-pro-official',
                modelName: 'mimo-v2.6-pro',
                baseUrl: MIMO_OFFICIAL_BASE_URL,
            }),
        ).toBe('sk-mimo');
    });
});
