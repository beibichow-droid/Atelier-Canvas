import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_WASH_CONFIG, prepareWash, parseWashHistoryDrop, readWashOptions, runWashImage, storeWashResult, washUnavailable } from './imageWash';
import { localComfyResponse, localModelCommand } from '../../services/localModels';
import { assetStore } from '../../utils/assetStore';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

vi.mock('../../services/localModels', () => ({ localComfyResponse: vi.fn(), localModelCommand: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), saveBlobAsset: vi.fn(), getAssetUrl: vi.fn() } }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: vi.fn(() => false) }));
vi.mock('../../utils/globalOssMaterial', () => ({ uploadBlobUrlToGlobalMaterialImage: vi.fn() }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ blobToDataURL: async () => 'data:image/png;base64,AA==', getBlobFromUrl: async () => new Blob(['result'], { type: 'image/png' }) }));
beforeEach(() => { vi.mocked(assetStore.getAssetUrl).mockResolvedValue('blob:saved'); vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false); });
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('未关联 API 时使用工具专用本地接入，安装失败不得提交生成', async () => {
    vi.mocked(localModelCommand).mockRejectedValueOnce(new Error('下载失败'));
    await expect(prepareWash(DEFAULT_WASH_CONFIG, vi.fn(), () => false)).rejects.toThrow('下载失败');
    expect(localModelCommand).toHaveBeenCalledWith('image_wash_install', { providerId: 'atelier-image-wash' });
    expect(localComfyResponse).not.toHaveBeenCalled();
    vi.mocked(localModelCommand).mockResolvedValueOnce('installed');
    const ready = await prepareWash(DEFAULT_WASH_CONFIG, vi.fn(), () => false);
    expect(ready.localComfy).toEqual({ providerId: 'installed', model: 'image-wash' });
    expect(DEFAULT_WASH_CONFIG.localComfy?.providerId).toBe('atelier-image-wash');
});

it('安装期间取消会通知原生端，迟到成功不会继续处理', async () => {
    vi.useFakeTimers();
    let complete!: (id: string) => void;
    let cancelled = false;
    vi.mocked(localModelCommand).mockImplementation((command) => command === 'image_wash_install' ? new Promise(resolve => { complete = resolve as typeof complete; }) : Promise.resolve({ phase: 'downloading' } as never));
    const progress = vi.fn();
    const result = prepareWash(DEFAULT_WASH_CONFIG, progress, () => cancelled);
    const rejected = expect(result).rejects.toThrow('已停止');
    cancelled = true;
    await vi.advanceTimersByTimeAsync(450);
    expect(localModelCommand).toHaveBeenCalledWith('image_wash_install_cancel');
    complete('installed');
    await rejected;
    expect(progress).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it('只接收可用图片历史，保留原图和缓存 ID', () => {
    const item = { id: '1', type: 'image', url: 'thumb', originalUrl: 'original', _assetId: 'asset' };
    expect(parseWashHistoryDrop(JSON.stringify({ type: 'history-item', item }))).toEqual(item);
    for (const value of ['{broken', '{}', JSON.stringify({ type: 'history-item', item: { ...item, type: 'video' } }), JSON.stringify({ type: 'history-item', item: { ...item, status: 'generating' } })]) expect(parseWashHistoryDrop(value)).toBeNull();
});

it('损坏设置回退柔和 50%，旧桌面与缺失组件不能误显示就绪', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{bad' });
    expect(readWashOptions()).toEqual({ style: 'natural', intensity: .5 });
    expect(washUnavailable({ root: 'local' } as never)).toContain('桌面程序');
    expect(washUnavailable({ root: 'local', imageWashMissingFiles: ['native.dll'] } as never)).toContain('native.dll');
    expect(washUnavailable({ root: 'local', imageWashMissingFiles: [], imageWashError: 'NVIDIA required' } as never)).toBe('NVIDIA required');
    expect(washUnavailable({ root: 'local', imageWashMissingFiles: [] } as never)).toBe('');
});

it('复用本地 IPC，传入准确风格强度且不改变原配置', async () => {
    vi.mocked(localComfyResponse).mockResolvedValue(new Response(JSON.stringify({ data: [{ url: 'data:image/png;base64,AA==' }] })));
    const config = { id: 'local', localComfy: { providerId: 'provider', model: 'flux' } } as const;
    await runWashImage(config as never, new File(['input'], 'input.png', { type: 'image/png' }), { style: 'cinematic', intensity: .65 }, { taskId: 'task', nodeId: 'node', isCurrent: () => true, onProgress: vi.fn() });
    expect(localComfyResponse).toHaveBeenCalledWith(expect.objectContaining({ localComfy: { providerId: 'provider', model: 'image-wash' } }), expect.objectContaining({ images: ['data:image/png;base64,AA=='], imageEnhancement: { style: 'cinematic', intensity: .65 } }), expect.anything());
    expect(config.localComfy.model).toBe('flux');
    await expect(runWashImage(config as never, new File(['video'], 'v.mp4', { type: 'video/mp4' }), { style: 'natural', intensity: .5 }, {} as never)).rejects.toThrow('PNG');
    expect(localComfyResponse).toHaveBeenCalledTimes(1);
});

it('结果按现有存储模式落盘后带原尺寸进入历史；失败不产生成功记录', async () => {
    const blob = new Blob(['result'], { type: 'image/png' });
    const item = await storeWashResult(blob, 'input', { id: 'source-id', url: 'source-preview', width: 1920, height: 1080 } as never, { style: 'natural', intensity: .5 }, 1500);
    expect(item).toMatchObject({ width: 1920, height: 1080, studioTool: 'image-wash', status: 'completed', url: 'blob:saved', durationMs: 1500 });
    expect(assetStore.saveBlobAsset).toHaveBeenCalledWith(item.id, blob, 'file://image-wash-local');
    expect(item.id).not.toBe('source-id');
    expect(item._assetId).toBe(item.id);
    vi.mocked(assetStore.getAssetUrl).mockResolvedValue(null);
    await expect(storeWashResult(blob, 'input', item as never, { style: 'natural', intensity: .5 }, 0)).rejects.toThrow('本地缓存');
    vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(true);
    vi.mocked(uploadBlobUrlToGlobalMaterialImage).mockResolvedValue({ displayUrl: 'thumb', remoteUrl: 'original' } as never);
    expect(await storeWashResult(blob, 'input', { width: 1, height: 2 }, { style: 'default', intensity: 1 }, 0)).toMatchObject({ url: 'thumb', originalUrl: 'original', _globalOssUrlOnly: true });
    vi.mocked(uploadBlobUrlToGlobalMaterialImage).mockResolvedValue(null);
    await expect(storeWashResult(blob, 'input', item as never, { style: 'natural', intensity: .5 }, 0)).rejects.toThrow('图床保存');
});
