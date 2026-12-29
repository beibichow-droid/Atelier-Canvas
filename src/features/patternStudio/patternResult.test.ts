import { beforeEach, expect, it, vi } from 'vitest';
import { storePatternResult } from './patternResult';

const io = vi.hoisted(() => ({ init: vi.fn(), save: vi.fn(), url: vi.fn(), cloud: vi.fn(), upload: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: io.init, saveBlobAsset: io.save, getAssetUrl: io.url } }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: io.cloud }));
vi.mock('../../utils/globalOssMaterial', () => ({ uploadBlobUrlToGlobalMaterialImage: io.upload }));
beforeEach(() => { vi.resetAllMocks(); io.cloud.mockReturnValue(false); io.url.mockResolvedValue('local-asset://pattern'); });

it('preserves the full PNG and dimensions for the existing history/canvas transfer', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const item = await storePatternResult(blob, '同心圆', { width: 4000, height: 4000 });
    expect(io.save).toHaveBeenCalledWith(item.id, blob, 'file://pattern-studio-local');
    expect(item).toMatchObject({ studioTool: 'pattern', type: 'image', status: 'completed', width: 4000, height: 4000, _assetId: item.id, url: 'local-asset://pattern' });
    expect(io.upload).not.toHaveBeenCalled();
});

it('keeps the hosted original separate from its thumbnail and releases temporary URLs', async () => {
    io.cloud.mockReturnValue(true);
    io.upload.mockResolvedValue({ displayUrl: 'https://storage.test/thumb.png', remoteUrl: 'https://storage.test/original.png' });
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    try {
        const item = await storePatternResult(new Blob(['png'], { type: 'image/png' }), '点阵', { width: 2000, height: 2000 });
        expect(item).toMatchObject({ url: 'https://storage.test/thumb.png', originalUrl: 'https://storage.test/original.png', _globalOssUrlOnly: true });
        expect(io.save).not.toHaveBeenCalled();
        expect(revoke).toHaveBeenCalledTimes(1);
    } finally { revoke.mockRestore(); }
});

it('reports storage failures instead of returning a successful history item', async () => {
    io.url.mockResolvedValue(null);
    await expect(storePatternResult(new Blob(), '图案', { width: 1, height: 1 })).rejects.toThrow('本地缓存失败');
    io.cloud.mockReturnValue(true); io.upload.mockResolvedValue(null);
    await expect(storePatternResult(new Blob(), '图案', { width: 1, height: 1 })).rejects.toThrow('图床失败');
});
