/**
 * 画布 / 生成历史 → 桌面拖拽：导出原图（OSS images/ 或本地 blob），避免 thumbnails/ 缩略图。
 */

import type { CanvasNode, HistoryItem } from '../types';
import {
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    pickHistoryOssOriginalUrl,
    resolveNodeDownloadUrl,
} from './globalOssMaterial';
import { readLocalOriginalAssetBlob } from './historyLocalAssetResolve';
import { isCanvasLocalCacheMode } from './canvasStorageMode';

function mimeToExt(mime: string): string {
    const m = (mime || '').toLowerCase();
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('bmp')) return 'bmp';
    return 'png';
}

export function buildImageDragExportFileName(base?: string, mime = 'image/png'): string {
    const safe = String(base || 'image')
        .replace(/[^\w.\-]+/g, '_')
        .slice(0, 64);
    return `${safe || 'image'}.${mimeToExt(mime)}`;
}

/** 历史项拖出桌面 / 拖入画布时使用的原图 URL */
export function pickHistoryItemOriginalExportUrl(item: HistoryItem): string | undefined {
    const oss = pickHistoryOssOriginalUrl(item);
    if (oss) return oss;
    for (const u of [item._ossRemoteUrl, item.originalUrl, item.url]) {
        const s = String(u || '').trim();
        if (!s || !/^https?:\/\//i.test(s)) continue;
        if (/\/thumbnails\//i.test(s)) continue;
        return normalizeOssPublicHttpUrl(s) || s;
    }
    return undefined;
}

/** 画布图片节点拖出桌面时使用的原图 URL */
export function pickCanvasNodeOriginalExportUrl(
    node: CanvasNode,
    displayUrl?: string | null
): string {
    const resolved = resolveNodeDownloadUrl(node, displayUrl, { mediaType: 'image' });
    const s = String(resolved || '').trim();
    if (!s) return '';
    if (s.startsWith('blob:') || s.startsWith('data:')) return s;
    if (isOssPublicHttpUrl(s)) return normalizeOssPublicHttpUrl(s) || s;
    return s;
}

/** mousedown 预加载原图 blob，供 dragstart 同步写入 File（dragstart 内不能 await） */
export async function preloadCanvasNodeDragExportBlob(
    node: CanvasNode,
    displayUrl?: string | null
): Promise<Blob | null> {
    const st = (node.settings || {}) as Record<string, unknown>;
    const assetId = String(
        st._localCacheAssetId || st._assetId || st._contentAssetId || (node as { _contentAssetId?: string })._contentAssetId || ''
    ).trim();
    const display = String(displayUrl || '').trim();

    // 画布当前展示 blob/data 优先（Alt 复制/拖拽时不应再为 OSS 原图出网）
    if (display.startsWith('blob:') || display.startsWith('data:')) {
        try {
            const { getFullBlobForDisplayUrl } = await import('./helpers');
            const full = await getFullBlobForDisplayUrl(display, assetId || null, null);
            if (full?.size) return full;
            const res = await fetch(display);
            if (res.ok) {
                const b = await res.blob();
                if (b.size) return b;
            }
        } catch {
            /* fallback local asset / export url */
        }
    }

    const exportUrl = pickCanvasNodeOriginalExportUrl(node, displayUrl);
    const useOssRemoteHint =
        exportUrl &&
        /^https?:\/\//i.test(exportUrl) &&
        !display.startsWith('blob:') &&
        !display.startsWith('data:');
    const remoteHint = useOssRemoteHint ? exportUrl : undefined;

    if (assetId) {
        const local = await readLocalOriginalAssetBlob(assetId, remoteHint);
        if (local?.size) return local;
    }

    if (exportUrl.startsWith('blob:') || exportUrl.startsWith('data:')) {
        try {
            const { getFullBlobForDisplayUrl } = await import('./helpers');
            const full = await getFullBlobForDisplayUrl(exportUrl, assetId || null, null);
            if (full?.size) return full;
            const res = await fetch(exportUrl);
            if (res.ok) {
                const b = await res.blob();
                if (b.size) return b;
            }
        } catch {
            /* fallback OSS */
        }
    }

    // 本地缓存节点：展示 blob 已失败且磁盘无原图时，不再尝试 OSS（常见 404 刷屏）
    if (assetId && (display.startsWith('blob:') || display.startsWith('data:'))) {
        return null;
    }

    if (exportUrl && isOssPublicHttpUrl(exportUrl) && !/\/thumbnails\//i.test(exportUrl)) {
        try {
            const { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl } = await import('./ossUrlLocalCache');
            const ownsDisplayLease = !isCanvasLocalCacheMode();
            const resolved = await resolveOssPublicUrlForDisplay(exportUrl, { assetId: assetId || node.id });
            if (resolved?.startsWith('blob:')) {
                try {
                    const res = await fetch(resolved);
                    if (res.ok) {
                        const b = await res.blob();
                        if (b.size) return b;
                    }
                } finally {
                    if (ownsDisplayLease) releaseOssDisplayUrl(resolved);
                }
            }
        } catch {
            /* fallback download */
        }
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const b = await downloadWithFallback(exportUrl, 120000);
            if (b?.size) return b;
        } catch {
            /* uri-list only */
        }
    }

    return null;
}

export async function preloadHistoryItemDragExportBlob(
    item: HistoryItem,
    localBlobUrl?: string | null
): Promise<Blob | null> {
    const assetId = String((item as HistoryItem & { _assetId?: string })._assetId || item.id).trim();
    const exportUrl = pickHistoryItemOriginalExportUrl(item);

    if (localBlobUrl?.startsWith('blob:')) {
        try {
            const res = await fetch(localBlobUrl);
            if (res.ok) {
                const b = await res.blob();
                if (b.size) return b;
            }
        } catch {
            /* try asset store */
        }
    }

    if (assetId) {
        const local = await readLocalOriginalAssetBlob(assetId, exportUrl);
        if (local?.size) return local;
    }

    if (exportUrl && isOssPublicHttpUrl(exportUrl)) {
        try {
            const { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl } = await import('./ossUrlLocalCache');
            const ownsDisplayLease = !isCanvasLocalCacheMode();
            const resolved = await resolveOssPublicUrlForDisplay(exportUrl, { assetId: item.id });
            if (resolved?.startsWith('blob:')) {
                try {
                    const res = await fetch(resolved);
                    if (res.ok) {
                        const b = await res.blob();
                        if (b.size) return b;
                    }
                } finally {
                    if (ownsDisplayLease) releaseOssDisplayUrl(resolved);
                }
            }
        } catch {
            /* fallback */
        }
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const b = await downloadWithFallback(exportUrl, 120000);
            if (b?.size) return b;
        } catch {
            /* uri-list only */
        }
    }

    return null;
}

export function applyOriginalImageDragExport(
    dt: DataTransfer,
    opts: {
        exportUrl?: string | null;
        blob?: Blob | null;
        fileName?: string;
        keepJsonPayload?: string;
    }
): void {
    dt.effectAllowed = 'copy';

    if (opts.keepJsonPayload) {
        dt.setData('application/json', opts.keepJsonPayload);
    }

    const url = String(opts.exportUrl || '').trim();
    if (url && /^https?:\/\//i.test(url) && !/\/thumbnails\//i.test(url)) {
        dt.setData('text/uri-list', url);
        dt.setData('text/plain', url);
    }

    if (opts.blob && opts.blob.size > 0) {
        const mime =
            opts.blob.type && opts.blob.type.startsWith('image/') && opts.blob.type !== 'application/octet-stream'
                ? opts.blob.type
                : 'image/png';
        const name = opts.fileName || buildImageDragExportFileName('image', mime);
        try {
            dt.items.add(new File([opts.blob], name, { type: mime }));
        } catch {
            /* 部分 WebView 限制 items.add */
        }
    }
}
