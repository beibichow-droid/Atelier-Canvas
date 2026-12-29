import { expect, it, vi } from 'vitest';
import { mediaFixture, imageNode, deferred } from './mediaFixture';
import { planInputImageMediaChange } from '../mediaChangePlan';
import { mergeMediaPatch } from '../mediaDocument';
const file = new File(['image'], 'image.png', { type: 'image/png' });
const result = (name: string) => ({ remoteUrl: 'https://test/images/' + name + '.png', displayUrl: 'https://test/thumbnails/' + name + '.webp', mediaType: 'image' as const });
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };

it('clears stale local identity and thumbnails when replacing raw content', () => {
    const current = imageNode('source', { thumbnailUrl: 'old', _contentAssetId: 'old', settings: {
        _localCacheAssetId: 'old', _assetId: 'old', _canvasDisplayPreviewUrl: 'old-preview', mediaRevision: 4 } });
    const patch = planInputImageMediaChange(current, { content: 'new', settings: { ...current.settings, mediaType: 'image' } });
    const next = mergeMediaPatch(current, patch);
    expect(next._contentAssetId).toBeUndefined(); expect(next.thumbnailUrl).toBeUndefined();
    expect(next.settings?._localCacheAssetId).toBeUndefined(); expect(next.settings?.mediaRevision).toBe(5);
});
it('keeps new local assets and fresh previews while removing old OSS fields', () => {
    const current = imageNode('source', { settings: { _ossRemoteUrl: 'old', _assetId: 'old' } });
    const next = mergeMediaPatch(current, planInputImageMediaChange(current, {
        content: 'new', _contentAssetId: 'new-id', settings: { _canvasDisplayPreviewUrl: 'new-preview' } }));
    expect(next.settings).toMatchObject({ _localCacheAssetId: 'new-id', _canvasDisplayPreviewUrl: 'new-preview' });
    expect(next.settings?._ossRemoteUrl).toBeUndefined();
});
it('OSS replacement keeps the local blob preview so the node does not flash a progressive remote JPEG', () => {
    const n = imageNode('source', { settings: { _canvasDisplayPreviewUrl: 'blob:https://app/preview', _useCanvasPreviewDisplay: true } });
    const next = mergeMediaPatch(n, planInputImageMediaChange(n, { content: 'https://test/thumbnails/new.webp', settings: {
        _ossRemoteUrl: 'https://test/images/new.png', _ossThumbnailUrl: 'https://test/thumbnails/new.webp', _ossUrlOnlyMode: true } }));
    expect(next.settings?._canvasDisplayPreviewUrl).toBe('blob:https://app/preview');
});
it('OSS replacement preserves remote/thumb and clears local asset binding', () => {
    const n = imageNode('source', { _contentAssetId: 'old', settings: { _localCacheAssetId: 'old' } });
    const next = mergeMediaPatch(n, planInputImageMediaChange(n, { content: 'thumb', settings: {
        _ossRemoteUrl: 'remote', _ossThumbnailUrl: 'thumb', _ossUrlOnlyMode: true } }));
    expect(next.settings?._ossRemoteUrl).toBe('remote'); expect(next._contentAssetId).toBeUndefined();
});
it('audio replacement keeps strip layout and does not discard unrelated settings', () => {
    const n = imageNode('source', { settings: { prompt: 'keep' } });
    const next = mergeMediaPatch(n, planInputImageMediaChange(n, { content: 'data:audio/mpeg;base64,AA', settings: { mediaType: 'audio' } }));
    expect(next.height).toBeLessThan(280); expect(next.settings?.prompt).toBe('keep');
});
it('source and default-port reference order are one functional document write', () => {
    const f = mediaFixture(); f.defer();
    f.commands.commit({ content: 'https://test/new.png' });
    f.replace(f.nodes.map(n => n.id === 'target' ? { ...n, prompt: 'concurrent edit' } : n));
    f.flush();
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'https://test/new.png']);
    expect(f.nodes[1].prompt).toBe('concurrent edit');
});
it('oref/sref links are not rewritten', () => {
    const f = mediaFixture(); f.ports.connections![0].inputType = 'sref';
    f.commands.commit({ content: 'https://test/new.png' });
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'https://test/old.png']);
});
it('reversed uploads publish only the latest; stale failure is consumed without local fallback', async () => {
    const f = mediaFixture();
    const old = f.commands.uploadFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    const newer = f.commands.uploadFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(2));
    f.uploads[1].resolve(result('new')); expect(await newer).toBe(true);
    f.uploads[0].reject(new Error('old fail')); expect(await old).toBe(true);
    expect(f.nodes[0].content).toBe(result('new').displayUrl); expect(f.warnings).toEqual([]);
});
it('current upload failure resets busy and retains fallback contract', async () => {
    const f = mediaFixture(), work = f.commands.uploadFile(file);
    await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    f.uploads[0].reject(new Error('failure')); expect(await work).toBe(false);
    expect(f.nodes[0].settings?._ossUploading).toBe(false); expect(f.warnings).toHaveLength(1);
});
it('overlapping upload placeholders preserve original reference aliases until the winner commits', async () => {
    const f = mediaFixture(), old = f.commands.uploadFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    const latest = f.commands.uploadFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(2));
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', 'https://test/old.png']);
    f.uploads[1].resolve(result('winner')); await latest;
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', result('winner').remoteUrl]);
    f.uploads[0].resolve(result('old')); await old;
    expect(f.nodes[1].settings?.inputImageOrder).toEqual(['other', result('winner').remoteUrl]);
});
it('a direct media edit supersedes pending upload', async () => {
    const f = mediaFixture(), work = f.commands.uploadFile(file);
    await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    f.commands.commit({ content: 'manual replacement' }); f.uploads[0].resolve(result('old'));
    await work; expect(f.nodes[0].content).toBe('manual replacement');
});
it('instant local preview and durable result remap references without losing same-event commit', async () => {
    const f = mediaFixture(); f.defer();
    f.commands.commit({ content: 'new data' }); f.commands.persistLocal(file); f.flush();
    const job = f.persists[0];
    job.options!.onInstantPreview!({ assetId: 'asset', previewUrl: 'https://test/thumbnails/local.webp' });
    f.flush(); job.resolve({ assetId: 'asset', previewUrl: 'https://test/thumbnails/local.webp', durableContent: 'https://asset.localhost/full.png' });
    await tick(); f.flush();
    expect(f.nodes[0].content).toBe('https://asset.localhost/full.png');
    expect(f.nodes[0]._contentAssetId).toBe('asset'); expect(f.previews).toHaveLength(2);
});
it('new media selection rejects old local final and preview callbacks', async () => {
    const f = mediaFixture(); f.commands.persistLocal(file);
    f.commands.commit({ content: 'newer' });
    f.persists[0].options!.onInstantPreview!({ assetId: 'stale', previewUrl: 'stale' });
    f.persists[0].resolve({ assetId: 'stale', previewUrl: 'stale', durableContent: 'stale' }); await tick();
    expect(f.nodes[0].content).toBe('newer'); expect(f.previews).toEqual([]);
});
it('manual resizing during persistence is preserved', async () => {
    const f = mediaFixture(); f.commands.persistLocal(file);
    f.replace(f.nodes.map(n => n.id === 'source' ? { ...n, width: 700, height: 500, settings: { hasCustomSize: true } } : n));
    f.persists[0].resolve({ assetId: 'asset', previewUrl: 'thumb', intrinsic: { width: 4096, height: 2048 } });
    await tick();
    expect(f.nodes[0]).toMatchObject({ width: 700, height: 500, settings: { hasCustomSize: true } });
});
it.each(['document', 'unmount'] as const)('%s invalidates pending accepted writes and async work', async kind => {
    const f = mediaFixture(); f.defer(); f.commands.commit({ content: 'queued' });
    const work = f.commands.uploadFile(file);
    await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    if (kind === 'document') f.ports.document!.replace('other', false); else f.dispose();
    f.uploads[0].resolve(result('old')); await work; f.flush();
    expect(f.nodes[0].content).toBe('https://test/old.png'); expect(f.previews).toEqual([]);
});
it('external same-id media replacement cancels pending IO, but geometry does not', async () => {
    const f = mediaFixture(); f.commands.persistLocal(file);
    f.replace([imageNode('source', { content: 'external' }), f.nodes[1]]);
    f.persists[0].resolve({ assetId: 'stale', previewUrl: 'stale', durableContent: 'stale' }); await tick();
    expect(f.nodes[0].content).toBe('external');
});

it.each(['replace', 'document', 'unmount'] as const)('%s during animated-image detection prevents stale upload and placeholder writes', async kind => {
    const f = mediaFixture(), header = deferred<ArrayBuffer>();
    const webp = new File(['webp'], 'slow.webp', { type: 'image/webp' });
    const slice = vi.spyOn(webp, 'slice').mockReturnValue({ arrayBuffer: () => header.promise } as Blob);
    const upload = vi.spyOn(f.ports.io, 'upload').mockResolvedValue(result('old'));
    const work = f.commands.uploadFile(webp);
    await vi.waitFor(() => expect(slice).toHaveBeenCalled());
    if (kind === 'replace') f.commands.commit({ content: 'newer' });
    else if (kind === 'document') f.ports.document!.replace('next', false);
    else f.dispose();
    const before = f.nodes;
    header.resolve(new ArrayBuffer(0));
    expect(await work).toBe(true);
    expect(upload).not.toHaveBeenCalled();
    expect(f.nodes).toBe(before);
    f.dispose();
});

it('a queued upload placeholder cannot overwrite an external media replacement', async () => {
    const f = mediaFixture(); f.defer();
    const work = f.commands.uploadFile(file); await vi.waitFor(() => expect(f.uploads).toHaveLength(1));
    f.replace([imageNode('source', { content: 'external' }), f.nodes[1]]);
    f.flush();
    f.uploads[0].resolve(result('old')); await work;
    expect(f.nodes[0].content).toBe('external');
    expect(f.nodes[0].settings?._ossUploading).not.toBe(true);
    f.dispose();
});
