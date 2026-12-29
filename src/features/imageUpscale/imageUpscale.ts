import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { localComfyResponse, type LocalModelStatus } from '../../services/localModels';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

export const UPSCALE_SIZES = ['1x', '2x', '3x', '4x', '1MP', '2MP', '4MP', '8MP', '16MP', '24MP', '32MP'] as const;
export const UPSCALE_STYLES = { adaptive: '自适应', realistic: '写实主义', cartoon: '3D卡通', ink: '水墨画', watercolor: '水彩画', oil: '油画' } as const;
export const UPSCALE_MODES = { denoise: '锐化去噪', balanced: '常规增强', deblur: '去除模糊', repair: '强力修复', fidelity: '保真修复', smart: '智能修复', poster: '文字海报' } as const;
export type UpscaleOptions = { version: 2; engine: 'creative' | 'faithful'; model: 'klein4b' | 'klein9b'; upscaler: 'general' | 'anime'; scale: typeof UPSCALE_SIZES[number]; style: keyof typeof UPSCALE_STYLES; optimization: keyof typeof UPSCALE_MODES; strength: number; detail: number; creativity: number; similarity: number; structure: number; fractal: number; detailRepair: number; tile: number; prompt: string; seed: number; seedLocked: boolean };
export const UPSCALE_DEFAULTS: UpscaleOptions = { version: 2, engine: 'creative', model: 'klein4b', upscaler: 'general', scale: '2x', style: 'adaptive', optimization: 'balanced', strength: 1, detail: 0, creativity: 0, similarity: 4, structure: 2, fractal: 0, detailRepair: 1, tile: 512, prompt: '', seed: 42, seedLocked: false };
export const UPSCALE_PRESETS = [
    { label: '自然修复', creativity: -4, similarity: 7, structure: 3 },
    { label: '细节增强', creativity: 0, similarity: 4, structure: 2 },
    { label: '创意重塑', creativity: 4, similarity: 0, structure: 0 },
] as const;
export const UPSCALE_SETTINGS_KEY = 'qiaodoumayi_image_upscale_settings';
export const UPSCALE_CONFIG: ApiConfig = { id: 'atelier-image-upscale', provider: '本地放大', modelName: 'Real-ESRGAN', type: 'Image', key: '', url: 'http://127.0.0.1', localComfy: { providerId: 'atelier-image-upscale', model: 'image-upscale' } };

export function readUpscaleOptions(): UpscaleOptions {
    try {
        const v = JSON.parse(localStorage.getItem(UPSCALE_SETTINGS_KEY) || 'null');
        if (UPSCALE_SIZES.includes(v?.scale) && ['creative', 'faithful'].includes(v?.engine) &&
            [v?.strength, v?.detail].every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
            Number.isInteger(v.creativity) && v.creativity >= -10 && v.creativity <= 10 &&
            [512, 768, 1024].includes(v.tile) && typeof v.prompt === 'string' && v.prompt.length <= 2000 && Number.isSafeInteger(v.seed) && v.seed >= 0 && v.seed <= 4294967295) {
            // The former 0–100 opacity control has different semantics. Do not migrate it as similarity.
            if (v.version !== 2) return { ...UPSCALE_DEFAULTS, engine: v.engine, scale: v.scale, strength: v.strength, detail: v.detail, creativity: v.creativity, tile: v.tile, prompt: v.prompt, seed: v.seed };
            if (['klein4b', 'klein9b'].includes(v.model) && ['general', 'anime'].includes(v.upscaler) && Object.keys(UPSCALE_STYLES).includes(v.style) && Object.keys(UPSCALE_MODES).includes(v.optimization) &&
                Number.isInteger(v.similarity) && Math.abs(v.similarity) <= 10 && Number.isInteger(v.fractal) && Math.abs(v.fractal) <= 5 &&
                [v.structure, v.detailRepair].every(n => Number.isInteger(n) && n >= 0 && n <= 3) && typeof v.seedLocked === 'boolean') return v;
        }
    } catch { /* Keep usable defaults for old or damaged settings. */ }
    return { ...UPSCALE_DEFAULTS };
}

export function upscaleTarget(width: number, height: number, scale: UpscaleOptions['scale']) {
    const pixels = width * height;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || pixels > 16 * 1024 ** 2) throw new Error('原图需为有效图片，且不超过 16MP');
    if (!UPSCALE_SIZES.includes(scale)) throw new Error('放大尺寸无效');
    let w: number, h: number;
    if (scale.endsWith('MP')) {
        const budget = parseInt(scale) * 1024 ** 2;
        const aligned = (n: number) => Math.max(8, Math.round(n / 8) * 8);
        let lo = 0, hi = Math.sqrt(budget / pixels) * 2;
        for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (aligned(width * mid) * aligned(height * mid) <= budget) lo = mid; else hi = mid; }
        w = aligned(width * lo); h = aligned(height * lo);
    } else { w = width * parseInt(scale); h = height * parseInt(scale); }
    if (w * h > 32 * 1024 ** 2 || w > 8192 || h > 8192) throw new Error('当前档位超过 32MP 或单边 8192 像素，请选择较小的尺寸');
    return { width: w, height: h };
}

export function upscaleUnavailable(status: LocalModelStatus | null): string {
    if (!status) return '正在检测本地放大组件…';
    if (status.imageUpscaleCacheRoot === undefined) return '请更新并重启桌面程序，以启用 GPU 放大与模型自动下载。';
    if (!status.imageUpscaleCacheRoot) return '请先在设置中选择本地缓存目录，模型会下载到该目录。';
    return status.hardware.error || '';
}

export async function runUpscale(file: File, options: UpscaleOptions, task: Parameters<typeof localComfyResponse>[2]): Promise<Blob> {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 36 * 1024 ** 2) throw new Error('请选择 36 MiB 以内的 PNG、JPEG 或 WebP 图片');
    const response = await localComfyResponse(UPSCALE_CONFIG, { prompt: '', images: [await blobToDataURL(file)], imageUpscale: options }, task);
    const result = await response.json() as { data?: { url?: string }[] };
    const url = result.data?.[0]?.url;
    if (!url?.startsWith('data:image/png')) throw new Error('本地放大未返回有效 PNG 图片');
    return getBlobFromUrl(url, { compressForApi: false });
}

export async function storeUpscaleResult(blob: Blob, id: string, name: string, size: { width: number; height: number }, options: UpscaleOptions, durationMs: number): Promise<HistoryItem> {
    const item: HistoryItem = { id, type: 'image', url: '', prompt: `${name} · ${options.scale} · ${UPSCALE_MODES[options.optimization]} · ${options.upscaler === 'anime' ? '动漫超分' : '通用超分'} · ${options.engine === 'creative' && options.optimization !== 'poster' ? `${UPSCALE_STYLES[options.style]} · 创意 ${options.creativity} · 相似性 ${options.similarity} · 结构修复 ${options.structure} · 分形 ${options.fractal} · 细节修复 ${options.detailRepair} · 分块 ${options.tile} · 种子 ${options.seed} · ${options.prompt}` : `保真增强 ${Math.round(options.strength * 100)}%`} · 锐化 ${Math.round(options.detail * 100)}%`,
        modelName: options.engine === 'creative' && options.optimization !== 'poster' && options.creativity > -10 ? `创意放大 · Klein ${options.model === 'klein4b' ? '4B' : '9B'}` : '保真放大 · Real-ESRGAN', studioTool: 'image-upscale', status: 'completed', progress: 100,
        ...createHistoryTimeFields(Date.now()), ...size, durationMs };
    if (isGlobalOssUploadEnabled()) {
        const source = URL.createObjectURL(blob);
        try {
            const saved = await uploadBlobUrlToGlobalMaterialImage(source, `图像放大-${id}.png`);
            if (!saved?.remoteUrl) throw new Error('图床保存失败，放大结果已保留，可下载或重试保存。');
            return { ...item, url: saved.displayUrl || saved.remoteUrl, originalUrl: saved.remoteUrl, thumbnailUrl: saved.displayUrl,
                _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: saved.remoteUrl, _ossThumbnailUrl: saved.displayUrl };
        } finally { URL.revokeObjectURL(source); }
    }
    await assetStore.init();
    await assetStore.saveBlobAsset(id, blob, 'file://image-upscale-local');
    const url = await assetStore.getAssetUrl(id);
    if (!url) throw new Error('本地保存失败，放大结果已保留，可下载或重试保存。');
    return { ...item, url, _assetId: id };
}
