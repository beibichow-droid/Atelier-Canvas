import type { HistoryItem } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

/** Save the rendered PNG through the same local / cloud asset stores as canvas output. */
export async function storeTileResult(blob: Blob, name: string, size: { width: number; height: number }): Promise<HistoryItem> {
    const id = crypto.randomUUID();
    const item: HistoryItem = { id, type: 'image', url: '', prompt: `${name} · 平铺`, modelName: '图片平铺 · 本地', studioTool: 'tile',
        status: 'completed', progress: 100, ...createHistoryTimeFields(Date.now()), width: size.width, height: size.height };
    if (isGlobalOssUploadEnabled()) {
        const source = URL.createObjectURL(blob);
        try {
            const uploaded = await uploadBlobUrlToGlobalMaterialImage(source, `图片平铺-${id}.png`);
            if (!uploaded?.remoteUrl) throw new Error('平铺图片保存到图床失败，请重试。');
            return { ...item, url: uploaded.displayUrl || uploaded.remoteUrl, originalUrl: uploaded.remoteUrl, thumbnailUrl: uploaded.displayUrl,
                _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: uploaded.remoteUrl, _ossThumbnailUrl: uploaded.displayUrl };
        } finally { URL.revokeObjectURL(source); }
    }
    await assetStore.init();
    await assetStore.saveBlobAsset(id, blob, 'file://image-tile-local');
    const url = await assetStore.getAssetUrl(id);
    if (!url) throw new Error('平铺图片保存到本地缓存失败，请重试。');
    return { ...item, url, _assetId: id };
}
