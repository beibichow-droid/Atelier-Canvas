import { expect, it, vi } from 'vitest';
import { createPoseImagePreparation, type PoseImageIO } from './poseImagePreparation';
import { buildUrlOnlyNodePatch } from '../../utils/globalOssMaterial';
function fixture() {
    const store = { saveAsset: vi.fn(async () => true), saveBlobAsset: vi.fn(async () => true), getAssetUrl: vi.fn(async () => 'blob:cached' as string | null) };
    const io: PoseImageIO = { store: async () => store, blob: vi.fn(async () => new Blob(['data'])), id: () => 'pose-id', now: () => 123,
        ossEnabled: () => false, publicOss: () => false, normalizeOss: url => url,
        upload: vi.fn(async () => null), ossPatch: buildUrlOnlyNodePatch, warn: vi.fn() };
    return { io, store, ...createPoseImagePreparation(io) };
}
it.each(['https://test/image.png', 'data:image/png;base64,AA', 'blob:input'])('local preparation keeps durable identity for %s', async source => {
    const f = fixture(), result = await f.local(source);
    expect(result).toMatchObject({ url: 'blob:cached', contentAssetId: 'pose-id', settingsExtras: { _assetId: 'pose-id', _blobUrl: 'blob:cached' } });
    expect(f.store.saveAsset).toHaveBeenCalledTimes(source.startsWith('http') ? 1 : 0);
    expect(f.store.saveBlobAsset).toHaveBeenCalledTimes(source.startsWith('http') ? 0 : 1);
});
it.each(['false', 'throw'] as const)('save %s keeps source and does not invent a durable asset', async mode => {
    const f = fixture(); if (mode === 'false') f.store.saveBlobAsset.mockResolvedValue(false); else f.store.saveBlobAsset.mockRejectedValue(new Error('disk'));
    const result = await f.local('blob:source'); expect(result).toEqual({ url: 'blob:source', settingsExtras: { mediaType: 'image' } });
    expect(f.store.getAssetUrl).not.toHaveBeenCalled(); expect(f.io.warn).toHaveBeenCalledTimes(1);
});
it('saved asset remains recoverable when immediate preview resolution fails', async () => {
    const f = fixture(); f.store.getAssetUrl.mockRejectedValue(new Error('preview'));
    const result = await f.local('blob:source'); expect(result).toMatchObject({ url: 'blob:source', contentAssetId: 'pose-id' });
});
it('unsupported references are returned without creating fake asset identity', async () => {
    const f = fixture(); expect(await f.local('local-asset://known')).toEqual({ url: 'local-asset://known', settingsExtras: { mediaType: 'image' } });
    expect(f.store.saveAsset).not.toHaveBeenCalled();
});
it('existing public OSS references retain URL-only metadata without reupload', async () => {
    const f = fixture(); f.io.ossEnabled = () => true; f.io.publicOss = () => true;
    const result = await f.resolve('https://test/images/a.png'); expect(result.settingsExtras._ossRemoteUrl).toBe('https://test/images/a.png');
    expect(result.contentAssetId).toBeUndefined(); expect(f.io.upload).not.toHaveBeenCalled();
});
it('OSS upload keeps thumbnail/original mapping and sanitized filename', async () => {
    const f = fixture(); f.io.ossEnabled = () => true;
    f.io.upload = vi.fn(async () => ({ remoteUrl: 'https://test/images/a.png', displayUrl: 'https://test/thumbnails/a.webp', mediaType: 'image' as const }));
    const result = await f.resolve('blob:source', 'camera/a');
    expect(result.url).toBe('https://test/thumbnails/a.webp'); expect(result.settingsExtras._ossRemoteUrl).toBe('https://test/images/a.png');
    expect(f.io.upload).toHaveBeenCalledWith('blob:source', 'camera_a_123.png'); expect(f.store.saveBlobAsset).not.toHaveBeenCalled();
});
it('null OSS result retains local fallback; thrown upload errors retain caller error handling', async () => {
    const f = fixture(); f.io.ossEnabled = () => true;
    expect((await f.resolve('blob:source')).contentAssetId).toBe('pose-id');
    f.io.upload = async () => { throw new Error('upload'); }; await expect(f.resolve('blob:source')).rejects.toThrow('upload');
});
