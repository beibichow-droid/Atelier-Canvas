/**
 * 删除历史项时，同步删除 IndexedDB + 本地缓存的缩略图与原图/视频/音频
 * 用于生成历史删除（单条/批量）时清理关联的本地缓存文件
 */

import type { HistoryItem } from '../types';
import { assetStore } from './assetStore';
import { localCacheManager } from '../hooks/useCacheDirectory';
import { isOssPublicHttpUrl } from './globalOssMaterial';
import { isGlobalOssUploadEnabled } from './mediaHostingOss';
import { ossUrlToCacheAssetId } from './ossUrlLocalCache';

// 云端删除走串行队列，避免批量删除时并发打满导致主线程卡顿
let remoteDeleteQueue: Promise<void> = Promise.resolve();

type CacheDeleteJob = {
    item: HistoryItem;
    key: string;
    onError?: (error: unknown) => void;
};

const deleteJobQueue: CacheDeleteJob[] = [];
let isProcessingDeleteQueue = false;
const queuedDeleteJobKeys = new Set<string>();
const queuedRemoteDeleteKeys = new Set<string>();

function getHistoryItemDeleteKey(item: HistoryItem): string {
    return String(
        item.id ||
            item._assetId ||
            item._ossRemoteUrl ||
            item.originalUrl ||
            item.url ||
            item.thumbnailUrl ||
            ''
    );
}

function scheduleDeleteJob(callback: () => void): void {
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => callback(), { timeout: 1000 });
        return;
    }
    setTimeout(callback, 16);
}

function drainDeleteQueue(): void {
    if (isProcessingDeleteQueue) return;
    if (deleteJobQueue.length === 0) return;

    isProcessingDeleteQueue = true;
    const job = deleteJobQueue.shift();
    if (!job) {
        isProcessingDeleteQueue = false;
        return;
    }

    void deleteCachesForHistoryItem(job.item)
        .catch((error) => {
            job.onError?.(error);
        })
        .finally(() => {
            queuedDeleteJobKeys.delete(job.key);
            isProcessingDeleteQueue = false;
            if (deleteJobQueue.length > 0) {
                scheduleDeleteJob(drainDeleteQueue);
            }
        });
}

function enqueueRemoteDelete(item: HistoryItem): void {
    if (!isGlobalOssUploadEnabled()) return;

    const key = getHistoryItemDeleteKey(item);
    if (key && queuedRemoteDeleteKeys.has(key)) return;
    if (key) queuedRemoteDeleteKeys.add(key);

    remoteDeleteQueue = remoteDeleteQueue
        .then(async () => {
            try {
                const { deleteHistoryItemFromOss } = await import('./historyOssBackup');
                await deleteHistoryItemFromOss(item);
            } catch (e) {
                console.warn('[historyCacheDelete] 静默清理云端资源失败:', e);
            }
        })
        .catch((e) => {
            // 队列兜底：防止前序异常导致后续任务中断
            console.warn('[historyCacheDelete] 云端删除队列异常:', e);
        })
        .finally(() => {
            if (key) queuedRemoteDeleteKeys.delete(key);
        });
}

function collectHistoryItemLocalCacheAssetIds(item: HistoryItem): string[] {
    const mjAssetIds = (item as unknown as Record<string, unknown>)._mjAssetIds as string[] | undefined;
    const audioAssetId = (item as unknown as Record<string, unknown>)._audioAssetId as string | undefined;
    const isViduVideo =
        item.type === 'video' &&
        item.url &&
        (item.url.includes('prod-ss-vidu') ||
            item.url.includes('prod-sa-vidu') ||
            (item.url.includes('amazonaws') && item.url.includes('vidu')));

    const baseIds = new Set<string>(
        [item._assetId, item._thumbnailAssetId, item.id, ...(mjAssetIds || []), audioAssetId].filter(
            Boolean
        ) as string[]
    );

    // 全局 OSS 上传时 preview 缩略图 id 为 preview_{taskId}_0 / _1 …，与 item.id 不一致
    const mjCount = Math.max(item.mjImages?.length ?? 0, 1);
    for (let i = 0; i < mjCount; i++) {
        baseIds.add(`${item.id}_${i}`);
    }

    const thumbIds = [...baseIds].flatMap((id) => [`thumb_${id}`, `preview_${id}`]);
    const allIds = new Set<string>([...baseIds, ...thumbIds]);

    // 旧版 OSS 展示缓存可能把 images/ 原图写入本地（oss_i_…）
    const ossUrls = [
        item._ossRemoteUrl,
        item.originalUrl,
        item.url,
        item.thumbnailUrl,
        item._ossThumbnailUrl,
        ...(item.mjImages || []),
    ].filter((u): u is string => typeof u === 'string' && isOssPublicHttpUrl(u));
    for (const u of ossUrls) {
        allIds.add(ossUrlToCacheAssetId(u));
    }

    return [...allIds];
}

async function deleteLocalCachesForHistoryItem(item: HistoryItem): Promise<void> {
    let viduAssetId: string | null = null;
    const isViduVideo =
        item.type === 'video' &&
        item.url &&
        (item.url.includes('prod-ss-vidu') ||
            item.url.includes('prod-sa-vidu') ||
            (item.url.includes('amazonaws') && item.url.includes('vidu')));
    if (isViduVideo && item.url) {
        const { getViduVideoAssetId } = await import('./assetDownloader');
        viduAssetId = getViduVideoAssetId(item.id, item.url);
    }

    const allIds = collectHistoryItemLocalCacheAssetIds(item);
    if (viduAssetId) {
        allIds.push(viduAssetId, `thumb_${viduAssetId}`, `preview_${viduAssetId}`);
    }
    if (allIds.length === 0) return;

    const uniqueIds = [...new Set(allIds)];
    await assetStore.deleteAssets(uniqueIds);
}

/** 仅删 IndexedDB + 本地缓存目录资产（不清 OSS） */
export async function deleteLocalCachesForHistoryItems(items: HistoryItem[]): Promise<void> {
    const CONCURRENCY = 4;
    for (let index = 0; index < items.length; index += CONCURRENCY) {
        await Promise.all(items.slice(index, index + CONCURRENCY).map((item) => deleteLocalCachesForHistoryItem(item)));
    }
}

/** 仅删全局 OSS 对象（不清本地缓存）；依赖 isGlobalOssUploadEnabled 时才真正入队 */
export function enqueueDeleteOssMaterialsForHistoryItems(items: HistoryItem[]): void {
    for (const item of items) {
        enqueueRemoteDelete(item);
    }
}

/**
 * 「清空全部」按画布存储模式清理物理素材：
 * - 本地缓存模式：只清本地（IndexedDB / 缓存目录）
 * - OSS URL 全局模式：只清 OSS 对象（含 history_manifest 由调用方另行处理）
 */
export async function clearHistoryMaterialsByStorageMode(items: HistoryItem[]): Promise<'local' | 'oss' | 'none'> {
    if (items.length === 0) return 'none';
    const { getCanvasStorageMode } = await import('./canvasStorageMode');
    const mode = getCanvasStorageMode();
    if (mode === 'local') {
        await deleteLocalCachesForHistoryItems(items);
        return 'local';
    }
    enqueueDeleteOssMaterialsForHistoryItems(items);
    return 'oss';
}

export async function deleteCachesForHistoryItem(item: HistoryItem): Promise<void> {
    await deleteLocalCachesForHistoryItem(item);
    // 云端清理异步排队，不阻塞 UI 的删除手感
    enqueueRemoteDelete(item);
}

/** 空闲帧串行清理本地/OSS 缓存，避免删除点击与画布交互抢主线程 */
export function enqueueDeleteCachesForHistoryItem(
    item: HistoryItem,
    onError?: (error: unknown) => void
): void {
    const key = getHistoryItemDeleteKey(item);
    if (key && queuedDeleteJobKeys.has(key)) return;
    if (key) queuedDeleteJobKeys.add(key);
    deleteJobQueue.push({ item, key, onError });
    scheduleDeleteJob(drainDeleteQueue);
}

export function enqueueDeleteCachesForHistoryItems(
    items: HistoryItem[],
    onError?: (error: unknown) => void
): void {
    for (const item of items) {
        const key = getHistoryItemDeleteKey(item);
        if (key && queuedDeleteJobKeys.has(key)) continue;
        if (key) queuedDeleteJobKeys.add(key);
        deleteJobQueue.push({ item, key, onError });
    }
    scheduleDeleteJob(drainDeleteQueue);
}

export async function deleteCachesForHistoryItems(items: HistoryItem[]): Promise<void> {
    await deleteLocalCachesForHistoryItems(items);
    enqueueDeleteOssMaterialsForHistoryItems(items);
}
