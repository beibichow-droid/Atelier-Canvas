import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ init: vi.fn(), save: vi.fn(), url: vi.fn(), oss: vi.fn(), upload: vi.fn(), changing: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: mocks.init, saveBlobAsset: mocks.save, getAssetUrl: mocks.url } }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: mocks.oss }));
vi.mock('../../utils/globalOssMaterial', () => ({ uploadBlobUrlToGlobalMaterialImage: mocks.upload }));
vi.mock('../../utils/cacheStorageGuard', () => ({ isStorageTransactionActive: mocks.changing }));
import { storeDualAlphaResult } from './dualAlphaAssets';
import { DEFAULT_DUAL_ALPHA_OPTIONS } from './dualAlphaCore';
const png = new Blob(['png'], { type: 'image/png' });
beforeEach(() => { vi.clearAllMocks(); mocks.changing.mockReturnValue(false); mocks.oss.mockReturnValue(false); mocks.save.mockResolvedValue('asset-id'); mocks.url.mockResolvedValue('blob:local-result'); });
it('stores original transparent PNG and uses a stable history identity for retries', async () => {
    const item = await storeDualAlphaResult(png, 'test', { width: 12, height: 8 }, DEFAULT_DUAL_ALPHA_OPTIONS, 'result-id');
    expect(mocks.save).toHaveBeenCalledWith('result-id', png, 'file://dual-alpha-local');
    expect(item).toMatchObject({ id: 'result-id', studioTool: 'dual-alpha', status: 'completed', width: 12, height: 8, _assetId: 'result-id' });
    expect(mocks.upload).not.toHaveBeenCalled();
});
it('does not silently switch storage modes or report a failed write as saved', async () => {
    mocks.save.mockResolvedValue(null);
    await expect(storeDualAlphaResult(png, 'test', { width: 12, height: 8 }, DEFAULT_DUAL_ALPHA_OPTIONS, 'id')).rejects.toThrow('本地缓存保存失败');
    mocks.oss.mockReturnValue(true); mocks.upload.mockResolvedValue(null);
    await expect(storeDualAlphaResult(png, 'test', { width: 12, height: 8 }, DEFAULT_DUAL_ALPHA_OPTIONS, 'id')).rejects.toThrow('图床保存失败');
    expect(mocks.save).toHaveBeenCalledTimes(1);
});
it('preserves alpha-capable OSS original and thumbnail URLs', async () => {
    mocks.oss.mockReturnValue(true); mocks.upload.mockResolvedValue({ remoteUrl: 'https://example.test/original.png', displayUrl: 'https://example.test/preview.png' });
    const item = await storeDualAlphaResult(png, 'test', { width: 12, height: 8 }, DEFAULT_DUAL_ALPHA_OPTIONS, 'id');
    expect(item).toMatchObject({ originalUrl: 'https://example.test/original.png', thumbnailUrl: 'https://example.test/preview.png', _globalOssUrlOnly: true });
    expect(mocks.save).not.toHaveBeenCalled();
});
