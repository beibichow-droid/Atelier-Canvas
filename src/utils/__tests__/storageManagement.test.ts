import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({
    invoke: vi.fn(), root: 'C:/storage-test', nodes: [] as unknown[], version: 1, busy: false,
    config: { provider: 'qiniu', endpoint: 'z0', bucket: 'test-bucket', accessKeyId: 'test-key', accessKeySecret: 'test-secret', prefix: 'canvas-materials', qiniuDomain: 'https://cdn.test' },
    manifest: { assets: {} as Record<string, any> }, forget: vi.fn(), forgetCloud: vi.fn(), records: {} as Record<string, unknown>,
    blobs: {} as Record<string, string>,
    saveRecords: vi.fn(), flushAssets: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: fixtures.invoke, convertFileSrc: (path: string) => `asset://${path}` }));
vi.mock('../../hooks/useCacheDirectory', () => ({
    getResolvedCacheRootAbsolutePath: async () => fixtures.root,
    localCacheManager: { ensureRestored: async () => {}, flushPendingAssets: fixtures.flushAssets, flushManifest: async () => {}, getManifest: () => fixtures.manifest, forgetDeletedStorageFiles: fixtures.forget },
}));
vi.mock('../cacheDirectorySwitch', () => ({ flushCacheDirectoryState: fixtures.saveRecords, isCacheDirectoryContentKey: (key: string) => key.startsWith('qiaodoumayi_') }));
vi.mock('../yieldToMain', () => ({ yieldToMain: async () => {} }));
vi.mock('../cacheDirLocalStorage', () => ({ flushDiskLocalStorage: async () => {} }));
vi.mock('../canvasStore', () => ({ getCanvasStoreState: () => ({ nodes: fixtures.nodes }), getCanvasStoreVersion: () => fixtures.version }));
vi.mock('../localSkillSessionDb', () => ({ readLocalSkillRecords: async () => fixtures.records }));
vi.mock('../../stores/taskRuntimeStore', () => ({ taskRuntimeStore: { hasActiveGeneratingTasks: () => fixtures.busy } }));
vi.mock('../../app/studioShell/studioActivity', () => ({ studioActivitySnapshot: () => ({ chat: new Set(), skill: new Set(), canvas: new Set() }) }));
vi.mock('../mediaHostingOss', () => ({
    getMediaHostingProvider: () => fixtures.config.provider, getMediaHostingProviderDisplayName: () => '七牛云',
    getMaterialRootPrefix: () => 'canvas-materials/',
    loadMediaHostingOssConfig: () => ({ ...fixtures.config }), normalizeQiniuRegion: (region: string) => region,
}));
vi.mock('../globalOssUploadDedup', () => ({ forgetGlobalOssUploadKeys: fixtures.forgetCloud }));
vi.mock('../helpers', () => ({ getAssetIdForDisplayBlobUrl: (url: string) => fixtures.blobs[url] || null }));
function createBrowserDb(name: string, store: string) {
    return new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(store, { keyPath: 'id' });
        request.onsuccess = () => { request.result.close(); resolve(); };
        request.onerror = () => reject(request.error);
    });
}
vi.mock('../assetStore', () => ({ assetStore: { init: () => createBrowserDb('QiaodoumayiAssetCache', 'assets') } }));
vi.mock('../contentStore', () => ({ contentStore: { init: () => createBrowserDb('qiaodoumayi_content_store', 'contents') } }));

import { collectStorageReferences, deleteStorageSelection, isStorageScanCurrent, scanStorage, storageCategory, storageProtection, type StorageEntry } from '../storageManagement';
import { clearStorageMediaPreviews, loadStorageMediaPreview as loadStorageCloudPreview, loadStorageMediaSource, storageMediaKind, storagePreviewEntry, storagePreviewIndex } from '../storageCloudPreview';

const old = Date.now() - 100 * 86400000;
const object = (key: string) => ({ key, size: 1234, modified: old, etag: 'version-1' });
const localInventory = { files: [], references: [], complete: true, warnings: [] };
const entry = (path = 'canvas-materials/images/orphan.png'): StorageEntry => ({ path, size: 1234, modified: old, category: storageCategory(path), aliases: [path], reason: '' });

beforeEach(() => {
    clearStorageMediaPreviews();
    fixtures.invoke.mockReset(); fixtures.forget.mockReset(); fixtures.forgetCloud.mockReset();
    fixtures.saveRecords.mockReset().mockResolvedValue(undefined); fixtures.flushAssets.mockReset().mockResolvedValue(undefined);
    fixtures.nodes = []; fixtures.records = {}; fixtures.version = 1; fixtures.busy = false; fixtures.root = 'C:/storage-test'; fixtures.config.bucket = 'test-bucket'; fixtures.config.provider = 'qiniu';
    fixtures.manifest = { assets: {} };
    fixtures.blobs = {};
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] || null,
        getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key), clear: () => values.clear() });
    fixtures.invoke.mockImplementation(async (command: string) => {
        if (command === 'storage_scan_local') return { ...localInventory };
        if (command === 'storage_cloud_page') return { items: [object('canvas-materials/images/orphan.png')], marker: '', complete: true };
        return null;
    });
});

describe('storage snapshot and media previews', () => {
    it('checks cached scope without scanning and rejects changed roots or credentials', async () => {
        const local = await scanStorage('local');
        const cloud = await scanStorage('cloud');
        fixtures.invoke.mockClear();
        expect(await isStorageScanCurrent(local)).toBe(true);
        expect(await isStorageScanCurrent(cloud)).toBe(true);
        expect(fixtures.invoke).not.toHaveBeenCalled();
        fixtures.config.bucket = 'another-bucket';
        expect(await isStorageScanCurrent(cloud)).toBe(false);
        expect(await isStorageScanCurrent(local)).toBe(true);
        fixtures.root = 'C:/another-root';
        expect(await isStorageScanCurrent(local)).toBe(false);
    });
    it('prefers an unambiguous real thumbnail and recognizes legacy media directories', () => {
        const image = entry('seedance/legacy.png');
        const cover = entry('canvas-materials/thumbnails/legacy-list.webp');
        expect(storagePreviewEntry(image, storagePreviewIndex([cover]))).toBe(cover);
        expect(storagePreviewEntry(image, storagePreviewIndex([cover, entry('another/thumbnails/legacy-list.webp')]))).toBe(image);
        expect(storageMediaKind('seedance/legacy.png')).toBe('image');
        expect(storageMediaKind('videos/clip.mp4')).toBe('video');
        expect(storageMediaKind('audio/voice.wav')).toBe('audio');
        expect(storageMediaKind('projects/payload.json')).toBeNull();
    });
    it('reuses small previews and never downloads full original bytes through existing object commands', async () => {
        const scan = await scanStorage('cloud');
        fixtures.invoke.mockClear();
        fixtures.invoke.mockResolvedValue('data:image/png;base64,preview');
        const first = loadStorageCloudPreview(scan, entry());
        expect(await loadStorageCloudPreview(scan, entry())).toBe(await first);
        expect(fixtures.invoke).toHaveBeenCalledTimes(1);
        expect(fixtures.invoke).toHaveBeenCalledWith('storage_cloud_preview', expect.objectContaining({ key: entry().path }));
    });
    it('keeps video posters separate from playback and reuses each within the scanned scope', async () => {
        const scan = await scanStorage('cloud');
        fixtures.invoke.mockClear();
        fixtures.invoke.mockImplementation(async (_command: string, args: any) => args.poster ? 'data:image/png;base64,cover' : 'https://cdn.test/signed-video.mp4');
        const video = entry('canvas-materials/videos/clip.mp4');
        expect(await loadStorageCloudPreview(scan, video, true)).toContain('base64,cover');
        expect(await loadStorageCloudPreview(scan, video)).toContain('signed-video.mp4');
        await loadStorageCloudPreview(scan, video, true);
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
        expect(fixtures.invoke).toHaveBeenCalledWith('storage_cloud_preview', expect.objectContaining({ key: video.path, poster: true }));
        expect(fixtures.invoke).toHaveBeenCalledWith('storage_cloud_preview', expect.objectContaining({ key: video.path, poster: false }));
    });
    it('requests original files separately from cached covers without scanning again', async () => {
        const scan = await scanStorage('cloud');
        fixtures.invoke.mockClear();
        fixtures.invoke.mockImplementation(async (_command: string, args: any) => args.original ? 'https://cdn.test/original.png?token=signed' : 'data:image/png;base64,cover');
        expect(await loadStorageCloudPreview(scan, entry())).toContain('base64,cover');
        expect(await loadStorageMediaSource(scan, entry())).toBe('https://cdn.test/original.png?token=signed');
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
        expect(fixtures.invoke).toHaveBeenLastCalledWith('storage_cloud_preview', expect.objectContaining({ original: true, key: entry().path }));
        fixtures.config.bucket = 'changed-bucket';
        await expect(loadStorageMediaSource(scan, entry())).rejects.toThrow('存储配置已变化');
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
    });
    it('opens local original images through the asset protocol without thumbnail encoding', async () => {
        const scan = await scanStorage('local');
        fixtures.invoke.mockClear();
        expect(await loadStorageMediaSource(scan, entry('images/original.png'))).toBe(`asset://${scan.root}/images/original.png`);
        expect(fixtures.invoke).not.toHaveBeenCalled();
    });
    it('uses bounded native local thumbnails and streams local video playback through the asset protocol', async () => {
        const scan = await scanStorage('local');
        fixtures.invoke.mockClear();
        fixtures.invoke.mockResolvedValue('data:image/png;base64,local-cover');
        const video = entry('videos/local.mp4');
        await loadStorageCloudPreview(scan, video, true);
        await loadStorageCloudPreview(scan, entry('images/local.png'));
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
        expect(fixtures.invoke).toHaveBeenCalledWith('storage_local_preview', { path: scan.root, file: { path: video.path, size: video.size, modified: video.modified } });
        expect(await loadStorageCloudPreview(scan, video)).toBe(`asset://${scan.root}/videos/local.mp4`);
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
    });
    it('loads six small covers concurrently and retries failed previews on an explicit request', async () => {
        const scan = await scanStorage('cloud');
        const releases: (() => void)[] = [];
        fixtures.invoke.mockClear();
        fixtures.invoke.mockImplementation(() => new Promise<string>(resolve => releases.push(() => resolve('data:image/png;base64,preview'))));
        const requests = Array.from({ length: 7 }, (_, index) => loadStorageCloudPreview(scan, entry(`canvas-materials/images/${index}.png`)));
        await vi.waitFor(() => expect(releases).toHaveLength(6));
        releases[0]();
        await vi.waitFor(() => expect(releases).toHaveLength(7));
        releases.slice(1).forEach(release => release());
        await Promise.all(requests);
        fixtures.invoke.mockRejectedValueOnce(new Error('preview offline')).mockResolvedValue('data:image/png;base64,retry');
        const broken = entry('images/retry.png');
        await expect(loadStorageCloudPreview(scan, broken)).rejects.toThrow('offline');
        expect(await loadStorageCloudPreview(scan, broken)).toContain('retry');
    });
    it('cancels queued offscreen work without cancelling another card waiting for the same cover', async () => {
        const scan = await scanStorage('cloud');
        const releases: (() => void)[] = [];
        fixtures.invoke.mockClear();
        fixtures.invoke.mockImplementation(() => new Promise<string>(resolve => releases.push(() => resolve('data:image/png;base64,preview'))));
        const active = Array.from({ length: 6 }, (_, index) => loadStorageCloudPreview(scan, entry(`thumbnails/active-${index}.png`)));
        await vi.waitFor(() => expect(releases).toHaveLength(6));
        const offscreen = new AbortController();
        const dropped = loadStorageCloudPreview(scan, entry('thumbnails/offscreen.png'), false, offscreen.signal);
        const rejection = expect(dropped).rejects.toMatchObject({ name: 'AbortError' });
        offscreen.abort(); await rejection;
        const shared = new AbortController();
        const one = loadStorageCloudPreview(scan, entry('thumbnails/shared.png'), false, shared.signal);
        const other = loadStorageCloudPreview(scan, entry('thumbnails/shared.png'));
        const oneRejection = expect(one).rejects.toMatchObject({ name: 'AbortError' });
        shared.abort(); await oneRejection;
        releases[0]();
        await vi.waitFor(() => expect(releases).toHaveLength(7));
        expect(fixtures.invoke.mock.calls.some(([, args]) => (args as any).key === 'thumbnails/offscreen.png')).toBe(false);
        releases.slice(1).forEach(release => release());
        await Promise.all([...active, other]);
    });
    it('keeps slow video posters on a separate two-slot queue so small covers can start immediately', async () => {
        const scan = await scanStorage('cloud');
        const releases: (() => void)[] = [];
        fixtures.invoke.mockClear();
        fixtures.invoke.mockImplementation(() => new Promise<string>(resolve => releases.push(() => resolve('data:image/png;base64,preview'))));
        const videos = [0, 1, 2].map(index => loadStorageCloudPreview(scan, entry(`videos/${index}.mp4`), true));
        const image = loadStorageCloudPreview(scan, entry('thumbnails/small.png'));
        await vi.waitFor(() => expect(releases).toHaveLength(3));
        expect(fixtures.invoke.mock.calls.filter(([, args]) => (args as any).poster)).toHaveLength(2);
        expect(fixtures.invoke.mock.calls.some(([, args]) => (args as any).key === 'thumbnails/small.png')).toBe(true);
        releases[0]();
        await vi.waitFor(() => expect(releases).toHaveLength(4));
        releases.slice(1).forEach(release => release());
        await Promise.all([...videos, image]);
    });
    it('retains a full browsed page of covers while enforcing a total cache size budget', async () => {
        const scan = await scanStorage('cloud');
        fixtures.invoke.mockClear(); fixtures.invoke.mockResolvedValue('data:image/png;base64,preview');
        for (let index = 0; index < 120; index++) await loadStorageCloudPreview(scan, entry(`thumbnails/${index}.png`));
        await loadStorageCloudPreview(scan, entry('thumbnails/0.png'));
        expect(fixtures.invoke).toHaveBeenCalledTimes(120);
        clearStorageMediaPreviews(); fixtures.invoke.mockClear();
        fixtures.invoke.mockResolvedValue(`data:image/png;base64,${'x'.repeat(4 * 1024 * 1024)}`);
        for (let index = 0; index < 4; index++) await loadStorageCloudPreview(scan, entry(`thumbnails/large-${index}.png`));
        await loadStorageCloudPreview(scan, entry('thumbnails/large-3.png'));
        expect(fixtures.invoke).toHaveBeenCalledTimes(4);
        await loadStorageCloudPreview(scan, entry('thumbnails/large-0.png'));
        expect(fixtures.invoke).toHaveBeenCalledTimes(5);
    });
    it('does not let a late result refill a cleared cache or replace a newer pending request', async () => {
        const scan = await scanStorage('cloud');
        const releases: ((value: string) => void)[] = [];
        fixtures.invoke.mockClear(); fixtures.invoke.mockImplementation(() => new Promise<string>(resolve => releases.push(resolve)));
        const old = loadStorageCloudPreview(scan, entry());
        await vi.waitFor(() => expect(releases).toHaveLength(1));
        clearStorageMediaPreviews();
        const current = loadStorageCloudPreview(scan, entry());
        await vi.waitFor(() => expect(releases).toHaveLength(2));
        releases[0]('data:image/png;base64,old'); await old;
        const shared = loadStorageCloudPreview(scan, entry());
        expect(releases).toHaveLength(2);
        releases[1]('data:image/png;base64,new');
        expect(await current).toContain('base64,new');
        expect(await shared).toContain('base64,new');
        expect(await loadStorageCloudPreview(scan, entry())).toContain('base64,new');
        expect(fixtures.invoke).toHaveBeenCalledTimes(2);
    });
    it('rejects a queued preview when its source configuration has changed', async () => {
        const scan = await scanStorage('cloud');
        fixtures.config.bucket = 'another-bucket';
        fixtures.invoke.mockClear();
        await expect(loadStorageCloudPreview(scan, entry())).rejects.toThrow('配置已变化');
        expect(fixtures.invoke).not.toHaveBeenCalled();
    });
});

describe('storage reference protection', () => {
    it('finds encoded Chinese URLs, Markdown and serialized workspace records without retaining credentials', () => {
        const refs = collectStorageReferences({ body: '![图](https://cdn.test/images/%E5%9B%BE.png?token=private)', nested: '{"url":"local-asset://asset_used"}', accessKeySecret: 'private' });
        expect(refs.has('图.png')).toBe(true);
        expect(refs.has('asset_used')).toBe(true);
        expect([...refs].some(value => value.includes('private'))).toBe(false);
    });
    it('protects project assets, imports, records, recent files and incomplete scans', () => {
        for (const path of ['project management/p/assets/old.png', 'local/import.png', 'history/history.sqlite', 'unknown/cache.bin']) {
            expect(storageProtection(entry(path), new Set(), true)).not.toBe('');
        }
        expect(storageProtection(entry(), new Set(), false)).not.toBe('');
        expect(storageProtection({ ...entry(), modified: Date.now() }, new Set(), true)).not.toBe('');
        expect(storageProtection(entry(), new Set(), true)).toBe('');
    });
    it('keeps shared originals and thumbnail variants referenced by another project', () => {
        const refs = collectStorageReferences('https://cdn.test/images/used.png');
        expect(storageProtection(entry('canvas-materials/images/used.png'), refs, true)).not.toBe('');
        expect(storageProtection(entry('canvas-materials/thumbnails/used-list.webp'), refs, true)).not.toBe('');
    });
});

describe('cloud scanning and deletion', () => {
    it('reports the preparation stage and cancels a stalled save without starting a scan or deleting', async () => {
        fixtures.saveRecords.mockImplementation(() => new Promise(() => {}));
        const abort = new AbortController();
        const progress = vi.fn();
        const scan = scanStorage('cloud', { signal: abort.signal, onProgress: progress });
        const rejection = expect(scan).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(fixtures.saveRecords).toHaveBeenCalled());
        expect(progress.mock.calls.some(([text]) => text.includes('保存画布、对话与生成记录'))).toBe(true);
        abort.abort(); await rejection;
        expect(fixtures.invoke).not.toHaveBeenCalled();
    });
    it('times out a stalled preparation with a specific error instead of scanning forever', async () => {
        vi.useFakeTimers();
        try {
            fixtures.saveRecords.mockImplementation(() => new Promise(() => {}));
            const rejection = expect(scanStorage('cloud')).rejects.toThrow('保存画布、对话与生成记录超时');
            await vi.advanceTimersByTimeAsync(45_001);
            await rejection;
            expect(fixtures.invoke).not.toHaveBeenCalled();
        } finally { vi.useRealTimers(); }
    });
    it('lists cloud objects while local references are still being read', async () => {
        let release!: (value: typeof localInventory) => void;
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return new Promise(resolve => { release = resolve; });
            if (command === 'storage_cloud_page') return { items: [object('canvas-materials/images/orphan.png')], marker: '', complete: true };
        });
        const pending = scanStorage('cloud');
        await vi.waitFor(() => expect(fixtures.invoke.mock.calls.some(([command]) => command === 'storage_cloud_page')).toBe(true));
        release(localInventory);
        expect((await pending).complete).toBe(true);
        expect(fixtures.flushAssets).toHaveBeenCalledWith({ force: true });
    });
    it('continues checking other cloud records while one record is slow', async () => {
        let release!: (value: unknown) => void;
        const progress = vi.fn();
        fixtures.invoke.mockImplementation(async (command: string, args: any) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: Array.from({ length: 7 }, (_, i) => object(`history/record-${i}.json`)), marker: '', complete: true };
            if (command === 'qiniu_get_object_bucket') {
                if (args.args.object_key.endsWith('/record-0.json')) return new Promise(resolve => { release = resolve; });
                return { body_base64: btoa('{}') };
            }
        });
        const pending = scanStorage('cloud', { onProgress: progress });
        await vi.waitFor(() => expect(progress.mock.calls.some(([text]) => text.includes('6 / 7'))).toBe(true));
        release({ body_base64: btoa('{}') });
        expect((await pending).complete).toBe(true);
    });
    it('continues beyond the old 40-page ceiling and sends the configured Qiniu credentials only to native commands', async () => {
        let pages = 0;
        fixtures.invoke.mockImplementation(async (command: string, args: any) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') {
                expect(args.args.provider).toBe('qiniu'); expect(args.args.bucket).toBe('test-bucket');
                expect(args.args.marker).toBe(pages ? String(pages) : '');
                pages++;
                return { items: [object(`canvas-materials/images/${pages}.png`)], marker: pages === 42 ? '' : String(pages), complete: pages === 42 };
            }
        });
        const scan = await scanStorage('cloud');
        expect(scan.complete).toBe(true); expect(scan.entries).toHaveLength(42);
    });
    it('rejects a repeated or missing continuation marker', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => command === 'storage_scan_local' ? localInventory : { items: [], marker: '', complete: false });
        await expect(scanStorage('cloud')).rejects.toThrow('分页');
    });
    it('reads cloud-only project records from the source and protects their media references', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('project management/cloud-only/payload.json'), object('canvas-materials/images/orphan.png')], marker: '', complete: true };
            if (command === 'qiniu_get_object_bucket') return { body_base64: btoa(JSON.stringify({ content: 'https://cdn.test/canvas-materials/images/orphan.png' })) };
        });
        const scan = await scanStorage('cloud');
        expect(scan.entries.every(item => !!item.reason)).toBe(true);
        expect(fixtures.invoke.mock.calls.some(call => call[0] === 'qiniu_get_object')).toBe(false);
    });
    it('blocks cleanup when any cloud record cannot be checked', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('history/history_manifest.json'), object('canvas-materials/images/orphan.png')], marker: '', complete: true };
            throw new Error('source unavailable');
        });
        const scan = await scanStorage('cloud');
        expect(scan.complete).toBe(false); expect(scan.entries.every(item => !!item.reason)).toBe(true);
    });
    it('allows reviewed old Qiniu media outside the current material prefix and retains unknown files', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => command === 'storage_scan_local' ? localInventory : { items: [object('seedance/unused.png'), object('old-materials/images/unused.mp4'), object('unknown/cache.bin')], marker: '', complete: true });
        const scan = await scanStorage('cloud');
        expect(scan.entries.slice(0, 2).every(entry => entry.legacy && !entry.reason && entry.category === 'media')).toBe(true);
        expect(scan.entries[2].reason).toContain('不属于');
    });
    it('keeps Aliyun cleanup restricted to the configured material prefix', async () => {
        fixtures.config.provider = 'aliyun-oss';
        fixtures.invoke.mockImplementation(async (command: string) => command === 'storage_scan_local' ? localInventory : { items: [object('seedance/unused.png')], marker: '', complete: true });
        expect((await scanStorage('cloud')).entries[0].reason).toContain('不属于');
    });
    it('protects legacy media referenced by inactive local projects', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => command === 'storage_scan_local' ? { ...localInventory, references: ['used-by-inactive-project.png'] } : { items: [object('seedance/used-by-inactive-project.png')], marker: '', complete: true });
        expect((await scanStorage('cloud')).entries[0].reason).toContain('仍在使用');
    });
    it('checks custom cloud project directories including names containing dedup and protects project-owned media', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('custom-dedup-projects/p/payload.json'), object('custom-dedup-projects/p/cover.png'), object('seedance/used.png'), object('seedance/unused.png')], marker: '', complete: true };
            if (command === 'qiniu_get_object_bucket') return { body_base64: btoa(JSON.stringify({ content: 'https://cdn.test/seedance/used.png' })) };
        });
        const scan = await scanStorage('cloud');
        expect(scan.cloudReview).toEqual({ projectPrefixes: ['custom-dedup-projects/p/'], recordCount: 1 });
        expect(scan.entries.find(entry => entry.path.endsWith('cover.png'))?.reason).toContain('项目存档');
        expect(scan.entries.find(entry => entry.path === 'seedance/used.png')?.reason).toContain('仍在使用');
        expect(scan.entries.find(entry => entry.path === 'seedance/unused.png')?.reason).toBe('');
    });
    it('blocks legacy cleanup if any local or cloud project reference cannot be checked', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return { ...localInventory, complete: false };
            if (command === 'storage_cloud_page') return { items: [object('seedance/unused.png')], marker: '', complete: true };
        });
        expect((await scanStorage('cloud')).entries[0].reason).toContain('核对未完成');
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('backup/p/payload.json'), object('seedance/unused.png')], marker: '', complete: true };
            throw new Error('project unavailable');
        });
        const scan = await scanStorage('cloud');
        expect(scan.complete).toBe(false);
        expect(scan.entries.find(entry => entry.path === 'seedance/unused.png')?.reason).toContain('核对未完成');
    });
    it('rechecks old media immediately before deletion and forwards the custom project protection', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('custom-projects/p/payload.json'), object('seedance/unused.png')], marker: '', complete: true };
            if (command === 'qiniu_get_object_bucket') return { body_base64: btoa('{}') };
        });
        const scan = await scanStorage('cloud');
        const selected = scan.entries.filter(entry => entry.path === 'seedance/unused.png');
        expect(fixtures.invoke.mock.calls.some(call => call[0] === 'storage_delete_cloud')).toBe(false);
        const result = await deleteStorageSelection(scan, selected);
        expect(result.deleted).toEqual(['seedance/unused.png']);
        expect(fixtures.invoke).toHaveBeenCalledWith('storage_delete_cloud', expect.objectContaining({ legacyMediaChecked: true, protectedPrefixes: ['custom-projects/p/'], file: expect.objectContaining({ key: 'seedance/unused.png' }) }));
        fixtures.nodes = [{ content: 'https://cdn.test/seedance/unused.png' }];
        fixtures.invoke.mockClear();
        await expect(deleteStorageSelection(scan, selected)).rejects.toThrow('正在使用');
        expect(fixtures.invoke.mock.calls.some(call => call[0] === 'storage_delete_cloud')).toBe(false);
    });
    it('does not clear references when a project index points to a missing payload', async () => {
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('retired-projects/projects-index.json'), object('seedance/unused.png')], marker: '', complete: true };
            if (command === 'qiniu_get_object_bucket') return { body_base64: btoa(JSON.stringify({ projects: [{ id: 'missing-project' }] })) };
        });
        const scan = await scanStorage('cloud');
        expect(scan.complete).toBe(false);
        expect(scan.warnings.join(' ')).toContain('项目内容缺失');
        expect(scan.entries.find(entry => entry.path === 'seedance/unused.png')?.reason).toContain('核对未完成');
    });
    it('stops if the canvas or material library acquires a reference during the final scan', async () => {
        const scan = await scanStorage('cloud');
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') {
                localStorage.setItem('qiaodoumayi_material_lib_global_oss_index', JSON.stringify({ media: 'https://cdn.test/canvas-materials/images/orphan.png' }));
                return { items: [object('canvas-materials/images/orphan.png')], marker: '', complete: true };
            }
        });
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('正在使用');
        expect(fixtures.forgetCloud).not.toHaveBeenCalled();
        localStorage.clear();
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') {
                fixtures.version++;
                return { items: [object('canvas-materials/images/orphan.png')], marker: '', complete: true };
            }
        });
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('画布或存储配置已变化');
        expect(fixtures.invoke.mock.calls.some(call => call[0] === 'storage_delete_cloud')).toBe(false);
    });
    it('preserves library members recorded by the legacy local-storage index', async () => {
        localStorage.setItem('qiaodoumayi_material_lib_global_oss_index', JSON.stringify({ '/library/file.png': { remoteUrl: 'https://cdn.test/canvas-materials/images/orphan.png' } }));
        const scan = await scanStorage('cloud');
        expect(scan.entries[0].reason).toContain('仍在使用');
    });
    it('resolves content_ref records to the original remote URL before cloud cleanup', async () => {
        await createBrowserDb('qiaodoumayi_content_store', 'contents');
        await new Promise<void>((resolve, reject) => {
            const request = indexedDB.open('qiaodoumayi_content_store');
            request.onsuccess = () => {
                const db = request.result;
                const transaction = db.transaction('contents', 'readwrite');
                transaction.objectStore('contents').put({ id: 'result-original-123', content: 'https://cdn.test/canvas-materials/images/orphan.png' });
                transaction.oncomplete = () => { db.close(); resolve(); };
                transaction.onerror = () => reject(transaction.error);
            };
        });
        fixtures.nodes = [{ content: 'content_ref:result-original-123' }];
        expect((await scanStorage('cloud')).entries[0].reason).toContain('仍在使用');
    });
    it('resolves local asset IDs through the existing manifest before classifying cloud objects', async () => {
        fixtures.nodes = [{ content: 'local-asset://asset_used' }];
        fixtures.manifest.assets.asset_used = { fileName: 'images/local-copy.png', remoteUrl: 'https://cdn.test/canvas-materials/images/orphan.png' };
        const scan = await scanStorage('cloud');
        expect(scan.entries[0].reason).toContain('仍在使用');
    });
    it('protects originals behind registered runtime blob addresses and blocks unresolved live blobs', async () => {
        fixtures.nodes = [{ content: 'blob:fixture-live' }];
        fixtures.blobs['blob:fixture-live'] = 'asset_used';
        fixtures.manifest.assets.asset_used = { fileName: 'images/local-copy.png', remoteUrl: 'https://cdn.test/canvas-materials/images/orphan.png' };
        expect((await scanStorage('cloud')).entries[0].reason).toContain('仍在使用');
        fixtures.blobs = {};
        const scan = await scanStorage('cloud');
        expect(scan.complete).toBe(false);
        expect(scan.entries[0].reason).toContain('核对未完成');
    });
    it('rechecks references before deletion and blocks a file newly used by the active canvas', async () => {
        const scan = await scanStorage('cloud');
        fixtures.nodes = [{ content: 'https://cdn.test/canvas-materials/images/orphan.png' }];
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('正在使用');
        expect(fixtures.forgetCloud).not.toHaveBeenCalled();
        expect(fixtures.invoke.mock.calls.some(call => call[0] === 'storage_delete_cloud')).toBe(false);
    });
    it('invalidates the previous scan after bucket or cache-root changes', async () => {
        const scan = await scanStorage('cloud');
        fixtures.config.bucket = 'different';
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('已变化');
        fixtures.config.bucket = 'test-bucket'; fixtures.root = 'D:/another-cache';
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('已变化');
    });
    it('blocks deletion while work is active', async () => {
        const scan = await scanStorage('cloud'); fixtures.busy = true;
        await expect(deleteStorageSelection(scan, scan.entries)).rejects.toThrow('任务');
        expect(fixtures.forgetCloud).not.toHaveBeenCalled();
    });
    it('cleans the upload reuse index before deleting only the selected object', async () => {
        const scan = await scanStorage('cloud');
        const events: string[] = [];
        fixtures.forgetCloud.mockImplementation(async () => { events.push('index'); });
        fixtures.invoke.mockImplementation(async (command: string) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: [object('canvas-materials/images/orphan.png'), object('canvas-materials/images/keep.png')], marker: '', complete: true };
            if (command === 'storage_delete_cloud') events.push('delete');
        });
        const outcome = await deleteStorageSelection(scan, scan.entries);
        expect(events).toEqual(['index', 'delete']); expect(outcome.deleted).toEqual(['canvas-materials/images/orphan.png']);
        expect(outcome.snapshot.entries.map(entry => entry.path)).toEqual(['canvas-materials/images/keep.png']);
        expect(fixtures.invoke.mock.calls.filter(([command]) => command === 'storage_cloud_page')).toHaveLength(2);
    });
    it('returns confirmed deletions and retains failed items after a partial cloud failure', async () => {
        fixtures.invoke.mockImplementation(async (command: string, args: any) => {
            if (command === 'storage_scan_local') return localInventory;
            if (command === 'storage_cloud_page') return { items: ['one', 'two', 'three'].map(name => object(`canvas-materials/images/${name}.png`)), marker: '', complete: true };
            if (command === 'storage_delete_cloud' && args.file.key.endsWith('/two.png')) throw new Error('云端删除失败');
        });
        const scan = await scanStorage('cloud');
        const outcome = await deleteStorageSelection(scan, scan.entries);
        expect(outcome.deleted).toEqual(['canvas-materials/images/one.png']);
        expect(outcome.failed).toEqual(['canvas-materials/images/two.png', 'canvas-materials/images/three.png']);
        expect(outcome.snapshot.entries.map(entry => entry.path)).toEqual(outcome.failed);
        expect(outcome.warning).toContain('其余已停止');
        expect(fixtures.invoke.mock.calls.filter(([command]) => command === 'storage_cloud_page')).toHaveLength(2);
    });
    it('rejects cancellation without deleting files', async () => {
        const abort = new AbortController(); abort.abort();
        await expect(scanStorage('cloud', { signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(fixtures.invoke).not.toHaveBeenCalled();
    });
});
