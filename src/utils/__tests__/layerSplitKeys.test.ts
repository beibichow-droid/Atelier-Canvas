import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { PLATFORM_GROUP_TOKENS_STORAGE_KEY, PLATFORM_PRICING_CACHE_STORAGE_KEY } from '../platformGroupTokens';
import { apiConfigManager } from '../../config';
import { SAVED_API_KEYS_STORAGE_KEY, platformGroupForSavedApiKey } from '../savedApiKeys';
import { LAYER_SPLIT_DEFAULT_KEY, layerSplitKeyScope, listLayerSplitKeys, readLayerSplitKeyChoices, writeLayerSplitKeyChoice } from '../layerSplitKeys';

let storage: Map<string, string>;
vi.mock('../../config', () => ({ apiConfigManager: { getConfigById: vi.fn() } }));
const connection = (baseUrl: string, key: string, deletedGroupKeyIds: string[] = []) => ({
    baseUrl, globalApiKey: key, modelKeys: {},
    platform: { systemToken: '', userId: '', savedKeys: [], deletedGroupKeyIds,
        groupTokens: [{ group: 'default', key, name: 'default', updatedAt: 0 }] },
});
beforeEach(() => {
    vi.mocked(apiConfigManager.getConfigById).mockReset();
    storage = new Map([
        ['qiaodoumayi_global_base_url', 'https://ai.comfly.org'],
        [ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
            comfly: connection('https://ai.comfly.org', 'sk-comfly_0123456789abcdef'),
            soonstudio: connection('https://api.soonstudio.ai', 'sk-soon_0123456789abcdef'),
        })],
        [PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([{ group: 'default', key: 'sk-comfly_0123456789abcdef', updatedAt: 0 }])],
        [SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([
            { id: 'comfly', key: 'sk-comfly_0123456789abcdef', label: 'Comfly Key' },
            { id: 'soon', key: 'sk-soon_0123456789abcdef', label: 'Soon Key' },
            { id: 'manual', key: 'unassigned-key', label: '手动保存' },
        ])],
    ]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

it('separates identically named group tokens by endpoint and filters other endpoint saved keys', () => {
    const soon = listLayerSplitKeys('soon', 'https://api.soonstudio.ai');
    const api = listLayerSplitKeys('api', 'https://ai.comfly.org');
    expect(soon.find(item => item.value === 'default')?.apiKey).toBe('sk-soon_0123456789abcdef');
    expect(api.find(item => item.value === 'default')?.apiKey).toBe('sk-comfly_0123456789abcdef');
    expect(soon.some(item => item.value === platformGroupForSavedApiKey('comfly'))).toBe(false);
    expect(api.some(item => item.value === platformGroupForSavedApiKey('soon'))).toBe(false);
    expect(soon.find(item => item.value === platformGroupForSavedApiKey('soon'))?.channelGroup).toBe('default');
});

it('keeps RunningHub independent of gateway groups and only offers its model-bound manual key', () => {
    expect(listLayerSplitKeys('runninghub', 'https://www.runninghub.ai').map(item => item.value)).toEqual([LAYER_SPLIT_DEFAULT_KEY]);
    vi.mocked(apiConfigManager.getConfigById).mockReturnValue({ key: 'unassigned-key' } as any);
    const keys = listLayerSplitKeys('runninghub', 'https://www.runninghub.ai');
    expect(keys.map(item => item.value)).toEqual([LAYER_SPLIT_DEFAULT_KEY, platformGroupForSavedApiKey('manual')]);
});

it('filters Soon keys using its own decomposition catalog even when another gateway is active', () => {
    const connections = JSON.parse(storage.get(ENDPOINT_CONNECTIONS_STORAGE_KEY)!);
    const platform = connections.soonstudio.platform;
    platform.groupTokens.push({ group: 'sd-global', key: 'sk-soon_wrong_0123456789abcdef', name: 'sd-global', updatedAt: 0 });
    platform.pricing = { source: 'soonstudio', models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['default'] }] };
    storage.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));
    storage.set(PLATFORM_PRICING_CACHE_STORAGE_KEY, JSON.stringify({ models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['sd-global'] }] }));
    const saved = JSON.parse(storage.get(SAVED_API_KEYS_STORAGE_KEY)!);
    saved.push({ id: 'wrong-group', label: 'Wrong group alias', key: 'sk-soon_wrong_0123456789abcdef' });
    storage.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify(saved));
    expect(listLayerSplitKeys('soon', 'https://api.soonstudio.ai').map(item => item.value)).toEqual([
        LAYER_SPLIT_DEFAULT_KEY, 'default', platformGroupForSavedApiKey('soon'),
    ]);
});

it('uses the active Soon catalog and never assumes unrelated groups support an uncatalogued model', () => {
    storage.set('qiaodoumayi_global_base_url', 'https://api.soonstudio.ai');
    storage.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify(['default', 'vip', 'sd-global'].map(group => ({ group, key: `sk-soon_${group}_0123456789abcdef`, name: group, updatedAt: 0 }))));
    storage.set(PLATFORM_PRICING_CACHE_STORAGE_KEY, JSON.stringify({ source: 'soonstudio', models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['vip'] }] }));
    expect(listLayerSplitKeys('soon', 'https://api.soonstudio.ai').map(item => item.value)).toEqual([LAYER_SPLIT_DEFAULT_KEY, 'vip']);
    storage.delete(PLATFORM_PRICING_CACHE_STORAGE_KEY);
    expect(listLayerSplitKeys('soon', 'https://api.soonstudio.ai').map(item => item.value)).toEqual([LAYER_SPLIT_DEFAULT_KEY, 'default']);
});

it('recognizes a custom API endpoint when its configured URL includes /v1', () => {
    storage.set('qiaodoumayi_global_base_url', 'https://gateway.example/v1');
    expect(listLayerSplitKeys('api', 'https://gateway.example').find(item => item.value === 'default')?.apiKey).toBe('sk-comfly_0123456789abcdef');
});

it('remembers choices independently for API, Fal, Soon and endpoint changes without saving secrets', () => {
    const api = layerSplitKeyScope('api', 'https://ai.comfly.org');
    const fal = layerSplitKeyScope('fal', 'https://ai.comfly.org');
    const soon = layerSplitKeyScope('soon', 'https://api.soonstudio.ai');
    writeLayerSplitKeyChoice(api, 'default');
    writeLayerSplitKeyChoice(fal, platformGroupForSavedApiKey('manual'));
    writeLayerSplitKeyChoice(soon, platformGroupForSavedApiKey('soon'));
    expect(readLayerSplitKeyChoices()).toEqual({ [api]: 'default', [fal]: platformGroupForSavedApiKey('manual'), [soon]: platformGroupForSavedApiKey('soon') });
    expect(readLayerSplitKeyChoices()[layerSplitKeyScope('api', 'https://ai.t8star.cn')]).toBeUndefined();
    expect(storage.get('qiaodoumayi_layer_split_keys')).not.toContain('sk-');
});

it('excludes deleted groups from inactive endpoint snapshots', () => {
    storage.set(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({
        soonstudio: connection('https://api.soonstudio.ai', 'sk-soon_0123456789abcdef', ['platform-group-default']),
    }));
    expect(listLayerSplitKeys('soon', 'https://api.soonstudio.ai').some(item => item.value === 'default')).toBe(false);
});

it('matches nb3 keys against Nano Banana 3 pricing groups instead of Seedream layerize or nano-banana', () => {
    storage.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([
        { group: 'seedream', key: 'sk-comfly_seedream_0123456789abcdef', updatedAt: 0 },
        { group: 'nb1', key: 'sk-comfly_nb1_0123456789abcdef', updatedAt: 0 },
        { group: 'fal', key: 'sk-comfly_fal_0123456789abcdef', updatedAt: 0 },
    ]));
    storage.set(PLATFORM_PRICING_CACHE_STORAGE_KEY, JSON.stringify({
        endpointId: 'comfly',
        models: [
            { model_name: 'bytedance/seedream/v5/pro/layerize', enable_groups: ['seedream'] },
            { model_name: 'nano-banana', enable_groups: ['nb1'] },
            { model_name: 'google/nano-banana-3/layer-decomposition', enable_groups: ['fal'] },
        ],
    }));
    expect(listLayerSplitKeys('nb3', 'https://ai.comfly.org').map(item => item.value)).toEqual([
        LAYER_SPLIT_DEFAULT_KEY, 'fal',
    ]);

    // When the decomposition endpoint is absent from pricing, fall back to nano-banana-3 rather than nano-banana.
    storage.set(PLATFORM_PRICING_CACHE_STORAGE_KEY, JSON.stringify({
        endpointId: 'comfly',
        models: [
            { model_name: 'bytedance/seedream/v5/pro/layerize', enable_groups: ['seedream'] },
            { model_name: 'nano-banana', enable_groups: ['nb1'] },
            { model_name: 'nano-banana-3', enable_groups: ['fal'] },
        ],
    }));
    expect(listLayerSplitKeys('nb3', 'https://ai.comfly.org').map(item => item.value)).toEqual([
        LAYER_SPLIT_DEFAULT_KEY, 'fal',
    ]);
});

it('keeps Soon Fal channel groups selectable for nb3', () => {
    storage.set('qiaodoumayi_global_base_url', 'https://api.soonstudio.ai');
    storage.set(PLATFORM_GROUP_TOKENS_STORAGE_KEY, JSON.stringify([
        { group: 'default', key: 'sk-soon_default_0123456789abcdef', updatedAt: 0 },
        { group: 'fal', key: 'sk-soon_fal_0123456789abcdef', updatedAt: 0 },
    ]));
    storage.set(PLATFORM_PRICING_CACHE_STORAGE_KEY, JSON.stringify({
        source: 'soonstudio',
        endpointId: 'soonstudio',
        models: [{ model_name: 'bytedance/seedream/v5/pro/layerize', enable_groups: ['default'] }],
    }));
    expect(listLayerSplitKeys('nb3', 'https://api.soonstudio.ai').map(item => item.value)).toEqual([
        LAYER_SPLIT_DEFAULT_KEY, 'fal',
    ]);
});
