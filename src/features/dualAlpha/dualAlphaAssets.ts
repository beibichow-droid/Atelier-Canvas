import type { HistoryItem } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import type { DualAlphaOptions } from './dualAlphaCore';

export async function storeDualAlphaResult(blob: Blob, name: string, size: { width: number; height: number }, options: DualAlphaOptions, id: string): Promise<HistoryItem> {
    if (isStorageTransactionActive()) throw new Error('存储位置正在变更，请稍后重试保存。');
    const item: HistoryItem = { id, type: 'image', url: '', prompt: `${name} · 黑白图抠图${options.removeHaze ? ` · 淡雾阈值 ${(options.hazeThreshold / 255 * 100).toFixed(1)}%` : ''}${options.correctBackground ? ' · 偏灰底色校正' : ''}`,
        modelName: '黑白图抠图 · 本地', studioTool: 'dual-alpha', status: 'completed', progress: 100, ...createHistoryTimeFields(Date.now()), ...size };
    if (isGlobalOssUploadEnabled()) {
        const source = URL.createObjectURL(blob);
        try {
            const saved = await uploadBlobUrlToGlobalMaterialImage(source, `黑白图抠图-${id}.png`);
            if (!saved?.remoteUrl) throw new Error('结果已生成，图床保存失败，可重试保存或直接导出。');
            return { ...item, url: saved.displayUrl || saved.remoteUrl, originalUrl: saved.remoteUrl, thumbnailUrl: saved.displayUrl,
                _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: saved.remoteUrl, _ossThumbnailUrl: saved.displayUrl };
        } finally { URL.revokeObjectURL(source); }
    }
    await assetStore.init();
    if (!await assetStore.saveBlobAsset(id, blob, 'file://dual-alpha-local')) throw new Error('结果已生成，本地缓存保存失败，可重试保存或直接导出。');
    const url = await assetStore.getAssetUrl(id);
    if (!url) throw new Error('结果已生成，本地缓存不可用，可重试保存或直接导出。');
    return { ...item, url, _assetId: id };
}
