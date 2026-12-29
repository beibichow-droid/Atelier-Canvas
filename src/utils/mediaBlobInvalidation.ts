/**
 * 内存回收 / blob 缓存清理后通知 UI 从本地磁盘或 assetId 重新解析媒体 URL。
 * 避免「用着用着突然裂开」(ERR_FILE_NOT_FOUND on revoked blob:).
 */

import type { CanvasNode } from '../types';
import { resolveInputImageNodeContentForCrop, getInputImagePrimaryAssetId } from './globalOssMaterial';
import { resolveGenNodeOriginalUrlForCropExpand } from './genNodeOutputUrl';
import { ensureResolvableBlobUrl, resolveImageUrlForDisplay } from './helpers';

export const MEDIA_BLOB_INVALIDATED_EVENT = 'mediaBlobUrlsInvalidated';

export type MediaBlobInvalidationDetail = {
    /** 本次实际被回收的 blob: URL 集合；缺省或空集合表示全量失效 */
    revokedUrls?: ReadonlySet<string>;
};

export function dispatchMediaBlobUrlsInvalidated(revokedUrls?: ReadonlySet<string>): void {
    if (typeof window === 'undefined') return;
    void import('./historyListResolvedCache')
        .then(({ clearHistoryListResolvedCache }) => clearHistoryListResolvedCache())
        .catch(() => {});
    const detail: MediaBlobInvalidationDetail | undefined =
        revokedUrls && revokedUrls.size > 0 ? { revokedUrls } : undefined;
    window.dispatchEvent(new CustomEvent(MEDIA_BLOB_INVALIDATED_EVENT, { detail }));
}

/** 监听 lazyContent 释放与 blob 索引清理；若事件携带 revokedUrls 则供调用方精确过滤 */
export function subscribeMediaBlobInvalidation(
    listener: (detail?: MediaBlobInvalidationDetail) => void,
): () => void {
    if (typeof window === 'undefined') return () => {};
    const onLazyRelease = () => listener(undefined);
    const onBlobInvalidated = (event: Event) => {
        const detail = (event as CustomEvent<MediaBlobInvalidationDetail | undefined>).detail;
        listener(detail);
    };
    window.addEventListener('lazyContentMemoryRelease', onLazyRelease);
    window.addEventListener(MEDIA_BLOB_INVALIDATED_EVENT, onBlobInvalidated);
    return () => {
        window.removeEventListener('lazyContentMemoryRelease', onLazyRelease);
        window.removeEventListener(MEDIA_BLOB_INVALIDATED_EVENT, onBlobInvalidated);
    };
}

async function ensureLiveToolUrl(url: string, sourceNode?: CanvasNode): Promise<string> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith('blob:')) return trimmed;
    const assetId = sourceNode ? getInputImagePrimaryAssetId(sourceNode) : undefined;
    if (!assetId) return trimmed;
    const live = await ensureResolvableBlobUrl(trimmed, [assetId]);
    return live || trimmed;
}

/** 切分/扩图弹窗：优先从 input-image 节点读盘原图，blob 失效时自动恢复 */
export async function resolveCropToolModalImageUrl(
    imageUrl: string,
    sourceNode?: CanvasNode,
): Promise<string> {
    const liveSourceNode = sourceNode;
    let url = '';

    if (liveSourceNode?.type === 'input-image') {
        url = (await resolveInputImageNodeContentForCrop(liveSourceNode)) || '';
    } else if (
        liveSourceNode &&
        (liveSourceNode.type === 'gen-image' || liveSourceNode.type === 'gen-video')
    ) {
        const st = (liveSourceNode.settings || {}) as Record<string, unknown>;
        const idx = Math.max(0, Number(st.selectedMjImageIndex ?? 0));
        url =
            (await resolveGenNodeOriginalUrlForCropExpand(liveSourceNode, imageUrl, idx)) ||
            imageUrl;
    } else if (imageUrl.startsWith('blob:') || imageUrl.startsWith('data:')) {
        url = imageUrl;
    } else {
        url = (await resolveImageUrlForDisplay(imageUrl)) || imageUrl;
    }

    return ensureLiveToolUrl(url, liveSourceNode);
}
