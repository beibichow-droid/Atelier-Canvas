import { expect, it, vi } from 'vitest';
import { deferred, imageNode, mediaFixture } from './mediaFixture';
import { calcInputImageNodeDisplaySize } from '../../../../../utils/imageOptimizer';
const file = new File(['fixture'], 'image.png', { type: 'image/png' });
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function fixture() {
    const f = mediaFixture(); f.ports.io.ossEnabled = () => false; f.ports.io.localMode = () => false;
    const read = vi.fn(async () => 'data:image/png;base64,AA');
    const dimensions = vi.fn(async () => ({ width: 1200, height: 600 }));
    f.ports.fileIO = { describe: async () => ({ nodeName: 'image', mediaType: 'image' }), read, dimensions };
    return { ...f, get nodes() { return f.nodes; }, read, dimensions };
}
it('picker commits decoded geometry, content, color reset and connected references atomically', async () => {
    const f = fixture(); f.replace([imageNode('source', { settings: { colorAdjust: 'old', lutColor: 'old', prompt: 'keep' } }), f.nodes[1]]);
    f.defer(); await f.commands.importFile(file); expect(f.nodes[0].content).toBe('https://test/old.png'); f.flush();
    expect(f.nodes[0]).toMatchObject({ content: 'data:image/png;base64,AA', ...calcInputImageNodeDisplaySize(1200, 600) });
    expect(f.nodes[0].settings).toMatchObject({ imageSize: '1200×600', prompt: 'keep' });
    expect(f.nodes[0].settings?.colorAdjust).toBeUndefined(); expect(f.nodes[0].settings?.lutColor).toBeUndefined();
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'data:image/png;base64,AA']);
});
it('drop uses the existing large-image processing policy and retains non-picker color policy', async () => {
    const f = fixture(); f.replace([imageNode('source', { settings: { colorAdjust: 'keep' } }), f.nodes[1]]);
    await f.commands.importFile(file, 'drop'); expect(f.read).toHaveBeenCalledWith(file, true);
    expect(f.nodes[0].settings).toMatchObject({ disableThumbnailCreationOnImport: true, colorAdjust: 'keep' });
});
it('new selection supersedes preprocessing before old work can even upload', async () => {
    const f = fixture(), old = deferred<{ nodeName: string; mediaType: 'image' }>();
    f.ports.fileIO!.describe = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue({ nodeName: 'new', mediaType: 'image' });
    const first = f.commands.importFile(file); await f.commands.importFile(file);
    old.resolve({ nodeName: 'old', mediaType: 'image' }); await first;
    expect(f.nodes[0].nodeName).toBe('new'); expect(f.read).toHaveBeenCalledTimes(1);
});
it.each(['replace', 'switch', 'unmount', 'external'] as const)('%s during file read rejects stale media and sizing', async mode => {
    const f = fixture(), read = deferred<string>(); f.read.mockReturnValue(read.promise);
    const work = f.commands.importFile(file); await tick();
    if (mode === 'replace') f.commands.commit({ content: 'newer' });
    if (mode === 'switch') f.ports.document!.replace('next', false);
    if (mode === 'unmount') f.dispose();
    if (mode === 'external') f.replace([imageNode('source', { content: 'external' }), f.nodes[1]]);
    const before = f.nodes; read.resolve('data:image/png;base64,OLD'); await work;
    expect(f.nodes).toBe(before); expect(f.dimensions).not.toHaveBeenCalled();
});
it('superseded OSS failure cannot fall through to file decoding', async () => {
    const f = fixture(); f.ports.io.ossEnabled = () => true;
    const work = f.commands.importFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1)); f.commands.commit({ content: 'newer' });
    f.uploads[0].reject(new Error('stale')); await work;
    expect(f.read).not.toHaveBeenCalled(); expect(f.warnings).toEqual([]); expect(f.nodes[0].content).toBe('newer');
});
it('current OSS failure falls back once and preserves pre-upload downstream aliases', async () => {
    const f = fixture(); f.ports.io.ossEnabled = () => true;
    const work = f.commands.importFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1)); f.uploads[0].reject(new Error('network')); await work;
    expect(f.read).toHaveBeenCalledTimes(1); expect(f.nodes[0].settings?._ossUploading).toBeFalsy();
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'data:image/png;base64,AA']);
});
it('OSS success publishes thumbnail without reading the original locally', async () => {
    const f = fixture(); f.ports.io.ossEnabled = () => true;
    const work = f.commands.importFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    f.uploads[0].resolve({ remoteUrl: 'https://test/images/new.png', displayUrl: 'https://test/thumbnails/new.webp', mediaType: 'image' }); await work;
    expect(f.read).not.toHaveBeenCalled(); expect(f.dimensions).not.toHaveBeenCalled();
    expect(f.nodes[0].content).toBe('https://test/thumbnails/new.webp');
});
it('manual size and unrelated edits survive decode AND later local-cache completion', async () => {
    const f = fixture(), size = deferred<{ width: number; height: number }>();
    f.ports.io.localMode = () => true; f.dimensions.mockReturnValue(size.promise);
    const work = f.commands.importFile(file); await tick();
    f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, width: 777, height: 444, settings: { ...n.settings, hasCustomSize: true, prompt: 'edited' } } : n));
    size.resolve({ width: 1200, height: 600 }); await work;
    f.persists[0].resolve({ assetId: 'local', previewUrl: 'blob:local', intrinsic: { width: 2400, height: 1200 } }); await tick();
    expect(f.nodes[0]).toMatchObject({ width: 777, height: 444, settings: { hasCustomSize: true, prompt: 'edited', imageSize: '2400×1200' } });
});
it('queued file commit and synchronous cache preview both survive the same event', async () => {
    const f = fixture(); f.ports.io.localMode = () => true; f.defer();
    f.ports.io.persist = async (_id, _file, options) => {
        options?.onInstantPreview?.({ assetId: 'instant', previewUrl: 'blob:instant', intrinsic: { width: 1200, height: 600 } });
        return { assetId: 'durable', previewUrl: 'blob:durable', durableContent: 'asset:durable', intrinsic: { width: 1200, height: 600 } };
    };
    await f.commands.importFile(file); await tick(); f.flush();
    expect(f.nodes[0].content).toBe('asset:durable'); expect(f.nodes[0]._contentAssetId).toBe('durable');
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'local-asset://durable']);
});
it.each(['video', 'audio'] as const)('%s retains media type without an image probe or image persistence', async mediaType => {
    const f = fixture(); f.ports.fileIO!.describe = async () => ({ nodeName: 'clip', mediaType });
    await f.commands.importFile(new File(['clip'], 'clip.mp4'));
    expect(f.nodes[0].settings?.mediaType).toBe(mediaType); expect(f.dimensions).not.toHaveBeenCalled();
    if (mediaType === 'video') expect(f.nodes[0].videoFileName).toBe('clip.mp4');
});
it('rejects empty files before describe or upload', async () => {
    const f = fixture();
    await f.commands.importFile(new File([], 'empty.png', { type: 'image/png' }));
    expect(f.read).not.toHaveBeenCalled();
    expect(f.nodes[0].content).toBe('https://test/old.png');
});
it('read errors are handled and keep the existing document in non-OSS mode', async () => {
    const f = fixture(), before = f.nodes; f.read.mockRejectedValue(new Error('read failed'));
    await expect(f.commands.importFile(file)).resolves.toBeUndefined();
    expect(f.nodes).toBe(before); expect(f.warnings).toEqual(['导入文件失败']);
});
it('a switch after decode but before queued commit rejects document and reference writes', async () => {
    const f = fixture(); f.defer(); await f.commands.importFile(file);
    f.ports.document!.replace('next', false); f.flush(); expect(f.nodes[0].content).toBe('https://test/old.png');
});
