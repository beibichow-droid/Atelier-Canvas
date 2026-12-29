import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('migrates saved legacy models to canvas and preserves unrelated custom models', async () => {
    const values = new Map<string, string>();
    class MemoryStorage {
        getItem(key: string) { return values.get(key) ?? null; }
        setItem(key: string, value: string) { values.set(key, value); }
        removeItem(key: string) { values.delete(key); }
    }
    const storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    storage.setItem('qiaodoumayi_api_configs', JSON.stringify([
        { id: 'jimeng-cli-5.0-pro', modelName: '5.0pro', type: 'Image' },
        { id: 'jimeng-cli-seedance2.5', modelName: 'seedance2.5', type: 'Video' },
        { id: 'jimeng-cli-4.6', modelName: 'canvas:seedream_4.6', type: 'Image' },
        { id: 'jimeng-cli-3.0', modelName: '3.0', type: 'Image' },
        { id: 'jimeng-cli-canvas-seedance2.5-draft', modelName: 'canvas:seedance_2.5_draft', type: 'Video' },
        { id: 'jimeng-cli-canvas-minimax-h3', modelName: 'canvas:minimax_h3', type: 'Video' },
        { id: 'custom-retain', isCustom: true, provider: '自定义', modelName: 'keep', type: 'Image', url: 'https://example.com/v1/images/generations', key: 'test-key' },
    ]));
    const { apiConfigManager } = await import('../api.manager');
    const configs = apiConfigManager.getConfigs();
    expect(configs.find(c => c.id === 'jimeng-cli-5.0-pro')?.modelName).toBe('canvas:seedream_5.0_pro');
    expect(configs.find(c => c.id === 'jimeng-cli-seedance2.5')?.modelName).toBe('canvas:seedance_2.5');
    expect(configs.some(c => c.id === 'jimeng-cli-3.0')).toBe(false);
    expect(configs.find(c => c.id === 'jimeng-cli-canvas-seedance2.5-draft')?.modelName).toBe('canvas:seedance_2.5_draft');
    expect(configs.some(c => c.id === 'jimeng-cli-canvas-minimax-h3')).toBe(false);
    expect(configs.some(c => c.id === 'jimeng-cli-4.6')).toBe(false);
    const media = configs.filter(c => c.id.startsWith('jimeng-cli-'));
    expect(media.filter(c => c.type === 'Image')).toHaveLength(17);
    expect(media.filter(c => c.type === 'Video')).toHaveLength(22);
    expect(media.filter(c => c.type === '3D')).toHaveLength(4);
    const audio = configs.filter(c => c.id.startsWith('jimeng-canvas-audio-'));
    expect(audio).toHaveLength(11);
    expect(audio.filter(c => c.type === 'Speech')).toHaveLength(10);
    expect(configs.map(c => c.modelName)).toEqual(expect.arrayContaining([
        'canvas:jm_image_model_anycook', 'canvas:wan_3.0_prime', 'canvas:minimax_speech_2.8_hd',
        'canvas:seedtts3', 'canvas:seed_audio_v1_5', 'canvas:jm_image_model_gg_bp_3', 'canvas:dreamina_happywan_prime',
        'canvas:pixverse_v7', 'canvas:dreamina_kling_45_preview_draft', 'canvas:dreamina_vidu_q4', 'canvas:seed3d_3_0',
        'canvas:seedance_2.6', 'canvas:seedance_2.6_flash', 'canvas:speech_v_v3', 'canvas:speech_v_v4',
    ]));
    expect(configs.find(c => c.id === 'custom-retain')).toMatchObject({ modelName: 'keep', key: 'test-key', url: 'https://example.com/v1/images/generations' });
});
