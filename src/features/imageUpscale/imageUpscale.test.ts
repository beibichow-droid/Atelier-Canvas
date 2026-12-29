import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../hooks/useGeneration/helpers', () => ({ blobToDataURL: vi.fn(async () => 'data:image/png;base64,AA=='), getBlobFromUrl: vi.fn(async () => new Blob(['output'], { type: 'image/png' })) }));
vi.mock('../../services/localModels', () => ({ localComfyResponse: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), saveBlobAsset: vi.fn(), getAssetUrl: vi.fn() } }));
vi.mock('../../utils/mediaHostingOss', () => ({ isGlobalOssUploadEnabled: vi.fn(() => false) }));
vi.mock('../../utils/globalOssMaterial', () => ({ uploadBlobUrlToGlobalMaterialImage: vi.fn() }));
import { localComfyResponse } from '../../services/localModels';
import { assetStore } from '../../utils/assetStore';
import { UPSCALE_DEFAULTS, readUpscaleOptions, runUpscale, storeUpscaleResult, upscaleTarget, upscaleUnavailable } from './imageUpscale';

beforeEach(() => { vi.mocked(assetStore.getAssetUrl).mockResolvedValue('blob:saved'); });
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('默认 4B 创意放大；MP 对齐 8 像素，允许 1 倍和目标像素档位', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{broken' });
    expect(readUpscaleOptions()).toMatchObject({ engine: 'creative', scale: '2x', tile: 512 });
    expect(upscaleTarget(1920, 1080, '2x')).toEqual({ width: 3840, height: 2160 });
    expect(upscaleTarget(1024, 1024, '4MP')).toEqual({ width: 2048, height: 2048 });
    expect(upscaleTarget(1280, 720, '16MP')).toEqual({ width: 5456, height: 3072 });
    expect(upscaleTarget(64, 64, '16MP')).toEqual({ width: 4096, height: 4096 });
    expect(upscaleTarget(1280, 720, '1x')).toEqual({ width: 1280, height: 720 });
    for (const [w, h, scale] of [[0, 100, '2x'], [4096, 4096, '2x']] as const) expect(() => upscaleTarget(w, h, scale)).toThrow();
});

it('旧透明度设置迁移为新结构约束，缓存未设置时阻止下载', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ ...UPSCALE_DEFAULTS, version: 1, similarity: 30 }) });
    expect(readUpscaleOptions()).toMatchObject({ version: 2, similarity: 4, structure: 2 });
    const status = { root: '', hardware: {}, imageUpscaleMissingFiles: [], imageUpscaleCacheRoot: '' };
    expect(upscaleUnavailable(status as never)).toContain('缓存目录');
    expect(upscaleUnavailable({ ...status, imageUpscaleCacheRoot: 'cache' } as never)).toBe('');
});

it('缺少模型允许自动准备；旧桌面不得误报支持新安装协议', () => {
    expect(upscaleUnavailable({ root: 'local' } as never)).toContain('重启');
    const status = { root: 'local', hardware: {}, imageUpscaleCacheRoot: 'cache', imageUpscaleMissingFiles: [], imageUpscaleCreativeMissingFiles: ['flux.gguf'] };
    expect(upscaleUnavailable(status as never)).toBe('');
    expect(upscaleUnavailable({ ...status, hardware: { error: 'GPU 不可用' } } as never)).toContain('GPU');
});

it('完整创意参数走本地队列，坏响应和无效输入不伪造成功', async () => {
    vi.mocked(localComfyResponse).mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ url: 'data:image/png;base64,AA==' }] })));
    const task = { taskId: 'task', nodeId: 'node', onProgress: vi.fn(), isCurrent: () => true };
    await runUpscale(new File(['png'], 'a.png', { type: 'image/png' }), { ...UPSCALE_DEFAULTS, creativity: 4, prompt: '羊毛纹理', seed: 123 }, task);
    expect(localComfyResponse).toHaveBeenCalledWith(expect.objectContaining({ localComfy: { providerId: 'atelier-image-upscale', model: 'image-upscale' } }), expect.objectContaining({ imageUpscale: expect.objectContaining({ engine: 'creative', creativity: 4, prompt: '羊毛纹理', seed: 123 }) }), task);
    vi.mocked(localComfyResponse).mockResolvedValueOnce(new Response('{"data":[]}'));
    await expect(runUpscale(new File(['png'], 'a.png', { type: 'image/png' }), UPSCALE_DEFAULTS, task)).rejects.toThrow('有效 PNG');
    await expect(runUpscale(new File(['video'], 'a.mp4', { type: 'video/mp4' }), UPSCALE_DEFAULTS, task)).rejects.toThrow('PNG');
    expect(localComfyResponse).toHaveBeenCalledTimes(2);
});

it('保存放大后的真实尺寸、模型与种子，失败保留可重试的输出 ID', async () => {
    const blob = new Blob(['png']);
    const result = await storeUpscaleResult(blob, 'result-id', 'a.png', { width: 2048, height: 1024 }, UPSCALE_DEFAULTS, 3000);
    expect(result).toMatchObject({ id: 'result-id', studioTool: 'image-upscale', width: 2048, height: 1024, modelName: '创意放大 · Klein 4B', _assetId: 'result-id' });
    expect(result.prompt).toContain('种子 42');
    vi.mocked(assetStore.getAssetUrl).mockResolvedValueOnce(null);
    await expect(storeUpscaleResult(blob, 'result-id', 'a.png', result, UPSCALE_DEFAULTS, 3000)).rejects.toThrow('结果已保留');
});
