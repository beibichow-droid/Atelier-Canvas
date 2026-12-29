import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ save: vi.fn(), url: vi.fn(), blob: vi.fn(), upload: vi.fn(), download: vi.fn(), cloud: vi.fn(), read: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), saveBlobAsset: mocks.save, getAssetUrl: mocks.url, getAssetBlob: mocks.blob } }));
vi.mock('../../utils/globalOssMaterial', () => ({ isGlobalOssUploadEnabled: mocks.cloud, uploadBlobUrlToGlobalMaterialImage: mocks.upload }));
vi.mock('../../utils/helpers', () => ({ getFullBlobForDisplayUrl: vi.fn() }));
vi.mock('../../utils/chatLocalMedia', () => ({ fetchMediaUrlAsBlobForChat: vi.fn() }));
vi.mock('../../utils/materialLibraryCanvasResolve', () => ({ resolveMaterialLibraryOriginalPreviewUrl: vi.fn() }));
vi.mock('../../app/studioShell/studioMotionAssets', () => ({ readMotionAssetFile: mocks.read }));
vi.mock('./cloudStorage', () => ({ uploadPhotoCraftProject: mocks.upload, downloadPhotoCraftProject: mocks.download, findCloudPhotoCraftProject: vi.fn().mockResolvedValue(undefined) }));
import { readPhotoCraftSource, storePhotoCraftResult } from './persistence';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { buildMediaSendNodes } from '../../app/mediaSend/mediaSendNodes';
import { captureMediaSendRequest } from '../../app/mediaSend/mediaSendRequest';

const result = { hasDocument: true, name: 'Layered image', width: 64, height: 32, image: new Uint8Array([1, 2]), project: new Uint8Array([3, 4]) };
beforeEach(() => { vi.clearAllMocks(); mocks.cloud.mockReturnValue(false); mocks.save.mockResolvedValue(true); mocks.url.mockResolvedValue('blob:durable-preview'); });
describe('PhotoCraft durable history', () => {
    it('persists the editable project and original PNG before returning a history item', async () => {
        const item = await storePhotoCraftResult(result);
        expect(mocks.save).toHaveBeenCalledTimes(2);
        expect(mocks.save.mock.calls[0][0]).toBe(item.photoCraftProjectAssetId);
        expect(mocks.save.mock.calls[1][0]).toBe(item._assetId);
        expect(item).toMatchObject({ studioTool: 'photocraft', status: 'completed', width: 64, height: 32 });
        expect(item.photoCraftProjectAssetId).not.toBe(item._assetId);
    });
    it('does not publish a result when either durable write fails', async () => {
        mocks.save.mockResolvedValueOnce(false);
        await expect(storePhotoCraftResult(result)).rejects.toThrow('图层工程保存失败');
        expect(mocks.save).toHaveBeenCalledTimes(1);
        mocks.save.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        await expect(storePhotoCraftResult(result)).rejects.toThrow('图片保存到本地缓存失败');
    });
    it('uses the cloud image path while retaining an editable local project', async () => {
        mocks.cloud.mockReturnValue(true);
        mocks.upload.mockImplementation(async item => ({ ...item, _globalOssUrlOnly: true, originalUrl: 'https://cdn.example/result.png' }));
        const item = await storePhotoCraftResult(result);
        expect(item).toMatchObject({ _globalOssUrlOnly: true, originalUrl: 'https://cdn.example/result.png' });
        expect(item.photoCraftProjectAssetId).toBeTruthy();
        expect(mocks.save).toHaveBeenCalledTimes(1);
    });
    it('restores missing local layers from a cloud reference preserved in SQL previews and canvas nodes', async () => {
        const item = await storePhotoCraftResult(result);
        item.photoCraftCloudProject = { key: 'PS/projects/test/project.pcraft', scope: 'oss', size: 2, sha256: 'hash' };
        const [cold] = packHistoryForClosedPanelMemory([item]);
        expect(cold.photoCraftCloudProject).toEqual(item.photoCraftCloudProject);
        const [node] = buildMediaSendNodes(captureMediaSendRequest(['preview'], cold, [], { x: 0, y: 0 }),
            [{ content: 'preview', mediaType: 'image', settings: {} }], ['node'], []);
        mocks.blob.mockResolvedValue(null);
        mocks.download.mockResolvedValue(new Blob([result.project]));
        const file = await readPhotoCraftSource({ asset: { id: 'node', name: 'Cloud', kind: 'image', node } });
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(result.project);
        expect(mocks.download).toHaveBeenCalledWith(item.photoCraftCloudProject, item.photoCraftProjectAssetId);
        expect(mocks.read).not.toHaveBeenCalled();
    });
    it('reopens saved layers, and reports a missing project instead of silently flattening it', async () => {
        const item = await storePhotoCraftResult(result);
        const [cold] = packHistoryForClosedPanelMemory([item]);
        expect(cold.photoCraftProjectAssetId).toBe(item.photoCraftProjectAssetId);
        const source = { asset: { id: item.id, name: 'Saved', kind: 'image' as const, history: cold } };
        mocks.blob.mockResolvedValue(new Blob([result.project]));
        const file = await readPhotoCraftSource(source);
        expect(file.name).toBe('Saved.pcraft');
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(result.project);
        expect(mocks.read).not.toHaveBeenCalled();
        mocks.blob.mockResolvedValue(null);
        await expect(readPhotoCraftSource(source)).rejects.toThrow('图层工程缓存不可用');
    });
    it('rejects empty snapshots before writing any assets', async () => {
        await expect(storePhotoCraftResult({ ...result, project: new Uint8Array() })).rejects.toThrow('编辑结果为空');
        expect(mocks.save).not.toHaveBeenCalled();
    });
    it.each(['local', 'oss'])('reopens layers from a serialized %s canvas node, but not after replacing its image', async mode => {
        const item = await storePhotoCraftResult(result);
        const assetId = mode === 'local' ? item._assetId : undefined;
        const [saved] = buildMediaSendNodes(captureMediaSendRequest(['preview'], item, [], { x: 0, y: 0 }),
            [{ content: 'preview', mediaType: 'image', settings: { _assetId: assetId } }], ['node'], []);
        const node = JSON.parse(JSON.stringify(saved));
        if (assetId) node.content = 'rehydrated-preview';
        const asset = { id: node.id, name: 'Canvas', kind: 'image' as const, node, assetId };
        mocks.blob.mockResolvedValue(new Blob([result.project]));
        expect((await readPhotoCraftSource({ asset })).name).toBe('Canvas.pcraft');
        expect(mocks.blob).toHaveBeenCalledWith(item.photoCraftProjectAssetId);
        mocks.blob.mockClear();
        asset.node.content = 'replacement';
        asset.assetId = 'replacement-id';
        mocks.read.mockResolvedValue(new File(['new image'], 'replacement.png'));
        expect((await readPhotoCraftSource({ asset })).name).toBe('replacement.png');
        expect(mocks.blob).not.toHaveBeenCalled();
    });
});
