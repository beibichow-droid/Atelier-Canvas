import { expect, it, vi } from 'vitest';
import { mediaFixture, imageNode, deferred } from './mediaFixture';
import type { InputImageCanvasDropResult } from '../../../../../utils/inputImageCanvasDrop';
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const history = (extra = {}) => JSON.stringify({ type: 'history-item', item: { id: 'history', type: 'image', ...extra } });
const material = JSON.stringify({ type: 'material-library-asset', assetPath: 'asset/path', parentPath: 'parent', assetName: 'name.png' });
const result = (settings = {}): InputImageCanvasDropResult => ({ content: 'https://test/thumbnails/new.webp',
    nodeName: 'history name', settings: { mediaType: 'image', _ossRemoteUrl: 'https://test/images/new.png', _ossThumbnailUrl: 'https://test/thumbnails/new.webp', ...settings }, mediaType: 'image' });
function fixture() {
    const f = mediaFixture();
    const resolve = vi.fn(async (): Promise<InputImageCanvasDropResult | null> => result());
    const image = vi.fn(async () => ({ width: 512, height: 256 }));
    const video = vi.fn(async () => ({ width: 1920, height: 1080 }));
    f.ports.transferIO = { history: resolve, imageSize: image, videoSize: video };
    return { ...f, get nodes() { return f.nodes; }, resolve, image, video };
}
it('known history dimensions publish thumbnail and downstream references without fetching the original', async () => {
    const f = fixture(); await f.commands.importTransfer(history({ width: 4096, height: 2048 }));
    expect(f.image).not.toHaveBeenCalled(); expect(f.nodes[0]).toMatchObject({ nodeName: 'history name', content: result().content, settings: { imageSize: '4096×2048' } });
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'https://test/images/new.png']);
});
it('resolved intrinsic size takes precedence over history size', async () => {
    const f = fixture(); f.resolve.mockResolvedValue(result({ imageSize: '2048x1024' }));
    await f.commands.importTransfer(history({ width: 512, height: 256 }));
    expect(f.nodes[0].settings?.imageSize).toBe('2048×1024'); expect(f.image).not.toHaveBeenCalled();
});
it('unknown-size history publishes first, then only valid layout while preserving manual edits', async () => {
    const f = fixture(), size = deferred<{ width: number; height: number }>(); f.image.mockReturnValue(size.promise);
    const work = f.commands.importTransfer(history()); await tick(); expect(f.nodes[0].content).toBe(result().content);
    f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, width: 777, height: 444, settings: { ...n.settings, hasCustomSize: true, prompt: 'keep' } } : n));
    size.resolve({ width: 2048, height: 1024 }); await work;
    expect(f.nodes[0]).toMatchObject({ width: 777, height: 444, settings: { hasCustomSize: true, prompt: 'keep', imageSize: '2048×1024' } });
});
it.each(['replace', 'switch', 'unmount'] as const)('%s invalidates an already-published history probe', async mode => {
    const f = fixture(), size = deferred<{ width: number; height: number }>(); f.image.mockReturnValue(size.promise);
    const work = f.commands.importTransfer(history()); await tick();
    if (mode === 'replace') f.commands.commit({ content: 'newer' });
    if (mode === 'switch') f.ports.document!.replace('other', false); if (mode === 'unmount') f.dispose();
    const before = f.nodes; size.resolve({ width: 4096, height: 4096 }); await work; expect(f.nodes).toBe(before);
});
it('queued geometry is canceled by a newer media command, even in the same project', async () => {
    const f = fixture(), size = deferred<{ width: number; height: number }>(); f.image.mockReturnValue(size.promise);
    const work = f.commands.importTransfer(history()); await tick(); f.defer();
    size.resolve({ width: 4096, height: 4096 }); await work; f.commands.commit({ content: 'newer' }); f.flush();
    expect(f.nodes[0]).toMatchObject({ content: 'newer', width: 260, height: 280 });
});
it('layout-only completion does not clone downstream reference nodes', async () => {
    const f = fixture(), size = deferred<{ width: number; height: number }>(); f.image.mockReturnValue(size.promise);
    const work = f.commands.importTransfer(history()); await tick(); const downstream = f.nodes[1];
    size.resolve({ width: 1024, height: 512 }); await work;
    expect(f.nodes[1]).toBe(downstream); expect(f.nodes[0].settings?.imageSize).toBe('1024×512');
});
it('overlapping history resolves publish only the latest', async () => {
    const f = fixture(), old = deferred<InputImageCanvasDropResult | null>(); f.resolve.mockReturnValueOnce(old.promise);
    const work = f.commands.importTransfer(history()); await f.commands.importTransfer(history({ width: 512, height: 256 }));
    const before = f.nodes; old.resolve({ ...result(), content: 'old' }); await work; expect(f.nodes).toBe(before);
});
it('material drop keeps its metadata, current unrelated settings, title and concurrent geometry', async () => {
    const f = fixture(), pending = deferred<{ content: string; settingsExtras: Record<string, unknown> } | null>();
    f.ports.resolveMaterialLibraryDrop = vi.fn(() => pending.promise);
    const work = f.commands.importTransfer(material);
    f.replace([imageNode('source', { width: 555, settings: { prompt: 'keep', hasCustomSize: true } }), f.nodes[1]]);
    pending.resolve({ content: 'blob:material', settingsExtras: { _assetId: 'new-id', _materialLibraryPath: 'asset/path' } }); await work;
    expect(f.nodes[0]).toMatchObject({ nodeName: 'name', width: 555, settings: { hasCustomSize: true, prompt: 'keep', _materialLibraryPath: 'asset/path' } });
    expect(f.ports.resolveMaterialLibraryDrop).toHaveBeenCalledWith('asset/path', 'parent');
});
it('material resolve finishing after a file selection cannot overwrite that file', async () => {
    const f = fixture(), pending = deferred<{ content: string; settingsExtras: Record<string, unknown> } | null>();
    f.ports.resolveMaterialLibraryDrop = () => pending.promise;
    const work = f.commands.importTransfer(material); f.commands.commit({ content: 'new-file' });
    pending.resolve({ content: 'old-material', settingsExtras: {} }); await work; expect(f.nodes[0].content).toBe('new-file');
});
it('invalid JSON uses the captured File fallback; a stale resolver failure does not', async () => {
    const f = fixture(); f.ports.io.ossEnabled = () => false; f.ports.io.localMode = () => false;
    const read = vi.fn(async () => 'data:audio/mpeg;base64,AA');
    f.ports.fileIO = { describe: async () => ({ nodeName: 'audio', mediaType: 'audio' }), read, dimensions: f.image };
    const file = new File(['audio'], 'a.mp3'); await f.commands.importTransfer('{bad', file); expect(read).toHaveBeenCalledTimes(1);
    const old = deferred<InputImageCanvasDropResult | null>(); f.resolve.mockReturnValue(old.promise);
    const work = f.commands.importTransfer(history(), file); f.commands.commit({ content: 'new' }); old.reject(new Error('stale')); await work;
    expect(read).toHaveBeenCalledTimes(1); expect(f.nodes[0].content).toBe('new');
});
it.each(['video', 'audio'] as const)('%s preserves poster/type without fetching the image original', async mediaType => {
    const f = fixture(); f.resolve.mockResolvedValue({ content: 'blob:clip', settings: { mediaType, _blobUrl: 'blob:clip' }, mediaType, videoPosterUrl: 'poster' });
    await f.commands.importTransfer(history()); expect(f.nodes[0].settings?.mediaType).toBe(mediaType);
    expect(f.image).not.toHaveBeenCalled(); expect(f.video).toHaveBeenCalledTimes(mediaType === 'video' ? 1 : 0);
    expect(f.nodes[0].videoPosterUrl).toBe('poster');
});
