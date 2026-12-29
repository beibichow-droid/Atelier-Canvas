import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
const m = vi.hoisted(() => ({ objects: new Map<string, Uint8Array>(), deleted: new Set<string>(), put: vi.fn(), get: vi.fn(), save: vi.fn(), commit: vi.fn(), local: vi.fn(), cfg: { endpoint: 'endpoint', bucket: 'bucket' }, fail: '' }));
vi.mock('../../utils/mediaHostingOss', () => ({ getMediaHostingProvider: () => 'aliyun', loadMediaHostingOssConfig: () => m.cfg }));
vi.mock('../../utils/mediaHostingBackupStorage', () => ({
    assertMediaHostingBackupReady: () => ({ ...m.cfg }), isMediaHostingBackupConfigured: () => true,
    isMediaHostingNotFoundError: (error: Error) => error.message === '404',
    buildMediaHostingPublicUrl: (_: unknown, key: string) => `https://example.test/${key}`,
    mediaHostingPutBytes: m.put, mediaHostingGetBytes: m.get,
    mediaHostingListObjectKeys: async (prefix: string) => ({ keys: [...m.objects.keys()].filter(key => key.startsWith(prefix)), prefixes: [] }),
}));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), saveBlobAsset: m.save } }));
vi.mock('../../utils/historyPersistence', () => ({ loadAllHistoryPages: m.local, persistHistoryToStorage: m.commit,
    addDeletedHistoryIds: (ids: string[]) => ids.forEach(id => m.deleted.add(id)), addDeletedHistoryUrls: vi.fn(),
    filterDeletedHistoryItems: (items: HistoryItem[]) => items.filter(item => !m.deleted.has(item.id)),
}));
vi.mock('../../utils/environment', () => ({ isTauriApp: () => true }));
vi.mock('../../utils/thumbnailGenerator', () => ({ generateThumbnail: async () => 'data:image/jpeg;base64,AQID' }));
vi.mock('../../utils/helpers', () => ({ getFullBlobForDisplayUrl: vi.fn() }));
import { deletePhotoCraftRecord, downloadPhotoCraftProject, findCloudPhotoCraftProject, loadPhotoCraftRecords, uploadPhotoCraftProject } from './cloudStorage';
const item = { id: 'ps-version-1', type: 'image', studioTool: 'photocraft', prompt: 'Test', timestamp: 1, photoCraftProjectAssetId: 'local_photocraft_ps-version-1' } as HistoryItem;
const project = new Uint8Array([5, 6, 7, 8]);
beforeEach(() => {
    vi.clearAllMocks(); m.objects.clear(); m.deleted.clear(); m.fail = ''; m.cfg.bucket = 'bucket';
    vi.stubGlobal('window', new EventTarget());
    m.put.mockImplementation(async (key: string, bytes: Uint8Array) => { if (key.endsWith(m.fail) && m.fail) throw new Error('upload failed'); m.objects.set(key, bytes); });
    m.get.mockImplementation(async (key: string) => { if (!m.objects.has(key)) throw new Error('404'); return m.objects.get(key); });
    m.save.mockResolvedValue(true); m.local.mockResolvedValue({ items: [] }); m.commit.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());
const upload = () => uploadPhotoCraftProject(item, project, new Blob(['image'], { type: 'image/png' }));
describe('PS isolated cloud archives', () => {
    it('deletes local listings without removing files referenced by a canvas', async () => {
        m.local.mockResolvedValue({ items: [item] });
        await deletePhotoCraftRecord(item);
        expect((await loadPhotoCraftRecords()).items).toEqual([]);
        expect(m.put).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
    });
    it('keeps deleted cloud records absent after refresh and on another computer while preserving canvas recovery', async () => {
        const saved = await upload();
        await deletePhotoCraftRecord(saved);
        m.deleted.clear(); // Another computer has not seen the local deletion.
        m.local.mockResolvedValue({ items: [saved] }); m.commit.mockClear();
        expect((await loadPhotoCraftRecords()).items).toEqual([]);
        expect((await loadPhotoCraftRecords()).items).toEqual([]);
        expect(m.commit).not.toHaveBeenCalled();
        expect(await findCloudPhotoCraftProject(saved.photoCraftProjectAssetId!)).toEqual(saved.photoCraftCloudProject);
        expect(new Uint8Array(await (await downloadPhotoCraftProject(saved.photoCraftCloudProject!, saved.photoCraftProjectAssetId!)).arrayBuffer())).toEqual(project);
    });
    it('keeps the local record when cloud deletion fails or belongs to another account', async () => {
        const saved = await upload(); m.fail = '.json';
        await expect(deletePhotoCraftRecord(saved)).rejects.toThrow('upload failed');
        expect(m.deleted.size).toBe(0);
        m.cfg.bucket = 'different';
        await expect(deletePhotoCraftRecord(saved)).rejects.toThrow('切换到保存此');
        expect(m.deleted.size).toBe(0);
        await expect(deletePhotoCraftRecord({ ...item, id: '../other' })).rejects.toThrow('无效');
    });
    it('commits a portable record last, with all objects inside PS/', async () => {
        const saved = await upload();
        expect(m.put.mock.calls.map(call => call[0])).toEqual(['PS/projects/ps-version-1/project.pcraft', 'PS/projects/ps-version-1/preview.png', 'PS/projects/ps-version-1/thumbnail.jpg', 'PS/records/ps-version-1.json']);
        expect(saved.photoCraftCloudProject?.sha256).toHaveLength(64);
        expect(saved.originalUrl).toContain('/PS/');
        expect(new TextDecoder().decode(m.objects.get('PS/records/ps-version-1.json'))).not.toContain('blob:');
    });
    it.each(['project.pcraft', 'preview.png', 'thumbnail.jpg'])('never publishes a record after %s fails', async file => {
        m.fail = file;
        await expect(upload()).rejects.toThrow('upload failed');
        expect(m.objects.has('PS/records/ps-version-1.json')).toBe(false);
    });
    it('rebuilds an empty SQL library from cloud records and downloads verified layers without a local cache', async () => {
        const saved = await upload();
        const result = await loadPhotoCraftRecords();
        expect(result.items).toEqual([saved]);
        expect(m.commit).toHaveBeenCalledWith([saved], { force: true, requireSql: true });
        const blob = await downloadPhotoCraftProject(saved.photoCraftCloudProject!, saved.photoCraftProjectAssetId!);
        expect(new Uint8Array(await blob.arrayBuffer())).toEqual(project);
        expect(m.save).toHaveBeenCalledOnce();
    });
    it('rejects corrupt downloads and a different bucket without caching invalid bytes', async () => {
        const saved = await upload(), cloud = saved.photoCraftCloudProject!;
        m.objects.set(cloud.key, new Uint8Array([1, 2, 3, 4]));
        await expect(downloadPhotoCraftProject(cloud, 'local_test')).rejects.toThrow('校验失败');
        m.cfg.bucket = 'different';
        await expect(downloadPhotoCraftProject(cloud, 'local_test')).rejects.toThrow('切换到保存此');
        expect(m.save).not.toHaveBeenCalled();
    });
    it('finds newly backed-up layers for old canvas references without a cloud descriptor', async () => {
        const saved = await upload();
        expect(await findCloudPhotoCraftProject(saved.photoCraftProjectAssetId!)).toEqual(saved.photoCraftCloudProject);
        expect(await findCloudPhotoCraftProject('local_photocraft_missing')).toBeUndefined();
    });
    it('keeps local records visible and reports cloud errors instead of showing an empty successful list', async () => {
        await upload(); m.get.mockRejectedValue(new Error('offline')); m.local.mockResolvedValue({ items: [item] });
        expect(await loadPhotoCraftRecords()).toEqual({ items: [item], error: 'offline' });
    });
});
