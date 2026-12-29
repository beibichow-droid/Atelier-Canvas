import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ native: true, invoke: vi.fn(), path: '', exists: vi.fn(), register: vi.fn() }));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => mock.native }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mock.invoke }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: mock.exists }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    ensureRestored: vi.fn(), getDirectoryPathTauri: () => 'E:/cache',
    getAssetSourcePath: () => mock.path, registerExistingAsset: mock.register,
    getConvertFileSrcForAsset: () => 'http://asset.localhost/cached.mp4',
} }));
import { resolveVideoFrameSource } from '../videoFrameSource';
beforeEach(() => {
    vi.clearAllMocks(); mock.native = true; mock.path = ''; mock.exists.mockResolvedValue(true);
    mock.invoke.mockResolvedValue({ relativePath: 'videos/cached.mp4', absolutePath: 'E:/cache/videos/cached.mp4', mimeType: 'video/mp4', size: 100 });
    mock.register.mockImplementation(() => { mock.path = 'E:/cache/videos/cached.mp4'; return true; });
});
it('materializes a remote video once for concurrent frames, then reuses the disk source', async () => {
    const url = 'https://cdn.test/no-cors.mp4';
    expect(await Promise.all([resolveVideoFrameSource(url), resolveVideoFrameSource(url)])).toEqual(['http://asset.localhost/cached.mp4', 'http://asset.localhost/cached.mp4']);
    await resolveVideoFrameSource(url);
    expect(mock.invoke).toHaveBeenCalledOnce();
    expect(mock.invoke).toHaveBeenCalledWith('download_url_to_local_asset', expect.objectContaining({ args: expect.objectContaining({ url, cacheRoot: 'E:/cache' }) }));
});
it('keeps local asset URLs and browser sources on their existing path', async () => {
    expect(await resolveVideoFrameSource('http://asset.localhost/E%3A/video.mp4')).toBe('http://asset.localhost/E%3A/video.mp4');
    mock.native = false;
    expect(await resolveVideoFrameSource('https://cdn.test/browser.mp4')).toBe('https://cdn.test/browser.mp4');
    expect(mock.invoke).not.toHaveBeenCalled();
});
it('does not register a failed download and allows a later retry', async () => {
    mock.invoke.mockRejectedValueOnce(new Error('503'));
    await expect(resolveVideoFrameSource('https://cdn.test/retry.mp4')).rejects.toThrow('503');
    expect(mock.register).not.toHaveBeenCalled();
    expect(await resolveVideoFrameSource('https://cdn.test/retry.mp4')).toBe('http://asset.localhost/cached.mp4');
});
it('does not report an unregistered source as ready', async () => {
    mock.register.mockReturnValueOnce(false);
    await expect(resolveVideoFrameSource('https://cdn.test/register.mp4')).rejects.toThrow('登记失败');
});
