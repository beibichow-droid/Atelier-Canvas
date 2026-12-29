import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ save: vi.fn(), assetUrl: vi.fn(), original: vi.fn(), fetch: vi.fn(), thumbnail: vi.fn(), persistThumb: vi.fn(), dataUrl: vi.fn(), upload: vi.fn(), uploadThumb: vi.fn(), native: false, oss: false }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { saveBlobAsset: mocks.save, getAssetUrl: mocks.assetUrl, getAssetBlob: mocks.original } }));
vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => mocks.native }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ blobToDataURL: mocks.dataUrl, getBlobFromUrl: mocks.fetch }));
vi.mock('../../utils/globalOssMaterial', () => ({ isGlobalOssUploadEnabled: () => mocks.oss, persistHistoryListThumbnailLocal: mocks.persistThumb }));
vi.mock('../../utils/historyLocalAssetResolve', () => ({ readLocalPreviewThumbnailAsUrl: mocks.thumbnail }));
vi.mock('../../utils/mediaHostingOss', () => ({ uploadFileToGlobalMaterialAliyunOss: mocks.upload, uploadFileToGlobalMaterialThumbnailsOss: mocks.uploadThumb }));
import { modelOriginalBlob, modelPreviewUrl, runHd2d, storeModelMedia } from './hd2dOptimizeRuntime';

beforeEach(() => { vi.resetAllMocks(); mocks.native = false; mocks.oss = false; mocks.save.mockResolvedValue(true); mocks.thumbnail.mockResolvedValue(null); mocks.dataUrl.mockResolvedValue('data:image/png;base64,AAAA'); });
afterEach(() => vi.unstubAllGlobals());
describe('model persistence and original-on-demand policy', () => {
    it('stores separate original and thumbnail data without creating a full browser model lease for previews', async () => {
        const model = new Blob(['glb'], { type: 'model/gltf-binary' }), thumbnail = new Blob(['png'], { type: 'image/png' }), media = await storeModelMedia(model, 'source.glb', 'raw', thumbnail);
        expect(media).toMatchObject({ assetId: 'local_hd2d_raw', url: '', bytes: 3, thumbnailUrl: 'data:image/png;base64,AAAA' }); expect(mocks.save).toHaveBeenCalledWith('local_hd2d_raw', model, '', 'local'); expect(mocks.persistThumb).toHaveBeenCalledWith('local_hd2d_raw', thumbnail); expect(mocks.assetUrl).not.toHaveBeenCalled();
        await expect(modelPreviewUrl(media)).resolves.toBe(media.thumbnailUrl); expect(mocks.original).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
        mocks.original.mockResolvedValue(model); await expect(modelOriginalBlob(media)).resolves.toBe(model); expect(mocks.original).toHaveBeenCalledWith('local_hd2d_raw');
    });
    it('retains native stable URLs and respects global OSS material storage', async () => {
        mocks.native = true; mocks.assetUrl.mockResolvedValue('asset://localhost/cache/model.glb'); const blob = new Blob(['glb']), local = await storeModelMedia(blob, 'model.glb', 'native'); expect(local.url).toContain('asset://');
        vi.clearAllMocks(); mocks.oss = true; mocks.upload.mockResolvedValue('https://material.example/model.glb'); mocks.uploadThumb.mockResolvedValue('https://material.example/model.png'); const remote = await storeModelMedia(blob, 'model.glb', 'oss', new Blob(['preview'])); expect(remote).toMatchObject({ url: 'https://material.example/model.glb', thumbnailUrl: 'https://material.example/model.png' }); expect(remote.assetId).toBeUndefined(); expect(mocks.save).not.toHaveBeenCalled();
    });
    it('does not fall back to expired URLs when the original identity is missing, and keeps remote bytes uncompressed', async () => {
        mocks.original.mockResolvedValue(null); await expect(modelOriginalBlob({ assetId: 'missing', url: 'blob:expired', name: 'source.glb', bytes: 1 })).rejects.toThrow('无法读取'); expect(mocks.fetch).not.toHaveBeenCalled();
        mocks.fetch.mockResolvedValue(new Blob(['raw'])); await modelOriginalBlob({ url: 'https://example/model.glb', name: 'remote.glb', bytes: 3 }); expect(mocks.fetch).toHaveBeenCalledWith('https://example/model.glb', { compressForApi: false });
    });
    it('reports storage failures so the caller can retry the same pending result without processing twice', async () => {
        mocks.save.mockResolvedValue(false); await expect(storeModelMedia(new Blob(['raw']), 'result.glb', 'stable-result')).rejects.toThrow('保存失败'); expect(mocks.persistThumb).not.toHaveBeenCalled();
    });
});

describe('processing ownership and cancellation', () => {
    it('reports progress, resolves one result and terminates the worker', async () => {
        const workers: FakeWorker[] = []; class FakeWorker { onmessage?: (event: { data: unknown }) => void; onerror?: () => void; postMessage = vi.fn(); terminate = vi.fn(); constructor() { workers.push(this); } }
        vi.stubGlobal('Worker', FakeWorker); const signal = new AbortController(), progress = vi.fn(), result = runHd2d({ mode: 'import', files: [], entry: '' }, signal.signal, progress), worker = workers[0];
        worker.onmessage?.({ data: { progress: 42, label: 'mesh' } }); expect(progress).toHaveBeenCalledWith(42, 'mesh'); expect(worker.terminate).not.toHaveBeenCalled(); worker.onmessage?.({ data: { blob: new Blob(['result']) } }); await result; expect(worker.terminate).toHaveBeenCalledOnce(); signal.abort(); expect(worker.terminate).toHaveBeenCalledOnce();
    });
    it('stops CPU work on abort/close and never starts pre-cancelled jobs', async () => {
        const terminate = vi.fn(), constructed = vi.fn(); class FakeWorker { onmessage = null; onerror = null; postMessage = vi.fn(); terminate = terminate; constructor() { constructed(); } } vi.stubGlobal('Worker', FakeWorker);
        const controller = new AbortController(), result = runHd2d({ mode: 'import', files: [], entry: '' }, controller.signal, () => {}); const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' }); controller.abort(); await rejected; expect(terminate).toHaveBeenCalledOnce();
        expect(() => runHd2d({ mode: 'import', files: [], entry: '' }, controller.signal, () => {})).toThrow(); expect(constructed).toHaveBeenCalledOnce();
    });
});
