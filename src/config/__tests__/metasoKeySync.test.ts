import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('syncs typed and selected keys between all Metaso models, persists and clears them', async () => {
    const values = new Map<string, string>();
    const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
    };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
    const { ApiConfigManager } = await import('../api.manager');
    const { isMetasoModel } = await import('../api.constants');
    let manager = new ApiConfigManager();
    const metaso = () => manager.getConfigs().filter(config => isMetasoModel(config.id));
    const unrelated = manager.getConfigs().filter(config => !isMetasoModel(config.id));
    const endpoints = metaso().map(config => [config.id, config.modelName, config.url]);
    expect(metaso()).toHaveLength(7);
    for (const source of metaso()) {
        manager.updateConfig(source.id, { key: 'fixture-metaso-key', savedApiKeyId: 'fixture-saved-key' });
        expect(metaso().every(config => config.key === 'fixture-metaso-key' && config.savedApiKeyId === 'fixture-saved-key')).toBe(true);
        manager.updateConfig(source.id, { key: 'fixture-typed-key', savedApiKeyId: undefined });
        expect(metaso().every(config => config.key === 'fixture-typed-key' && !config.savedApiKeyId)).toBe(true);
    }
    manager = new ApiConfigManager();
    expect(metaso().every(config => config.key === 'fixture-typed-key' && !config.savedApiKeyId)).toBe(true);
    expect(metaso().map(config => [config.id, config.modelName, config.url])).toEqual(endpoints);
    expect(manager.getConfigs().filter(config => !isMetasoModel(config.id))).toEqual(unrelated);
    const legacyConfigs = manager.getConfigs().filter(config => config.id !== 'minimax-h3-image-metaso' && config.id !== 'happywan-metaso');
    storage.setItem('qiaodoumayi_api_configs', JSON.stringify(legacyConfigs));
    manager = new ApiConfigManager();
    expect(manager.getConfigs().find(config => config.id === 'minimax-h3-image-metaso')).toMatchObject({
        type: 'Image', key: 'fixture-typed-key', url: 'https://metaso.cn/api/minimax',
    });
    expect(manager.getConfigs().find(config => config.id === 'happywan-metaso')).toMatchObject({
        type: 'Video', modelName: 'happywan', key: 'fixture-typed-key', url: 'https://metaso.cn/api/minimax',
    });
    manager.updateConfig(metaso()[0].id, { key: '', savedApiKeyId: undefined });
    manager = new ApiConfigManager();
    expect(metaso().every(config => config.key === '' && !config.savedApiKeyId)).toBe(true);
});
