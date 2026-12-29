import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock } = vi.hoisted(() => ({
    invokeMock: vi.fn(async () => null),
}));

vi.mock('@tauri-apps/api/core', () => ({
    invoke: invokeMock,
}));

import { assetStore } from '../assetStore';
import { contentStore } from '../contentStore';
import { thumbnailStore } from '../thumbnailStore';

type ContentStoreInternals = {
    addToLargeCache(id: string, content: string): void;
};

type ThumbnailStoreInternals = {
    db: IDBDatabase | null;
    updateSizeThumbnailCache(cacheKey: string, data: string): void;
};

type AssetStoreInternals = {
    db: IDBDatabase | null;
};

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

describe('storage cleanup regressions', () => {
    beforeAll(async () => {
        await Promise.all([contentStore.init(), thumbnailStore.init(), assetStore.init()]);
    });

    beforeEach(() => {
        invokeMock.mockReset();
        invokeMock.mockResolvedValue(null);
        thumbnailStore.clearMemoryCache();
    });

    it('contentStore.delete removes the matching large cache entry', async () => {
        const internals = contentStore as unknown as ContentStoreInternals;
        internals.addToLargeCache('large-delete-target', 'large-content');
        internals.addToLargeCache('large-delete-keep', 'keep-content');

        await contentStore.delete('large-delete-target');

        expect(contentStore.getFromCacheSync('large-delete-target')).toBeNull();
        expect(contentStore.getFromCacheSync('large-delete-keep')).toBe('keep-content');
        expect(contentStore.getMemoryCacheDetails().largeCount).toBe(1);
    });

    it('contentStore.clear removes large cache entries and waits for Rust cache clearing', async () => {
        const internals = contentStore as unknown as ContentStoreInternals;
        internals.addToLargeCache('large-clear-target', 'large-content');
        let finishRustClear: (() => void) | undefined;
        invokeMock.mockImplementation((command: string) => {
            if (command === 'rust_cache_clear') {
                return new Promise<null>((resolve) => {
                    finishRustClear = () => resolve(null);
                });
            }
            return Promise.resolve(null);
        });
        let clearFinished = false;

        const clearPromise = contentStore.clear().then(() => {
            clearFinished = true;
        });
        await vi.waitFor(() => expect(finishRustClear).toBeTypeOf('function'));

        expect(contentStore.getMemoryCacheDetails().largeCount).toBe(0);
        expect(clearFinished).toBe(false);
        finishRustClear?.();
        await clearPromise;
        expect(invokeMock).toHaveBeenCalledWith('rust_cache_clear');
    });

    it('thumbnailStore.delete removes all size variants from memory and IndexedDB', async () => {
        const internals = thumbnailStore as unknown as ThumbnailStoreInternals;
        const db = internals.db;
        expect(db).not.toBeNull();
        if (!db) return;

        internals.updateSizeThumbnailCache('delete-sizes_256', 'data:image/webp;base64,one');
        internals.updateSizeThumbnailCache('delete-sizes_512', 'data:image/webp;base64,two');
        internals.updateSizeThumbnailCache('keep-sizes_256', 'data:image/webp;base64,keep');

        const write = db.transaction(['sizes'], 'readwrite');
        const sizes = write.objectStore('sizes');
        sizes.put({ id: 'delete-sizes', size: 256, data: 'one', size_bytes: 6, createdAt: 1 });
        sizes.put({ id: 'delete-sizes', size: 512, data: 'two', size_bytes: 6, createdAt: 1 });
        sizes.put({ id: 'keep-sizes', size: 256, data: 'keep', size_bytes: 8, createdAt: 1 });
        await waitForTransaction(write);

        await thumbnailStore.delete('delete-sizes');

        expect(thumbnailStore.getStats().sizeVariants).toBe(1);
        const read = db.transaction(['sizes'], 'readonly');
        const remainingDeleted = await requestResult(read.objectStore('sizes').index('byId').getAllKeys('delete-sizes'));
        const remainingKept = await requestResult(read.objectStore('sizes').index('byId').getAllKeys('keep-sizes'));
        expect(remainingDeleted).toEqual([]);
        expect(remainingKept).toHaveLength(1);
    });

    it('thumbnailStore.getStorageUsage scans records without getAll', async () => {
        const internals = thumbnailStore as unknown as ThumbnailStoreInternals;
        const db = internals.db;
        expect(db).not.toBeNull();
        if (!db) return;

        const clear = db.transaction(['thumbnails', 'previews', 'sizes', 'metadata'], 'readwrite');
        clear.objectStore('thumbnails').clear();
        clear.objectStore('previews').clear();
        clear.objectStore('sizes').clear();
        clear.objectStore('metadata').clear();
        await waitForTransaction(clear);

        const write = db.transaction(['thumbnails', 'previews', 'sizes', 'metadata'], 'readwrite');
        write.objectStore('thumbnails').put({ id: 'usage-thumb', data: 'abc', size: 3 });
        write.objectStore('previews').put({ id: 'usage-preview', data: 'abcd', size: 4 });
        write.objectStore('sizes').put({ id: 'usage-size', size: 256, data: 'abcde', size_bytes: 5, createdAt: 1 });
        write.objectStore('metadata').put({
            id: 'usage-meta',
            originalSize: 12,
            width: 1,
            height: 1,
            type: 'image/png',
            hasThumbnail: true,
            hasPreview: true,
            createdAt: 1,
        });
        await waitForTransaction(write);

        const getAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        const usage = await thumbnailStore.getStorageUsage();

        expect(getAllSpy).not.toHaveBeenCalled();
        expect(usage.count).toBe(4);
        expect(usage.totalSize).toBeGreaterThanOrEqual(12);
        getAllSpy.mockRestore();
    });

    it('assetStore.getStorageUsage accumulates sizes without getAllAssets', async () => {
        const internals = assetStore as unknown as AssetStoreInternals;
        const db = internals.db;
        expect(db).not.toBeNull();
        if (!db) return;

        const clear = db.transaction(['assets'], 'readwrite');
        clear.objectStore('assets').clear();
        await waitForTransaction(clear);

        const write = db.transaction(['assets'], 'readwrite');
        const assets = write.objectStore('assets');
        assets.put({ id: 'usage-one', blob: new Blob(['one']), mimeType: 'text/plain', size: 3, remoteUrl: '', cachedAt: 1 });
        assets.put({ id: 'usage-two', blob: new Blob(['second']), mimeType: 'text/plain', size: 6, remoteUrl: '', cachedAt: 1 });
        await waitForTransaction(write);

        const getAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll');
        const usage = await assetStore.getStorageUsage();

        expect(getAllSpy).not.toHaveBeenCalled();
        expect(usage).toMatchObject({ totalSize: 9, count: 2, formattedSize: '9.00 B' });
        getAllSpy.mockRestore();
    });
});
