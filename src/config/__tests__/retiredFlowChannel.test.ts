import { expect, it, vi } from 'vitest';
import type { ApiConfig } from '../api.types';
import { DEFAULT_GEN_MODEL_CHANNEL, GEN_MODEL_CHANNEL_TABS, parseSelectedGenModelChannel } from '../../utils/genModelChannel';

it('discards the retired Flow models on import and restart while preserving other channels', async () => {
    const values = new Map<string, string>();
    const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
    };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
    try {
        const { ApiConfigManager } = await import('../api.manager');
        const modelName = 'gemini-3.1-flash-image';
        const custom: ApiConfig = { id: 'custom-my-image', type: 'Image', provider: 'My image', modelName, isCustom: true, key: '', url: 'https://example.test' };
        const old = ['flow:gemini-3.1-flash-image', 'flow:gemini-3.1-flash-lite-image', 'flow:veo-fast'].map(id => ({ ...custom, id, isCustom: false }));
        const previous = [...old, custom];
        storage.setItem('qiaodoumayi_api_configs', JSON.stringify(previous));
        const manager = new ApiConfigManager();
        expect(manager.getConfigs().some(c => c.id.startsWith('flow:'))).toBe(false);
        expect(manager.getConfigs().find(c => c.id === custom.id)?.modelName).toBe(modelName);
        manager.updateConfigs(previous);
        expect(manager.getConfigs()).toEqual([custom]);
        expect(GEN_MODEL_CHANNEL_TABS.map(t => t.id)).not.toContain('flow');
        expect(parseSelectedGenModelChannel('flow')).toBe(DEFAULT_GEN_MODEL_CHANNEL);
    } finally {
        vi.unstubAllGlobals();
    }
});
