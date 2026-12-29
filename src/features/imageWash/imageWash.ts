import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { localComfyResponse, localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

export const WASH_STYLES = [{ value: 'natural', label: '柔和' }, { value: 'default', label: '均衡' }, { value: 'cinematic', label: '浓郁' }] as const;
export type WashStyle = typeof WASH_STYLES[number]['value'];
export type WashOptions = { style: WashStyle; intensity: number };
export const WASH_SETTINGS_KEY = 'qiaodoumayi_image_wash_settings';
export const DEFAULT_WASH_CONFIG: ApiConfig = { id: 'atelier-image-wash', provider: '本地图片增强', modelName: '质感增强', type: 'Image', key: '', url: 'http://127.0.0.1', localComfy: { providerId: 'atelier-image-wash', model: 'image-wash' } };
export type WashInstallProgress = { phase: string; message: string; receivedBytes: number; totalBytes: number; root: string };

export async function prepareWash(config: ApiConfig, onProgress: (progress: WashInstallProgress) => void, isCancelled: () => boolean): Promise<ApiConfig> {
    let polling = false;
    let active = true;
    const poll = async () => {
        if (polling) return;
        polling = true;
        try {
            if (isCancelled()) await localModelCommand('image_wash_install_cancel');
            const progress = await localModelCommand<WashInstallProgress>('image_wash_install_status');
            if (active && !isCancelled()) onProgress(progress);
        } catch { /* The install command reports the final error. */ }
        finally { polling = false; }
    };
    const timer = setInterval(() => void poll(), 400);
    try {
        if (isCancelled()) throw new Error('已停止组件安装');
        const providerId = await localModelCommand<string>('image_wash_install', { providerId: config.localComfy?.providerId });
        if (isCancelled()) throw new Error('已停止组件安装');
        return { ...config, localComfy: { providerId, model: 'image-wash' } };
    } finally { active = false; clearInterval(timer); }
}

export function readWashOptions(): WashOptions {
    try {
        const value = JSON.parse(localStorage.getItem(WASH_SETTINGS_KEY) || 'null');
        if (WASH_STYLES.some(s => s.value === value?.style) && Number.isFinite(value?.intensity) && value.intensity >= 0 && value.intensity <= 1) return value;
    } catch { /* Use the reference workflow defaults. */ }
    return { style: 'natural', intensity: .5 };
}

export function washUnavailable(status: LocalModelStatus | null): string {
    if (!status) return '正在检查本地增强组件…';
    if (status.imageWashMissingFiles === undefined) return '当前桌面程序尚未包含图片增强，请使用更新后的桌面版本。';
    if (status.imageWashError) return status.imageWashError;
    if (!status.root) return '首次处理会自动下载并安装本地增强组件，完成后继续处理。';
    if (status.imageWashMissingFiles.length) return `图片增强组件不完整：${status.imageWashMissingFiles.join('、')}`;
    return '';
}

export function parseWashHistoryDrop(raw: string): HistoryItem | null {
    try {
        const data = JSON.parse(raw), item = data?.item;
        if (data?.type !== 'history-item' || !item || item.type !== 'image' || typeof item.id !== 'string' || !item.id ||
            item.status === 'failed' || item.status === 'generating' ||
            ![item.url, item.originalUrl, item._assetId].some(value => typeof value === 'string' && value.length > 0)) return null;
        return item;
    } catch { return null; }
}

export async function washImageSize(blob: Blob): Promise<{ width: number; height: number }> {
    const image = await createImageBitmap(blob);
    try { return { width: image.width, height: image.height }; }
    finally { image.close(); }
}

export async function runWashImage(config: ApiConfig, file: File, options: WashOptions, task: {
    taskId: string; nodeId: string; isCurrent: () => boolean; onProgress: (progress: number) => void;
}): Promise<Blob> {
    if (!config.localComfy) throw new Error('请先关联本地模型目录');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('请选择 PNG、JPEG 或 WebP 图片');
    if (!file.size || file.size > 36 * 1024 * 1024) throw new Error('单张图片需大于 0 且不超过 36 MiB');
    const response = await localComfyResponse({ ...config, localComfy: { ...config.localComfy, model: 'image-wash' } }, {
        prompt: '', images: [await blobToDataURL(file)], imageEnhancement: options,
    }, task);
    const result = await response.json() as { data?: { url?: string }[] };
    const url = result.data?.[0]?.url;
    if (!url || !url.startsWith('data:image/')) throw new Error('本地增强未返回有效图片');
    return getBlobFromUrl(url, { compressForApi: false });
}

/** Follow the canvas storage mode; only a durable output may enter shared history. */
export async function storeWashResult(blob: Blob, name: string, size: { width: number; height: number }, options: WashOptions, durationMs: number): Promise<HistoryItem> {
    const id = crypto.randomUUID();
    const style = WASH_STYLES.find(s => s.value === options.style)!.label;
    const item: HistoryItem = { id, type: 'image', url: '', prompt: `${name} · ${style} ${Math.round(options.intensity * 100)}%`,
        modelName: '质感增强 · 本地增强', studioTool: 'image-wash', status: 'completed', progress: 100,
        ...createHistoryTimeFields(Date.now()), width: size.width, height: size.height, durationMs };
    if (isGlobalOssUploadEnabled()) {
        const source = URL.createObjectURL(blob);
        try {
            const saved = await uploadBlobUrlToGlobalMaterialImage(source, `质感增强-${id}.png`);
            if (!saved?.remoteUrl) throw new Error('图床保存失败，可重试保存当前结果');
            return { ...item, url: saved.displayUrl || saved.remoteUrl, originalUrl: saved.remoteUrl, thumbnailUrl: saved.displayUrl,
                _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: saved.remoteUrl, _ossThumbnailUrl: saved.displayUrl };
        } finally { URL.revokeObjectURL(source); }
    }
    await assetStore.init();
    await assetStore.saveBlobAsset(id, blob, 'file://image-wash-local');
    const url = await assetStore.getAssetUrl(id);
    if (!url) throw new Error('本地缓存保存失败，可重试保存当前结果');
    return { ...item, url, _assetId: id };
}
