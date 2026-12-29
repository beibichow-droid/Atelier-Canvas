import { useEffect, useState, useId } from 'react';
import { contentStore } from '../utils/contentStore';
import { isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from '../utils/globalOssMaterial';
import { isHistoryOssPublicUrlKnownMissing } from '../utils/historyOssBackup';
import { releaseOssDisplayUrl, shouldMapOssUrlForDisplay } from '../utils/ossUrlLocalCache';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';
import { enqueueOssUrlMapping, type UrlPriority } from '../utils/ossUrlPriorityQueue';

/**
 * 将 OSS HTTPS 转为本地 blob URL 供 <img>/<video> 展示，避免同 URL 重复出网。
 *
 * 优化：使用优先级队列，避免大量并发请求阻塞主线程
 * - 视口内节点优先级为 'high'，优先加载
 * - 屏外节点优先级为 'low'，延迟加载
 * - 映射完成前先用 OSS 直链展示（不设 crossOrigin）；映射成功后再切 blob
 */
export function useOssUrlDisplayCache(
    url: string | undefined | null,
    enabled = true,
    assetId?: string,
    priority: UrlPriority = 'medium',
    canvasNodeId?: string,
    skipPersist?: boolean,
    /** 展示中的 blob URL 失效后递增，强制重新解析同一个 OSS 地址。 */
    refreshToken = 0,
): string | undefined {
    const reactInstanceId = useId();
    const queueNodeId = canvasNodeId?.trim() || reactInstanceId;
    const raw = String(url || '').trim() || undefined;
    const knownMissing = Boolean(raw && isOssPublicHttpUrl(raw) && isHistoryOssPublicUrlKnownMissing(raw));
    const ossDirectFallback = raw && isOssPublicHttpUrl(raw) ? normalizeOssPublicHttpUrl(raw) || raw : raw;

    const [displayUrl, setDisplayUrl] = useState<string | undefined>(() => {
        if (!raw) return undefined;
        if (knownMissing) return undefined;
        if (isCanvasLocalCacheMode() && isOssPublicHttpUrl(raw)) return undefined;
        if (contentStore.isContentRef(raw)) {
            const sync = contentStore.getFromCacheSync(contentStore.extractId(raw));
            if (sync && !contentStore.isContentRef(sync)) return sync;
        }
        return ossDirectFallback;
    });

    useEffect(() => {
        if (!raw) {
            setDisplayUrl(undefined);
            return;
        }
        if (knownMissing) {
            setDisplayUrl(undefined);
            return;
        }
        if (!enabled || !shouldMapOssUrlForDisplay(raw)) {
            if (isCanvasLocalCacheMode() && isOssPublicHttpUrl(raw)) {
                setDisplayUrl(undefined);
                return;
            }
            setDisplayUrl(raw);
            return;
        }

        let cancelled = false;
        let acquiredBlobUrl: string | null = null;
        setDisplayUrl(ossDirectFallback);

        // 使用优先级队列替代直接调用 resolveOssPublicUrlForDisplay
        void enqueueOssUrlMapping(raw, queueNodeId, priority, assetId, skipPersist).then(
            (resolved) => {
                if (!resolved) return;
                if (cancelled) {
                    if (resolved.startsWith('blob:')) releaseOssDisplayUrl(resolved);
                    return;
                }
                if (resolved.startsWith('blob:')) {
                    acquiredBlobUrl = resolved;
                }
                setDisplayUrl(resolved);
            },
            () => { /* 保留已显示的 OSS 直链。 */ },
        );

        return () => {
            cancelled = true;
            if (acquiredBlobUrl) {
                releaseOssDisplayUrl(acquiredBlobUrl);
                acquiredBlobUrl = null;
            }
        };
    }, [raw, enabled, assetId, knownMissing, ossDirectFallback, queueNodeId, priority, skipPersist, refreshToken]);

    return displayUrl;
}
