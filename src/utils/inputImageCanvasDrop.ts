/**
 * 生成历史 / 绘画节点 / 预览 → 图片输入节点：
 * - 画布 content：缩略图（OSS thumbnails URL 或本地压缩图）
 * - settings._ossRemoteUrl：原图 OSS URL（全局素材上传时优先）
 * - 本地 blob：_assetId 供下游 API / 灯箱取原图
 */

import type { CanvasNode, HistoryItem } from '../types';
import { getHistoryItemNodeNameBase } from './historyNodeNaming';
import { createThumbnailForAi, getAssetIdForDisplayBlobUrl, getFullBlobForDisplayUrl, registerDisplayUrlAssetId } from './helpers';
import {
    HISTORY_SOURCE_TASK_ID_SETTING_KEY,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    applyCanvasOssRemoteHealToHistoryItem,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    getGenNodeOssVideoPlaybackUrl,
    isLikelyVideoDisplayUrl,
    historyItemSkipsLocalAssetRestore,
    isHistoryGlobalOssDisplay,
    isHistoryItemCloudStored,
    isGlobalOssUploadEnabled,
    isLikelyOssThumbnailPixelSize,
    isOssBareOriginalImageUrl,
    isOssListCoverObjectUrl,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    ossImagesPathFromUrl,
    ossThumbnailsPathFromMisplacedImagesUrl,
    resolveOssDisplayRemotePair,
    pickHistoryOssHttpsUrl,
    pickHistoryOssOriginalUrl,
    pickHistoryOssThumbUrl,
    pickHistoryMjSlotIndex,
    pickHistoryMjSlotOriginalUrl,
    pickHistoryMjSlotThumbUrl,
    probeHttpImageDimensions,
    uploadBlobUrlToGlobalMaterialImage,
} from './globalOssMaterial';
import { deriveHistoryItemOssUrls } from './historyOssBackup';
import { lookupGlobalOssRemoteByDisplayUrl } from './globalOssUploadDedup';
import { genNodeDisplayUrlMatchesOss, getGenImageVideoOutputUrlAndAssetId, resolveAssetIdForGenNodeDisplay } from './genNodeOutputUrl';
import { resolveCompactGenMainDisplayOriginalUrl } from './compactGenVersions';
import {
    LOCAL_CACHE_ASSET_SETTING_KEY,
    historyItemHasLocalOriginalAsset,
    pickHistoryPrimaryAssetId,
    probeBlobImageDimensions,
    probeLocalOriginalImageDimensions,
    readLocalOriginalAssetBlob,
    readLocalPreviewThumbnailAsUrl,
} from './historyLocalAssetResolve';
import {
    patchInputImageAssetSettings,
    sanitizeInputImageSettingsForImageContent,
} from './editImageHistoryLocalCache';

function finalizeInputImageDropSettings(
    settings: Record<string, unknown>,
    content: string,
    assetId?: string,
): Record<string, unknown> {
    if (assetId) {
        return patchInputImageAssetSettings(settings, assetId, content);
    }
    return sanitizeInputImageSettingsForImageContent(settings, content);
}

function finalizeInputImageDropResult(result: InputImageCanvasDropResult): InputImageCanvasDropResult {
    if (result.mediaType !== 'image') return result;
    const assetId = String(result.settings._assetId || result.settings._contentAssetId || '').trim();
    return {
        ...result,
        settings: finalizeInputImageDropSettings(result.settings, result.content, assetId || undefined),
    };
}

function attachHistoryMjSlotMetaToDrop(
    drop: InputImageCanvasDropResult | null,
    item: HistoryItem
): InputImageCanvasDropResult | null {
    if (!drop || !(item.mjImages && item.mjImages.length > 1)) return drop;
    const slot = pickHistoryMjSlotIndex(item);
    const mjAssetIds = (item as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds;
    const slotAssetId =
        mjAssetIds && mjAssetIds.length > 0
            ? mjAssetIds[Math.min(slot, mjAssetIds.length - 1)] || mjAssetIds[0]
            : pickHistoryPrimaryAssetId(item);
    const ossUrlOnly = Boolean(item._globalOssUrlOnly && isGlobalOssUploadEnabled());
    const explicitOriginal = String(
        (item as HistoryItem & { _historySelectedOriginalUrl?: string })._historySelectedOriginalUrl || ''
    ).trim();
    const explicitThumb = String(
        (item as HistoryItem & { _historySelectedThumbUrl?: string })._historySelectedThumbUrl || ''
    ).trim();
    const slotOriginal =
        explicitOriginal ||
        pickHistoryMjSlotOriginalUrl(item, slot) ||
        String(item._ossRemoteUrl || item.originalUrl || item.mjImages[slot] || item.url || '').trim();
    const slotThumb =
        explicitThumb ||
        pickHistoryMjSlotThumbUrl(item, slot) ||
        String(item.thumbnailUrl || item.mjImages[slot] || item.url || '').trim();
    const content =
        slotThumb && /^https?:\/\//i.test(slotThumb)
            ? normalizeOssPublicHttpUrl(slotThumb) || slotThumb
            : drop.content;
    return {
        ...drop,
        content,
        settings: {
            ...drop.settings,
            [HISTORY_SOURCE_TASK_ID_SETTING_KEY]: String(item.id),
            _historyMjSlotIndex: slot,
            _historySelectedOriginalUrl:
                slotOriginal && /^https?:\/\//i.test(slotOriginal)
                    ? normalizeOssPublicHttpUrl(slotOriginal) || slotOriginal
                    : slotOriginal || undefined,
            _historySelectedThumbUrl:
                slotThumb && /^https?:\/\//i.test(slotThumb)
                    ? normalizeOssPublicHttpUrl(slotThumb) || slotThumb
                    : slotThumb || undefined,
            ...(slotOriginal && /^https?:\/\//i.test(slotOriginal)
                ? { [OSS_REMOTE_URL_SETTING_KEY]: normalizeOssPublicHttpUrl(slotOriginal) || slotOriginal }
                : {}),
            ...(slotThumb && /^https?:\/\//i.test(slotThumb)
                ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: normalizeOssPublicHttpUrl(slotThumb) || slotThumb }
                : {}),
            ...(!ossUrlOnly && slotAssetId
                ? {
                      _assetId: slotAssetId,
                      _contentAssetId: slotAssetId,
                  }
                : {}),
        },
    };
}

export type InputImageCanvasDropResult = {
    content: string;
    settings: Record<string, unknown>;
    mediaType: 'image' | 'video' | 'audio' | '3d';
    nodeName?: string;
    /** 视频列表封面 / 节点内 poster（WebP 或 JPEG data URL） */
    videoPosterUrl?: string;
};

const CANVAS_INPUT_IMAGE_THUMB_MAX = 256;

/**
 * 全局 OSS 关闭时：经 Tauri 拉取 OSS 原图落本地缓存，返回 blob 节点（避免浏览器 CORS 裂图）。
 */
async function hydrateOssUrlsToLocalInputImageDrop(
    displayUrl: string,
    remoteUrl: string,
    options?: {
        nodeName?: string;
        assetId?: string;
        presetSize?: { w: number; h: number } | null;
    }
): Promise<InputImageCanvasDropResult | null> {
    const remoteRaw = String(remoteUrl || displayUrl || '').trim();
    if (!remoteRaw || !isOssPublicHttpUrl(remoteRaw)) return null;

    const downloadTarget = /\/thumbnails\//i.test(remoteRaw)
        ? ossImagesPathFromUrl(remoteRaw)
        : normalizeOssPublicHttpUrl(remoteRaw) || remoteRaw;

    const { resolveOssPublicUrlForDisplay, ossUrlToCacheAssetId } = await import(
        './ossUrlLocalCache'
    );
    const assetId = options?.assetId?.trim() || ossUrlToCacheAssetId(downloadTarget);

    const originalBlobUrl = await resolveOssPublicUrlForDisplay(downloadTarget, {
        assetId,
        downloadTimeoutMs: 120000,
    });
    if (!originalBlobUrl?.startsWith('blob:')) return null;

    const displayRaw = String(displayUrl || '').trim();
    let displayBlobUrl = '';
    if (displayRaw && displayRaw !== remoteRaw && isOssPublicHttpUrl(displayRaw)) {
        const thumbResolved = await resolveOssPublicUrlForDisplay(displayRaw, {
            assetId: ossUrlToCacheAssetId(displayRaw),
            downloadTimeoutMs: 90000,
        });
        if (thumbResolved?.startsWith('blob:')) displayBlobUrl = thumbResolved;
    }

    if (!displayBlobUrl) {
        try {
            const { url } = await createThumbnailForAi(originalBlobUrl, CANVAS_INPUT_IMAGE_THUMB_MAX);
            displayBlobUrl = url;
            if (displayBlobUrl.startsWith('blob:')) {
                registerDisplayUrlAssetId(displayBlobUrl, assetId);
            }
        } catch {
            displayBlobUrl = originalBlobUrl;
        }
    }

    let blob: Blob | null = null;
    try {
        const res = await fetch(originalBlobUrl);
        if (res.ok) blob = await res.blob();
    } catch {
        /* ignore */
    }

    const settings: Record<string, unknown> = {
        mediaType: 'image',
        disableThumbnailCreationOnImport: true,
        [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
        _assetId: assetId,
        _contentAssetId: assetId,
        _blobUrl: originalBlobUrl,
        _localOriginalUrlHint: downloadTarget,
        [OSS_REMOTE_URL_SETTING_KEY]: undefined,
        [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
        [OSS_URL_ONLY_MODE_KEY]: undefined,
    };

    const preset = options?.presetSize;
    if (preset && preset.w > 0 && preset.h > 0) {
        settings.imageSize = `${preset.w}×${preset.h}`;
        settings.hasCustomSize = undefined;
    } else if (blob) {
        const dims = await probeBlobImageDimensions(blob);
        if (dims) {
            settings.imageSize = `${dims.width}×${dims.height}`;
            settings.hasCustomSize = undefined;
        }
    }

    return finalizeInputImageDropResult({
        content: displayBlobUrl || originalBlobUrl,
        mediaType: 'image',
        nodeName: options?.nodeName,
        settings,
    });
}

function parseImageSizeLabel(label: string): { w: number; h: number } | null {
    const m = String(label || '').trim().match(/^(\d+)\s*[×xX]\s*(\d+)$/);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

function pickHistoryPixelPair(
    item: HistoryItem,
    options?: { allowThumbnailPixels?: boolean },
): { w: number; h: number } | null {
    const selectedIdx = Math.max(0, Number(item.selectedMjImageIndex ?? 0));
    const info = Array.isArray(item.mjImageInfo) ? item.mjImageInfo[selectedIdx] : null;
    const candidates: Array<{ w: number; h: number }> = [];
    const infoW = Number((info as { width?: number } | null)?.width);
    const infoH = Number((info as { height?: number } | null)?.height);
    if (Number.isFinite(infoW) && Number.isFinite(infoH) && infoW > 0 && infoH > 0) {
        candidates.push({ w: infoW, h: infoH });
    }
    const w = Number(item.width);
    const h = Number(item.height);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        candidates.push({ w, h });
    }
    for (const pair of candidates) {
        if (options?.allowThumbnailPixels || !isLikelyOssThumbnailPixelSize(pair.w, pair.h)) {
            return pair;
        }
    }
    return null;
}

function pickHistoryRatioSize(item: HistoryItem): { w: number; h: number } | null {
    const ratio = String(item.ratio || '').trim().match(/^(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)$/);
    if (!ratio) return null;
    const w = Number(ratio[1]);
    const h = Number(ratio[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

function pickHistoryOriginalSize(item: HistoryItem): { w: number; h: number } | null {
    return pickHistoryPixelPair(item);
}

/** 画布落点包边：原图像素 → 生成比例 → 列表图像素，避免先闪 250 方块。 */
export function pickHistoryLayoutSize(item: HistoryItem): { w: number; h: number } | null {
    return (
        pickHistoryPixelPair(item) ||
        pickHistoryRatioSize(item) ||
        pickHistoryPixelPair(item, { allowThumbnailPixels: true })
    );
}

function pickDropLocalAssetId(drop: InputImageCanvasDropResult): string {
    const st = drop.settings || {};
    return String(
        st[LOCAL_CACHE_ASSET_SETTING_KEY] || st._assetId || st._contentAssetId || ''
    ).trim();
}

/** 标题栏 imageSize：原图像素（元数据 / OSS 原链 / convertFileSrc），不用 preview naturalWidth */
async function attachOriginalImageSizeToDrop(
    drop: InputImageCanvasDropResult
): Promise<InputImageCanvasDropResult> {
    drop = finalizeInputImageDropResult(drop);
    if (drop.mediaType !== 'image') return drop;
    const remote = String(drop.settings[OSS_REMOTE_URL_SETTING_KEY] || '').trim();
    const presetParsed = parseImageSizeLabel(String(drop.settings.imageSize || '').trim());
    const presetLooksLikeThumb =
        Boolean(presetParsed) &&
        isLikelyOssThumbnailPixelSize(presetParsed!.w, presetParsed!.h);
    const hasValidPreset = Boolean(presetParsed) && !presetLooksLikeThumb;
    const shouldForceProbeRemote = Boolean(
        remote && isGlobalOssUploadEnabled() && isOssPublicHttpUrl(remote)
    );
    if (hasValidPreset && !shouldForceProbeRemote) return drop;

    const probeTarget =
        remote || (isOssPublicHttpUrl(drop.content) ? String(drop.content) : '');
    if (probeTarget && isOssPublicHttpUrl(probeTarget) && !/\/thumbnails\//i.test(probeTarget)) {
        const dims = await probeHttpImageDimensions(probeTarget);
        if (dims && !isLikelyOssThumbnailPixelSize(dims.width, dims.height)) {
            return {
                ...drop,
                settings: {
                    ...drop.settings,
                    imageSize: `${dims.width}×${dims.height}`,
                    hasCustomSize: undefined,
                },
            };
        }
    }

    // 本地缓存：用原图 convertFileSrc 一次性测尺寸（不绑 content）
    const localAssetId = pickDropLocalAssetId(drop);
    if (localAssetId) {
        const dims = await probeLocalOriginalImageDimensions(localAssetId);
        if (dims && !isLikelyOssThumbnailPixelSize(dims.width, dims.height)) {
            return {
                ...drop,
                settings: {
                    ...drop.settings,
                    imageSize: `${dims.width}×${dims.height}`,
                    hasCustomSize: undefined,
                },
            };
        }
    }

    return drop;
}

export function buildInputImageCanvasDropFromOss(
    displayUrl: string,
    remoteUrl: string,
    extra?: { nodeName?: string; settings?: Record<string, unknown> }
): InputImageCanvasDropResult {
    const display = normalizeOssPublicHttpUrl(displayUrl) || displayUrl;
    const remoteRaw = normalizeOssPublicHttpUrl(remoteUrl) || remoteUrl;
    const remote = isOssBareOriginalImageUrl(remoteRaw)
        ? remoteRaw
        : resolveOssDisplayRemotePair(display || remoteRaw).remote || '';
    const urlOnly = isOssPublicHttpUrl(display) && /^https?:\/\//i.test(display);
    const thumbSetting = /\/thumbnails\//i.test(display) ? display : '';

    return finalizeInputImageDropResult({
        content: display,
        mediaType: 'image',
        nodeName: extra?.nodeName,
        settings: {
            mediaType: 'image',
            ...(remote ? { [OSS_REMOTE_URL_SETTING_KEY]: remote } : {}),
            ...(thumbSetting ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: thumbSetting } : {}),
            ...(urlOnly ? { [OSS_URL_ONLY_MODE_KEY]: true } : {}),
            disableThumbnailCreationOnImport: true,
            ...extra?.settings,
        },
    });
}

/** 云端 / 全局 OSS 历史项：content=缩略图 URL，_ossRemoteUrl=原图 */
export function buildHistoryOssInputImageDrop(item: HistoryItem): InputImageCanvasDropResult | null {
    if (item.type !== 'image' && item.type !== 'video') return null;

    const idx = pickHistoryMjSlotIndex(item);
    const isMultiMj = Boolean(item.mjImages && item.mjImages.length > 1);

    const thumbRaw = isMultiMj
        ? pickHistoryMjSlotThumbUrl(item, idx) || pickHistoryOssThumbUrl(item)
        : pickHistoryOssThumbUrl(item);
    const remoteRaw = isMultiMj
        ? pickHistoryMjSlotOriginalUrl(item, idx) || pickHistoryOssOriginalUrl(item)
        : pickHistoryOssOriginalUrl(item);
    const thumb = thumbRaw ? normalizeOssPublicHttpUrl(thumbRaw) : '';
    const remote = remoteRaw ? normalizeOssPublicHttpUrl(remoteRaw) : '';

    if (!thumb && !remote) {
        if (!isHistoryGlobalOssDisplay(item)) return null;
        return null;
    }

    if (!isOssPublicHttpUrl(thumb) && !isOssPublicHttpUrl(remote)) return null;

    const display = thumb || remote;
    let ossRemote = remote;
    if (!ossRemote || /\/thumbnails\//i.test(ossRemote)) {
        const fromDedup = lookupGlobalOssRemoteByDisplayUrl(display);
        if (fromDedup && !/\/thumbnails\//i.test(fromDedup)) {
            ossRemote = normalizeOssPublicHttpUrl(fromDedup) || fromDedup;
        } else if (isMultiMj) {
            const slotOrig = pickHistoryMjSlotOriginalUrl(item, idx);
            if (slotOrig && !/\/thumbnails\//i.test(slotOrig)) {
                ossRemote = normalizeOssPublicHttpUrl(slotOrig) || slotOrig;
            }
        } else if (!ossRemote && (item.ossUploaded || item._globalOssUrlOnly)) {
            if (!isGlobalOssUploadEnabled()) {
                const derived = deriveHistoryItemOssUrls(item);
                if (derived.remoteUrl && isOssPublicHttpUrl(derived.remoteUrl)) {
                    ossRemote = normalizeOssPublicHttpUrl(derived.remoteUrl) || derived.remoteUrl;
                }
            }
        }
    }
    if (!ossRemote || /\/thumbnails\//i.test(ossRemote)) return null;

    const nodeName = getHistoryItemNodeNameBase(item);
    const historyAssetId = pickHistoryPrimaryAssetId(item) || item.id;

    // 视频处理：content 设为缩略图/封面，_ossRemoteUrl 设为实际视频 URL
    if (item.type === 'video') {
        const layoutSize = pickHistoryLayoutSize(item);
        const videoSettings: Record<string, unknown> = {
            mediaType: 'video',
            [OSS_REMOTE_URL_SETTING_KEY]: ossRemote,
            ...(thumb && thumb !== remote ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: thumb } : {}),
            disableThumbnailCreationOnImport: true,
            _localCacheAssetId: historyAssetId,
            _assetId: historyAssetId,
            ...(layoutSize
                ? {
                      imageSize: `${layoutSize.w}×${layoutSize.h}`,
                      hasCustomSize: undefined,
                  }
                : {
                      hasCustomSize: undefined,
                      imageSize: undefined,
                  }),
        };
        // content 用缩略图，实际视频 URL 由 InputImageNode 从 _ossRemoteUrl 读取
        const displayUrl = thumb || remote;
        return {
            content: displayUrl,
            mediaType: 'video',
            nodeName,
            videoPosterUrl: item.videoPosterUrl || (thumb && thumb !== remote ? thumb : item.thumbnailUrl),
            settings: videoSettings,
        };
    }

    // 图片处理：原有逻辑
    const originalSize = pickHistoryOriginalSize(item);
    const keepLocalAssetIds = !isGlobalOssUploadEnabled();
    return buildInputImageCanvasDropFromOss(display, ossRemote, {
        nodeName,
        settings: {
            [HISTORY_SOURCE_TASK_ID_SETTING_KEY]: String(item.id),
            ...(originalSize
                ? {
                      imageSize: `${originalSize.w}×${originalSize.h}`,
                      hasCustomSize: undefined,
                  }
                : {}),
            ...(keepLocalAssetIds
                ? {
                      _localCacheAssetId: historyAssetId,
                      _assetId: historyAssetId,
                  }
                : {}),
        },
    });
}

/** 纯本地缓存：节点 content=磁盘 preview（convertFileSrc），原图仅经 assetId 取用 */
async function buildInputImageDropFromLocalAsset(
    assetId: string,
    options?: { nodeName?: string; remoteUrlHint?: string }
): Promise<InputImageCanvasDropResult | null> {
    const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
    const { PREVIEW_CALLBACK_MAX_DIM } = await import('./helpers');

    let displayUrl =
        (await ensureLocalPreviewDisplayUrl(assetId, { maxDim: PREVIEW_CALLBACK_MAX_DIM })) ||
        (await readLocalPreviewThumbnailAsUrl(assetId)) ||
        '';

    let originalUrlForLegacy = '';

    // 本地模式：禁止把原图 Blob 绑到 content；仅在需量尺寸且无 manifest 时短暂读盘
    if (isCanvasLocalCacheMode()) {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const meta = localCacheManager.getAssetManifestMeta(assetId);
            const diskFileName =
                (meta?.fileName || '').replace(/^.*[/\\]/, '').trim() || `${assetId}.png`;
            if (!displayUrl) return null;
            registerDisplayUrlAssetId(displayUrl, assetId);
            const settings: Record<string, unknown> = {
                mediaType: 'image',
                disableThumbnailCreationOnImport: true,
                [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
                _assetId: assetId,
                _contentAssetId: assetId,
                _canvasDisplayPreviewUrl: displayUrl,
                _localDiskFileName: diskFileName,
                _localOriginalUrlHint: options?.remoteUrlHint,
                [OSS_REMOTE_URL_SETTING_KEY]: undefined,
                [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
                [OSS_URL_ONLY_MODE_KEY]: undefined,
            };
            return finalizeInputImageDropResult({
                content: displayUrl,
                mediaType: 'image',
                nodeName: options?.nodeName,
                settings,
            });
        } catch {
            if (!displayUrl) return null;
        }
    }

    const blob = await readLocalOriginalAssetBlob(assetId, options?.remoteUrlHint);
    if (!blob) {
        if (!displayUrl) return null;
        registerDisplayUrlAssetId(displayUrl, assetId);
        return finalizeInputImageDropResult({
            content: displayUrl,
            mediaType: 'image',
            nodeName: options?.nodeName,
            settings: {
                mediaType: 'image',
                disableThumbnailCreationOnImport: true,
                [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
                _assetId: assetId,
                _contentAssetId: assetId,
            },
        });
    }

    originalUrlForLegacy = URL.createObjectURL(blob);
    if (!displayUrl) {
        try {
            const { url } = await createThumbnailForAi(originalUrlForLegacy, CANVAS_INPUT_IMAGE_THUMB_MAX);
            displayUrl = url;
        } catch {
            displayUrl = originalUrlForLegacy;
        }
    }
    if (displayUrl.startsWith('blob:')) {
        registerDisplayUrlAssetId(displayUrl, assetId);
    }

    const dims = await probeBlobImageDimensions(blob);
    const settings: Record<string, unknown> = {
        mediaType: 'image',
        disableThumbnailCreationOnImport: true,
        [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
        _assetId: assetId,
        _contentAssetId: assetId,
        _blobUrl: originalUrlForLegacy,
        _localOriginalUrlHint: options?.remoteUrlHint,
        [OSS_REMOTE_URL_SETTING_KEY]: undefined,
        [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
        [OSS_URL_ONLY_MODE_KEY]: undefined,
    };

    if (dims) {
        settings.imageSize = `${dims.width}×${dims.height}`;
        settings.hasCustomSize = undefined;
    }

    return finalizeInputImageDropResult({
        content: displayUrl,
        mediaType: 'image',
        nodeName: options?.nodeName,
        settings,
    });
}

function isLikelyVideoBlob(blob: Blob, remoteHint?: string): boolean {
    if (blob.type?.startsWith('video/')) return true;
    const hint = String(remoteHint || '').toLowerCase();
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(hint)) return true;
    if (hint.includes('/video') || hint.includes('vidu')) return true;
    return blob.size > 256 * 1024 && !blob.type.startsWith('image/');
}

/** 纯本地缓存：content=convertFileSrc 可播地址，videoPosterUrl=preview WebP；禁止整段 mp4 进堆 */
async function buildInputImageDropFromLocalVideo(
    assetId: string,
    options?: { nodeName?: string; remoteUrlHint?: string; createObjectURL?: (blob: Blob) => string }
): Promise<InputImageCanvasDropResult | null> {
    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
    const posterUrl = (await readLocalPreviewThumbnailAsUrl(assetId)) || undefined;

    if (isCanvasLocalCacheMode()) {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
            const meta = localCacheManager.getAssetManifestMeta(assetId);
            const looksVideo =
                Boolean(meta?.mimeType?.startsWith('video/')) ||
                /\.(mp4|webm|mov|m4v)(_|$|\?)/i.test(meta?.fileName || '') ||
                /(?:^|_)(?:vidu_|video)/i.test(assetId);
            if (convertSrc && looksVideo) {
                return {
                    content: convertSrc,
                    mediaType: 'video',
                    nodeName: options?.nodeName,
                    videoPosterUrl: posterUrl,
                    settings: {
                        mediaType: 'video',
                        disableThumbnailCreationOnImport: true,
                        [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
                        _assetId: assetId,
                        _contentAssetId: assetId,
                        _localOriginalUrlHint: options?.remoteUrlHint,
                        [OSS_REMOTE_URL_SETTING_KEY]: undefined,
                        [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
                        [OSS_URL_ONLY_MODE_KEY]: undefined,
                        hasCustomSize: undefined,
                        imageSize: undefined,
                    },
                };
            }
        } catch {
            /* fall through legacy */
        }
    }

    const blob = await readLocalOriginalAssetBlob(assetId, options?.remoteUrlHint);
    if (!blob || !isLikelyVideoBlob(blob, options?.remoteUrlHint)) return null;

    const originalUrl = (options?.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob)))(blob);

    const settings: Record<string, unknown> = {
        mediaType: 'video',
        disableThumbnailCreationOnImport: true,
        [LOCAL_CACHE_ASSET_SETTING_KEY]: assetId,
        _assetId: assetId,
        _contentAssetId: assetId,
        _blobUrl: originalUrl,
        _localOriginalUrlHint: options?.remoteUrlHint,
        [OSS_REMOTE_URL_SETTING_KEY]: undefined,
        [OSS_THUMBNAIL_URL_SETTING_KEY]: undefined,
        [OSS_URL_ONLY_MODE_KEY]: undefined,
        hasCustomSize: undefined,
        imageSize: undefined,
    };

    return {
        content: originalUrl,
        mediaType: 'video',
        nodeName: options?.nodeName,
        videoPosterUrl: posterUrl,
        settings,
    };
}

/** 本地 / blob / 无 OSS 缩略图：生成画布缩略图，原图走 assetId 或 https 原链 */
export async function resolveLocalUrlForInputImageCanvas(
    sourceUrl: string,
    options?: { assetId?: string; nodeName?: string }
): Promise<InputImageCanvasDropResult | null> {
    const raw = String(sourceUrl || '').trim();
    if (!raw) return null;

    const assetId = options?.assetId?.trim();
    if (assetId && !isOssPublicHttpUrl(raw)) {
        const fromLocal = await buildInputImageDropFromLocalAsset(assetId, {
            nodeName: options?.nodeName,
        });
        if (fromLocal) return fromLocal;
    }

    if (isOssPublicHttpUrl(raw)) {
        const pair = resolveOssDisplayRemotePair(raw);
        const display = pair.display || (/\/thumbnails\//i.test(raw) ? raw : pair.remote) || raw;
        const remote = pair.remote;
        if (!isGlobalOssUploadEnabled()) {
            const hydrated = await hydrateOssUrlsToLocalInputImageDrop(display, remote || display, {
                nodeName: options?.nodeName,
                assetId: options?.assetId,
            });
            if (hydrated) return hydrated;
        }
        return buildInputImageCanvasDropFromOss(display, remote || display, { nodeName: options?.nodeName });
    }

    if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        if (isGlobalOssUploadEnabled() && isTauriAssetProtocolUrl(raw)) {
            const baseName =
                String(options?.nodeName || 'ref')
                    .replace(/[^\w\u4e00-\u9fff.-]+/g, '_')
                    .slice(0, 80) || 'ref';
            const fileName = /\.(png|jpe?g|webp|gif)$/i.test(baseName) ? baseName : `${baseName}.png`;
            const uploaded = await uploadBlobUrlToGlobalMaterialImage(raw, fileName);
            if (uploaded) {
                return buildInputImageCanvasDropFromOss(uploaded.displayUrl, uploaded.remoteUrl, {
                    nodeName: options?.nodeName,
                    settings:
                        typeof uploaded.imageWidth === 'number' &&
                        typeof uploaded.imageHeight === 'number' &&
                        uploaded.imageWidth > 0 &&
                        uploaded.imageHeight > 0
                            ? {
                                  imageSize: `${uploaded.imageWidth}×${uploaded.imageHeight}`,
                                  hasCustomSize: undefined,
                              }
                            : {},
                });
            }
        }
        try {
            const { url: thumb } = await createThumbnailForAi(raw, CANVAS_INPUT_IMAGE_THUMB_MAX);
            const settings: Record<string, unknown> = {
                mediaType: 'image',
                disableThumbnailCreationOnImport: true,
                [OSS_REMOTE_URL_SETTING_KEY]: raw,
            };
            if (options?.assetId) {
                settings._assetId = options.assetId;
                settings._contentAssetId = options.assetId;
            }
            return finalizeInputImageDropResult({
                content: thumb,
                mediaType: 'image',
                nodeName: options?.nodeName,
                settings,
            });
        } catch {
            return finalizeInputImageDropResult({
                content: raw,
                mediaType: 'image',
                nodeName: options?.nodeName,
                settings: { mediaType: 'image', ...(options?.assetId ? { _assetId: options.assetId } : {}) },
            });
        }
    }

    if (
        isGlobalOssUploadEnabled() &&
        (raw.startsWith('data:') || raw.startsWith('blob:'))
    ) {
        const baseName =
            String(options?.nodeName || 'ref')
                .replace(/[^\w\u4e00-\u9fff.-]+/g, '_')
                .slice(0, 80) || 'ref';
        const fileName = /\.(png|jpe?g|webp|gif)$/i.test(baseName) ? baseName : `${baseName}.png`;
        const uploaded = await uploadBlobUrlToGlobalMaterialImage(raw, fileName);
        if (uploaded) {
            const sizeSettings =
                typeof uploaded.imageWidth === 'number' &&
                typeof uploaded.imageHeight === 'number' &&
                uploaded.imageWidth > 0 &&
                uploaded.imageHeight > 0
                    ? {
                          imageSize: `${uploaded.imageWidth}×${uploaded.imageHeight}`,
                          hasCustomSize: undefined,
                      }
                    : {};
            return buildInputImageCanvasDropFromOss(uploaded.displayUrl, uploaded.remoteUrl, {
                nodeName: options?.nodeName,
                settings: sizeSettings,
            });
        }
    }

    try {
        const { url: thumb } = await createThumbnailForAi(raw, CANVAS_INPUT_IMAGE_THUMB_MAX);
        const settings: Record<string, unknown> = {
            mediaType: 'image',
            disableThumbnailCreationOnImport: true,
        };
        const assetId = options?.assetId;
        if (assetId) {
            settings._assetId = assetId;
            settings._contentAssetId = assetId;
            if (thumb.startsWith('blob:')) {
                registerDisplayUrlAssetId(thumb, assetId);
            }
        } else if (raw.startsWith('blob:')) {
            settings._blobUrl = raw;
        }
        return finalizeInputImageDropResult({
            content: thumb,
            mediaType: 'image',
            nodeName: options?.nodeName,
            settings,
        });
    } catch {
        return finalizeInputImageDropResult({
            content: raw,
            mediaType: 'image',
            nodeName: options?.nodeName,
            settings: {
                mediaType: 'image',
                ...(options?.assetId ? { _assetId: options.assetId, _contentAssetId: options.assetId } : {}),
                ...(raw.startsWith('blob:') ? { _blobUrl: raw } : {}),
            },
        });
    }
}

/**
 * AI 绘画 / 视频节点 → 图片输入节点（缩略图展示 + OSS 原图或 asset 原图供 API）
 */
export async function buildGenNodeInputImageDrop(
    sourceNode: CanvasNode,
    overrideUrl?: string,
    imageIndex?: number
): Promise<InputImageCanvasDropResult | null> {
    if (sourceNode.type !== 'gen-image' && sourceNode.type !== 'gen-video') {
        if (overrideUrl) return resolveLocalUrlForInputImageCanvas(overrideUrl);
        return null;
    }

    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const idx =
        imageIndex ??
        Math.max(0, Number(st.selectedMjImageIndex ?? st.selectedImageIndex ?? 0));

    const primary = String(overrideUrl || '').trim();
    const compactPair =
        sourceNode.type === 'gen-image'
            ? resolveCompactGenMainDisplayOriginalUrl(sourceNode, primary)
            : null;
    const exactCompactRemote =
        compactPair?.originalUrl &&
        isOssPublicHttpUrl(compactPair.originalUrl) &&
        !/\/thumbnails\//i.test(compactPair.originalUrl)
            ? normalizeOssPublicHttpUrl(compactPair.originalUrl) || compactPair.originalUrl
            : '';
    const exactCompactDisplay =
        compactPair?.displayUrl &&
        isOssPublicHttpUrl(compactPair.displayUrl) &&
        /\/thumbnails\//i.test(compactPair.displayUrl)
            ? normalizeOssPublicHttpUrl(compactPair.displayUrl) || compactPair.displayUrl
            : '';
    const ossMatchesDisplay =
        !!exactCompactRemote ||
        !primary ||
        genNodeDisplayUrlMatchesOss(primary, sourceNode, idx);

    // 多结果/多版本必须按右键实际 display URL 配对，不能仅靠 selectedMjImageIndex。
    const thumbOss = exactCompactDisplay || getGenNodeOssDisplayUrl(sourceNode, idx);
    const remoteOss = exactCompactRemote || getGenNodeOssOriginalUrl(sourceNode, idx);

    if (thumbOss && remoteOss && ossMatchesDisplay) {
        if (!isGlobalOssUploadEnabled()) {
            const hydrated = await hydrateOssUrlsToLocalInputImageDrop(thumbOss, remoteOss, {
                nodeName: sourceNode.nodeName || undefined,
            });
            if (hydrated) return attachOriginalImageSizeToDrop(hydrated);
        }
        return attachOriginalImageSizeToDrop(
            buildInputImageCanvasDropFromOss(thumbOss, remoteOss, {
                nodeName: sourceNode.nodeName || undefined,
            })
        );
    }

    if (remoteOss && isOssPublicHttpUrl(remoteOss) && ossMatchesDisplay) {
        if (!isGlobalOssUploadEnabled()) {
            const hydrated = await hydrateOssUrlsToLocalInputImageDrop(
                thumbOss || remoteOss,
                remoteOss,
                { nodeName: sourceNode.nodeName || undefined }
            );
            if (hydrated) return attachOriginalImageSizeToDrop(hydrated);
        }
        let display = thumbOss || '';
        if (!display) {
            try {
                const { url } = await createThumbnailForAi(remoteOss, CANVAS_INPUT_IMAGE_THUMB_MAX);
                display = url;
            } catch {
                display = remoteOss;
            }
        }
        if (thumbOss && isOssPublicHttpUrl(thumbOss)) {
            return buildInputImageCanvasDropFromOss(thumbOss, remoteOss, {
                nodeName: sourceNode.nodeName || undefined,
            });
        }
        return finalizeInputImageDropResult({
            content: display,
            mediaType: 'image',
            nodeName: sourceNode.nodeName || undefined,
            settings: {
                mediaType: 'image',
                [OSS_REMOTE_URL_SETTING_KEY]: remoteOss,
                disableThumbnailCreationOnImport: true,
            },
        });
    }

    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
    const sourceUrl = primary || out?.url || '';
    if (!sourceUrl) return null;

    const displayAssetId =
        resolveAssetIdForGenNodeDisplay(sourceNode, sourceUrl, idx) ||
        (primary.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(primary) || undefined : undefined) ||
        (ossMatchesDisplay ? out?.assetId : undefined);

    const compactRelPath =
        typeof st._compactOriginalRelPath === 'string' ? st._compactOriginalRelPath.trim() : '';

    // 本地缓存：优先 disk preview，禁止 getFullBlob → blob content
    if (displayAssetId) {
        try {
            const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
            if (isCanvasLocalCacheMode()) {
                const fromLocal = await buildInputImageDropFromLocalAsset(displayAssetId, {
                    nodeName: sourceNode.nodeName || undefined,
                });
                if (fromLocal) return attachOriginalImageSizeToDrop(fromLocal);
            }
        } catch {
            /* fall through */
        }
    }

    if (primary) {
        const fullBlob = await getFullBlobForDisplayUrl(
            primary,
            displayAssetId || null,
            compactRelPath || null,
        );
        if (fullBlob) {
            const originalUrl = URL.createObjectURL(fullBlob);
            let displayUrl = '';
            try {
                const { url } = await createThumbnailForAi(originalUrl, CANVAS_INPUT_IMAGE_THUMB_MAX);
                displayUrl = url;
                if (displayUrl.startsWith('blob:') && displayAssetId) {
                    registerDisplayUrlAssetId(displayUrl, displayAssetId);
                }
            } catch {
                displayUrl = originalUrl;
            }
            const settings: Record<string, unknown> = {
                mediaType: 'image',
                disableThumbnailCreationOnImport: true,
            };
            if (displayAssetId) {
                settings[LOCAL_CACHE_ASSET_SETTING_KEY] = displayAssetId;
                settings._assetId = displayAssetId;
                settings._contentAssetId = displayAssetId;
            }
            settings._blobUrl = originalUrl;
            const dims = await probeBlobImageDimensions(fullBlob);
            if (dims) {
                settings.imageSize = `${dims.width}×${dims.height}`;
                settings.hasCustomSize = undefined;
            }
            return attachOriginalImageSizeToDrop({
                content: displayUrl || originalUrl,
                mediaType: 'image',
                nodeName: sourceNode.nodeName || undefined,
                settings,
            });
        }
    }

    const local = await resolveLocalUrlForInputImageCanvas(sourceUrl, {
        assetId: displayAssetId,
        nodeName: sourceNode.nodeName || undefined,
    });
    return local ? attachOriginalImageSizeToDrop(local) : null;
}

function attachGenVideoSizeToDrop(
    sourceNode: CanvasNode,
    drop: InputImageCanvasDropResult
): InputImageCanvasDropResult {
    if (drop.mediaType !== 'video') return drop;
    if (String(drop.settings.imageSize || '').trim()) return drop;
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const meta = st.videoMeta as { w?: number; h?: number } | undefined;
    const w = Number(meta?.w ?? st.videoWidth ?? 0);
    const h = Number(meta?.h ?? st.videoHeight ?? 0);
    if (!(w > 0 && h > 0)) return drop;
    return {
        ...drop,
        settings: {
            ...drop.settings,
            imageSize: `${w}×${h}`,
            hasCustomSize: undefined,
        },
    };
}

/** AI 视频节点 → 图片输入节点（mediaType=video；本地走缓存 blob，OSS 走 videos/ URL） */
export async function buildGenNodeVideoDrop(
    sourceNode: CanvasNode,
    overrideUrl?: string,
    imageIndex?: number
): Promise<InputImageCanvasDropResult | null> {
    if (sourceNode.type !== 'gen-video') return null;

    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const idx = Math.max(0, imageIndex ?? Number(st.selectedMjImageIndex ?? st.selectedImageIndex ?? 0));
    const nodeName = sourceNode.nodeName || undefined;

    const playbackUrl =
        getGenNodeOssVideoPlaybackUrl(sourceNode, idx) ||
        (() => {
            const primary = String(overrideUrl || '').trim();
            if (primary && isLikelyVideoDisplayUrl(primary)) return primary;
            const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
            const u = String(out?.url || primary || '').trim();
            return u || null;
        })();

    const posterUrl =
        getGenNodeOssDisplayUrl(sourceNode, idx) ||
        (typeof sourceNode.content === 'string' &&
        sourceNode.content.trim() &&
        !isLikelyVideoDisplayUrl(sourceNode.content)
            ? sourceNode.content.trim()
            : undefined);

    const displayAssetId =
        resolveAssetIdForGenNodeDisplay(sourceNode, overrideUrl || playbackUrl || '', idx) ||
        getGenImageVideoOutputUrlAndAssetId(sourceNode)?.assetId;

    const compactRelPath =
        typeof st._compactOriginalRelPath === 'string' ? st._compactOriginalRelPath.trim() : '';

    const buildFromLocal = async (): Promise<InputImageCanvasDropResult | null> => {
        if (!displayAssetId) return null;
        const fromLocal = await buildInputImageDropFromLocalVideo(displayAssetId, {
            nodeName,
            remoteUrlHint: playbackUrl || undefined,
        });
        return fromLocal ? attachGenVideoSizeToDrop(sourceNode, fromLocal) : null;
    };

    const buildFromOssUrl = (): InputImageCanvasDropResult | null => {
        if (!playbackUrl || !isOssPublicHttpUrl(playbackUrl)) return null;
        const settings: Record<string, unknown> = {
            mediaType: 'video',
            disableThumbnailCreationOnImport: true,
            [OSS_REMOTE_URL_SETTING_KEY]: playbackUrl,
        };
        if (displayAssetId) {
            settings._assetId = displayAssetId;
            settings._contentAssetId = displayAssetId;
            settings[LOCAL_CACHE_ASSET_SETTING_KEY] = displayAssetId;
        }
        if (posterUrl && posterUrl !== playbackUrl) {
            settings[OSS_THUMBNAIL_URL_SETTING_KEY] = posterUrl;
        }
        return attachGenVideoSizeToDrop(sourceNode, {
            content: playbackUrl,
            mediaType: 'video',
            nodeName,
            videoPosterUrl: posterUrl !== playbackUrl ? posterUrl : undefined,
            settings,
        });
    };

    // 统一逻辑：全局 OSS → videos/ URL；本地模式 → 缓存 mp4 blob
    if (isGlobalOssUploadEnabled()) {
        const fromOss = buildFromOssUrl();
        if (fromOss) return fromOss;
    } else {
        const fromLocal = await buildFromLocal();
        if (fromLocal) return fromLocal;
    }

    const primary = String(overrideUrl || playbackUrl || '').trim();
    if (primary) {
        const fullBlob = await getFullBlobForDisplayUrl(
            primary,
            displayAssetId || null,
            compactRelPath || null,
        );
        if (fullBlob && isLikelyVideoBlob(fullBlob, playbackUrl || primary)) {
            const originalUrl = URL.createObjectURL(fullBlob);
            const settings: Record<string, unknown> = {
                mediaType: 'video',
                disableThumbnailCreationOnImport: true,
                _blobUrl: originalUrl,
            };
            if (displayAssetId) {
                settings[LOCAL_CACHE_ASSET_SETTING_KEY] = displayAssetId;
                settings._assetId = displayAssetId;
                settings._contentAssetId = displayAssetId;
            }
            const remoteOss = getGenNodeOssVideoPlaybackUrl(sourceNode, idx);
            if (remoteOss && isOssPublicHttpUrl(remoteOss)) {
                settings[OSS_REMOTE_URL_SETTING_KEY] = remoteOss;
            }
            return attachGenVideoSizeToDrop(sourceNode, {
                content: originalUrl,
                mediaType: 'video',
                nodeName,
                videoPosterUrl: posterUrl,
                settings,
            });
        }
    }

    const fromLocalFallback = await buildFromLocal();
    if (fromLocalFallback) return fromLocalFallback;

    const fromOssFallback = buildFromOssUrl();
    if (fromOssFallback) return fromOssFallback;

    if (primary && (primary.startsWith('blob:') || primary.startsWith('data:video/'))) {
        try {
            const response = await fetch(primary);
            if (response.ok) {
                const blob = await response.blob();
                if (isLikelyVideoBlob(blob, primary)) {
                    const originalUrl = URL.createObjectURL(blob);
                    return attachGenVideoSizeToDrop(sourceNode, {
                        content: originalUrl,
                        mediaType: 'video',
                        nodeName,
                        videoPosterUrl: posterUrl,
                        settings: {
                            mediaType: 'video',
                            _blobUrl: originalUrl,
                            disableThumbnailCreationOnImport: true,
                            ...(displayAssetId
                                ? {
                                      _assetId: displayAssetId,
                                      _contentAssetId: displayAssetId,
                                      [LOCAL_CACHE_ASSET_SETTING_KEY]: displayAssetId,
                                  }
                                : {}),
                        },
                    });
                }
            }
        } catch {
            /* ignore */
        }
    }

    return null;
}

/** 发送到画布统一创建图片输入节点（视频/音频通过 settings.mediaType 区分） */
export function canvasNodeTypeForMediaDrop(): 'input-image' {
    return 'input-image';
}

export { defaultCanvasNodeSizeForMediaDrop } from './canvasMediaDropSize';

/** 单张 URL（灯箱 / 预览）→ 输入节点 */
export async function resolveUrlForInputImageCanvas(
    url: string,
    options?: { assetId?: string; nodeName?: string; sourceNode?: CanvasNode | null }
): Promise<InputImageCanvasDropResult | null> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return null;

    if (options?.sourceNode?.type === 'gen-video') {
        const fromVideo = await buildGenNodeVideoDrop(options.sourceNode, trimmed);
        if (fromVideo) return fromVideo;
    }

    if (options?.sourceNode) {
        const fromGen = await buildGenNodeInputImageDrop(options.sourceNode, trimmed);
        if (fromGen) return fromGen;
    }

    if (isOssPublicHttpUrl(trimmed)) {
        const pair = resolveOssDisplayRemotePair(trimmed);
        const display =
            pair.display ||
            (/\/thumbnails\//i.test(trimmed) || isOssListCoverObjectUrl(trimmed)
                ? ossThumbnailsPathFromMisplacedImagesUrl(trimmed)
                : pair.remote) ||
            trimmed;
        const remote = pair.remote;
        if (!isGlobalOssUploadEnabled()) {
            const hydrated = await hydrateOssUrlsToLocalInputImageDrop(display, remote || display, {
                nodeName: options?.nodeName,
                assetId: options?.assetId,
            });
            if (hydrated) return attachOriginalImageSizeToDrop(hydrated);
        }
        // 全局 OSS：content 必须是 thumbnails HTTPS，禁止 createThumbnailForAi 的会话 blob（刷新即裂）
        return buildInputImageCanvasDropFromOss(display, remote || display, {
            nodeName: options?.nodeName,
        });
    }

    const local = await resolveLocalUrlForInputImageCanvas(trimmed, {
        assetId: options?.assetId,
        nodeName: options?.nodeName,
    });
    return local ? attachOriginalImageSizeToDrop(local) : null;
}

function historyItemPrimaryUrl(item: HistoryItem): string {
    const idx = item.selectedMjImageIndex ?? 0;
    if (item.mjImages && item.mjImages.length > 0) {
        return item.mjImages[Math.min(idx, item.mjImages.length - 1)] || item.url || '';
    }
    return item.url || item.audioUrl || '';
}

function attachHistoryVideoSizeToDrop(
    item: HistoryItem,
    drop: InputImageCanvasDropResult
): InputImageCanvasDropResult {
    if (drop.mediaType !== 'video') return drop;
    if (String(drop.settings.imageSize || '').trim()) return drop;
    const layoutSize = pickHistoryLayoutSize(item);
    if (!layoutSize) return drop;
    return {
        ...drop,
        settings: {
            ...drop.settings,
            imageSize: `${layoutSize.w}×${layoutSize.h}`,
            hasCustomSize: undefined,
        },
    };
}

function shouldPreferOssHistoryCanvasDrop(item: HistoryItem, mediaType: string): boolean {
    if (mediaType !== 'image') return false;
    if (isHistoryItemCloudStored(item)) return true;
    if (!isGlobalOssUploadEnabled()) return false;
    return historyItemSkipsLocalAssetRestore(item) || isHistoryGlobalOssDisplay(item);
}

async function finalizeHistoryOssInputImageDrop(
    item: HistoryItem,
    oss: InputImageCanvasDropResult
): Promise<InputImageCanvasDropResult> {
    if (!isGlobalOssUploadEnabled()) {
        const remote = String(oss.settings[OSS_REMOTE_URL_SETTING_KEY] || oss.content || '').trim();
        const hydrated = await hydrateOssUrlsToLocalInputImageDrop(oss.content, remote, {
            nodeName: oss.nodeName,
            assetId: pickHistoryPrimaryAssetId(item),
            presetSize: pickHistoryOriginalSize(item),
        });
        if (hydrated) return attachOriginalImageSizeToDrop(hydrated);
    }
    const remote = String(oss.settings[OSS_REMOTE_URL_SETTING_KEY] || '').trim();
    const displaySameAsRemote =
        remote &&
        isOssPublicHttpUrl(remote) &&
        (oss.content === remote || oss.content === normalizeOssPublicHttpUrl(remote));
    if (displaySameAsRemote) {
        try {
            const { url: thumb } = await createThumbnailForAi(remote, CANVAS_INPUT_IMAGE_THUMB_MAX);
            const st = { ...oss.settings } as Record<string, unknown>;
            delete st[OSS_URL_ONLY_MODE_KEY];
            st[OSS_THUMBNAIL_URL_SETTING_KEY] = remote;
            return attachOriginalImageSizeToDrop({ ...oss, content: thumb, settings: st });
        } catch {
            /* 仍用 OSS 原图 URL 展示 */
        }
    }
    return attachOriginalImageSizeToDrop(oss);
}

/** 历史项拖入画布 / 输入节点（含本地 blob 回落） */
export async function resolveHistoryItemForInputImageCanvas(
    item: HistoryItem,
    nodes?: CanvasNode[] | null,
    createObjectURL?: (blob: Blob) => string,
): Promise<InputImageCanvasDropResult | null> {
    // 旧历史可能只有 thumbnails；拖出前用画布右侧上传节点回填对应槽位 images/。
    const healed =
        nodes?.length && (item._globalOssUrlOnly || item.ossUploaded)
            ? applyCanvasOssRemoteHealToHistoryItem(item, nodes)
            : item;
    const resolved = await resolveHistoryItemForInputImageCanvasInner(healed, createObjectURL);
    if (resolved?.mediaType === 'image' && healed.gifMerge?.draft.format === 'gif') resolved.settings = { ...resolved.settings, animatedImage: true };
    return attachHistoryMjSlotMetaToDrop(resolved, healed);
}

async function resolveHistoryItemForInputImageCanvasInner(
    item: HistoryItem,
    createObjectURL?: (blob: Blob) => string,
): Promise<InputImageCanvasDropResult | null> {
    if (item.type === '3d') {
        const { resolveHistoryThreeDInputDrop } = await import('../features/threeD/threeDInputDrop');
        return resolveHistoryThreeDInputDrop(item);
    }
    const mediaType = (item.type || 'image') as 'image' | 'video' | 'audio';
    const localOriginalUrlHint =
        typeof (item as HistoryItem & { _localOriginalUrlHint?: string })._localOriginalUrlHint === 'string'
            ? (item as HistoryItem & { _localOriginalUrlHint?: string })._localOriginalUrlHint
            : undefined;
    const preferOssCanvas = shouldPreferOssHistoryCanvasDrop(item, mediaType);

    if (preferOssCanvas) {
        const ossDrop = buildHistoryOssInputImageDrop(item);
        if (ossDrop) {
            if (ossDrop.mediaType === 'video') {
                return attachHistoryVideoSizeToDrop(item, ossDrop);
            }
            return finalizeHistoryOssInputImageDrop(item, ossDrop);
        }
    }

    const preferLocal =
        !preferOssCanvas &&
        (Boolean((item as HistoryItem & { _preferLocalCache?: boolean })._preferLocalCache) ||
            (await historyItemHasLocalOriginalAsset(item)));

    const historyRemoteHint =
        localOriginalUrlHint ||
        (typeof item.url === 'string' && /^https?:\/\//i.test(item.url) ? item.url : undefined) ||
        (typeof item.originalUrl === 'string' && /^https?:\/\//i.test(item.originalUrl)
            ? item.originalUrl
            : undefined);

    if (mediaType === 'video') {
        const assetId = pickHistoryPrimaryAssetId(item);
        if (assetId && (preferLocal || !isGlobalOssUploadEnabled())) {
            const fromLocalVideo = await buildInputImageDropFromLocalVideo(assetId, {
                nodeName: getHistoryItemNodeNameBase(item),
                remoteUrlHint: historyRemoteHint,
                createObjectURL,
            });
            if (fromLocalVideo) return attachHistoryVideoSizeToDrop(item, fromLocalVideo);
        }
    }

    if (mediaType === 'image' && !isGlobalOssUploadEnabled()) {
        const assetId = pickHistoryPrimaryAssetId(item);
        const remoteHint = historyRemoteHint;
        if (assetId) {
            const fromLocal = await buildInputImageDropFromLocalAsset(assetId, {
                nodeName: getHistoryItemNodeNameBase(item),
                remoteUrlHint: remoteHint,
            });
            if (fromLocal) {
                const originalSize = pickHistoryOriginalSize(item);
                if (originalSize && !fromLocal.settings.imageSize) {
                    fromLocal.settings.imageSize = `${originalSize.w}×${originalSize.h}`;
                }
                return attachOriginalImageSizeToDrop(fromLocal);
            }
        }
    }

    if (mediaType === 'image' && preferLocal && !item._globalOssUrlOnly) {
        const assetId = pickHistoryPrimaryAssetId(item);
        const remoteHint = historyRemoteHint;
        if (assetId) {
            const fromLocal = await buildInputImageDropFromLocalAsset(assetId, {
                nodeName: getHistoryItemNodeNameBase(item),
                remoteUrlHint: remoteHint,
            });
            if (fromLocal) {
                const originalSize = pickHistoryOriginalSize(item);
                if (originalSize && !fromLocal.settings.imageSize) {
                    fromLocal.settings.imageSize = `${originalSize.w}×${originalSize.h}`;
                }
                return attachOriginalImageSizeToDrop(fromLocal);
            }
        }
    }

    const oss = buildHistoryOssInputImageDrop(item);
    if (oss && !preferLocal) {
        if (oss.mediaType === 'video') {
            return attachHistoryVideoSizeToDrop(item, oss);
        }
        return finalizeHistoryOssInputImageDrop(item, oss);
    }

    let content = historyItemPrimaryUrl(item);
    if (mediaType === 'audio') {
        content = item.audioUrl || item.url || content;
    }

    const nodeName = getHistoryItemNodeNameBase(item);

    if (!content && mediaType !== 'audio') return null;

    const assetId = pickHistoryPrimaryAssetId(item);

    if (mediaType === 'image') {
        if (content) {
            if (isOssPublicHttpUrl(content)) {
                return resolveUrlForInputImageCanvas(content, { nodeName });
            }
            const resolved = await resolveLocalUrlForInputImageCanvas(content, {
                assetId,
                nodeName,
            });
            if (resolved) return attachOriginalImageSizeToDrop(resolved);
        }
    }

    let assetIdResolved: string | undefined = assetId;
    const makeUrl = createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob));
    try {
        if (content.startsWith('blob:')) {
            const response = await fetch(content);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            content = makeUrl(blob);
        } else if (content.startsWith('http://') || content.startsWith('https://')) {
            if (mediaType === 'image') {
                const response = await fetch(content);
                if (response.ok) {
                    const blob = await response.blob();
                    content = makeUrl(blob);
                }
            }
        }
    } catch {
        try {
            const { assetStore } = await import('./assetStore');
            if (assetId) {
                const blob = await assetStore.getAssetBlob(assetId);
                if (blob) {
                    content = makeUrl(blob);
                    assetIdResolved = assetId;
                }
            }
        } catch {
            /* ignore */
        }
        if (!content) content = historyItemPrimaryUrl(item);
    }

    if (!content) return null;

    if (mediaType === 'image' && assetIdResolved) {
        const fromLocal = await buildInputImageDropFromLocalAsset(assetIdResolved, { nodeName });
        if (fromLocal) return attachOriginalImageSizeToDrop(fromLocal);
    }

    if (mediaType === 'video' && assetIdResolved) {
        const fromLocalVideo = await buildInputImageDropFromLocalVideo(assetIdResolved, {
            nodeName,
            remoteUrlHint: historyRemoteHint,
            createObjectURL,
        });
        if (fromLocalVideo) return attachHistoryVideoSizeToDrop(item, fromLocalVideo);
    }

    const settings: Record<string, unknown> = {
        mediaType,
        _blobUrl: content.startsWith('blob:') ? content : undefined,
        hasCustomSize: undefined,
        imageSize: undefined,
    };
    if (assetIdResolved) {
        settings._assetId = assetIdResolved;
        settings._contentAssetId = assetIdResolved;
        settings[LOCAL_CACHE_ASSET_SETTING_KEY] = assetIdResolved;
    }
    if (mediaType === 'audio') {
        settings.audioUrl = item.audioUrl || item.url;
        settings.musicTitle = item.musicTitle;
    }

    if (mediaType === 'video') {
        const layoutSize = pickHistoryLayoutSize(item);
        if (layoutSize) {
            settings.imageSize = `${layoutSize.w}×${layoutSize.h}`;
        }
    }

    let videoPosterUrl: string | undefined;
    if (mediaType === 'video') {
        if (assetIdResolved) {
            videoPosterUrl =
                (await readLocalPreviewThumbnailAsUrl(assetIdResolved)) ||
                item.videoPosterUrl ||
                item.thumbnailUrl;
        } else {
            videoPosterUrl = item.videoPosterUrl || item.thumbnailUrl;
        }
    }

    return finalizeInputImageDropResult({ content, settings, mediaType, nodeName, videoPosterUrl });
}
