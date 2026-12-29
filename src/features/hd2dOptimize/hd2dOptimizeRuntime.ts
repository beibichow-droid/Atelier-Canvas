import { assetStore } from '../../utils/assetStore';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { isGlobalOssUploadEnabled, persistHistoryListThumbnailLocal } from '../../utils/globalOssMaterial';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { uploadFileToGlobalMaterialAliyunOss, uploadFileToGlobalMaterialThumbnailsOss } from '../../utils/mediaHostingOss';
import type { HistoryItem } from '../../types';
import { HD2D_BYTE_LIMIT, type ModelMedia } from './hd2dOptimize';
import type { Hd2dOutput, Hd2dRequest } from './hd2dOptimize.worker';

export function runHd2d(input: Hd2dRequest, signal: AbortSignal, progress: (n: number, label: string) => void): Promise<Hd2dOutput> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./hd2dOptimize.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => { worker.terminate(); signal.removeEventListener('abort', stop); };
        const stop = () => { dispose(); reject(new DOMException('已停止模型处理。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        worker.onerror = () => { dispose(); reject(new Error('模型本地处理失败，请检查模型和资源文件。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress, event.data.label); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); };
        worker.postMessage(input);
    });
}

export async function modelOriginalBlob(media: ModelMedia) {
    const blob = media.assetId ? await assetStore.getAssetBlob(media.assetId) : media.url ? await getBlobFromUrl(media.url, { compressForApi: false }) : null;
    if (!blob) throw new Error(`无法读取模型素材 ${media.name}，请确认当前存储位置或重新导入。`);
    if (blob.size > HD2D_BYTE_LIMIT) throw new Error('模型文件超过 128 MB，请分块处理。');
    return blob;
}

export async function storeModelMedia(blob: Blob, name: string, id: string, thumbnail?: Blob): Promise<ModelMedia> {
    if (isGlobalOssUploadEnabled()) {
        const url = await uploadFileToGlobalMaterialAliyunOss(new File([blob], name.replace(/.*[/\\]/, ''), { type: blob.type || 'application/octet-stream' }));
        if (!url) throw new Error('模型保存失败，请重试。');
        const thumbnailUrl = thumbnail ? await uploadFileToGlobalMaterialThumbnailsOss(new File([thumbnail], `${id}.png`, { type: 'image/png' })) : undefined;
        if (thumbnail && !thumbnailUrl) throw new Error('模型缩略图保存失败，请重试。');
        return { url, name, bytes: blob.size, thumbnailUrl };
    }
    const assetId = `local_hd2d_${id}`;
    if (!await assetStore.saveBlobAsset(assetId, blob, '', 'local')) throw new Error('模型原始数据保存失败，请检查缓存目录。');
    let thumbnailUrl: string | undefined;
    if (thumbnail) { await persistHistoryListThumbnailLocal(assetId, thumbnail); thumbnailUrl = await readLocalPreviewThumbnailAsUrl(assetId) || await blobToDataURL(thumbnail); }
    // Persist an identity, never a browser blob lease. Native asset URLs are safe to retain.
    const resolved = isTauriEnvironment() ? await assetStore.getAssetUrl(assetId) : null;
    return { assetId, url: resolved && !resolved.startsWith('blob:') ? resolved : '', name, bytes: blob.size, thumbnailUrl };
}

export async function modelPreviewUrl(media: ModelMedia) {
    return media.assetId ? await readLocalPreviewThumbnailAsUrl(media.assetId).catch(() => null) || media.thumbnailUrl || '' : media.thumbnailUrl || '';
}

export function historyModelMedia(item: HistoryItem): ModelMedia {
    return { url: item.originalUrl || item._ossRemoteUrl || item.url || '', assetId: item._assetId, name: item.hd2dOptimize?.draft.source?.model.name || '模型.glb', bytes: item.hd2dOptimize?.after.bytes || 0, thumbnailUrl: item._ossThumbnailUrl || item.thumbnailUrl };
}

export function outputModelHistory(media: ModelMedia) {
    return { url: media.url, originalUrl: media.url || undefined, thumbnailUrl: media.thumbnailUrl, _assetId: media.assetId, _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId };
}
