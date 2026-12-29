import { beforeEach, expect, it, vi } from 'vitest';
import { storeTileResult } from './studioImageTile';
import { normalizeToolbarOverflowOrder, TOOLBAR_OVERFLOW_NODE_TYPES } from '../../utils/toolbarOverflowOrder';

const mocks = vi.hoisted(() => ({ init: vi.fn(), save: vi.fn(), url: vi.fn(), cloud: vi.fn(), upload: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: mocks.init, saveBlobAsset: mocks.save, getAssetUrl: mocks.url } }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: mocks.cloud }));
vi.mock('../../utils/globalOssMaterial', () => ({ uploadBlobUrlToGlobalMaterialImage: mocks.upload }));
beforeEach(() => { vi.resetAllMocks(); mocks.cloud.mockReturnValue(false); mocks.url.mockResolvedValue('local-asset://tile-output'); });

it('keeps the original PNG in the asset store and records output dimensions for canvas transfer', async () => {
    const blob = new Blob(['original-png'], { type: 'image/png' });
    const item = await storeTileResult(blob, '纹理.png', { width: 3200, height: 1800 });
    expect(mocks.save).toHaveBeenCalledWith(item.id, blob, 'file://image-tile-local');
    expect(item).toMatchObject({ studioTool: 'tile', type: 'image', status: 'completed', width: 3200, height: 1800, _assetId: item.id, url: 'local-asset://tile-output' });
    expect(mocks.upload).not.toHaveBeenCalled();
});
it('keeps hosted originals separate from thumbnails and releases the temporary upload URL', async () => {
    mocks.cloud.mockReturnValue(true);
    mocks.upload.mockResolvedValue({ displayUrl: 'https://storage.test/thumb.png', remoteUrl: 'https://storage.test/original.png' });
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const item = await storeTileResult(new Blob(['png'], { type: 'image/png' }), 'texture', { width: 800, height: 600 });
    expect(item).toMatchObject({ url: 'https://storage.test/thumb.png', originalUrl: 'https://storage.test/original.png', _ossRemoteUrl: 'https://storage.test/original.png', _globalOssUrlOnly: true });
    expect(mocks.save).not.toHaveBeenCalled(); expect(revoke).toHaveBeenCalledTimes(1); revoke.mockRestore();
});
it('does not claim a saved result when either storage route fails', async () => {
    mocks.url.mockResolvedValue(null);
    await expect(storeTileResult(new Blob(), 'tile', { width: 1, height: 1 })).rejects.toThrow('本地缓存失败');
    mocks.cloud.mockReturnValue(true); mocks.upload.mockResolvedValue(null);
    await expect(storeTileResult(new Blob(), 'tile', { width: 1, height: 1 })).rejects.toThrow('图床失败');
});
it('removes canvas pins for tiling while preserving old-node creation exclusions', () => {
    expect(normalizeToolbarOverflowOrder(['image-tile', 'save'])).not.toContain('image-tile');
    expect(TOOLBAR_OVERFLOW_NODE_TYPES.has('image-tile')).toBe(true);
});
