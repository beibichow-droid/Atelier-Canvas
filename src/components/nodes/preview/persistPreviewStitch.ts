import type { PreviewAction } from './previewActionScope';
import { buildPreviewStitchOssNodeSettings } from '../../../utils/globalOssMaterial';

const settingsWithoutGridStitchProgress = (patch: Record<string, unknown> = {}) => ({
    ...patch,
    _gridStitchProgress: undefined,
});

export type StoredPreviewStitch = {
    fullUrl: string;
    previewUrl: string;
    assetId?: string;
};

/** 上传 / 缓存拼接结果，不改预览节点内容。qiaodomayi合并只走这条。 */
export async function storePreviewStitchAssets(
    result: { fullDataUrl: string; previewDataUrl: string },
    nodeId: string,
    useOss: boolean,
    current: () => boolean,
): Promise<StoredPreviewStitch | null> {
    if (!current()) return null;
    if (useOss) {
        try {
            const { uploadRemoteImageResultToGlobalOss } = await import('../../../utils/globalOssMaterial');
            const pair = await uploadRemoteImageResultToGlobalOss(result.fullDataUrl, `preview_stitch_${nodeId}`);
            if (!current()) return null;
            return {
                fullUrl: pair.remoteUrl,
                previewUrl: pair.displayUrl || pair.remoteUrl,
            };
        } catch (err) {
            console.warn('[PreviewNodeInline] OSS 宫格拼接上传失败，回退本地缓存:', err);
        }
    }

    try {
        const { contentStore } = await import('../../../utils/contentStore');
        if (!current()) return null;
        const fullRef = await contentStore.storeImageUrlAsRef(result.fullDataUrl);
        if (!current()) return null;
        const previewRef = await contentStore.storeImageUrlAsRef(result.previewDataUrl);
        if (!current()) return null;
        const fullId = contentStore.extractId(fullRef);
        try {
            const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
            if (localCacheManager.isAvailable()) {
                try {
                    const resFull = await fetch(result.fullDataUrl);
                    const blobFull = await resFull.blob();
                    await localCacheManager.saveAsset(fullId, blobFull, 'image/png');
                } catch (e) {
                    console.warn('[PreviewNode] 拼图原图写入本地缓存失败:', e);
                }
                try {
                    await localCacheManager.saveThumbnail(fullId, result.previewDataUrl, 'preview', 'thumbnails');
                } catch (e) {
                    console.warn('[PreviewNode] 拼图缩略图写入本地缓存失败:', e);
                }
            }
        } catch (e) {
            console.warn('[PreviewNode] 拼图写入本地缓存目录失败（原图/缩略图）:', e);
        }
        return { fullUrl: fullRef, previewUrl: previewRef, assetId: fullId };
    } catch {
        return { fullUrl: result.fullDataUrl, previewUrl: result.previewDataUrl };
    }
}

/** 分镜图表：把拼接结果写回本预览节点（压成单图）。拼图合并不要走这条。 */
export async function persistPreviewStitch(
    result: { fullDataUrl: string; previewDataUrl: string },
    action: PreviewAction,
    nodeId: string,
    useOss: boolean,
) {
    if (!action.valid()) return;
    try {
        if (useOss) {
            try {
                const { uploadRemoteImageResultToGlobalOss, formatImagePixelSizeLabel } = await import(
                    '../../../utils/globalOssMaterial'
                );
                const pair = await uploadRemoteImageResultToGlobalOss(
                    result.fullDataUrl,
                    `preview_stitch_${nodeId}`,
                );
                if (!action.valid()) return;
                const remoteUrl = pair.remoteUrl;
                const displayUrl = pair.displayUrl;
                const sizeLabel =
                    pair.imageWidth && pair.imageHeight
                        ? formatImagePixelSizeLabel(pair.imageWidth, pair.imageHeight)
                        : undefined;
                action.patch({
                    content: displayUrl,
                    previewType: 'image',
                    previewMjImages: undefined,
                    selectedPreviewImage: undefined,
                    _contentAssetId: undefined,
                    settings: settingsWithoutGridStitchProgress({
                        ...buildPreviewStitchOssNodeSettings(remoteUrl, displayUrl, {
                            _contentAssetId: undefined,
                            _thumbnailAssetId: undefined,
                            ...(sizeLabel
                                ? { previewActualSize: sizeLabel, imageSize: sizeLabel, previewSize: sizeLabel }
                                : {}),
                        }),
                    }),
                });
                return;
            } catch (err) {
                console.warn('[PreviewNodeInline] OSS 宫格拼接上传失败，回退本地缓存:', err);
            }
        }

        try {
            const { contentStore } = await import('../../../utils/contentStore');
            if (!action.valid()) return;
            const fullRef = await contentStore.storeImageUrlAsRef(result.fullDataUrl);
            if (!action.valid()) return;
            const previewRef = await contentStore.storeImageUrlAsRef(result.previewDataUrl);
            if (!action.valid()) return;
            const fullId = contentStore.extractId(fullRef);
            action.patch({
                content: fullRef,
                previewType: 'image',
                previewMjImages: undefined,
                selectedPreviewImage: undefined,
                _contentAssetId: fullId,
                settings: settingsWithoutGridStitchProgress({
                    previewGridRows: 1,
                    previewGridCols: 1,
                    _isStoryboardMosaic: true,
                    _stitchedFullUrl: fullRef,
                    _stitchedPreviewUrl: previewRef,
                    _contentAssetId: fullId,
                    _thumbnailAssetId: `preview_${fullId}`,
                }),
            });
            try {
                const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable()) {
                    try {
                        const resFull = await fetch(result.fullDataUrl);
                        const blobFull = await resFull.blob();
                        await localCacheManager.saveAsset(fullId, blobFull, 'image/png');
                    } catch (e) {
                        console.warn('[PreviewNode] 拼图原图写入本地缓存失败:', e);
                    }
                    try {
                        await localCacheManager.saveThumbnail(fullId, result.previewDataUrl, 'preview', 'thumbnails');
                    } catch (e) {
                        console.warn('[PreviewNode] 拼图缩略图写入本地缓存失败:', e);
                    }
                }
            } catch (e) {
                console.warn('[PreviewNode] 拼图写入本地缓存目录失败（原图/缩略图）:', e);
            }
        } catch {
            action.patch({
                content: result.fullDataUrl,
                previewType: 'image',
                previewMjImages: undefined,
                selectedPreviewImage: undefined,
                settings: settingsWithoutGridStitchProgress({
                    previewGridRows: 1,
                    previewGridCols: 1,
                    _isStoryboardMosaic: true,
                    _stitchedFullUrl: result.fullDataUrl,
                    _stitchedPreviewUrl: result.previewDataUrl,
                }),
            });
        }
    } catch (err) {
        console.warn('[PreviewNodeInline] handleGridStitched failed:', err);
        if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
    }
}
