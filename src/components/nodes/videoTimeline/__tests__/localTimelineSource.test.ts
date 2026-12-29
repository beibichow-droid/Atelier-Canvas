import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    invoke: vi.fn(), root: vi.fn(), register: vi.fn(), url: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('../../../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    ensureRestored: vi.fn(), getDirectoryPathTauri: mocks.root,
    registerExistingAsset: mocks.register, getConvertFileSrcForAsset: mocks.url,
} }));
vi.mock('../../../../utils/tauriBinaryIpc', () => ({
    inferMimeFromPath: (path: string) => path.endsWith('.png') ? 'image/png' : 'video/mp4',
}));
import { cacheTimelineLocalFile } from '../localTimelineSource';

beforeEach(() => {
    vi.clearAllMocks(); mocks.root.mockReturnValue('E:/缓存');
    mocks.invoke.mockResolvedValue({ succeeded: 1, failures: [] });
    mocks.register.mockResolvedValue(true); mocks.url.mockResolvedValue('http://asset.localhost/cached');
});
it('copies the complete video natively and returns a persistent URL without reading bytes into JS', async () => {
    const result = await cacheTimelineLocalFile('D:/素材/a 视频.mp4', 'timeline-1');
    expect(mocks.invoke.mock.calls).toEqual([['copy_local_files_batch', {
        items: [{ src: 'D:/素材/a 视频.mp4', dest: 'E:/缓存/videos/timeline-1.mp4' }],
    }]]);
    expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'timeline-1', relativePath: 'videos/timeline-1.mp4' }));
    expect(result).toMatchObject({ url: 'http://asset.localhost/cached', localFilePath: 'E:/缓存/videos/timeline-1.mp4' });
});
it('keeps images in the existing image cache', async () => {
    await cacheTimelineLocalFile('D:/still.png', 'timeline-image');
    expect(mocks.register).toHaveBeenCalledWith(expect.objectContaining({ relativePath: 'images/timeline-image.png', mimeType: 'image/png' }));
});
it('does not register or report an unsuccessful copy as ready', async () => {
    mocks.invoke.mockResolvedValue({ succeeded: 0, failures: ['source missing'] });
    await expect(cacheTimelineLocalFile('D:/missing.mp4', 'timeline-missing')).rejects.toThrow('source missing');
    expect(mocks.register).not.toHaveBeenCalled(); expect(mocks.url).not.toHaveBeenCalled();
});
it('allows the existing fallback only when no disk cache is configured', async () => {
    mocks.root.mockReturnValue(null);
    expect(await cacheTimelineLocalFile('D:/video.mp4', 'timeline-no-cache')).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
});
