import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    previews: new Map<string, string>(),
    pending: [] as Array<{ run: () => Promise<unknown>; resolve: (value: any) => void; reject: (error: unknown) => void; signal?: AbortSignal }>,
    invoke: vi.fn(),
    readThumbnail: vi.fn(),
}));
vi.mock('../localPreviewWorkQueue', () => ({
    runLocalPreviewWork: (run: () => Promise<unknown>, signal?: AbortSignal) => new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const entry = { run, resolve, reject, signal };
        state.pending.push(entry);
        signal?.addEventListener('abort', () => {
            const i = state.pending.indexOf(entry);
            if (i >= 0) { state.pending.splice(i, 1); reject(signal.reason); }
        }, { once: true });
    }),
}));
vi.mock('../../hooks/useCacheDirectory', () => ({
    ensureCacheRootReadyForWrite: async () => {},
    localCacheManager: {
        ensureRestored: async () => {}, isAvailable: () => true,
        getDirectoryPathTauri: () => 'C:/fixture',
        getAssetManifestMeta: (id: string) => ({ fileName: `images/${id}.png`, mimeType: 'image/png' }),
        hasAsset: (id: string) => !id.startsWith('preview_') || state.previews.has(id),
        hasThumbnail: (id: string) => state.previews.has(`preview_${id}`),
        readThumbnail: (id: string) => state.readThumbnail(id),
        getConvertFileSrcForAsset: async (id: string) => state.previews.get(id) || null,
        registerExistingAsset: async (meta: { assetId: string }) => {
            state.previews.set(meta.assetId, `asset://fixture/thumbnails/${meta.assetId}.jpg`);
        },
    },
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => state.invoke(...args) }));
vi.mock('../historyOssBackup', () => ({ isHistoryOssPublicUrlKnownMissing: () => false }));

import { ensureLocalPreviewDisplayUrl, writeLocalAssetVideoPreviewViaRust } from '../historyLocalAssetResolve';

beforeEach(() => {
    state.previews.clear(); state.pending.splice(0);
    state.invoke.mockReset().mockImplementation(async (_command, { args }) => ({
        assetId: args.previewAssetId, relativePath: `thumbnails/${args.previewAssetId}.jpg`,
        absolutePath: `C:/fixture/thumbnails/${args.previewAssetId}.jpg`, size: 1024, mimeType: 'image/jpeg',
    }));
    state.readThumbnail.mockReset().mockImplementation(async (id) => state.previews.get(`preview_${id}`));
});
const flushPreview = async () => {
    const task = state.pending.shift()!;
    try { task.resolve(await task.run()); } catch (error) { task.reject(error); }
};

describe('canvas cancellation reaches local disk preview work', () => {
    it('drops an unneeded image without falling back to JS decode or delayed retry', async () => {
        const controller = new AbortController();
        const task = ensureLocalPreviewDisplayUrl('cancel-image', { allowVideoOriginal: false, signal: controller.signal });
        const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        controller.abort();
        await rejected;
        await vi.waitFor(() => expect(state.pending).toHaveLength(0));
        expect(state.invoke).not.toHaveBeenCalled();
        const fresh = ensureLocalPreviewDisplayUrl('cancel-image', { allowVideoOriginal: false });
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        await flushPreview();
        await expect(fresh).resolves.toContain('preview_cancel-image.jpg');
        expect(state.invoke).toHaveBeenCalledTimes(1);
    });

    it('keeps a shared image for background persistence and reuses its disk preview', async () => {
        const controller = new AbortController();
        const ui = ensureLocalPreviewDisplayUrl('shared-image', { allowVideoOriginal: false, signal: controller.signal });
        const background = ensureLocalPreviewDisplayUrl('shared-image', { allowVideoOriginal: false });
        const rejected = expect(ui).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        controller.abort(); await rejected;
        expect(state.pending[0].signal?.aborted).toBe(false);
        await flushPreview();
        const url = await background;
        await expect(ensureLocalPreviewDisplayUrl('shared-image', { allowVideoOriginal: false })).resolves.toBe(url);
        expect(state.invoke).toHaveBeenCalledTimes(1);
        expect(state.pending).toHaveLength(0);
    });

    it('cancels only unused video poster jobs, preserving a shared video request', async () => {
        const a = new AbortController();
        const obsolete = writeLocalAssetVideoPreviewViaRust('unused-video', 'videos/unused.mp4', 512, a.signal);
        const rejected = expect(obsolete).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        a.abort(); await rejected;
        await vi.waitFor(() => expect(state.pending).toHaveLength(0));
        const b = new AbortController();
        const ui = writeLocalAssetVideoPreviewViaRust('shared-video', 'videos/shared.mp4', 512, b.signal);
        const background = writeLocalAssetVideoPreviewViaRust('shared-video', 'videos/shared.mp4');
        const uiRejected = expect(ui).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        b.abort(); await uiRejected;
        await vi.waitFor(() => expect(state.pending).toHaveLength(1));
        await flushPreview();
        await expect(background).resolves.toContain('preview_shared-video.jpg');
        expect(state.invoke).toHaveBeenCalledTimes(1);
        expect(state.invoke.mock.calls[0][0]).toBe('write_local_asset_video_preview');
    });
});
