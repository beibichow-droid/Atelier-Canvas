import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

it('defaults API and material prefixes across all media hosting profiles', async () => {
    const mod = await import('../mediaHostingOss');
    for (const profile of [
        mod.getDefaultAliyunOssProviderProfile(),
        mod.getDefaultCloudinaryProviderProfile(),
        mod.getDefaultPosProviderProfile(),
        mod.getDefaultQiniuProviderProfile(),
        mod.getDefaultMediaHostingOssConfig(),
    ]) {
        expect(profile.prefix).toBe(mod.DEFAULT_MEDIA_HOSTING_API_PREFIX);
        expect(profile.materialPrefix).toBe(mod.DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX);
    }
    expect(mod.DEFAULT_MEDIA_HOSTING_API_PREFIX).toBe('seedance');
    expect(mod.DEFAULT_MEDIA_HOSTING_MATERIAL_PREFIX).toBe('canvas-materials/');
    expect(mod.getDefaultCloudinaryProviderProfile().cloudinaryFolder).toBe('canvas-materials');
});

it('fills empty stored prefixes with defaults', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
    });
    const mod = await import('../mediaHostingOss');
    store.set(mod.MEDIA_HOSTING_OSS_STORAGE_KEY, JSON.stringify({
        version: 2,
        provider: 'qiniu',
        profiles: { qiniu: { bucket: 'demo', prefix: '', materialPrefix: '' } },
    }));
    expect(mod.loadMediaHostingOssConfig()).toMatchObject({
        prefix: 'seedance',
        materialPrefix: 'canvas-materials/',
    });
});

it('preserves existing custom non-empty prefixes', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
    });
    const mod = await import('../mediaHostingOss');
    store.set(mod.MEDIA_HOSTING_OSS_STORAGE_KEY, JSON.stringify({
        version: 2,
        provider: 'qiniu',
        profiles: { qiniu: { bucket: 'demo', prefix: 'custom-api', materialPrefix: 'my-assets/' } },
    }));
    expect(mod.loadMediaHostingOssConfig()).toMatchObject({
        prefix: 'custom-api',
        materialPrefix: 'my-assets/',
    });
});
