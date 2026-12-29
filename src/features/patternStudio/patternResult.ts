import type { HistoryItem } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

export async function storePatternResult(blob: Blob, name: string, size: { width: number; height: number }): Promise<HistoryItem> {
    const id = crypto.randomUUID();
    const item: HistoryItem = { id, type: 'image', url: '', prompt: name, modelName: '图案工具 · 本地', studioTool: 'pattern',
        status: 'completed', progress: 100, ...createHistoryTimeFields(Date.now()), ...size };
    if (isGlobalOssUploadEnabled()) {
        const source = URL.createObjectURL(blob);
        try {
            const uploaded = await uploadBlobUrlToGlobalMaterialImage(source, `${name}-${id}.png`);
            if (!uploaded?.remoteUrl) throw new Error('图案保存到图床失败，请重试。');
            return { ...item, url: uploaded.displayUrl || uploaded.remoteUrl, originalUrl: uploaded.remoteUrl, thumbnailUrl: uploaded.displayUrl,
                _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: uploaded.remoteUrl, _ossThumbnailUrl: uploaded.displayUrl };
        } finally { URL.revokeObjectURL(source); }
    }
    await assetStore.init();
    await assetStore.saveBlobAsset(id, blob, 'file://pattern-studio-local');
    const url = await assetStore.getAssetUrl(id);
    if (!url) throw new Error('图案保存到本地缓存失败，请重试。');
    return { ...item, url, _assetId: id };
}
