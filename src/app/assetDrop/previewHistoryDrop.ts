import type { HistoryItem } from '../../types';
import { buildHistoryThreeDInputDrop } from '../../features/threeD/threeDInputDrop';
import {
    buildHistoryOssInputImageDrop,
    pickHistoryLayoutSize,
    type InputImageCanvasDropResult,
} from '../../utils/inputImageCanvasDrop';

function historyPreviewUrl(item: HistoryItem): string {
    const idx = item.selectedMjImageIndex ?? 0;
    if (item.mjImages?.length) {
        return item.mjImages[Math.min(idx, item.mjImages.length - 1)] || item.url || '';
    }
    if (item.type === 'audio') return item.audioUrl || item.url || '';
    return item.thumbnailUrl || item.url || item.originalUrl || '';
}

/** Sync stand-in so the node can appear before IndexedDB/OSS resolve finishes. */
export function previewHistoryItemForCanvas(item: HistoryItem): InputImageCanvasDropResult | null {
    const threeD = buildHistoryThreeDInputDrop(item);
    if (threeD) return threeD;
    const oss = buildHistoryOssInputImageDrop(item);
    if (oss) return oss;
    const mediaType = item.type === 'video' || item.type === 'audio' ? item.type : 'image';
    const content = historyPreviewUrl(item);
    if (!content && mediaType !== 'audio') return null;
    const layout = pickHistoryLayoutSize(item);
    const assetId = String((item as HistoryItem & { _assetId?: string })._assetId || item.id || '').trim();
    return {
        content,
        mediaType,
        ...(mediaType === 'video' && (item.videoPosterUrl || item.thumbnailUrl || content)
            ? { videoPosterUrl: item.videoPosterUrl || item.thumbnailUrl || content }
            : {}),
        settings: {
            mediaType,
            ...(layout ? { imageSize: `${layout.w}×${layout.h}` } : {}),
            ...(item._ossRemoteUrl ? { _ossRemoteUrl: item._ossRemoteUrl } : {}),
            ...(item._ossThumbnailUrl ? { _ossThumbnailUrl: item._ossThumbnailUrl } : {}),
            ...(assetId ? { _assetId: assetId, _localCacheAssetId: assetId } : {}),
        },
    };
}
