/**
 * 图片输入节点「换图」的本地缓存落盘。
 *
 * 拖入空白画布新建节点会经 useFileDropHandler 写入 `local_<nodeId>` asset 与 preview_ 缩略图；
 * 但在已有节点上换图只替换 content，本地缓存里没有新图对应的 asset。
 * 轻壳（取消选中）只接受 preview / 受信会话 blob，大 data URL 会被 pickSafeCanvasLightShellUrl 拒绝，
 * 于是换图后点画布就变成空态。此处为换图补齐 asset + preview，与拖入新建保持一致。
 */
import { assetStore } from './assetStore';
import type { SaveBlobAssetOptions } from './assetStore';
import { isCanvasLocalCacheMode } from './canvasStorageMode';
import {
    getImageDimensionsFromBlob,
    PREVIEW_CALLBACK_MAX_DIM,
    PREVIEW_CALLBACK_QUALITY,
    registerDisplayUrlAssetId,
    resizeBlobForDisplay,
} from './helpers';

/** 换图后的权威原图像素，供智适应包边与分辨率标签使用 */
export interface ReplacedInputImageIntrinsicSize {
    width: number;
    height: number;
}

export interface ReplacedInputImageLocalCacheResult {
    assetId: string;
    /** 画布展示用 URL：优先盘上 preview，其次会话内即时预览 blob */
    previewUrl: string;
    /** 落盘后的 asset.localhost 原图 URL，可替换大 data URL content */
    durableContent?: string;
    intrinsic?: ReplacedInputImageIntrinsicSize;
}

export interface PersistReplacedInputImageOptions {
    fileName?: string;
    /** 即时预览就绪（早于落盘）时回调，用于先把轻壳/画布顶上 */
    onInstantPreview?: (result: {
        assetId: string;
        previewUrl: string;
        intrinsic?: ReplacedInputImageIntrinsicSize;
    }) => void;
}

function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI__' in window;
}

async function createInstantPreviewUrl(source: Blob, assetId: string): Promise<string> {
    try {
        const previewBlob = await resizeBlobForDisplay(
            source,
            PREVIEW_CALLBACK_MAX_DIM,
            PREVIEW_CALLBACK_QUALITY,
        );
        if (!previewBlob || previewBlob.size <= 0) return '';
        const url = URL.createObjectURL(previewBlob);
        // 登记后 isTrustedSessionBlobUrl 才认这条 blob，轻壳方可绑定
        registerDisplayUrlAssetId(url, assetId);
        return url;
    } catch (e) {
        console.warn('[inputImageReplaceLocalCache] instant preview failed:', e);
        return '';
    }
}

/**
 * 把换入的图片写进本地缓存（新 assetId + preview_ 缩略图）。
 * 非本地缓存模式或非图片直接返回 null，由调用方保持原有行为。
 */
export async function persistReplacedInputImageToLocalCache(
    nodeId: string,
    source: Blob,
    options?: PersistReplacedInputImageOptions,
): Promise<ReplacedInputImageLocalCacheResult | null> {
    if (!isCanvasLocalCacheMode()) return null;
    if (!source || source.size <= 0) return null;
    if (source.type && !source.type.startsWith('image/')) return null;

    const assetId = `local_${nodeId}_${Date.now().toString(36)}`;
    const fileName = String(options?.fileName || '').trim() || 'replaced-image';

    // 原图像素在此测一次即可：预览是等比缩图，测它会把 imageSize 写成缩略图尺寸
    let intrinsic: ReplacedInputImageIntrinsicSize | undefined;
    try {
        const dims = await getImageDimensionsFromBlob(source);
        if (dims.width > 0 && dims.height > 0) intrinsic = dims;
    } catch {
        /* 测不到就交给节点内既有探测链 */
    }

    const instantPreviewUrl = await createInstantPreviewUrl(source, assetId);
    if (instantPreviewUrl || intrinsic) {
        options?.onInstantPreview?.({ assetId, previewUrl: instantPreviewUrl, intrinsic });
    }

    try {
        await assetStore.init();

        // 缓存目录可用时，落盘后用 convertFileSrc 作为持久 content
        let writeToDisk = true;
        if (isTauriRuntime()) {
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                await localCacheManager.ensureRestored();
                writeToDisk = Boolean(
                    localCacheManager.isAvailable() &&
                        localCacheManager.getDirectoryPathTauri()?.trim(),
                );
            } catch {
                writeToDisk = true;
            }
        }

        // dev 与打包后一致：都走打包版的持久化路径（落盘由 assetStore 按缓存目录状态决定）。
        // 以前 tauri dev 会按 import.meta.env.DEV 改成 idbOnly，dev 测不到 exe 的落盘链路。
        const persistOpts: SaveBlobAssetOptions = { forceReplace: true };

        const ok = await assetStore.saveBlobAsset(
            assetId,
            source,
            `file://canvas-replace/${encodeURIComponent(fileName)}`,
            'local',
            persistOpts,
        );
        if (!ok) {
            return instantPreviewUrl ? { assetId, previewUrl: instantPreviewUrl, intrinsic } : null;
        }

        try {
            const { persistHistoryListThumbnailLocal } = await import('./globalOssMaterial');
            await persistHistoryListThumbnailLocal(assetId, source, { forceReplace: true });
        } catch {
            /* 非致命：缺 preview 时展示层退回即时预览 blob */
        }

        let previewUrl = instantPreviewUrl;
        try {
            const { readLocalPreviewThumbnailAsUrl } = await import('./historyLocalAssetResolve');
            const diskPreview = await readLocalPreviewThumbnailAsUrl(assetId);
            if (diskPreview) previewUrl = diskPreview;
        } catch {
            /* ignore */
        }

        let durableContent: string | undefined;
        if (writeToDisk) {
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
                if (convertSrc) durableContent = convertSrc;
            } catch {
                /* 保留原 content */
            }
        }

        return { assetId, previewUrl, durableContent, intrinsic };
    } catch (e) {
        console.warn('[inputImageReplaceLocalCache] persist replaced image failed:', e);
        return instantPreviewUrl ? { assetId, previewUrl: instantPreviewUrl, intrinsic } : null;
    }
}
