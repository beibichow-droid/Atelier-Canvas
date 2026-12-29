import type { HistoryItem } from '../types';
import { isHistoryOssPublicUrlKnownMissing } from './historyOssBackup';
import {
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isOssPublicHttpUrl,
} from './globalOssMaterial';
import { getAssetIdForDisplayBlobUrl } from './helpers';
import { localCacheManager } from '../hooks/useCacheDirectory';
import { isCanvasLocalCacheMode, isTauriAssetProtocolUrl } from './canvasStorageMode';
import { runLocalPreviewWork } from './localPreviewWorkQueue';
import { shareLocalPreviewTask, type SharedLocalPreviewTask } from './sharedLocalPreviewTask';

/** 节点 settings 中本地缓存 assetId 字段名（与 _localCacheAssetId 一致） */
export const LOCAL_CACHE_ASSET_SETTING_KEY = '_localCacheAssetId' as const;

/** 裁切/拆切写入 assetStore 的 assetId（split_grid_ / split_free_ 等） */
export function isSplitCropAssetId(id: string): boolean {
    return /^split_/i.test(String(id || '').trim());
}

export function isThumbnailAssetId(id: string): boolean {
    const t = String(id || '').trim();
    if (!t) return false;
    // 预览窗口 downloadAndGetLocalUrl 写入 assetStore 的全图 id（preview_<nodeId>_img0_<ts> 等）
    if (/^preview_[^_]+_(?:img\d+|selected|video\d+|selected_video)_\d+$/i.test(t)) return false;
    if (/^preview_[^_]+_\d+$/i.test(t)) return false;
    return t.startsWith('preview_') || t.startsWith('thumb_') || t.endsWith('_thumbnail');
}

function isPreviewWindowOriginalAssetId(id: string): boolean {
    const t = String(id || '').trim();
    if (!t) return false;
    return (
        /^preview_[^_]+_(?:img\d+|selected|video\d+|selected_video)_\d+$/i.test(t) ||
        /^preview_[^_]+_\d+$/i.test(t)
    );
}

function isThumbnailManifestPath(fileName: string | undefined, blobSize?: number): boolean {
    if (!fileName) return false;
    const norm = fileName.replace(/\\/g, '/').toLowerCase();
    if (norm.includes('/thumbnails/')) return true;
    if (typeof blobSize === 'number' && blobSize > 200 * 1024) return false;
    return norm.includes('thumbnail') || norm.includes('_humbnail');
}

function isLikelyRelatedAssetFile(taskId: string, assetId: string, fileName: string | undefined): boolean {
    if (assetId === taskId || assetId.startsWith(`${taskId}_`)) return true;
    if (!fileName) return false;
    const norm = fileName.replace(/\\/g, '/').toLowerCase();
    const id = taskId.toLowerCase();
    const head = id.slice(0, Math.min(8, id.length));
    const tail = id.slice(Math.max(0, id.length - 6));
    return Boolean((head && norm.includes(head)) || (tail && norm.includes(tail)));
}

/** 从 Blob 读取像素尺寸（供 imageSize / 节点包边） */
export async function probeBlobImageDimensions(
    blob: Blob
): Promise<{ width: number; height: number } | null> {
    if (!blob.type.startsWith('image/')) return null;
    const url = URL.createObjectURL(blob);
    try {
        return await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const w = img.naturalWidth;
                const h = img.naturalHeight;
                resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
            };
            img.onerror = () => resolve(null);
            img.src = url;
        });
    } finally {
        URL.revokeObjectURL(url);
    }
}

/**
 * 轻量读本地原图像素（`loadSmartOriginalImageDimensions`）
 * 用 convertFileSrc 挂一次性 Image，不写进节点 content、不常驻 blob。
 * 仅供标题栏 imageSize / 包边；画布展示仍用 preview。
 */
export async function probeLocalOriginalImageDimensions(
    assetId: string
): Promise<{ width: number; height: number } | null> {
    const id = String(assetId || '').trim();
    if (!id || isThumbnailAssetId(id)) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
        if (convertSrc) {
            const fromSrc = await new Promise<{ width: number; height: number } | null>((resolve) => {
                const img = new Image();
                img.onload = () => {
                    const w = img.naturalWidth;
                    const h = img.naturalHeight;
                    resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
                };
                img.onerror = () => resolve(null);
                img.src = convertSrc;
            });
            if (fromSrc) return fromSrc;
        }
    } catch {
        /* fall through blob */
    }
    try {
        const blob = await readLocalOriginalAssetBlob(id, undefined, { allowPreviewFallback: false });
        if (!blob) return null;
        return probeBlobImageDimensions(blob);
    } catch {
        return null;
    }
}

/** 用 manifest 体积判断是否像 preview，避免为比对再读一份缩略图进堆 */
export function isSizeLikelyPreviewNotOriginal(taskId: string, size: number, previewSizeHint = 0): boolean {
    if (size > 200 * 1024) return false;
    if (previewSizeHint > 0) return size <= previewSizeHint * 1.15;
    return size < 64 * 1024;
}

function getLocalPreviewSizeHint(taskId: string): number {
    try {
        const previewId = `preview_${taskId}`;
        if (!localCacheManager.isAvailable() || !localCacheManager.hasAsset(previewId)) return 0;
        return Number(localCacheManager.getAssetManifestMeta(previewId)?.size || 0);
    } catch {
        return 0;
    }
}

/** 主 asset 的 blob 是否实为 preview 缩略图（manifest 指错目录或 IDB 被缩略图覆盖） */
async function isBlobLikelyPreviewNotOriginal(
    taskId: string,
    blob: Blob
): Promise<boolean> {
    try {
        const { localCacheManager: cache } = await import('../hooks/useCacheDirectory');
        await cache.ensureRestored();
        return isSizeLikelyPreviewNotOriginal(taskId, blob.size, getLocalPreviewSizeHint(taskId));
    } catch {
        return isSizeLikelyPreviewNotOriginal(taskId, blob.size);
    }
}

type LargestOriginalCandidate = { key: string; fileName?: string; sizeHint: number };

async function pickLargestOriginalCandidateFromLocalManifest(
    taskId: string,
): Promise<LargestOriginalCandidate | null> {
    try {
        const { localCacheManager: cache } = await import('../hooks/useCacheDirectory');
        await cache.ensureRestored();
        if (!cache.isAvailable()) return null;

        const previewSize = getLocalPreviewSizeHint(taskId);
        let best: LargestOriginalCandidate | null = null;
        for (const key of cache.getCachedAssetIds()) {
            if (isThumbnailAssetId(key)) continue;
            const meta = cache.getAssetManifestMeta(key);
            if (!isLikelyRelatedAssetFile(taskId, key, meta?.fileName)) continue;
            if (isThumbnailManifestPath(meta?.fileName, meta?.size)) continue;
            const norm = meta?.fileName?.replace(/\\/g, '/') ?? '';
            if (
                norm &&
                !norm.startsWith('images/') &&
                !norm.startsWith('local/') &&
                !norm.startsWith('videos/')
            ) {
                continue;
            }
            const sizeHint = Number(meta?.size || 0);
            if (isSizeLikelyPreviewNotOriginal(taskId, sizeHint, previewSize)) continue;
            if (!best || sizeHint > best.sizeHint) {
                best = { key, fileName: meta?.fileName, sizeHint };
            }
        }
        return best;
    } catch {
        return null;
    }
}

/** 在 manifest 中为同一任务找 images/ 下体积最大的原图（避免主 id 误指向缩略图文件） */
async function readLargestOriginalFromLocalManifest(
    taskId: string
): Promise<{ blob: Blob; assetId: string; fileName?: string } | null> {
    const cand = await pickLargestOriginalCandidateFromLocalManifest(taskId);
    if (!cand) return null;
    try {
        const { localCacheManager: cache } = await import('../hooks/useCacheDirectory');
        const row = await cache.readAsset(cand.key);
        if (!row?.blob?.size) return null;
        if (await isBlobLikelyPreviewNotOriginal(taskId, row.blob)) return null;
        return { blob: row.blob, assetId: cand.key, fileName: cand.fileName };
    } catch {
        return null;
    }
}

/** 历史项主图 assetId（含 MJ 选中分图） */
export function pickHistoryPrimaryAssetId(item: HistoryItem): string | undefined {
    const mjIds = (item as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds;
    if (item.mjImages && mjIds && mjIds.length > 0) {
        const idx = Math.max(0, Number(item.selectedMjImageIndex ?? 0));
        return mjIds[Math.min(idx, mjIds.length - 1)] || mjIds[0];
    }
    return (item as HistoryItem & { _assetId?: string })._assetId || item.id;
}

/** 历史项是否在本地磁盘 / IndexedDB 存有原图（非 preview_ / _thumbnail） */
export async function historyItemHasLocalOriginalAsset(item: HistoryItem): Promise<boolean> {
    if (item._globalOssUrlOnly || item.ossUploaded) return false;
    const assetId = pickHistoryPrimaryAssetId(item);
    if (!assetId || isThumbnailAssetId(assetId)) return false;
    try {
        const { localCacheManager: cache } = await import('../hooks/useCacheDirectory');
        await cache.ensureRestored();
        if (cache.isAvailable()) {
            if (cache.hasAsset(assetId)) {
                const meta = cache.getAssetManifestMeta(assetId);
                if (!isThumbnailManifestPath(meta?.fileName, meta?.size)) return true;
            }
            if (await pickLargestOriginalCandidateFromLocalManifest(assetId)) return true;
        }
    } catch {
        /* ignore */
    }
    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();
        const record = await assetStore.getAssetRecord(assetId);
        return Boolean(record && !isThumbnailAssetId(assetId));
    } catch {
        return false;
    }
}

/** 从本地缓存目录读原图 Blob；无则回退 assetStore（跳过与 preview 同尺寸的误缓存）
 * @param opts.allowPreviewFallback 默认 true（展示链可用 preview 兜底）；生成 API 必须传 false，禁止把 512 WebP 当原图发出
 */
export async function readLocalOriginalAssetBlob(
    assetId: string,
    remoteUrlHint?: string,
    opts?: { allowPreviewFallback?: boolean; exactAssetId?: boolean }
): Promise<Blob | null> {
    const id = String(assetId || '').trim();
    if (!id || isThumbnailAssetId(id)) return null;
    const allowPreviewFallback = opts?.allowPreviewFallback !== false;
    let directCandidate: Blob | null = null;
    let softCandidate: Blob | null = null;
    let localCacheAvailable = false;

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        localCacheAvailable = localCacheManager.isAvailable();
        if (localCacheAvailable && localCacheManager.hasAsset(id)) {
            const result = await localCacheManager.readAsset(id);
            const meta = localCacheManager.getAssetManifestMeta(id);
            if (result?.blob && result.blob.size > 0) {
                // 拆切图在 images/ 下可能与 auto preview 体积接近，不做缩略图误判
                if (isSplitCropAssetId(id)) {
                    return result.blob;
                }
                if (!isThumbnailManifestPath(meta?.fileName, result.blob.size)) {
                    if (!(await isBlobLikelyPreviewNotOriginal(id, result.blob))) {
                        directCandidate = result.blob;
                    } else {
                        softCandidate = result.blob;
                    }
                }
            }
        }
    } catch {
        /* ignore */
    }

    if (directCandidate) {
        return directCandidate;
    }

    if (!opts?.exactAssetId) {
        const largest = await readLargestOriginalFromLocalManifest(id);
        if (largest) return largest.blob;
    }

    if (allowPreviewFallback && localCacheAvailable) {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const previewId = `preview_${id}`;
            if (localCacheManager.hasAsset(previewId)) {
                const previewRow = await localCacheManager.readAsset(previewId);
                if (previewRow?.blob?.size) return previewRow.blob;
            }
            if (localCacheManager.hasThumbnail(id, 'preview')) {
                const previewUrl = await localCacheManager.readThumbnail(id, 'preview');
                if (previewUrl?.startsWith('blob:')) {
                    const res = await fetch(previewUrl);
                    if (res.ok) {
                        const blob = await res.blob();
                        if (blob.size > 0) return blob;
                    }
                }
            }
        } catch {
            /* ignore */
        }
    }

    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();
        const fromStore = await assetStore.getAssetBlob(id);
        if (fromStore && fromStore.size > 0) {
            if (!(await isBlobLikelyPreviewNotOriginal(id, fromStore))) {
                return fromStore;
            }
            if (!softCandidate?.size) softCandidate = fromStore;
        }
        const record = await assetStore.getAssetRecord(id);
        const remote = record?.remoteUrl;
        if (
            remote &&
            (remote.startsWith('http://') || remote.startsWith('https://')) &&
            !localCacheAvailable &&
            !isHistoryOssPublicUrlKnownMissing(remote)
        ) {
            const res = await fetch(remote);
            if (res.ok) {
                const blob = await res.blob();
                if (blob.size > 0 && !(await isBlobLikelyPreviewNotOriginal(id, blob))) {
                    return blob;
                }
            }
        }
    } catch {
        /* ignore */
    }

    const hint = String(remoteUrlHint || '').trim();
    if (hint.startsWith('http://') || hint.startsWith('https://')) {
        if (localCacheAvailable) {
            const byRemote = await resolveLocalBlobByRemoteUrl(hint);
            if (byRemote?.size && !(await isBlobLikelyPreviewNotOriginal(id, byRemote))) {
                return byRemote;
            }
            return allowPreviewFallback && softCandidate?.size ? softCandidate : null;
        }
        if (isHistoryOssPublicUrlKnownMissing(hint)) {
            return allowPreviewFallback && softCandidate?.size ? softCandidate : null;
        }
        try {
            const res = await fetch(hint);
            if (res.ok) {
                const blob = await res.blob();
                if (blob.size > 0 && !(await isBlobLikelyPreviewNotOriginal(id, blob))) {
                    return blob;
                }
            }
        } catch {
            /* ignore */
        }
    }

    return allowPreviewFallback && softCandidate?.size ? softCandidate : null;
}

/** 按 remoteUrl 从本地 manifest / assetStore 查找已缓存原图，避免重复下载 API 结果 URL */
export async function resolveLocalBlobByRemoteUrl(remoteUrl: string): Promise<Blob | null> {
    const hint = String(remoteUrl || '').trim();
    if (!hint.startsWith('http://') && !hint.startsWith('https://')) return null;
    if (isHistoryOssPublicUrlKnownMissing(hint)) return null;

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable()) {
            const manifest = localCacheManager.getManifest();
            let pathname = '';
            try {
                pathname = new URL(hint).pathname;
            } catch {
                /* ignore */
            }
            // 精确匹配走 remoteUrl 索引，避免每次 O(N) 全表扫描（热路径：生成完成时按 URL 找本地原图）
            for (const assetId of localCacheManager.findAssetIdsByRemoteUrl(hint)) {
                const meta = manifest?.assets[assetId];
                if (!meta?.remoteUrl) continue;
                const row = await localCacheManager.readAsset(assetId);
                if (row?.blob?.size && !isThumbnailManifestPath(meta.fileName, row.blob.size)) {
                    return row.blob;
                }
            }
            // Vidu 等预签名 URL 每次刷新不同：优先走已维护的 pathIndex，不再 O(N) 全表 new URL()
            if (pathname && typeof localCacheManager.findAssetIdsByRemotePathname === 'function') {
                for (const assetId of localCacheManager.findAssetIdsByRemotePathname(pathname)) {
                    const meta = manifest?.assets[assetId];
                    if (!meta) continue;
                    const row = await localCacheManager.readAsset(assetId);
                    if (row?.blob?.size && !isThumbnailManifestPath(meta.fileName, row.blob.size)) {
                        return row.blob;
                    }
                }
            } else if (pathname && manifest?.assets) {
                for (const [assetId, meta] of Object.entries(manifest.assets)) {
                    const stored = meta?.remoteUrl;
                    if (!stored) continue;
                    try {
                        if (new URL(stored).pathname !== pathname) continue;
                    } catch {
                        continue;
                    }
                    const row = await localCacheManager.readAsset(assetId);
                    if (row?.blob?.size && !isThumbnailManifestPath(meta.fileName, row.blob.size)) {
                        return row.blob;
                    }
                }
            }
        }
    } catch {
        /* ignore */
    }

    try {
        const { assetStore } = await import('./assetStore');
        const fromStore = await assetStore.getAssetBlobByRemoteUrl(hint);
        if (fromStore?.size) return fromStore;
    } catch {
        /* ignore */
    }

    return null;
}

/**
 * 与节点预览 `localCacheManager.readAssetAsUrl` 一致：直读 manifest 条目，不做缩略图路径/体积误判。
 * 严格原图解析失败但画布已能显示时，灯箱/发送画布应用此兜底，避免双击灰屏。
 */
export async function readLocalCacheManifestAssetAsUrl(assetId: string): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const syncHit = localCacheManager.getCachedAssetUrlSync(id);
        if (syncHit) return syncHit;
        await localCacheManager.ensureRestored();
        if (!localCacheManager.isAvailable() || !localCacheManager.hasAsset(id)) return null;
        return await localCacheManager.readAssetAsUrl(id);
    } catch {
        return null;
    }
}

/** 灯箱 / 双击：判断 blob 是否已是本地 manifest 原图（无需再异步读盘） */
export function isLocalCacheOriginalBlobUrl(
    url: string | undefined | null,
    assetId?: string | null,
): boolean {
    if (!url?.startsWith('blob:')) return false;
    const id = String(assetId || '').trim();
    if (localCacheManager.isManagedBlobUrl(url)) {
        if (!id) return true;
        return localCacheManager.getCachedAssetUrlSync(id) === url;
    }
    if (!id) return false;
    return getAssetIdForDisplayBlobUrl(url) === id;
}

/** 从 assetStore / IndexedDB 直读（拆切 split_* 等仅落 IDB 的资产） */
export async function readAssetStoreOriginalAsUrl(assetId: string): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();
        return await assetStore.getAssetUrl(id);
    } catch {
        return null;
    }
}

/** 从本地缓存目录读原图 object URL；优先 manifest 直读，再 assetStore，最后严格原图判定 */
export async function readLocalOriginalAssetAsUrl(
    assetId: string,
    remoteUrlHint?: string
): Promise<string | null> {
    const fromManifest = await readLocalCacheManifestAssetAsUrl(assetId);
    if (fromManifest) return fromManifest;
    const largest = await pickLargestOriginalCandidateFromLocalManifest(assetId);
    if (largest && largest.key !== assetId) {
        const fromLargest = await readLocalCacheManifestAssetAsUrl(largest.key);
        if (fromLargest) return fromLargest;
    }
    const fromStore = await readAssetStoreOriginalAsUrl(assetId);
    if (fromStore) return fromStore;
    const blob = await readLocalOriginalAssetBlob(assetId, remoteUrlHint);
    if (blob) return URL.createObjectURL(blob);
    return null;
}

/**
 * 图片输入节点双击灯箱：优先 convertFileSrc（本地 /assets 路径），再 manifest / assetStore。
 * 会话 Vite blob 仅作最后兜底，不当主路径。
 */
export async function resolveInputImageNodeLightboxUrl(
    assetId: string,
    displayUrlHint?: string
): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
            if (convertSrc) return convertSrc;
        }
    } catch {
        /* fall through */
    }

    const fromManifest = await readLocalCacheManifestAssetAsUrl(id);
    if (fromManifest) {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        if (isTauriAssetProtocolUrl(fromManifest) || !fromManifest.startsWith('blob:')) {
            return fromManifest;
        }
    }

    const fromStore = await readAssetStoreOriginalAsUrl(id);
    if (fromStore) {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        if (isTauriAssetProtocolUrl(fromStore) || !/^blob:https?:\/\//i.test(fromStore)) {
            return fromStore;
        }
    }

    const fromResolved = await readLocalOriginalAssetAsUrl(id);
    if (fromResolved) {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        if (isTauriAssetProtocolUrl(fromResolved) || !/^blob:https?:\/\//i.test(fromResolved)) {
            return fromResolved;
        }
    }

    const hint = String(displayUrlHint || '').trim();
    if (hint.startsWith('blob:') || hint.startsWith('data:image')) {
        try {
            const { getFullBlobUrlForDisplayUrl } = await import('./helpers');
            const mapped = await getFullBlobUrlForDisplayUrl(hint, id, null);
            if (mapped) return mapped;
        } catch {
            /* ignore */
        }
        if (hint.startsWith('blob:')) {
            try {
                const res = await fetch(hint, { cache: 'no-store' });
                if (res.ok && (await res.blob()).size > 0) return hint;
            } catch {
                /* ignore */
            }
        }
    }
    // 最后才回落 IDB/托管 blob（仍可能是 blob:http://localhost:...）
    return fromManifest || fromStore || fromResolved || null;
}

async function previewBlobToOriginalUrl(
    blob: Blob | null,
    taskId: string,
    displayBlobUrl?: string,
): Promise<string | null> {
    if (!blob || blob.size <= 0) return null;
    const isPreviewWindowOriginal = isPreviewWindowOriginalAssetId(taskId);
    if (!isPreviewWindowOriginal && (await isBlobLikelyPreviewNotOriginal(taskId, blob))) return null;

    const display = String(displayBlobUrl || '').trim();
    if (display.startsWith('blob:')) {
        const { getOriginalDimensionsForDisplayUrl } = await import('./helpers');
        const origDims = getOriginalDimensionsForDisplayUrl(display);
        if (origDims && origDims.width > 0) {
            const dims = await probeBlobImageDimensions(blob);
            if (!isPreviewWindowOriginal && dims && dims.width > 0 && dims.width < origDims.width * 0.85) {
                return null;
            }
        }
    }
    return URL.createObjectURL(blob);
}

async function fetchRemoteOriginalBlob(remote: string): Promise<Blob | null> {
    const url = String(remote || '').trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) return null;
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(url, 120000);
        if (blob && blob.size > 0) return blob;
    } catch {
        /* ignore */
    }
    try {
        const res = await fetch(url);
        if (res.ok) {
            const blob = await res.blob();
            if (blob.size > 0) return blob;
        }
    } catch {
        /* ignore */
    }
    return null;
}

/**
 * 预览窗口 assetId（含 preview_<nodeId>_img0_<ts>）读原图：
 * 优先 assetStore 全图 → remoteUrl 重新拉取 → manifest 最大原图 → 最后才回退 display 映射。
 */
export async function readPreviewWindowAssetOriginalUrl(
    assetId: string | undefined,
    displayBlobUrl?: string,
): Promise<string | null> {
    const id = String(assetId || '').trim();
    const display = String(displayBlobUrl || '').trim();

    let effectiveId = id;
    if (!effectiveId && display.startsWith('blob:')) {
        const { getAssetIdForDisplayBlobUrl } = await import('./helpers');
        effectiveId = getAssetIdForDisplayBlobUrl(display) || '';
    }
    const taskId = effectiveId || id || 'preview';

    // 本地缓存模式严格走本地 manifest / assetStore，不探测 assetStore.remoteUrl 或 OSS。
    // 这条路径用于双击灯箱，必须先返回当前槽位原图，避免被网络超时拖慢。
    if (isCanvasLocalCacheMode()) {
        if (effectiveId) {
            const local = await readLocalOriginalAssetAsUrl(effectiveId);
            if (local) return local;
        }
        if (display.startsWith('blob:')) {
            const { getFullBlobUrlForDisplayUrl } = await import('./helpers');
            const full = await getFullBlobUrlForDisplayUrl(display, effectiveId || null, null);
            if (full) return full;
            try {
                const res = await fetch(display, { cache: 'no-store' });
                if (res.ok && (await res.blob()).size > 0) return display;
            } catch {
                /* dead session blob */
            }
        }
        return display.startsWith('data:image') ? display : null;
    }

    let remoteHint = '';

    if (effectiveId) {
        try {
            const { assetStore } = await import('./assetStore');
            await assetStore.init();
            const record = await assetStore.getAssetRecord(effectiveId);
            remoteHint = String(record?.remoteUrl || '').trim();

            const fromStore = await assetStore.getAssetBlob(effectiveId);
            const urlFromStore = await previewBlobToOriginalUrl(fromStore, taskId, display);
            if (urlFromStore) return urlFromStore;

            if (remoteHint) {
                const fetched = await fetchRemoteOriginalBlob(remoteHint);
                const urlFromRemote = await previewBlobToOriginalUrl(fetched, taskId, display);
                if (urlFromRemote) return urlFromRemote;
            }
        } catch {
            /* 继续回退 */
        }

        const largest = await readLargestOriginalFromLocalManifest(effectiveId);
        if (largest) {
            const urlFromLargest = await previewBlobToOriginalUrl(largest.blob, taskId, display);
            if (urlFromLargest) return urlFromLargest;
        }

        const fromLocal = await readLocalOriginalAssetBlob(effectiveId, remoteHint || undefined);
        const urlFromLocal = await previewBlobToOriginalUrl(fromLocal, taskId, display);
        if (urlFromLocal) return urlFromLocal;
    }

    if (display.startsWith('blob:')) {
        const { getFullBlobUrlForDisplayUrl } = await import('./helpers');
        const full = await getFullBlobUrlForDisplayUrl(display, effectiveId || null, null);
        if (full) {
            try {
                const res = await fetch(full);
                const blob = res.ok ? await res.blob() : null;
                const validated = await previewBlobToOriginalUrl(blob, taskId, display);
                if (validated) return validated;
            } catch {
                return full;
            }
        }
    }

    return null;
}

export function isLocalAssetVideoForPreview(options: {
    assetId?: string | null;
    originalUrl?: string | null;
    mimeType?: string | null;
    fileName?: string | null;
    blobMimeType?: string | null;
}): boolean {
    const assetId = String(options.assetId || '').trim();
    const originalUrl = String(options.originalUrl || '').trim();
    const mimeType = String(options.mimeType || '').trim().toLowerCase();
    const blobMimeType = String(options.blobMimeType || '').trim().toLowerCase();
    const fileName = String(options.fileName || '').trim().replace(/\\/g, '/');

    // 显式图片证据优先级最高。首尾帧等资产常命名为 video_frame_*，但本质是 JPG；
    // 不能仅因 id 含 video 就再次交给 ffmpeg 当作 mp4 抽帧。
    const explicitImage =
        mimeType.startsWith('image/') ||
        blobMimeType.startsWith('image/') ||
        /\.(?:avif|bmp|gif|jpe?g|png|webp)(?:$|[?#])/i.test(fileName) ||
        isLikelyImageDisplayUrl(originalUrl);
    if (explicitImage) return false;

    if (
        originalUrl.startsWith('data:video/') ||
        isLikelyVideoDisplayUrl(originalUrl) ||
        mimeType.startsWith('video/') ||
        blobMimeType.startsWith('video/') ||
        /\.(?:avi|m4v|mkv|mov|mp4|webm)(?:$|[?#])/i.test(fileName)
    ) {
        return true;
    }

    // 没有 manifest/mime 的旧视频才使用 id 启发式；帧图、poster、thumbnail 明确排除。
    if (/(?:^|[_-])(?:frame|poster|thumb|thumbnail)(?:[_-]|$)/i.test(assetId)) return false;
    return /(?:^|_)(?:vidu_|video)(?:_|$)/i.test(assetId);
}

function isLocalCachedAssetVideo(
    assetId: string,
    originalUrl: string,
    blobHint?: Blob | null,
): boolean {
    let mimeType = '';
    let fileName = '';
    try {
        const meta = localCacheManager.getAssetManifestMeta(assetId);
        mimeType = String(meta?.mimeType || '');
        fileName = String(meta?.fileName || '');
    } catch {
        /* ignore */
    }
    return isLocalAssetVideoForPreview({
        assetId,
        originalUrl,
        mimeType,
        fileName,
        blobMimeType: blobHint?.type,
    });
}

/** 从本地缓存读 256px preview 缩略图（优先 convertFileSrc，避免 data URL） */
export async function readLocalPreviewThumbnailAsUrl(assetId: string): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        // `_thumbnailAssetId` 已是 preview_<fullId> 时直接读取，避免再拼成 preview_preview_<fullId>。
        if (localCacheManager.isAvailable() && id.startsWith('preview_') && localCacheManager.hasAsset(id)) {
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
            if (convertSrc) return convertSrc;
            const direct = await localCacheManager.readAsset(id);
            if (direct?.blob?.size) {
                return await new Promise<string | null>((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
                    reader.onerror = () => resolve(null);
                    reader.readAsDataURL(direct.blob);
                });
            }
        }
        if (localCacheManager.isAvailable() && localCacheManager.hasThumbnail(id, 'preview')) {
            return (await localCacheManager.readThumbnail(id, 'preview')) || null;
        }
        // 本地缓存目录可用时：只认磁盘 convertFileSrc，不再回退 IDB data URL（避免列表挂大 data:/blob 抖动）
        if (localCacheManager.isAvailable()) {
            return null;
        }
        try {
            const { thumbnailStore } = await import('./thumbnailStore');
            const fromStore = (await thumbnailStore.getPreview(id)) || (await thumbnailStore.getThumbnail(id));
            if (fromStore) return fromStore;
        } catch {
            /* ignore */
        }
    } catch {
        /* ignore */
    }
    return null;
}

/**
 * Rust 直写落盘后立刻生成 preview（供 downloadUrlToLocal 回调）。
 * 禁止再经 JS getAssetBlob 读 4K 原图。
 */
export async function ensureLocalPreviewAfterRustDownload(
    assetId: string,
    _sourceRelativePath?: string,
    maxDim = 512,
): Promise<string | null> {
    return ensureLocalPreviewDisplayUrl(assetId, {
        maxDim,
        allowVideoOriginal: true,
    });
}

/** 同一原图只允许一个 Rust preview 任务，避免共享 .part 文件并发重命名。 */
const localPreviewInflight = new Map<string, SharedLocalPreviewTask<string | null>>();

/**
 * 已确认可用的 preview 展示 URL 的 LRU（仅缓存 allowVideoOriginal=false 的缩略图路径，
 * 即画布热路径；视频原图/历史下载路径不缓存，避免把 mp4 误喂给轻壳）。
 * preview_* 落盘后不可变，缓存后再次命中可跳过 ensureRestored + convertFileSrc 查盘。
 */
const resolvedPreviewUrlLru = new Map<string, string>();
const RESOLVED_PREVIEW_URL_LRU_MAX = 1024;
/** 缺图/损坏项短时负结果缓存，避免反复触发查盘和 Rust 重建。 */
const missingPreviewAt = new Map<string, number>();
const MISSING_PREVIEW_TTL_MS = 10_000;
const MISSING_PREVIEW_MAX = 512;

function rememberMissingPreview(id: string): void {
    missingPreviewAt.delete(id);
    missingPreviewAt.set(id, Date.now());
    while (missingPreviewAt.size > MISSING_PREVIEW_MAX) {
        const oldest = missingPreviewAt.keys().next().value as string | undefined;
        if (!oldest) break;
        missingPreviewAt.delete(oldest);
    }
}

function isPreviewKnownMissing(id: string): boolean {
    const at = missingPreviewAt.get(id);
    if (at === undefined) return false;
    if (Date.now() - at >= MISSING_PREVIEW_TTL_MS) {
        missingPreviewAt.delete(id);
        return false;
    }
    return true;
}

/**
 * 画布/列表 onError：清掉已失效的 preview 展示缓存（含 asset.localhost 换名/删盘后的死链）。
 * 随后应再调 ensureLocalPreviewDisplayUrl / getConvertFileSrcForAsset 重解析。
 */
export function invalidateLocalPreviewDisplayUrlCache(options?: {
    assetIds?: Array<string | null | undefined>;
    failedUrl?: string | null;
}): void {
    const failed = String(options?.failedUrl || '').trim();
    if (failed) {
        for (const [id, url] of [...resolvedPreviewUrlLru.entries()]) {
            if (url === failed) resolvedPreviewUrlLru.delete(id);
        }
    }
    const ids = new Set<string>();
    for (const raw of options?.assetIds || []) {
        const id = String(raw || '').trim();
        if (id) ids.add(id);
    }
    for (const id of ids) {
        resolvedPreviewUrlLru.delete(id);
        missingPreviewAt.delete(id);
        try {
            localCacheManager.invalidateConvertFileSrcCache(`preview_${id}`);
            localCacheManager.invalidateConvertFileSrcCache(id);
            if (id.startsWith('preview_')) {
                localCacheManager.invalidateConvertFileSrcCache(id.slice('preview_'.length));
            }
        } catch {
            /* ignore */
        }
    }
    if (!ids.size && failed) {
        // 无 assetId 时仍尽量按 failed URL 清 convert 缓存：从 path 抽 preview_xxx
        let decoded = failed;
        try {
            decoded = decodeURIComponent(failed);
        } catch {
            /* keep raw */
        }
        const m = /preview_([^/\\%?]+)\.(?:webp|jpe?g|png)/i.exec(decoded);
        if (m?.[1]) {
            const aid = m[1];
            try {
                localCacheManager.invalidateConvertFileSrcCache(`preview_${aid}`);
                localCacheManager.invalidateConvertFileSrcCache(aid);
            } catch {
                /* ignore */
            }
            resolvedPreviewUrlLru.delete(aid);
            resolvedPreviewUrlLru.delete(`preview_${aid}`);
            missingPreviewAt.delete(aid);
            missingPreviewAt.delete(`preview_${aid}`);
        }
    }
}

/** img onError：失效 asset.localhost 后按 assetId 重解析 preview（可换名后的新路径） */
export async function recoverLocalPreviewDisplayUrlAfterError(
    assetId: string,
    failedUrl?: string | null,
    options?: { maxDim?: number; allowVideoOriginal?: boolean },
): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    const failed = String(failedUrl || '').trim();
    invalidateLocalPreviewDisplayUrlCache({ assetIds: [id], failedUrl: failed || null });
    const next = await ensureLocalPreviewDisplayUrl(id, {
        maxDim: options?.maxDim ?? 256,
        allowVideoOriginal: options?.allowVideoOriginal ?? false,
    });
    if (!next) return null;
    if (failed && next === failed) {
        // Rust 会原子重建同一个 preview_<id>.jpg。URL 字符串不变时，WebView 仍可能复用
        // 之前的 500/失败缓存；追加短寿命查询串强制重新请求，而不是把已修复的文件判成失败。
        if (!isTauriAssetProtocolUrl(next)) return null;
        const separator = next.includes('?') ? '&' : '?';
        return `${next}${separator}local_preview_retry=${Date.now().toString(36)}`;
    }
    return next;
}

/**
 * 画布/列表展示用：只返回 preview（或视频原图），绝不把静态原图绑到 DOM。
 * Phase2：优先 Rust 磁盘缩放写 thumbnails/；其次 convertFileSrc→Canvas 写盘后返回 convertFileSrc。
 * 失败：返回 null（占位），后台再试 Rust；禁止 getAssetBlob / 原图 Blob 作为展示回退。
 */
export async function ensureLocalPreviewDisplayUrl(
    assetId: string,
    options?: {
        maxDim?: number;
        allowVideoOriginal?: boolean;
        signal?: AbortSignal;
        /** 视口内/选中传更高值，打开项目时屏外 preview 让路 */
        priority?: number;
    },
): Promise<string | null> {
    options?.signal?.throwIfAborted();
    const id = String(assetId || '').trim();
    if (!id) return null;

    // 画布轻壳（allowVideoOriginal=false）命中已确认 preview 或短时负结果缓存直接返回
    if (options?.allowVideoOriginal === false) {
        const cached = resolvedPreviewUrlLru.get(id);
        if (cached) return cached;
        if (isPreviewKnownMissing(id)) return null;
    }

    const priority = Number(options?.priority) || 0;
    return shareLocalPreviewTask(
        localPreviewInflight,
        id,
        async (signal) => {
            const result = await ensureLocalPreviewDisplayUrlImpl(id, { ...options, signal, priority });
            if (options?.allowVideoOriginal === false) {
                if (result) {
                    missingPreviewAt.delete(id);
                    resolvedPreviewUrlLru.delete(id);
                    resolvedPreviewUrlLru.set(id, result);
                    while (resolvedPreviewUrlLru.size > RESOLVED_PREVIEW_URL_LRU_MAX) {
                        const oldest = resolvedPreviewUrlLru.keys().next().value as string | undefined;
                        if (!oldest) break;
                        resolvedPreviewUrlLru.delete(oldest);
                    }
                } else if (!signal.aborted) {
                    rememberMissingPreview(id);
                }
            }
            return result;
        },
        { signal: options?.signal, priority },
    );
}

async function ensureLocalPreviewDisplayUrlImpl(
    id: string,
    options?: { maxDim?: number; allowVideoOriginal?: boolean; signal?: AbortSignal; priority?: number },
): Promise<string | null> {
    const existing = await readLocalPreviewThumbnailAsUrl(id);
    options?.signal?.throwIfAborted();
    if (existing) return existing;

    const maxDim = options?.maxDim ?? 512;

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        options?.signal?.throwIfAborted();
        const meta = localCacheManager.getAssetManifestMeta(id);
        const looksVideo = isLocalAssetVideoForPreview({
            assetId: id,
            mimeType: meta?.mimeType,
            fileName: meta?.fileName,
        });

        if (looksVideo) {
            // 对齐本地缓存视频封面策略：缺 preview 时 JS 抽约 1s 帧落盘，禁止把 mp4 当 <img>/poster
            try {
                const { ensureHistoryVideoPreviewThumbnailForAssetId } = await import(
                    './historyOssBackup'
                );
                await ensureHistoryVideoPreviewThumbnailForAssetId(id, { signal: options?.signal });
            } catch (e) {
                options?.signal?.throwIfAborted();
                console.warn('[ensureLocalPreviewDisplayUrl] video poster ensure failed:', id, e);
            }
            const afterEnsure = await readLocalPreviewThumbnailAsUrl(id);
            if (afterEnsure) return afterEnsure;

            // 仍无封面：仅当调用方明确允许时才回退可播原片（播放链）；展示层应传 allowVideoOriginal:false
            if (options?.allowVideoOriginal === false) return null;
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
            if (convertSrc) return convertSrc;
            return null;
        }

        // 1) Rust 直写 preview（不经 JS 原图 Blob）
        let rustPreviewErr: unknown = null;
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id) && meta?.fileName) {
            try {
                const rustPreview = await writeLocalAssetImagePreviewViaRust(id, meta.fileName, maxDim, undefined, options?.signal, options?.priority);
                if (rustPreview) return rustPreview;
            } catch (e) {
                options?.signal?.throwIfAborted();
                rustPreviewErr = e; // 先不告警，交给回退链
            }
        }

        // 2) convertFileSrc → 短暂 Blob → Canvas 缩略图落盘（返回 convertFileSrc，不返回 blob:）
        const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
        if (convertSrc) {
            try {
                const fromConvert = await createAndPersistPreviewFromPlayableUrl(id, convertSrc, maxDim, options?.signal, options?.priority);
                if (fromConvert) return fromConvert;
            } catch (e) {
                options?.signal?.throwIfAborted();
                console.warn('[ensureLocalPreviewDisplayUrl] convertFileSrc 缩略图失败:', id, e);
            }
        }

        // 3) 禁止 getAssetBlob / 原图 Blob 展示回退：后台再试 Rust，调用方显示占位
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id) && meta?.fileName) {
            const fileName = meta.fileName;
            void (async () => {
                try {
                    await new Promise<void>((r) => setTimeout(r, 800));
                    await writeLocalAssetImagePreviewViaRust(id, fileName, maxDim, undefined, options?.signal, options?.priority);
                } catch {
                    /* ignore */
                }
            })();
        }
        if (rustPreviewErr) {
            console.warn(
                '[ensureLocalPreviewDisplayUrl] Rust preview 失败且无原图可回退:',
                id,
                rustPreviewErr,
            );
        }
        return null;
    } catch {
        options?.signal?.throwIfAborted();
        /* ignore */
    }
    return null;
}

/** Rust 图片缩略图全局去重；不同 asset 仍统一进入本地单并发队列。 */
const imagePreviewRustInflight = new Map<string, SharedLocalPreviewTask<string | null>>();

async function writeLocalAssetImagePreviewViaRust(
    assetId: string,
    sourceRelativePath: string,
    maxDim: number,
    previewAssetIdOverride?: string,
    signal?: AbortSignal,
    priority = 0,
): Promise<string | null> {
    const previewAssetId = String(previewAssetIdOverride || '').trim() || `preview_${assetId}`;
    const inflightKey = `${previewAssetId}\0${sourceRelativePath}\0${maxDim}`;
    return shareLocalPreviewTask(
        imagePreviewRustInflight,
        inflightKey,
        (sharedSignal) => runLocalPreviewWork(
            () => writeLocalAssetImagePreviewViaRustNow(
                assetId,
                sourceRelativePath,
                maxDim,
                previewAssetIdOverride,
            ),
            sharedSignal,
            priority,
            { kind: 'rust-image' },
        ),
        { signal, priority },
    );
}

/** 实际 Rust 磁盘缩放；调用方负责本地队列调度。 */
async function writeLocalAssetImagePreviewViaRustNow(
    assetId: string,
    sourceRelativePath: string,
    maxDim: number,
    previewAssetIdOverride?: string,
): Promise<string | null> {
    const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../hooks/useCacheDirectory');
    await ensureCacheRootReadyForWrite();
    const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
    if (!cacheRoot || !localCacheManager.isAvailable()) return null;

    const previewAssetId = String(previewAssetIdOverride || '').trim() || `preview_${assetId}`;
    if (localCacheManager.hasAsset(previewAssetId)) {
        const existing = await localCacheManager.getConvertFileSrcForAsset(previewAssetId);
        if (existing) return existing;
    }
    const { invoke } = await import('@tauri-apps/api/core');
    type DirectMeta = {
        assetId: string;
        relativePath: string;
        absolutePath: string;
        mimeType: string;
        size: number;
        fileName: string;
    };
    const meta = await invoke<DirectMeta>('write_local_asset_image_preview', {
        args: {
            cacheRoot,
            sourceRelativePath,
            previewAssetId,
            maxDim,
        },
    });
    if (!meta?.relativePath) return null;
    await localCacheManager.registerExistingAsset({
        assetId: meta.assetId || previewAssetId,
        relativePath: meta.relativePath,
        mimeType: meta.mimeType || 'image/jpeg',
        size: meta.size,
        absolutePath: meta.absolutePath,
    }, { skipFlush: true });
    return (
        (await localCacheManager.getConvertFileSrcForAsset(previewAssetId)) ||
        (await readLocalPreviewThumbnailAsUrl(assetId))
    );
}

/**
 * 本地缓存发参：Rust 缩放写小 JPEG → 只读小文件转 data URL。
 * 禁止 convertFileSrc(原图) 进浏览器 Image 解码（4K/8K 位图可单独顶数百 MB）。
 */
export async function encodeLocalImageAssetAsApiDataUrl(
    assetId: string,
    maxDim: number = 1536,
): Promise<string | null> {
    const id = String(assetId || '').trim();
    if (!id || !isCanvasLocalCacheMode()) return null;
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        await ensureCacheRootReadyForWrite();
        if (!localCacheManager.isAvailable() || !localCacheManager.hasAsset(id)) return null;
        const meta = localCacheManager.getAssetManifestMeta(id);
        const rel = String(meta?.fileName || '').trim().replace(/\\/g, '/');
        if (!rel) return null;

        const apiAssetId = `api_ref_${id}`;
        const dim = Math.max(256, Math.min(2048, Math.round(maxDim) || 1536));
        // 已有够小的 api_ref 则复用，避免每轮重压
        const existingSize = localCacheManager.getAssetManifestMeta(apiAssetId)?.size ?? 0;
        if (!(existingSize > 0 && existingSize < 3 * 1024 * 1024)) {
            const written = await writeLocalAssetImagePreviewViaRust(id, rel, dim, apiAssetId);
            if (!written) return null;
        }

        // 只读小 JPEG（非视频），进堆通常 <1MB
        const small = await localCacheManager.readAsset(apiAssetId);
        if (!small?.blob?.size || small.blob.size > 6 * 1024 * 1024) return null;
        const dataUrl = await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(small.blob);
        });
        return dataUrl;
    } catch (e) {
        console.warn('[encodeLocalImageAssetAsApiDataUrl] failed:', id, e);
        return null;
    }
}

/**
 * `/api/media-preview` 视频分支：Rust + ffmpeg 抽首帧落盘
 * 不经 JS 读整段 mp4。同一 assetId 并发只跑一次。
 */
const videoPreviewRustInflight = new Map<string, SharedLocalPreviewTask<string | null>>();

export async function writeLocalAssetVideoPreviewViaRust(
    assetId: string,
    sourceRelativePath: string,
    maxDim: number = 512,
    signal?: AbortSignal,
    priority = 0,
): Promise<string | null> {
    signal?.throwIfAborted();
    const id = String(assetId || '').trim();
    const rel = String(sourceRelativePath || '').trim().replace(/\\/g, '/');
    if (!id || !rel) return null;

    const existing = await readLocalPreviewThumbnailAsUrl(id);
    signal?.throwIfAborted();
    if (existing) return existing;

    const inflightKey = `${id}\0${rel}\0${maxDim}`;
    return shareLocalPreviewTask(videoPreviewRustInflight, inflightKey, (sharedSignal) => runLocalPreviewWork(async (): Promise<string | null> => {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        await ensureCacheRootReadyForWrite();
        const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
        if (!cacheRoot || !localCacheManager.isAvailable()) return null;

        // 再查一次：并发调用方可能已写好
        const again = await readLocalPreviewThumbnailAsUrl(id);
        if (again) return again;

        const previewAssetId = `preview_${id}`;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            type DirectMeta = {
                assetId: string;
                relativePath: string;
                absolutePath: string;
                mimeType: string;
                size: number;
                fileName: string;
            };
            const meta = await invoke<DirectMeta>('write_local_asset_video_preview', {
                args: {
                    cacheRoot,
                    sourceRelativePath: rel,
                    previewAssetId,
                    maxDim,
                },
            });
            if (!meta?.relativePath) return null;
            await localCacheManager.registerExistingAsset({
                assetId: meta.assetId || previewAssetId,
                relativePath: meta.relativePath,
                mimeType: meta.mimeType || 'image/jpeg',
                size: meta.size,
                absolutePath: meta.absolutePath,
            }, { skipFlush: true });
            return (
                (await localCacheManager.getConvertFileSrcForAsset(previewAssetId)) ||
                (await readLocalPreviewThumbnailAsUrl(id))
            );
        } catch (e) {
            const msg = String((e as Error)?.message || e || '');
            // 竞态失败但盘上已有封面：当作成功
            const recovered = await readLocalPreviewThumbnailAsUrl(id);
            if (recovered) return recovered;
            if (/not allowed|Command not found|未找到 ffmpeg/i.test(msg)) {
                console.warn(
                    '[writeLocalAssetVideoPreviewViaRust] unavailable (请确认 C:\\ffmpeg\\ffmpeg.exe 或 PATH):',
                    id,
                    msg,
                );
            } else {
                console.warn('[writeLocalAssetVideoPreviewViaRust] failed:', id, e);
            }
            return null;
        }
    }, sharedSignal, priority), { signal, priority });
}

/** convertFileSrc / blob: → 小图落盘；用完即释放中间 Blob */
async function createAndPersistPreviewFromPlayableUrl(
    assetId: string,
    playableUrl: string,
    maxDim: number,
    signal?: AbortSignal,
    priority = 0,
): Promise<string | null> {
    const { createThumbnailForAi } = await import('./helpers');
    // 原图 fetch + 解码/缩放属于重活：只在本地单并发空闲窗口执行。
    const thumbBlob = await runLocalPreviewWork(async (): Promise<Blob | null> => {
        let workUrl = playableUrl;
        let revoke: (() => void) | undefined;
        try {
            // asset.localhost 直接给 <img>/Canvas 会 taint；先 fetch 成同源 blob:
            if (
                /^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(playableUrl) ||
                playableUrl.startsWith('asset:')
            ) {
                const res = await fetch(playableUrl);
                if (!res.ok) return null;
                const blob = await res.blob();
                if (
                    !blob.size ||
                    (blob.type &&
                        !blob.type.startsWith('image/') &&
                        blob.type !== 'application/octet-stream')
                ) {
                    return null;
                }
                workUrl = URL.createObjectURL(blob);
                revoke = () => URL.revokeObjectURL(workUrl);
            }
            const { url: thumbUrl } = await createThumbnailForAi(workUrl, maxDim);
            if (!thumbUrl) return null;
            const output = await (await fetch(thumbUrl)).blob();
            return output.size ? output : null;
        } finally {
            revoke?.();
        }
    }, signal, priority);
    if (!thumbBlob) return null;

    // 写盘是第二个短队列阶段；若用户此时开始拖动，会在这里再次让路。
    const { persistHistoryListThumbnailLocal } = await import('./globalOssMaterial');
    await persistHistoryListThumbnailLocal(assetId, thumbBlob, { forceReplace: false });
    return await readLocalPreviewThumbnailAsUrl(assetId);
}

export type LocalCachedDisplayUrls = {
    originalUrl: string;
    displayUrl: string;
};

export type LocalCachedDisplayUrlLease = LocalCachedDisplayUrls & {
    release(): void;
};

export async function resolveLocalCachedDisplayUrlLease(
    assetId: string,
    options?: { fallbackCreateThumbMax?: number; allowOriginalAsDisplay?: boolean; priority?: number },
): Promise<LocalCachedDisplayUrlLease | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const lease = localCacheManager.isAvailable() && localCacheManager.hasAsset(id)
            ? await localCacheManager.acquireAssetUrl(id)
            : null;
        const originalUrl = lease?.url || await readLocalOriginalAssetAsUrl(id);
        if (!originalUrl || isOssPublicHttpUrl(originalUrl)) {
            lease?.release();
            return null;
        }
        const { registerDisplayUrlAssetId } = await import('./helpers');
        registerDisplayUrlAssetId(originalUrl, id);
        // 禁止 readAsset 整文件进堆判定视频：按 mime / 路径推断（与 resolveLocalCachedDisplayUrls 对齐）
        let isVideo = isLocalCachedAssetVideo(id, originalUrl, null);
        if (!isVideo) {
            const meta = localCacheManager.getAssetManifestMeta(id);
            if (meta?.mimeType?.startsWith('video/')) isVideo = true;
            else if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(meta?.fileName || '')) isVideo = true;
        }
        // 视频展示只认磁盘 preview；禁止把 mp4 originalUrl 当 display（会触发 <video>/抽帧顶堆）
        let displayUrl =
            (await ensureLocalPreviewDisplayUrl(id, {
                maxDim: options?.fallbackCreateThumbMax ?? 256,
                allowVideoOriginal: false,
                priority: options?.priority,
            })) || '';
        if (!displayUrl && !isVideo && options?.allowOriginalAsDisplay) {
            displayUrl = originalUrl;
        }
        if (displayUrl.startsWith('blob:')) registerDisplayUrlAssetId(displayUrl, id);
        let released = false;
        return {
            originalUrl,
            displayUrl,
            release() {
                if (released) return;
                released = true;
                lease?.release();
                if (displayUrl !== originalUrl && displayUrl.startsWith('blob:')) {
                    void import('./localObjectUrlRegistry').then(({ isManagedLocalObjectUrl }) => {
                        if (!isManagedLocalObjectUrl(displayUrl)) URL.revokeObjectURL(displayUrl);
                    });
                }
            },
        };
    } catch {
        return null;
    }
}

/**
 * 解析本地缓存：displayUrl 为列表/节点展示用缩略图，originalUrl 为原图（灯箱 / API）。
 * 默认不允许把静态原图当作 displayUrl（画布默认不绑原图）。
 */
export async function resolveLocalCachedDisplayUrls(
    assetId: string,
    options?: { fallbackCreateThumbMax?: number; allowOriginalAsDisplay?: boolean; priority?: number }
): Promise<LocalCachedDisplayUrls | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const { registerDisplayUrlAssetId } = await import('./helpers');

        const displayUrl =
            (await ensureLocalPreviewDisplayUrl(id, {
                maxDim: options?.fallbackCreateThumbMax ?? 256,
                // 本地缓存画布只认已落盘的 preview。缺封面时返回空，禁止把 mp4 / 原图 convertFileSrc 当展示地址。
                allowVideoOriginal: !isCanvasLocalCacheMode(),
                priority: options?.priority,
            })) || '';

        if (!localCacheManager.isAvailable() || !localCacheManager.hasAsset(id)) {
            // 本地缓存视频禁止整文件 Blob 回退（无 manifest 时也按 id 推断）
            if (
                isCanvasLocalCacheMode() &&
                (isLocalCachedAssetVideo(id, '', null) ||
                    /\.(mp4|webm|mov|m4v)(_|$)/i.test(id) ||
                    /(?:^|_)(?:vidu_|video)/i.test(id))
            ) {
                return displayUrl ? { originalUrl: '', displayUrl } : null;
            }
            const blob = await readLocalOriginalAssetBlob(id);
            if (!blob?.size) {
                return displayUrl ? { originalUrl: '', displayUrl } : null;
            }
            const originalUrl = URL.createObjectURL(blob);
            registerDisplayUrlAssetId(originalUrl, id);
            const isVideo = isLocalCachedAssetVideo(id, originalUrl, blob);
            if (displayUrl) {
                if (displayUrl.startsWith('blob:')) registerDisplayUrlAssetId(displayUrl, id);
                return { originalUrl, displayUrl };
            }
            if (isVideo || options?.allowOriginalAsDisplay) {
                return { originalUrl, displayUrl: originalUrl };
            }
            return { originalUrl, displayUrl: '' };
        }

        const originalUrl = await localCacheManager.readAssetAsUrl(id);
        if (!originalUrl) {
            return displayUrl ? { originalUrl: '', displayUrl } : null;
        }
        if (isOssPublicHttpUrl(originalUrl)) return null;

        registerDisplayUrlAssetId(originalUrl, id);
        // 磁盘 convertFileSrc 路径：勿为判定视频再整文件 readAsset 进堆；按 mime / 路径推断
        let isVideo = false;
        const meta = localCacheManager.getAssetManifestMeta(id);
        if (meta?.mimeType?.startsWith('video/')) {
            isVideo = true;
        } else if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(meta?.fileName || '') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(originalUrl)) {
            isVideo = true;
        } else if (originalUrl.startsWith('blob:')) {
            const assetBlob = (await localCacheManager.readAsset(id))?.blob;
            isVideo = isLocalCachedAssetVideo(id, originalUrl, assetBlob ?? null);
        }

        let nextDisplay = displayUrl;
        // 视频缺封面时勿把 mp4 当 displayUrl（列表/参考条会当媒体源拉整段）
        if (!nextDisplay && !isVideo && options?.allowOriginalAsDisplay) {
            nextDisplay = originalUrl;
        } else if (!nextDisplay && isVideo && options?.allowOriginalAsDisplay && !isCanvasLocalCacheMode()) {
            nextDisplay = originalUrl;
        }

        if (nextDisplay.startsWith('blob:')) {
            registerDisplayUrlAssetId(nextDisplay, id);
        }

        return { originalUrl, displayUrl: nextDisplay };
    } catch {
        return null;
    }
}
