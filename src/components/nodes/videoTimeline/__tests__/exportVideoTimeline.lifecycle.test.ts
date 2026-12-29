import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), save: vi.fn(), exists: vi.fn(), getPath: vi.fn(), blob: vi.fn(), write: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, Channel: class { onmessage: (event: unknown) => void = () => {}; } }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: mocks.save }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: mocks.exists }));
vi.mock('../../../../hooks/useCacheDirectory', () => ({ localCacheManager: { ensureRestored: async () => {}, getAssetSourcePath: mocks.getPath } }));
vi.mock('../../../../utils/assetStore', () => ({ assetStore: { getAssetBlob: mocks.blob } }));
vi.mock('../../../../utils/tauriBinaryIpc', () => ({ writeBlobToFile: mocks.write }));
import { exportVideoTimeline, type ExportVideoTimelineOptions } from '../exportVideoTimeline';
const source = { id: 'source', url: 'https://example.com/source.png', fileName: 'image.png', duration: 3, width: 2100, height: 900, kind: 'image' as const };
let options: ExportVideoTimelineOptions;
beforeEach(() => {
    vi.resetAllMocks(); vi.stubGlobal('window', { __TAURI__: true });
    mocks.getPath.mockResolvedValue(null); mocks.exists.mockResolvedValue(false); mocks.blob.mockResolvedValue(null);
    mocks.save.mockResolvedValue('D:/exports/自定义成片.mp4');
    options = { clips: [{ id: 'clip', sourceId: source.id, sourceStart: 0, sourceEnd: 3 }], sources: [source], suggestedName: '成片', muted: true, objectFit: 'contain', signal: new AbortController().signal, onProgress: vi.fn() };
});
afterEach(() => vi.unstubAllGlobals());
describe('native timeline export lifecycle', () => {
    it('writes Bot delivery to its workspace without opening a Save dialog', async () => {
        mocks.invoke.mockResolvedValue({ outputPath: 'D:/workspace/film.mp4' });
        await exportVideoTimeline({ ...options, outputPath: 'D:/workspace/film.mp4' });
        expect(mocks.save).not.toHaveBeenCalled();
        expect(mocks.invoke).toHaveBeenCalledWith('export_video_timeline', expect.objectContaining({ args: expect.objectContaining({ outputPath: 'D:/workspace/film.mp4' }) }));
    });
    it('cancels the native save dialog before preparing or rendering any media', async () => {
        mocks.save.mockResolvedValue(null);
        await expect(exportVideoTimeline(options)).resolves.toEqual({ cancelled: true });
        expect(mocks.invoke).not.toHaveBeenCalled();
    });
    it('opens the save dialog directly and exports original dimensions to the chosen path', async () => {
        mocks.invoke.mockImplementation(async (command, payload) => {
            if (command === 'export_video_timeline') {
                payload.onProgress.onmessage({ phase: 'rendering', progress: 50, message: '处理中' });
                return { outputPath: payload.args.outputPath, fileName: '自定义成片.mp4', width: 2100, height: 900, clipCount: 1, durationSeconds: 3, size: 100 };
            }
        });
        const result = await exportVideoTimeline(options);
        expect(result.cancelled).toBe(false);
        if (!result.cancelled) expect(result.result.fileName).toBe('自定义成片.mp4');
        expect(mocks.save).toHaveBeenCalledWith({ title: '导出合并时间线', defaultPath: expect.stringMatching(/^成片-合并-\d{8}\.mp4$/), filters: [{ name: 'MP4 视频', extensions: ['mp4'] }] });
        expect(mocks.save.mock.invocationCallOrder[0]).toBeLessThan(mocks.invoke.mock.invocationCallOrder[0]);
        const payload = mocks.invoke.mock.calls.find(([command]) => command === 'export_video_timeline')![1];
        expect(payload.args).toMatchObject({ outputPath: 'D:/exports/自定义成片.mp4', targetWidth: 2100, targetHeight: 900, muted: true, objectFit: 'contain', clips: [{ input: source.url, kind: 'image', sourceStart: 0, sourceEnd: 3 }] });
        expect(options.onProgress).toHaveBeenCalledWith({ phase: 'rendering', progress: 50, message: '处理中' });
    });
    it('adds the MP4 extension and allows retry after an export failure', async () => {
        mocks.save.mockResolvedValue('D:/exports/重试成片');
        mocks.invoke.mockRejectedValueOnce(new Error('编码失败')).mockResolvedValueOnce({ fileName: '重试成片.mp4' });
        await expect(exportVideoTimeline(options)).rejects.toThrow('编码失败');
        options.onProgress = undefined;
        await expect(exportVideoTimeline(options)).resolves.toMatchObject({ cancelled: false, result: { fileName: '重试成片.mp4' } });
        expect(mocks.save).toHaveBeenCalledTimes(2);
        expect(mocks.invoke.mock.calls[1][1].args.outputPath).toBe('D:/exports/重试成片.mp4');
    });
    it('cleans temporary source files when source preparation fails', async () => {
        options.sources = [{ ...source, url: 'blob:released', assetId: 'asset' }];
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('released')));
        mocks.invoke.mockResolvedValue('D:/temp/qdm_export_assets_test');
        await expect(exportVideoTimeline(options)).rejects.toThrow('无法读取源素材');
        expect(mocks.invoke).toHaveBeenCalledWith('cleanup_video_timeline_export_temp_dir', { directory: 'D:/temp/qdm_export_assets_test' });
        expect(mocks.invoke.mock.calls.some(([command]) => command === 'export_video_timeline')).toBe(false);
    });
    it('uses the persisted asset when the original local file was moved', async () => {
        options.sources = [{ ...source, url: 'blob:released', assetId: 'asset', localFilePath: 'D:/missing.png' }];
        mocks.getPath.mockResolvedValue('D:/cache/original.png');
        mocks.exists.mockImplementation(async path => path === 'D:/cache/original.png');
        mocks.invoke.mockImplementation(async (command, payload) => command === 'export_video_timeline' ? { outputPath: payload.args.outputPath, fileName: 'native.mp4' } : undefined);
        await exportVideoTimeline(options);
        const payload = mocks.invoke.mock.calls.find(([command]) => command === 'export_video_timeline')![1];
        expect(payload.args.clips[0].input).toBe('D:/cache/original.png');
    });
    it('sends a job-scoped native cancellation and reports cancellation rather than failure', async () => {
        const controller = new AbortController(); options.signal = controller.signal;
        let render: any, rejectRender: (error: Error) => void;
        mocks.invoke.mockImplementation((command, payload) => {
            if (command === 'export_video_timeline') { render = payload; return new Promise((_resolve, reject) => { rejectRender = reject; }); }
            if (command === 'cancel_video_timeline_export') { rejectRender(new Error('导出已取消')); return Promise.resolve(true); }
            return Promise.resolve();
        });
        const pending = exportVideoTimeline(options);
        await vi.waitFor(() => expect(render).toBeDefined());
        const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        controller.abort(); await assertion;
        expect(mocks.invoke).toHaveBeenCalledWith('cancel_video_timeline_export', { jobId: render.args.jobId });
    });
});
