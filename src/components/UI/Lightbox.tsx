import React, { useRef, useEffect, useLayoutEffect, useState, useMemo, useCallback } from 'react';
import { X, Loader2, Grid, Download, Send, Link2, Copy, FileImage, RotateCcw, RotateCw, ZoomIn, ZoomOut, Info, RefreshCw, Expand, Scan, ChevronLeft, ChevronRight } from 'lucide-react';
import {
    hasOssServerThumbProcess,
    historyItemSkipsLocalAssetRestore,
    isHistoryItemCloudStored,
    isHistoryLightboxOssOnlyMode,
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isLocalVideoOriginalUrl,
    isOssPublicHttpUrl,
    isOssListCoverObjectUrl,
    pickVendorVideoPlaybackUrl,
    normalizeOssPublicHttpUrl,
    pickHistoryMjSlotOriginalUrl,
    pickHistoryOssOriginalUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
    resolveHistoryLightboxOssOriginalUrl,
    toHistoryOssBareOriginalUrl,
} from '../../utils/globalOssMaterial';
import { useLazyContent, useLazyContents } from '../../hooks/useLazyContent';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import {
    LIGHTBOX_NODE_CORNER_PX,
    lightboxContainRect,
    lightboxFlipCss,
    lightboxFlipFromOrigin,
    lightboxFlyLocalRadius,
    resolveUploadLightboxMotion,
    UPLOAD_LIGHTBOX_EXIT_MS,
    UPLOAD_LIGHTBOX_MOTION_EASE,
    UPLOAD_LIGHTBOX_MOTION_MS,
    type UploadFullscreenRect,
    type UploadLightboxMotion,
} from '../nodes/inputImage/UploadFullscreenView';
import { copyImageByAssetIdToClipboard, copyImageUrlToClipboardWithFallback } from '../../utils/copyImageToClipboard';
import { downloadAudioAsMp3 } from '../../utils/audioToMp3';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { coldReadHistoryItemFromOss, isHistoryBackupFolderOssUrl } from '../../utils/historyOssBackup';
import { isPosHostedHttpUrl } from '../../utils/posS3';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import type { HistoryItem } from '../../types';
import { isLocalAssetLightboxUrl, isSafeMediaElementSrc } from '../../utils/compactGenVersions';
import { isLocalCacheOriginalBlobUrl } from '../../utils/historyLocalAssetResolve';
import { isManagedLocalObjectUrl } from '../../utils/localObjectUrlRegistry';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import {
    isLocalCanvasDisplayUrl,
    isTauriAssetProtocolUrl,
    isTauriLocalOriginalImageUrl,
    isTauriLocalPreviewDisplayUrl,
} from '../../utils/canvasStorageMode';
import {
    isQiniuPublicHttpUrl,
    isMediaHostingPublicUrlHidden,
    MEDIA_HOSTING_DOMAIN_HIDDEN_EVENT,
} from '../../utils/mediaHostingOss';
import { SimpleVideoPlayer } from './SimpleVideoPlayer';
import { LightboxDemoCarousel } from './LightboxDemoCarousel';
import { externalLightboxImageUrl } from '../../utils/lightboxExternalImage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 发送到画布：优先裸原图 HTTPS（剥 l_512），避免把列表封面缩放链写进画布 */
function resolveLightboxSendToCanvasUrl(
    item: LightboxItem,
    displayUrl: string | undefined,
    copyableImageUrl: string,
    mjSlotIndex?: number,
): string {
    const hi = item as HistoryItem;
    const slotIdx = Math.max(0, Number(mjSlotIndex ?? item.selectedMjImageIndex ?? 0));
    const slotOriginal =
        hi.mjImages && hi.mjImages.length > 1
            ? pickHistoryMjSlotOriginalUrl(hi, slotIdx) || hi.mjImages[slotIdx]
            : undefined;
    const bare =
        toHistoryOssBareOriginalUrl(slotOriginal) ||
        toHistoryOssBareOriginalUrl(copyableImageUrl) ||
        toHistoryOssBareOriginalUrl(displayUrl) ||
        toHistoryOssBareOriginalUrl(item._ossRemoteUrl) ||
        toHistoryOssBareOriginalUrl(item.originalUrl) ||
        toHistoryOssBareOriginalUrl(item.url) ||
        resolveGlobalOssThumbnailToOriginalUrl(item._ossRemoteUrl) ||
        resolveGlobalOssThumbnailToOriginalUrl(item.originalUrl) ||
        resolveGlobalOssThumbnailToOriginalUrl(item.url);
    if (bare) return bare;
    return copyableImageUrl || displayUrl || item.originalUrl || item.url || '';
}

/** 灯箱可直接播放的本地 URL（blob / data / asset.localhost / 本地 videos/），无需再走 OSS 冷读 */
function isLightboxDirectPlayableUrl(
    url: string | undefined | null,
    type?: LightboxItem['type'],
): boolean {
    if (!url || isLocalAssetLightboxUrl(url)) return false;
    if (url.startsWith('blob:') || url.startsWith('data:')) return true;
    // 视频：只认可播链，拒绝 asset.localhost 封面 preview/webp
    if (type === 'video') {
        return isLocalVideoOriginalUrl(url);
    }
    // 图片：Tauri convertFileSrc（含刚落盘 images/ 原图）可直连灯箱
    if (isTauriAssetProtocolUrl(url)) return true;
    return !isOssPublicHttpUrl(url) && !/^https?:\/\//i.test(url);
}

/** preferDisplayUrls 本地缓存：convertFileSrc / blob 已可直连，勿因无 OSS HTTPS 判失败 */
function isPreferDisplayLocalDirectUrl(
    url: string | undefined | null,
    type?: LightboxItem['type'],
): boolean {
    if (!url || isLocalAssetLightboxUrl(url)) return false;
    if (url.startsWith('blob:') || url.startsWith('data:')) return true;
    if (isLightboxDirectPlayableUrl(url, type)) return true;
    // 本地画布可展示句柄（asset.localhost 等）；排除公网 OSS，避免误吃缩略图 HTTPS
    return isLocalCanvasDisplayUrl(url) && !isOssPublicHttpUrl(url);
}

/** preferDisplayUrls 场景：非 thumbnails、非服务端缩放封面的公网原图可直连 <img>，避免整图进 JS blob 堆 */
function isPreferDisplayOssHttpsOriginal(
    url: string | undefined | null,
    type?: LightboxItem['type'],
): boolean {
    if (
        !url ||
        !isOssPublicHttpUrl(url) ||
        /\/thumbnails\//i.test(url) ||
        isOssListCoverObjectUrl(url)
    ) {
        return false;
    }
    // 列表封面 images/?x-oss-process=l_512 不是原图
    if (hasOssServerThumbProcess(url)) return false;
    // 视频灯箱禁止把 /images/ 封面当成可直连播放源（会 0:00/0:00）
    if (type === 'video') {
        return (
            (isLikelyVideoDisplayUrl(url) || /\/videos\//i.test(url)) &&
            !isLikelyImageDisplayUrl(url)
        );
    }
    return true;
}

/** 视频灯箱候选：只接受可播链，拒绝封面 /images/ */
function isLightboxVideoPlaybackUrl(url: string | undefined | null): boolean {
    if (!url) return false;
    if (isLightboxDirectPlayableUrl(url, 'video')) return true;
    if (!isOssPublicHttpUrl(url) || /\/thumbnails\//i.test(url)) return false;
    return (isLikelyVideoDisplayUrl(url) || /\/videos\//i.test(url)) && !isLikelyImageDisplayUrl(url);
}

/** 灯箱加载：blob/data/非 OSS 优先；云端 OSS 历史只出网 images/ / videos/ 原文件 */
function pickLightboxLoadUrl(item: LightboxItem | null | undefined): string | undefined {
    if (!item) return undefined;
    const externalOriginal = externalLightboxImageUrl(item);
    if (externalOriginal) return externalOriginal;
    if (isLocalAssetLightboxUrl(item.url)) return undefined;
    const isVideo = item.type === 'video';
    if (item.preferDisplayUrls) {
        for (const u of [item.url, item.originalUrl, item._ossRemoteUrl]) {
            if (!u || isLocalAssetLightboxUrl(u)) continue;
            // preferDisplayUrls 只代表优先直连，不代表允许缩略图/列表封面成为灯箱主图。
            if (isOssPublicHttpUrl(u) && /\/thumbnails\//i.test(u)) continue;
            if (isOssPublicHttpUrl(u) && isOssListCoverObjectUrl(u)) continue;
            if (isOssPublicHttpUrl(u) && hasOssServerThumbProcess(u)) {
                const bare = toHistoryOssBareOriginalUrl(u);
                if (bare && (!isVideo || isLightboxVideoPlaybackUrl(bare))) return bare;
                continue;
            }
            if (isVideo && !isLightboxVideoPlaybackUrl(u)) continue;
            return isOssPublicHttpUrl(u)
                ? toHistoryOssBareOriginalUrl(u) || normalizeOssPublicHttpUrl(u) || u
                : u;
        }
        if (isVideo) {
            const vendor = pickVendorVideoPlaybackUrl(item._ossRemoteUrl, item.originalUrl, item.url);
            if (vendor) return vendor;
        }
        if (!isVideo) {
            for (const u of [
                item.url,
                item.originalUrl,
                item._ossRemoteUrl,
                item._ossThumbnailUrl,
                item.thumbnailUrl,
            ]) {
                const resolved = resolveGlobalOssThumbnailToOriginalUrl(u);
                if (resolved && !/\/thumbnails\//i.test(resolved) && !isOssListCoverObjectUrl(resolved)) {
                    return normalizeOssPublicHttpUrl(resolved) || resolved;
                }
            }
            for (const u of [
                item._ossThumbnailUrl,
                item.thumbnailUrl,
                item.url,
                item.originalUrl,
            ]) {
                if (!u || !isOssPublicHttpUrl(u)) continue;
                if (/\/thumbnails\//i.test(u)) {
                    return normalizeOssPublicHttpUrl(u) || u;
                }
                if (isOssListCoverObjectUrl(u) && /\/images\//i.test(u)) {
                    const asThumb = u.replace(/\/images\//i, '/thumbnails/');
                    return normalizeOssPublicHttpUrl(asThumb) || asThumb;
                }
            }
        }
        return undefined;
    }

    const hi = item as HistoryItem;
    const ossOnly = isHistoryLightboxOssOnlyMode(hi);

    if (ossOnly) {
        // MJ 四宫格：按 selectedMjImageIndex 取分图 images/，禁止 thumbnails/-list.webp
        if (!isVideo && Array.isArray(hi.mjImages) && hi.mjImages.length > 1) {
            const slot =
                pickHistoryMjSlotOriginalUrl(hi, hi.selectedMjImageIndex ?? 0) ||
                hi.mjImages[hi.selectedMjImageIndex ?? 0];
            const bare =
                toHistoryOssBareOriginalUrl(slot) ||
                resolveGlobalOssThumbnailToOriginalUrl(slot) ||
                '';
            if (bare && isPreferDisplayOssHttpsOriginal(bare, item.type)) {
                return normalizeOssPublicHttpUrl(bare) || bare;
            }
        }
        const remote = resolveHistoryLightboxOssOriginalUrl(hi);
        if (
            remote &&
            (!isVideo || isLightboxVideoPlaybackUrl(remote)) &&
            !/\/thumbnails\//i.test(remote) &&
            !/-list\.webp(?:$|\?)/i.test(remote)
        ) {
            return normalizeOssPublicHttpUrl(remote) || remote;
        }
        // 全局 OSS：公网 HTTPS 原图优先；禁止把 thumbnails/ 当灯箱主链
        for (const u of [item._ossRemoteUrl, item.originalUrl, item.url]) {
            if (!u || !isOssPublicHttpUrl(u)) continue;
            if (/\/thumbnails\//i.test(u) || /-list\.webp(?:$|\?)/i.test(u)) continue;
            if (item._globalOssUrlOnly && isHistoryBackupFolderOssUrl(u)) continue;
            if (isVideo && !isLightboxVideoPlaybackUrl(u)) continue;
            return normalizeOssPublicHttpUrl(u) || u;
        }
        if (isVideo) {
            const vendor = pickVendorVideoPlaybackUrl(item._ossRemoteUrl, item.originalUrl, item.url);
            if (vendor) return vendor;
        }
        if (!isVideo) {
            for (const u of [
                item._ossRemoteUrl,
                item.originalUrl,
                item.url,
                item._ossThumbnailUrl,
                item.thumbnailUrl,
            ]) {
                if (!u || !isOssPublicHttpUrl(u)) continue;
                if (item._globalOssUrlOnly && isHistoryBackupFolderOssUrl(u)) continue;
                const resolved = resolveGlobalOssThumbnailToOriginalUrl(u);
                if (resolved) return normalizeOssPublicHttpUrl(resolved) || resolved;
            }
        }
    }

    if (!ossOnly && !item._globalOssUrlOnly) {
        for (const u of [item.url, item.originalUrl]) {
            if (isLightboxDirectPlayableUrl(u, item.type)) return u;
        }
    }

    for (const u of [item._ossRemoteUrl, item.originalUrl, item.url]) {
        if (!u || !isOssPublicHttpUrl(u)) continue;
        if (item._globalOssUrlOnly && isHistoryBackupFolderOssUrl(u)) continue;
        if (/\/thumbnails\//i.test(u)) continue;
        if (isVideo) {
            if (isLightboxVideoPlaybackUrl(u)) return normalizeOssPublicHttpUrl(u) || u;
            continue;
        }
        if (/\/images\//i.test(u) || /\/videos\//i.test(u) || /\/Music\//i.test(u)) {
            return normalizeOssPublicHttpUrl(u) || u;
        }
    }

    if (ossOnly || item._globalOssUrlOnly || historyItemSkipsLocalAssetRestore(hi)) {
        if (!isVideo) {
            for (const u of [item._ossRemoteUrl, item.originalUrl, item.url, item._ossThumbnailUrl, item.thumbnailUrl]) {
                if (item._globalOssUrlOnly && u && isHistoryBackupFolderOssUrl(u)) continue;
                const resolved = resolveGlobalOssThumbnailToOriginalUrl(u);
                if (resolved) return resolved;
            }
        }
        // OSS-only：仍无原图时也不要用 thumbnails/ 填满灯箱（留给上层重试 / 报错）
        for (const u of [item._ossRemoteUrl, item.originalUrl, item.url]) {
            if (!u || !isOssPublicHttpUrl(u)) continue;
            if (/\/thumbnails\//i.test(u)) continue;
            if (item._globalOssUrlOnly && isHistoryBackupFolderOssUrl(u)) continue;
            if (isVideo && !isLightboxVideoPlaybackUrl(u)) continue;
            return normalizeOssPublicHttpUrl(u) || u;
        }
        return undefined;
    }
    const candidates = [item.url, item.originalUrl];
    for (const u of candidates) {
        if (!u) continue;
        if (isVideo && !isLightboxVideoPlaybackUrl(u) && !isLightboxDirectPlayableUrl(u, 'video')) {
            continue;
        }
        if (u.startsWith('blob:') || u.startsWith('data:')) return u;
        if (!isOssPublicHttpUrl(u)) return u;
    }
    const tail = item._ossRemoteUrl || item.url || item.originalUrl;
    if (isVideo && !isLightboxVideoPlaybackUrl(tail) && !isLightboxDirectPlayableUrl(tail, 'video')) {
        return undefined;
    }
    return tail ? normalizeOssPublicHttpUrl(tail) : tail;
}

const WHEEL_ZOOM_INTENSITY = 0.0022;
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;
const LIGHTBOX_TOOLBAR_ICON = 15;

function releaseLocalLightboxUrl(url?: string | null) {
    if (url?.startsWith('blob:') && !isManagedLocalObjectUrl(url)) URL.revokeObjectURL(url);
}

/** 初始适应视口时预留上下工具栏与左右空隙（竖图/横图均不贴满） */
function getLightboxFitArea(containerRect: DOMRect, extraBottom = 0): { width: number; height: number } {
    const top = Math.max(72, containerRect.height * 0.14);
    const bottom = Math.max(72 + extraBottom, containerRect.height * 0.14);
    const left = Math.max(32, containerRect.width * 0.06);
    const right = Math.max(32, containerRect.width * 0.06);
    return {
        width: Math.max(64, containerRect.width - left - right),
        height: Math.max(64, containerRect.height - top - bottom),
    };
}

function getLightboxPreviewRect(motion: UploadLightboxMotion, extraBottom = 0): UploadFullscreenRect {
    const area = getLightboxFitArea(new DOMRect(0, 0, window.innerWidth, window.innerHeight), extraBottom);
    const aspect = motion.naturalAspect && motion.naturalAspect > 0
        ? motion.naturalAspect
        : motion.rect.width / Math.max(motion.rect.height, 1);
    const height = Math.min(area.height, area.width / aspect);
    const width = height * aspect;
    return { left: (window.innerWidth - width) / 2, top: (window.innerHeight - height) / 2, width, height };
}

function sniffLightboxImageMime(bytes: Uint8Array): string | null {
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return 'image/png';
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return 'image/jpeg';
    }
    if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
        return 'image/gif';
    }
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return 'image/webp';
    }
    return null;
}

/** 纠正 blob/data 图片 MIME，使浏览器原生「将图像另存为」按真实图片格式保存 */
async function createImageTypedObjectUrlForNativeSave(src: string): Promise<string | null> {
    if (!src.startsWith('blob:') && !src.startsWith('data:')) return null;
    try {
        const response = await fetch(src);
        const blob = await response.blob();
        if (blob.type.startsWith('image/')) return null;

        const buffer = await blob.arrayBuffer();
        const mime = sniffLightboxImageMime(new Uint8Array(buffer));
        if (!mime) return null;

        return URL.createObjectURL(new Blob([buffer], { type: mime }));
    } catch {
        return null;
    }
}

function sniffLightboxVideoMime(bytes: Uint8Array): string | null {
    if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
        return 'video/webm';
    }
    for (let i = 0; i <= bytes.length - 4; i++) {
        if (bytes[i] === 0x66 && bytes[i + 1] === 0x74 && bytes[i + 2] === 0x79 && bytes[i + 3] === 0x70) {
            return 'video/mp4';
        }
    }
    return null;
}

/** 纠正 blob/data 视频 MIME，使浏览器原生「另存为」按视频格式保存（非 .txt） */
async function createVideoTypedObjectUrlForNativeSave(src: string): Promise<string | null> {
    if (!src.startsWith('blob:') && !src.startsWith('data:')) return null;
    try {
        const response = await fetch(src);
        const blob = await response.blob();
        const currentType = (blob.type || '').toLowerCase();
        if (currentType.startsWith('video/')) return null;

        const ab = await blob.arrayBuffer();
        const headLen = Math.min(ab.byteLength, 256);
        const head = new Uint8Array(ab.slice(0, headLen));
        let mime = sniffLightboxVideoMime(head);
        if (!mime && ab.byteLength > 32 * 1024) {
            mime = 'video/mp4';
        }
        if (!mime) return null;

        return URL.createObjectURL(new Blob([ab], { type: mime }));
    } catch {
        return null;
    }
}

const LIGHTBOX_IMAGE_BASE_STYLE: React.CSSProperties = {
    transition: 'none',
    willChange: 'auto',
    imageRendering: 'auto',
    backfaceVisibility: 'visible',
    WebkitBackfaceVisibility: 'visible',
    transformStyle: 'flat',
    WebkitTransformStyle: 'flat',
    transformOrigin: 'center center',
};

/** 屏幕上的圆角。缩放在外层，裁切半径要按 1/scale 写回，放大后仍是 16px。 */
const LIGHTBOX_FRAME_RADIUS_PX = 16;

function paintLightboxImageFrame(
    frame: HTMLElement | null,
    clip: HTMLElement | null,
    scale: number,
    translate: { x: number; y: number },
    rotation: number,
) {
    if (!frame) return;
    const radius = LIGHTBOX_FRAME_RADIUS_PX / Math.max(scale, 0.05);
    frame.style.transform = `translate(${translate.x}px, ${translate.y}px) rotate(${rotation}deg) scale(${scale})`;
    frame.style.borderRadius = `${radius}px`;
    if (!clip) return;
    clip.style.borderRadius = `${radius}px`;
    clip.style.clipPath = `inset(0 round ${radius}px)`;
}

function resolveLightboxDisplayFilename(item: LightboxItem, displayUrl?: string): string {
    if (item.title?.trim()) return item.title.trim();

    const assetId = String(item._assetId || '').trim();
    if (assetId) {
        const manifestName = localCacheManager.getAssetManifestMeta(assetId)?.fileName?.trim();
        if (manifestName) {
            // manifest 多为 local/20260718_xxx.jpg → 只展示真实文件名
            const base = manifestName.replace(/\\/g, '/').split('/').pop() || manifestName;
            return base;
        }
    }

    // prompt 常为本机文件名（拖入 / MJ 切图落盘）；优先于 blob UUID
    const promptName = item.prompt?.trim() || '';
    if (promptName && /\.[a-z0-9]{2,5}$/i.test(promptName) && !/^blob:/i.test(promptName)) {
        return promptName.length > 64 ? `${promptName.slice(0, 64)}…` : promptName;
    }

    const url = displayUrl || item.url || item.originalUrl || '';
    if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('local-asset://')) {
        // blob UUID 不是可读文件名；尝试 assetId / prompt
        if (assetId) {
            const base = assetId.includes('/') || assetId.includes('\\')
                ? assetId.replace(/^.*[/\\]/, '')
                : assetId;
            // 去掉误带进 assetId 的扩展名，再按类型补后缀
            const stem = base.replace(/\.[a-z0-9]{1,8}$/i, '');
            if (stem) {
                return `${stem}.${item.type === 'video' ? 'mp4' : 'jpg'}`;
            }
        }
        if (promptName) {
            return promptName.length > 48 ? `${promptName.slice(0, 48)}…` : promptName;
        }
        return item.type === 'video' ? '本地视频' : '本地图片';
    }

    if (url) {
        try {
            // asset.localhost / Windows 路径：取真实文件名
            const decoded = decodeURIComponent(url).replace(/\s+_?[a-z0-9]+\.[a-z0-9]+$/i, '');
            const slashParts = decoded.replace(/\\/g, '/').split('/');
            let name = slashParts[slashParts.length - 1] || '';
            name = name.split('?')[0];
            // 清理误拼接：xxx.jpg _png.jpg
            name = name.replace(/\s+_?[a-z0-9]+\.[a-z0-9]+$/i, '').trim();
            if (name && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(name)) {
                return name;
            }
            const path = new URL(url, 'http://local').pathname;
            const fromPath = path.split('/').pop();
            if (fromPath) {
                const n = decodeURIComponent(fromPath.split('?')[0])
                    .replace(/\s+_?[a-z0-9]+\.[a-z0-9]+$/i, '')
                    .trim();
                if (n && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(n)) return n;
            }
        } catch {
            const tail = url.split('/').pop();
            if (tail) {
                const n = tail.split('?')[0].replace(/\s+_?[a-z0-9]+\.[a-z0-9]+$/i, '').trim();
                if (n && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(n)) return n;
            }
        }
    }

    if (promptName) {
        return promptName.length > 48 ? `${promptName.slice(0, 48)}…` : promptName;
    }
    return '未命名';
}

function formatLightboxFileSize(bytes: number | null | undefined): string {
    if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readNodeLayoutWidth(nodeId: string): number {
    const node = document.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
    return node instanceof HTMLElement ? node.offsetWidth : 0;
}

/** 飞回节点的那张图：圆角写在未缩放的内层，收回时按节点圆角放大本地半径，避免缩完变成方角。 */
function FlybackImage({
    src,
    nodeId,
    origin,
    dest,
    expanded,
    durationMs,
    animate,
    fast = false,
}: {
    src: string;
    nodeId: string;
    origin: UploadFullscreenRect;
    dest: UploadFullscreenRect;
    expanded: boolean;
    durationMs: number;
    animate: boolean;
    fast?: boolean;
}) {
    useUiLanguage();
    const radius = fast ? LIGHTBOX_NODE_CORNER_PX : lightboxFlyLocalRadius(expanded, origin.width, dest.width, readNodeLayoutWidth(nodeId));
    const ease = animate ? `${durationMs}ms ${UPLOAD_LIGHTBOX_MOTION_EASE}` : 'none';
    return (
        <div
            className="absolute z-30"
            onClick={event => event.stopPropagation()}
            style={{
                left: dest.left,
                top: dest.top,
                width: dest.width,
                height: dest.height,
                transformOrigin: 'top left',
                transform: expanded ? 'none' : lightboxFlipCss(lightboxFlipFromOrigin(origin, dest)),
                transition: animate ? `transform ${ease}` : 'none',
                willChange: 'transform',
            }}
        >
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    overflow: 'hidden',
                    borderRadius: radius,
                    ...(fast ? undefined : {
                        clipPath: `inset(0 round ${radius}px)`,
                        transition: animate ? `border-radius ${ease}, clip-path ${ease}` : 'none',
                    }),
                }}
            >
                <img src={src} alt="" draggable={false} decoding="async" className="block h-full w-full object-cover" />
            </div>
        </div>
    );
}

function LightboxIconButton({
    label,
    onClick,
    children,
}: {
    label: string;
    onClick?: (e: React.MouseEvent) => void;
    children: React.ReactNode;
}) {
    useUiLanguage();
    const [hover, setHover] = useState(false);
    return (
        <button
            type="button"
            className="sketch-lightbox-icon-btn"
            onClick={onClick}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            aria-label={label}
        >
            {children}
            {hover ? <span className="sketch-lightbox-tooltip">{label}</span> : null}
        </button>
    );
}

function resolveLightboxDimensions(
    item: LightboxItem,
    imageCssSize: { width: number; height: number } | null
): string {
    const w = item.width || imageCssSize?.width;
    const h = item.height || imageCssSize?.height;
    if (w && h) return `${w} × ${h}`;
    return '';
}

/** Vidu 等 S3 直链带 attachment，灯箱内用 blob URL 才能内联播放 */
function isViduStyleVideoUrl(url: string | null | undefined): boolean {
    if (!url || typeof url !== 'string') return false;
    const u = url.toLowerCase();
    return (u.includes('prod-ss-vidu') || (u.includes('s3') && u.includes('amazonaws'))) && (u.includes('.mp4') || u.includes('/video'));
}

function isAliyunOssMediaUrl(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    return isOssPublicHttpUrl(u) && /aliyuncs\.com/i.test(u);
}

export interface LightboxItem {
    id?: string;
    type: 'image' | 'video' | 'audio' | '3d';
    url?: string;
    originalUrl?: string;
    prompt?: string;
    width?: number;
    height?: number;
    modelName?: string;
    mjImages?: string[];
    mjThumbnails?: string[];
    selectedMjImageIndex?: number;
    initialViewMode?: 'single' | 'grid';
    title?: string;
    time?: string;
    status?: 'generating' | 'completed' | 'failed';
    errorMsg?: string;
    progress?: number;
    ratio?: string;
    /** 历史项 / 预览：用于复制时走本地 assetStore，不 fetch 远程 */
    _assetId?: string;
    _mjAssetIds?: string[];
    fallbackAssetId?: string;
    /** MJ 拆图等场景：保持 display URL，不回溯到整图原图 */
    preferDisplayUrls?: boolean;
    /** 演示播放列表：与 mjImages 槽位对齐的媒体类型（图/视频混排） */
    mjMediaTypes?: Array<'image' | 'video'>;
    /** 全局 OSS 原图 HTTPS 地址（灯箱复制 / 云端标识） */
    _ossRemoteUrl?: string;
    /** 列表封面 OSS HTTPS（灯箱从缩略反推原图） */
    _ossThumbnailUrl?: string;
    /** 历史项来源节点，复制提示词时回查画布 */
    sourceNodeId?: string;
    positivePrompt?: string;
    _globalOssUrlOnly?: boolean;
    ossUploaded?: boolean;
    /** App 正在从磁盘/画布异步解析公网链 */
    _ossLightboxPending?: boolean;
    /** 列表/节点封面（视频灯箱 poster） */
    thumbnailUrl?: string;
    videoPosterUrl?: string;
    clipStartSec?: number;
    clipEndSec?: number;
}

function getLightboxSlotMediaType(
    item: LightboxItem | null | undefined,
    index: number,
): LightboxItem['type'] {
    const types = item?.mjMediaTypes;
    if (types && types.length > 0) {
        const t = types[Math.max(0, Math.min(index, types.length - 1))];
        if (t === 'image' || t === 'video' || t === 'audio') return t;
    }
    return item?.type || 'image';
}

interface LightboxProps {
    item: LightboxItem | null;
    onClose: () => void;
    onNavigate?: (index: number) => void;
    onSendToCanvas?: (imageUrls: string[]) => void;
    showPromptCopy?: boolean;
    openingMotion?: UploadLightboxMotion | null;
    quickOpen?: boolean;
    /** Use a crisp translucent scrim without fullscreen or nested pill backdrop blur for 60fps open/close. */
    fastBackdrop?: boolean;
    skipOpeningAnimation?: boolean;
    isCanvasFullscreen?: boolean;
    canvasContainerRef?: React.RefObject<HTMLDivElement>;
    toastLoading?: (message: string) => string;
    toastSuccess?: (message: string, duration?: number) => void;
    toastError?: (message: string, duration?: number) => void;
    removeToast?: (id: string) => void;
    /** 灯箱外还有底部控件时加大下边距，避免竖图压住它 */
    fitBottomExtra?: number;
}

function LightboxInner({
    item,
    onClose,
    onNavigate,
    onSendToCanvas,
    showPromptCopy = true,
    openingMotion,
    quickOpen = false,
    fastBackdrop = false,
    skipOpeningAnimation = false,
    isCanvasFullscreen = false,
    canvasContainerRef,
    toastLoading,
    toastSuccess,
    toastError,
    removeToast,
    fitBottomExtra = 0,
}: LightboxProps) {
    useUiLanguage();
    const itemRef = useRef<LightboxItem | null>(item);

    // 视图模式
    const [viewMode, setViewMode] = useState<'grid' | 'single'>('single');
    const [selectedIndex, setSelectedIndex] = useState(item?.selectedMjImageIndex ?? 0);
    const openingIndexRef = useRef(selectedIndex);
    const currentMediaType = getLightboxSlotMediaType(item, selectedIndex);
    const isDemoPlaylist = Array.isArray(item?.mjMediaTypes) && (item?.mjMediaTypes?.length || 0) > 0;
    const isCarousel = isDemoPlaylist || (item?.type === 'image' && (item.mjImages?.length || 0) > 1);
    const selectedIndexRef = useRef(selectedIndex);
    selectedIndexRef.current = selectedIndex;
    const preloadedSlidesRef = useRef(new Map<string, { image: HTMLImageElement; ready: boolean }>());
    const slideRequestRef = useRef(0);
    const playlistWheelLockRef = useRef(0);

    // 多选状态
    const [selectedGridIndices, setSelectedGridIndices] = useState<number[]>([]);
    const [lastClickedIndex, setLastClickedIndex] = useState<number | null>(null);

    // 点击计数器（用于区分单击和双击）
    const clickCountRef = useRef(0);
    const clickTimerRef = useRef<NodeJS.Timeout | null>(null);

    // 网格多选右键菜单；单图/视频不拦截，交给浏览器/WebView2 原生媒体菜单
    // （元素带 data-native-context-menu="media"，供 Tauri 注入脚本放行）
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

    // 大图缩放与平移（仅单图/图片类型）
    const [scale, setScale] = useState(1);
    const [translate, setTranslate] = useState({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const [imageCssSize, setImageCssSize] = useState<{ width: number; height: number } | null>(null);
    const [fitScale, setFitScale] = useState(1);
    const [viewReady, setViewReady] = useState(false);
    /** 视频灯箱：按像素居中适配（对齐图片 fit），非平铺满屏 */
    const [videoFrameSize, setVideoFrameSize] = useState<{ width: number; height: number } | null>(null);
    const [videoNaturalSize, setVideoNaturalSize] = useState<{ width: number; height: number } | null>(null);
    const videoNaturalSizeRef = useRef(videoNaturalSize);
    videoNaturalSizeRef.current = videoNaturalSize;
    const [recoveredImageUrl, setRecoveredImageUrl] = useState<string | undefined>();
    const imgRecoverAttemptRef = useRef(false);
    /** 避免「加载失败」态随父组件重渲染刷屏 */
    const lightboxFailDiagLoggedRef = useRef<string | null>(null);
    const [hudVisible, setHudVisible] = useState(false);
    const [rotation, setRotation] = useState(0);
    const [fileSizeBytes, setFileSizeBytes] = useState<number | null>(null);
    const [infoOpen, setInfoOpen] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);
    const [hideMediaHostingDomain, setHideMediaHostingDomain] = useState(isMediaHostingPublicUrlHidden);
    const rotationRef = useRef(0);
    const panStartRef = useRef({ x: 0, y: 0, translateX: 0, translateY: 0 });
    const imagePressStartedRef = useRef(false);
    const panTargetRef = useRef({ x: 0, y: 0 });
    const imageZoomContainerRef = useRef<HTMLDivElement | null>(null);
    const carouselRef = useRef<HTMLDivElement>(null);
    const imageFrameRef = useRef<HTMLDivElement>(null);
    const imageClipRef = useRef<HTMLDivElement>(null);
    const imageElementRef = useRef<HTMLImageElement>(null);
    const [initialMotion] = useState<UploadLightboxMotion | null>(() =>
        item?.type === 'image' || item?.type === 'video'
            ? openingMotion ?? resolveUploadLightboxMotion(item?.id)
            : null,
    );
    const lightboxMotionRef = useRef(initialMotion);
    const fastScrim = fastBackdrop || initialMotion?.backdropBlur === false;
    const motionBackdropStyle = fastScrim
        ? { backdropFilter: 'none', WebkitBackdropFilter: 'none', background: 'var(--sketch-lb-fast-overlay, rgba(10, 10, 12, 0.86))' }
        : undefined;
    const realCloseRef = useRef(onClose);
    realCloseRef.current = onClose;
    const [flyPhase, setFlyPhase] = useState<'enter' | 'show' | 'exit'>(
        lightboxMotionRef.current && !skipOpeningAnimation ? 'enter' : 'show',
    );
    const [flyDest, setFlyDest] = useState<UploadFullscreenRect | null>(() => initialMotion ? getLightboxPreviewRect(initialMotion, fitBottomExtra) : null);
    const [flyOn, setFlyOn] = useState(skipOpeningAnimation);
    const openingDuration = quickOpen ? 160 : UPLOAD_LIGHTBOX_MOTION_MS;
    const exitStartedRef = useRef(false);
    const exitOriginRef = useRef<UploadFullscreenRect | null>(null);
    const zoomWheelHandlerRef = useRef<((e: WheelEvent) => void) | null>(null);
    const currentScaleRef = useRef(1);
    const hasImageScaleRef = useRef(false);
    const currentTranslateRef = useRef({ x: 0, y: 0 });
    const hudTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const wheelSyncTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const lastTransformRef = useRef({ scale: 1, x: 0, y: 0 });
    const wheelRafIdRef = useRef<number | null>(null);
    const pendingWheelEventRef = useRef<{ clientX: number; clientY: number; deltaY: number } | null>(null);
    /** 多图翻页：预存缩放比例，在 img remount 的 layout 阶段先套上，避免原图像素尺寸闪一帧 */
    const pendingSlotFitRef = useRef<{
        scale: number;
        width: number;
        height: number;
    } | null>(null);

    const lightboxAssetIds = useMemo(() => {
        const ids = [item?._assetId, ...(item?._mjAssetIds || [])].filter(Boolean) as string[];
        return [...new Set(ids)];
    }, [item?._assetId, item?._mjAssetIds]);

    const pickedLoadUrl = pickLightboxLoadUrl(item);
    const initialLoadUrl = isSafeMediaElementSrc(pickedLoadUrl) ? pickedLoadUrl : undefined;
    /** 已在打开灯箱前解析出 blob/data/本地视频，直传播放器，避免 useLazyContent / OSS 冷读二次阻塞 */
    const sessionResolvedBlobUrl = useMemo(() => {
        if (!item) return undefined;
        // 紧凑节点 OSS 双击：preferDisplayUrls + images/videos HTTPS → 直连，不冷读整图进堆
        const cloudImage = item.type === 'image' && item._globalOssUrlOnly;
        if (item.preferDisplayUrls || cloudImage) {
            for (const u of [item.url, item.originalUrl, item._ossRemoteUrl]) {
                const bare = toHistoryOssBareOriginalUrl(u) || u;
                if (isPreferDisplayOssHttpsOriginal(bare, item.type)) return bare!;
                if (!cloudImage && isLightboxDirectPlayableUrl(bare, item.type)) return bare!;
            }
        }
        if (item._globalOssUrlOnly) return undefined;
        if (isLocalAssetLightboxUrl(item.url)) return undefined;
        // 本地 manifest 原图 blob：已是原图则直接展示，勿再等异步读盘
        if (item.type === 'image' && item._assetId) {
            for (const u of [item.url, item.originalUrl]) {
                if (isLocalCacheOriginalBlobUrl(u, item._assetId)) return u;
            }
            return undefined;
        }
        for (const u of [item.url, item.originalUrl]) {
            if (isLightboxDirectPlayableUrl(u, item.type)) return u;
        }
        return undefined;
    }, [item?.type, item?.url, item?.originalUrl, item?._globalOssUrlOnly, item?._assetId, item?.preferDisplayUrls, item?._ossRemoteUrl]);
    const preferOssOnlyLightbox = Boolean(
        item?._globalOssUrlOnly ||
            isHistoryLightboxOssOnlyMode(item as HistoryItem) ||
            (item?._ossRemoteUrl && !item?._assetId) ||
            (item && !item._assetId && historyItemSkipsLocalAssetRestore(item as HistoryItem))
    );
    const [ossResolvedUrl, setOssResolvedUrl] = useState<string | undefined>();
    const [ossResolvePending, setOssResolvePending] = useState(false);
    const [ossResolveAttempted, setOssResolveAttempted] = useState(false);
    const [localOriginalUrl, setLocalOriginalUrl] = useState<string | undefined>();
    const [localOriginalAssetId, setLocalOriginalAssetId] = useState<string | undefined>();
    const [localOriginalPending, setLocalOriginalPending] = useState(false);
    const [localOriginalTriedAssetId, setLocalOriginalTriedAssetId] = useState<string | undefined>();
    const [localMjOriginalUrls, setLocalMjOriginalUrls] = useState<string[] | undefined>();

    useEffect(() => {
        setLocalOriginalUrl(undefined);
        setLocalOriginalAssetId(undefined);
        if (
            !item ||
            (item.type !== 'image' && item.type !== 'video') ||
            !item._assetId ||
            item._globalOssUrlOnly ||
            isHistoryLightboxOssOnlyMode(item as HistoryItem) ||
            (item.type === 'image' && item.preferDisplayUrls) ||
            sessionResolvedBlobUrl
        ) {
            setLocalOriginalPending(false);
            return;
        }

        const preResolved = [item.url, item.originalUrl].find((u) =>
            isLocalCacheOriginalBlobUrl(u, item._assetId),
        );
        if (preResolved) {
            setLocalOriginalUrl(preResolved);
            setLocalOriginalAssetId(item._assetId);
            setLocalOriginalPending(false);
            setLocalOriginalTriedAssetId(item._assetId);
            return;
        }

        setLocalOriginalPending(true);
        let cancelled = false;
        (async () => {
            try {
                const {
                    readLocalCacheManifestAssetAsUrl,
                    readLocalOriginalAssetBlob,
                    readLocalOriginalAssetAsUrl,
                    readPreviewWindowAssetOriginalUrl,
                    resolveInputImageNodeLightboxUrl,
                } = await import('../../utils/historyLocalAssetResolve');
                const remoteHint =
                    item.originalUrl &&
                    !isLocalAssetLightboxUrl(item.originalUrl) &&
                    !item.originalUrl.startsWith('blob:')
                        ? item.originalUrl
                        : undefined;
                // 本地图片灯箱用 Blob URL，避免 asset.localhost 对刚落盘/已迁移路径返回 500。
                // 视频仍走 convertFileSrc，禁止把整段视频读入 WebView 内存。
                let localImageBlob =
                    item.type === 'image'
                        ? await readLocalOriginalAssetBlob(item._assetId!, remoteHint, { allowPreviewFallback: false })
                        : null;
                if (!localImageBlob && item.type === 'image' && item.fallbackAssetId && item.fallbackAssetId !== item._assetId) {
                    localImageBlob = await readLocalOriginalAssetBlob(item.fallbackAssetId, undefined, { allowPreviewFallback: false });
                }
                if (cancelled) return;
                const manifestUrl = localImageBlob?.size ? null : await readLocalCacheManifestAssetAsUrl(item._assetId!);
                let u: string | null =
                    (localImageBlob?.size ? URL.createObjectURL(localImageBlob) : null) ||
                    (item.type === 'image' && isTauriLocalOriginalImageUrl(manifestUrl)
                        ? null
                        : manifestUrl) ||
                    (item.type === 'video'
                        ? await readLocalOriginalAssetAsUrl(item._assetId!, remoteHint)
                        : null);
                if (!u && item.type === 'image') {
                    const candidate =
                        (await resolveInputImageNodeLightboxUrl(
                            item._assetId!,
                            item.url && !isLocalAssetLightboxUrl(item.url) ? item.url : undefined
                        )) ||
                        (await readLocalOriginalAssetAsUrl(item._assetId!, remoteHint));
                    if (candidate && !isTauriLocalOriginalImageUrl(candidate)) u = candidate;
                }
                if (!u && item.type === 'image') {
                    const candidate =
                        (await readPreviewWindowAssetOriginalUrl(item._assetId!, item.url)) ??
                        null;
                    if (candidate && !isTauriLocalOriginalImageUrl(candidate)) u = candidate;
                }
                // 历史旧记录可能只按 history id 留存原图；打开后继续尝试，勿阻塞双击反馈。
                if (!u && item.type === 'image' && !item.mjImages?.length && item.id && item.id !== item._assetId) {
                    const fallback = await readLocalOriginalAssetBlob(item.id, remoteHint);
                    if (fallback?.size) u = URL.createObjectURL(fallback);
                }
                if (cancelled) releaseLocalLightboxUrl(u);
                else if (u) {
                    setLocalOriginalUrl(u);
                    setLocalOriginalAssetId(item._assetId);
                }
            } catch {
                /* ignore */
            } finally {
                if (!cancelled) {
                    setLocalOriginalPending(false);
                    setLocalOriginalTriedAssetId(item._assetId);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [item?.id, item?.type, item?._assetId, item?.fallbackAssetId, item?.url, item?.originalUrl, item?._globalOssUrlOnly, item?.preferDisplayUrls, sessionResolvedBlobUrl]);

    const openingLocalAssetId = isLocalAssetLightboxUrl(item?.url) ? item?._assetId : undefined;
    useEffect(() => {
        setLocalMjOriginalUrls(undefined);
        // 固定槽位数组：空 assetId 保留为空，禁止 filter 后 1~4 槽错位。
        const mjIds = item?._mjAssetIds || [];
        if (
            !item ||
            item.type !== 'image' ||
            !mjIds.some(Boolean) ||
            item._globalOssUrlOnly ||
            item.preferDisplayUrls ||
            isHistoryLightboxOssOnlyMode(item as HistoryItem)
        ) {
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const {
                    readLocalOriginalAssetBlob,
                    readLocalOriginalAssetAsUrl,
                    resolveInputImageNodeLightboxUrl,
                } = await import('../../utils/historyLocalAssetResolve');
                const thumbList = item?.mjImages || [];
                const urls = await Promise.all(
                    mjIds.map(async (assetId, idx) => {
                        // 当前打开的本地结果已由单图读取流程负责。
                        if (!assetId || assetId === openingLocalAssetId) return '';
                        try {
                            // MJ 分图优先读 Blob URL。节点/历史里残留的 images/ convertFileSrc
                            // 可能对应尚未完成或已迁移文件，直接挂 DOM 会连续产生 500。
                            const originalBlob = await readLocalOriginalAssetBlob(assetId, undefined, { allowPreviewFallback: false });
                            if (cancelled) return '';
                            if (originalBlob?.size) return URL.createObjectURL(originalBlob);
                            const fromNode = await resolveInputImageNodeLightboxUrl(
                                assetId,
                                thumbList[idx],
                            );
                            if (fromNode && !isTauriLocalOriginalImageUrl(fromNode)) return fromNode;
                            const fromLocal = await readLocalOriginalAssetAsUrl(assetId);
                            if (fromLocal && !isTauriLocalOriginalImageUrl(fromLocal)) return fromLocal;
                            return '';
                        } catch {
                            return '';
                        }
                    }),
                );
                if (cancelled) urls.forEach(releaseLocalLightboxUrl);
                else setLocalMjOriginalUrls(urls);
            } catch {
                if (!cancelled) setLocalMjOriginalUrls(undefined);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [item?.id, item?.type, item?._mjAssetIds, item?._globalOssUrlOnly, item?.preferDisplayUrls, openingLocalAssetId]);

    useEffect(() => {
        const urls = localMjOriginalUrls;
        return () => urls?.forEach(releaseLocalLightboxUrl);
    }, [localMjOriginalUrls]);

    useEffect(() => {
        setOssResolvedUrl(undefined);
        setOssResolvePending(false);
        setOssResolveAttempted(false);
        if (!item || item._ossLightboxPending || (item.type !== 'image' && item.type !== 'video' && item.type !== 'audio')) return;
        const candidate = initialLoadUrl;
        const hi = item as HistoryItem;
        if (!candidate || !isOssPublicHttpUrl(candidate)) {
            setOssResolveAttempted(true);
            return;
        }

        let cancelled = false;
        const ossDownloadTimeoutMs =
            item.type === 'video' ? 300000 : item.type === 'audio' ? 120000 : undefined;

        // 全局 OSS images/videos HTTPS：直接作 <img src>，禁止冷读成 blob。
        // 否则浏览器原生「复制图像链接」只会抄到 blob:，且 MemoryMonitor 回收后裂图。
        const preferHttpsDirectDisplay =
            !!candidate &&
            isPreferDisplayOssHttpsOriginal(candidate, item.type) &&
            (item.preferDisplayUrls === true ||
                item._globalOssUrlOnly === true ||
                isHistoryLightboxOssOnlyMode(hi) ||
                historyItemSkipsLocalAssetRestore(hi));

        const needsOssColdRead =
            !preferHttpsDirectDisplay &&
            (isHistoryLightboxOssOnlyMode(hi) ||
                item._globalOssUrlOnly ||
                historyItemSkipsLocalAssetRestore(hi) ||
                Boolean(
                    item._ossRemoteUrl &&
                        isOssPublicHttpUrl(item._ossRemoteUrl) &&
                        !/\/thumbnails\//i.test(item._ossRemoteUrl)
                ) ||
                (candidate &&
                    /\/(images|videos|Music)\//i.test(candidate) &&
                    !/\/thumbnails\//i.test(candidate)));

        if (preferHttpsDirectDisplay) {
            setOssResolveAttempted(true);
            return;
        }

        if (needsOssColdRead) {
            setOssResolvePending(true);
            void (async () => {
                try {
                    const { resolveOssPublicUrlForDisplay } = await import(
                        '../../utils/ossUrlLocalCache'
                    );
                    const ossOnlyMode =
                        item._globalOssUrlOnly || isHistoryLightboxOssOnlyMode(hi);
                    // OSS-only 模式下，item.id 这个 assetId 在 IDB / 本地缓存里多半被列表展示路径
                    // 写过 256px 缩略图 blob；resolveBlobFromAssetIdHints 不区分 URL，会把缩略图
                    // 当原图返回。这里强制不传 assetId 提示，让解析按精确 remoteUrl 取或出网下载。
                    const resolved = await resolveOssPublicUrlForDisplay(candidate, {
                        assetId: ossOnlyMode ? undefined : item.id,
                        downloadTimeoutMs: ossDownloadTimeoutMs,
                        skipPersist: ossOnlyMode,
                    });
                    if (
                        !cancelled &&
                        resolved &&
                        (resolved.startsWith('blob:') || resolved.startsWith('data:'))
                    ) {
                        setOssResolvedUrl(resolved);
                    }
                } catch (e) {
                    console.warn('[Lightbox] 全局 OSS 媒体映射失败:', e);
                } finally {
                    if (!cancelled) {
                        setOssResolvePending(false);
                        setOssResolveAttempted(true);
                    }
                }
            })();
            return () => {
                cancelled = true;
            };
        }

        (async () => {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                await assetStore.init();
                for (const id of lightboxAssetIds) {
                    const u = await assetStore.getAssetUrl(id);
                    if (u && !isOssPublicHttpUrl(u) && !cancelled) {
                        setOssResolvedUrl(u);
                        return;
                    }
                }
                if (item.ossUploaded && isTauriEnvironment() && !item._globalOssUrlOnly) {
                    const oss = await coldReadHistoryItemFromOss(item as HistoryItem, {});
                    if (oss.mainUrl && !cancelled) {
                        setOssResolvedUrl(oss.mainUrl);
                    }
                }
            } catch (e) {
                console.warn('[Lightbox] OSS/本地回落失败:', e);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [item?.id, item?.type, item?.ossUploaded, item?._ossLightboxPending, initialLoadUrl, lightboxAssetIds, item?._globalOssUrlOnly, item?._ossRemoteUrl]);

    useEffect(() => {
        const u = ossResolvedUrl;
        return () => {
            if (!u?.startsWith('blob:')) return;
            void import('../../utils/ossUrlLocalCache').then(({ releaseOssDisplayUrl }) => {
                releaseOssDisplayUrl(u);
            });
        };
    }, [ossResolvedUrl]);

    useEffect(() => {
        const u = localOriginalUrl;
        return () => releaseLocalLightboxUrl(u);
    }, [localOriginalUrl]);

    const currentLocalOriginalUrl = localOriginalAssetId === item?._assetId ? localOriginalUrl : undefined;
    // 本地缓存里读不到这个 assetId（试过且失败）：放弃 local-asset 协议，让 rawUrl 落到 originalUrl/initialLoadUrl，
    // 否则 isLoading 永远卡在 (loadByLocalAssetIdOnly && !localAssetDisplayReady) → 灯箱「转圈圈」永不退出。
    const localAssetReadFailed =
        Boolean(item?._assetId) &&
        localOriginalTriedAssetId === item?._assetId &&
        !currentLocalOriginalUrl;
    const loadByLocalAssetIdOnly = Boolean(
        item?._assetId &&
            (item?.type === 'image' || item?.type === 'video') &&
            !item._globalOssUrlOnly &&
            !isHistoryLightboxOssOnlyMode(item as HistoryItem) &&
            !(item.type === 'image' && item.preferDisplayUrls) &&
            isLocalAssetLightboxUrl(item.url) &&
            !localAssetReadFailed,
    );
    const localAssetDisplayReady =
        !loadByLocalAssetIdOnly ||
        (Boolean(item?._assetId) &&
            localOriginalAssetId === item?._assetId &&
            Boolean(currentLocalOriginalUrl));
    const shouldWaitForLocalOriginal =
        loadByLocalAssetIdOnly &&
        !localAssetDisplayReady &&
        localOriginalTriedAssetId !== item?._assetId;
    const ossHttpsFallback =
        preferOssOnlyLightbox &&
        !ossResolvedUrl &&
        ossResolveAttempted &&
        initialLoadUrl &&
        isOssPublicHttpUrl(initialLoadUrl) &&
        !/\/thumbnails\//i.test(initialLoadUrl)
            ? initialLoadUrl
            : undefined;
    // local-asset 读不到时，使用 originalUrl 作为兜底；originalUrl 由 buildCompactGenNodeLightboxPayload
    // 在已知本地可能失败时预建 dataUrl→blob URL，确保有可显示的最终 URL。
    const localFailedFallbackUrl = localAssetReadFailed
        ? item?.originalUrl && item.originalUrl !== item.url ? item.originalUrl : undefined
        : undefined;
    const preferHttpsImgSrc =
        item?.preferDisplayUrls === true ||
        (preferOssOnlyLightbox &&
            !!initialLoadUrl &&
            isPreferDisplayOssHttpsOriginal(initialLoadUrl, item?.type));
    const rawUrl =
        currentLocalOriginalUrl ||
        (preferHttpsImgSrc ? undefined : sessionResolvedBlobUrl) ||
        localFailedFallbackUrl ||
        (loadByLocalAssetIdOnly || shouldWaitForLocalOriginal || localOriginalPending
            ? undefined
            : preferOssOnlyLightbox
              ? (preferHttpsImgSrc
                    ? initialLoadUrl || ossResolvedUrl || ossHttpsFallback
                    : ossResolvedUrl || ossHttpsFallback || initialLoadUrl)
              : ossResolvedUrl || initialLoadUrl);
    const useDirectOssInLightbox = Boolean(
        rawUrl &&
            isOssPublicHttpUrl(rawUrl) &&
            !rawUrl.startsWith('blob:') &&
            !rawUrl.startsWith('data:') &&
            (preferOssOnlyLightbox ||
                item?.preferDisplayUrls ||
                /\/thumbnails\//i.test(rawUrl))
    );
    const directLocalOriginalUrl =
        sessionResolvedBlobUrl ||
        (item?._assetId &&
        rawUrl?.startsWith('blob:') &&
        !item._globalOssUrlOnly &&
        !item.preferDisplayUrls
            ? rawUrl
            : undefined);
    const lazyLightboxSourceUrl = sessionResolvedBlobUrl ? undefined : rawUrl;
    const { content: loadedUrl, isLoading: isUrlLoading, hasError: urlHasError } = useLazyContent(lazyLightboxSourceUrl, {
        useOriginal: true,
        allowSessionBlob: Boolean(lazyLightboxSourceUrl?.startsWith('blob:')),
        blobRecoveryAssetIds:
            sessionResolvedBlobUrl || preferOssOnlyLightbox ? undefined : lightboxAssetIds,
        allowDirectOssUrl: useDirectOssInLightbox,
    });

    const mjImages = useMemo(() => {
        const base = item?.mjImages || [];
        // OSS URL 模式：禁止用本地 preview_-list.webp 覆盖 mjImages 里的 images/ 原图
        if (preferOssOnlyLightbox || item?.preferDisplayUrls || item?._globalOssUrlOnly) {
            return base;
        }
        const resolvingFromLocalAssets =
            item?.type === 'image' &&
            !item?._globalOssUrlOnly &&
            !item?.preferDisplayUrls &&
            item?._mjAssetIds?.some(Boolean);
        // 本地分图原图解析完成前不要把历史遗留的 asset.localhost/images URL
        // 交给 useLazyContents，否则四个失效地址会被并发、重复请求。
        if (resolvingFromLocalAssets) {
            return base.map((url, idx) => {
                const id = item?._mjAssetIds?.[idx];
                if (!id) return url;
                if (id === openingLocalAssetId) return currentLocalOriginalUrl || (localAssetReadFailed ? url : '');
                return localMjOriginalUrls?.[idx] || (localMjOriginalUrls && isSafeMediaElementSrc(url) && !isTauriAssetProtocolUrl(url) ? url : '');
            });
        }
        if (!localMjOriginalUrls?.length) return base;
        return base.map((url, idx) => localMjOriginalUrls[idx] || url);
    }, [
        item?.mjImages,
        item?.preferDisplayUrls,
        item?._globalOssUrlOnly,
        item?._mjAssetIds,
        localMjOriginalUrls,
        preferOssOnlyLightbox,
        openingLocalAssetId,
        currentLocalOriginalUrl,
        localAssetReadFailed,
    ]);
    const mjLoadIndices = useMemo(() => {
        if (mjImages.length <= 1) return undefined;
        const len = mjImages.length;
        const indices = new Set<number>();
        for (let d = -1; d <= 1; d++) {
            indices.add((selectedIndex + d + len) % len);
        }
        return [...indices].sort((a, b) => a - b);
    }, [mjImages.length, selectedIndex]);
    const lazyMjImages = useLazyContents(mjImages, {
        useOriginal: true,
        allowSessionBlob: true,
        // 【M4】OSS-only / preferDisplayUrls：MJ 槽位展示层走 HTTPS 直链（rawDisplayUrl），
        // 这里再下载全尺寸原图为 blob 只会双请求 + 常驻内存；直连后浏览器走 HTTP 缓存。
        allowDirectOssUrl:
            preferOssOnlyLightbox || item?.preferDisplayUrls || item?._globalOssUrlOnly === true,
        blobRecoveryAssetIds: preferOssOnlyLightbox ? undefined : lightboxAssetIds,
        loadOnlyIndices: mjLoadIndices,
    });
    // 保留槽位对齐：勿 filter(Boolean)，否则 selectedIndex 会指错图
    const loadedMjImages = useMemo(
        () => lazyMjImages.map((r) => (r.content && String(r.content).trim()) || ''),
        [lazyMjImages],
    );
    const isMjImagesLoading = isCarousel
        ? Boolean(lazyMjImages[selectedIndex]?.isLoading)
        : lazyMjImages.some((r) => r.isLoading);

    const rawDisplayUrl = useMemo(() => {
        if (!item) return undefined;
        const externalOriginal = externalLightboxImageUrl(item);
        if (externalOriginal) return externalOriginal;
        // 演示播放列表：槽位 URL 已是可播原图/视频，勿按 item.type 走 MJ/OSS 愈合
        if (Array.isArray(item.mjMediaTypes) && item.mjMediaTypes.length > 0) {
            const slot =
                String(loadedMjImages[selectedIndex] || '').trim() ||
                String(item.mjImages?.[selectedIndex] || '').trim();
            if (slot) return slot;
        }
        const hi = item as HistoryItem;
        const hasMjSlots = Array.isArray(item.mjImages) && item.mjImages.length > 1;
        /** 只接受 images/ 裸原图；拒绝 thumbnails/、-list.webp、x-oss-process 列表封面 */
        const asOssOriginalHttps = (raw: string | undefined | null): string => {
            const u = String(raw || '').trim();
            if (!u) return '';
            const upgraded =
                toHistoryOssBareOriginalUrl(u) ||
                resolveGlobalOssThumbnailToOriginalUrl(u) ||
                '';
            const candidate = upgraded || u;
            if (isPreferDisplayOssHttpsOriginal(candidate, item.type)) return candidate;
            return '';
        };
        // MJ 多图槽位原图（切宫格后的单张），禁止回落到复合图 / 列表缩略图
        const mjSlotHttps = (() => {
            if (!hasMjSlots) return '';
            // OSS 模式禁止用 localMjOriginalUrls（可能是本地 preview_-list）
            if (!(item.preferDisplayUrls || item._globalOssUrlOnly || preferOssOnlyLightbox)) {
                const fromLocal = asOssOriginalHttps(localMjOriginalUrls?.[selectedIndex]);
                if (fromLocal) return fromLocal;
            }
            const fromPick =
                asOssOriginalHttps(pickHistoryMjSlotOriginalUrl(hi, selectedIndex)) ||
                asOssOriginalHttps(item.mjImages?.[selectedIndex]);
            if (fromPick) return fromPick;
            // loadedMjImages 常为列表缩略图，OSS 灯箱绝不采用
            return '';
        })();

        // 全局 OSS：优先 HTTPS 原图作 img src（原生右键「复制图像链接」才能抄到公网链）
        if (item.preferDisplayUrls || item._globalOssUrlOnly || preferOssOnlyLightbox) {
            // 四宫格必须按 selectedIndex 取分图原图；禁止 thumbnails/-list.webp
            if (mjSlotHttps) return mjSlotHttps;
            if (hasMjSlots) {
                const slot = item.mjImages?.[selectedIndex];
                if (!preferOssOnlyLightbox && isSafeMediaElementSrc(slot) && isPreferDisplayLocalDirectUrl(slot, 'image') && !isTauriLocalPreviewDisplayUrl(slot)) return slot;
                // 批量管理/历史入口会把当前选中槽位同时写入这三个标量字段。
                // 刷新后 mjImages 某槽可能尚未 heal，但这三个字段一致时就是明确的当前原图，
                // 可以直连；不能一律返回 undefined，否则会把有效 OSS URL 误报成网络失败。
                const scalarUrl = asOssOriginalHttps(item._ossRemoteUrl);
                const scalarOriginal = asOssOriginalHttps(item.originalUrl);
                const scalarDisplay = asOssOriginalHttps(item.url);
                if (
                    scalarUrl &&
                    scalarOriginal &&
                    scalarDisplay &&
                    scalarUrl === scalarOriginal &&
                    scalarUrl === scalarDisplay
                ) {
                    return scalarUrl;
                }
                // 只有无法证明标量字段对应当前槽位时才拒绝，避免四槽显示同一张。
                return undefined;
            }
            for (const u of [item.url, item.originalUrl, item._ossRemoteUrl, initialLoadUrl]) {
                const bare = asOssOriginalHttps(u);
                if (bare) return bare;
            }
            if (item.type === 'video') {
                const vendor = pickVendorVideoPlaybackUrl(
                    item._ossRemoteUrl,
                    item.originalUrl,
                    item.url,
                    initialLoadUrl,
                );
                if (vendor) return vendor;
            }
            // 本地缓存：payload 常带 preferDisplayUrls + asset.localhost/blob。
            // 无 OSS HTTPS 时必须回落本地直链，否则 displayUrl 空 →「加载失败」并刷屏。
            // 纯 OSS-only 仍拒绝本地缩略图顶上。
            if (item.preferDisplayUrls && !item._globalOssUrlOnly && !preferOssOnlyLightbox) {
                for (const u of [
                    sessionResolvedBlobUrl,
                    recoveredImageUrl,
                    currentLocalOriginalUrl,
                    directLocalOriginalUrl,
                    loadedUrl,
                    initialLoadUrl,
                    item.url,
                    item.originalUrl,
                ]) {
                    if (isPreferDisplayLocalDirectUrl(u, item.type)) return u!;
                }
            }
            return undefined;
        }
        // MJ 本地四图：_mjAssetIds / _assetId 解析出的原图必须压过列表 preview（512 缩略图）
        const mjSlotOriginal = openingLocalAssetId && item._mjAssetIds?.[selectedIndex] === openingLocalAssetId
            ? currentLocalOriginalUrl : localMjOriginalUrls?.[selectedIndex];
        const mjSlotPreview = String(loadedMjImages[selectedIndex] || '').trim();
        const resolved =
            recoveredImageUrl ||
            mjSlotOriginal ||
            mjSlotHttps ||
            mjSlotPreview ||
            currentLocalOriginalUrl ||
            directLocalOriginalUrl ||
            loadedUrl ||
            undefined;
        if (resolved) return resolved;
        if (sessionResolvedBlobUrl) return sessionResolvedBlobUrl;
        // useLazyContent + useOriginal 对 thumbnails/ 会置 undefined；公网 OSS 直链兜底
        const ossDirect =
            (initialLoadUrl && isOssPublicHttpUrl(initialLoadUrl) ? initialLoadUrl : undefined) ||
            (item.url && isOssPublicHttpUrl(item.url) ? item.url : undefined) ||
            (item.originalUrl && isOssPublicHttpUrl(item.originalUrl) ? item.originalUrl : undefined);
        return ossDirect;
    }, [
        item,
        recoveredImageUrl,
        loadedMjImages,
        selectedIndex,
        localMjOriginalUrls,
        currentLocalOriginalUrl,
        directLocalOriginalUrl,
        loadedUrl,
        sessionResolvedBlobUrl,
        initialLoadUrl,
        preferOssOnlyLightbox,
        openingLocalAssetId,
    ]);

    const [nativeSaveTypedUrl, setNativeSaveTypedUrl] = useState<{ source: string; url: string } | null>(null);
    const nativeSaveObjectUrlRef = useRef<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        const revokeTypedUrl = () => {
            if (nativeSaveObjectUrlRef.current) {
                try {
                    URL.revokeObjectURL(nativeSaveObjectUrlRef.current);
                } catch {
                    /* ignore */
                }
                nativeSaveObjectUrlRef.current = null;
            }
        };

        if (
            flyPhase !== 'show' ||
            !rawDisplayUrl ||
            (currentMediaType !== 'image' && currentMediaType !== 'video') ||
            (!rawDisplayUrl.startsWith('blob:') && !rawDisplayUrl.startsWith('data:'))
        ) {
            if (flyPhase !== 'show') return;
            revokeTypedUrl();
            setNativeSaveTypedUrl(null);
            return;
        }

        const timer = window.setTimeout(() => {
            void (async () => {
                const typed =
                    currentMediaType === 'video'
                        ? await createVideoTypedObjectUrlForNativeSave(rawDisplayUrl)
                        : await createImageTypedObjectUrlForNativeSave(rawDisplayUrl);
                if (cancelled) {
                    if (typed) URL.revokeObjectURL(typed);
                    return;
                }
                revokeTypedUrl();
                if (typed) {
                    nativeSaveObjectUrlRef.current = typed;
                    setNativeSaveTypedUrl({ source: rawDisplayUrl, url: typed });
                } else {
                    setNativeSaveTypedUrl(null);
                }
            })();
        }, 120);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            revokeTypedUrl();
            setNativeSaveTypedUrl(null);
        };
    }, [rawDisplayUrl, currentMediaType, flyPhase]);

    useEffect(() => {
        const url = rawDisplayUrl;
        setFileSizeBytes(null);
        if (!infoOpen || !url || (currentMediaType !== 'image' && currentMediaType !== 'video')) {
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const assetId = String(item?._assetId || '').trim();
                // 优先 manifest 体积：视频尤其不能整文件拉进 JS 堆
                if (assetId) {
                    const metaSize = localCacheManager.getAssetManifestMeta(assetId)?.size;
                    if (typeof metaSize === 'number' && metaSize > 0) {
                        if (!cancelled) setFileSizeBytes(metaSize);
                        return;
                    }
                }
                if (currentMediaType === 'image' && assetId) {
                    const { assetStore } = await import('../../utils/assetStore');
                    await assetStore.init();
                    const blob = await assetStore.getAssetBlob(assetId);
                    if (!cancelled && blob?.size) {
                        setFileSizeBytes(blob.size);
                        return;
                    }
                }
                if (url.startsWith('blob:') || url.startsWith('data:')) {
                    // 视频 blob 可能很大：用 Range 拿 Content-Range，避免整包进内存
                    if (currentMediaType === 'video') {
                        try {
                            const rangeRes = await fetch(url, { headers: { Range: 'bytes=0-0' } });
                            const cr = rangeRes.headers.get('content-range');
                            const total = cr?.match(/\/(\d+)\s*$/)?.[1];
                            if (total && !cancelled) {
                                setFileSizeBytes(Number(total));
                                return;
                            }
                        } catch {
                            /* fall through */
                        }
                    }
                    const res = await fetch(url);
                    const blob = await res.blob();
                    if (!cancelled) setFileSizeBytes(blob.size);
                    return;
                }
                if (/^https?:\/\//i.test(url) && /\/mj\/image\//i.test(url)) {
                    if (!cancelled) setFileSizeBytes(null);
                    return;
                }
                // 转码缩略图的体积不能冒充原文件大小。
                if (
                    /^https?:\/\//i.test(url) &&
                    /(?:\?|&)imageView2\//i.test(url)
                ) {
                    if (!cancelled) setFileSizeBytes(null);
                    return;
                }
                // asset.localhost / convertFileSrc：HEAD 常不可用，勿整包下载视频
                if (currentMediaType === 'video' && !/^https?:\/\//i.test(url)) {
                    if (!cancelled) setFileSizeBytes(null);
                    return;
                }
                try {
                    // 七牛 HEAD 常 400。POS 预签名只签了 GET，HEAD 会 403，且私有桶没有 CORS 头。
                    if (!isQiniuPublicHttpUrl(url) && !isPosHostedHttpUrl(url)) {
                        const head = await fetch(url, { method: 'HEAD' });
                        const size = Number(head.headers.get('content-length'));
                        if (head.ok && Number.isFinite(size) && size > 0) {
                            if (!cancelled) setFileSizeBytes(size);
                            return;
                        }
                    }
                } catch {
                    // 部分图片存储只允许 GET，继续读取已展示的原图。
                }
                if (currentMediaType === 'video' || isPosHostedHttpUrl(url)) {
                    if (!cancelled) setFileSizeBytes(null);
                    return;
                }
                const res = await fetch(url);
                if (!res.ok) return;
                const blob = await res.blob();
                if (!cancelled) setFileSizeBytes(blob.size);
            } catch {
                if (!cancelled) setFileSizeBytes(null);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [infoOpen, rawDisplayUrl, currentMediaType, item?.id, item?._assetId]);

    // 初始化
    useEffect(() => {
        itemRef.current = item;
    }, [item]);

    // 清理定时器
    useEffect(() => {
        return () => {
            if (clickTimerRef.current) {
                clearTimeout(clickTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        setViewReady(false);
        setImageCssSize(null);
        setVideoFrameSize(null);
        setVideoNaturalSize(null);
        setFitScale(1);
        setRecoveredImageUrl(undefined);
        imgRecoverAttemptRef.current = false;
    }, [item?.id, item?._assetId, item?.url]);

    const resetImageBeforePaint = useCallback(() => {
        setViewReady(false);
        setImageCssSize(null);
        currentScaleRef.current = 1;
        hasImageScaleRef.current = false;
        currentTranslateRef.current = { x: 0, y: 0 };
        lastTransformRef.current = { scale: 1, x: 0, y: 0 };
        const frame = imageFrameRef.current;
        if (frame) {
            frame.style.opacity = '0';
            frame.style.width = '0px';
            frame.style.height = '0px';
        }
        paintLightboxImageFrame(frame, imageClipRef.current, 1, { x: 0, y: 0 }, 0);
    }, []);

    // 仅素材身份变化时重置视图。MJ 槽位切换由 preloadAndSelectIndex 自己同步，
    // 若把 selectedMjImageIndex 放进依赖，会在预加载成功后再次 setViewReady(false)。
    useEffect(() => {
        if (item?.mjImages && item.mjImages.length > 1) {
            setViewMode('single');
            setSelectedIndex(item.selectedMjImageIndex ?? 0);
            setSelectedGridIndices([]);
            setLastClickedIndex(null);
        } else {
            setViewMode('single');
            setSelectedIndex(0);
            setSelectedGridIndices([]);
            setLastClickedIndex(null);
        }
        setScale(1);
        setTranslate({ x: 0, y: 0 });
        setImageCssSize(null);
        setVideoFrameSize(null);
        setFitScale(1);
        setViewReady(false);
    }, [item?.id, item?._assetId, item?.mjImages?.length, item?.initialViewMode]);

    // 外部仅更新选中槽时同步索引，但不要清空已经预加载完成的图片。
    useEffect(() => {
        if (!item?.mjImages || item.mjImages.length <= 1) return;
        const next = Math.max(
            0,
            Math.min(item.selectedMjImageIndex ?? 0, item.mjImages.length - 1),
        );
        if (next !== selectedIndexRef.current) slideRequestRef.current += 1;
        setSelectedIndex(next);
    }, [item?.selectedMjImageIndex, item?.mjImages?.length]);

    // URL 变化时重置缩放与平移；箭头切图会先预加载并写入尺寸，避免清空旧图造成闪屏。
    useLayoutEffect(() => {
        setScale(1);
        setTranslate({ x: 0, y: 0 });
        resetImageBeforePaint();
    }, [item?.id, item?._assetId, item?.url, viewMode, resetImageBeforePaint]);

    const showZoomHud = useCallback(() => {
        setHudVisible(true);
        if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
        hudTimeoutRef.current = setTimeout(() => {
            hudTimeoutRef.current = null;
            setHudVisible(false);
        }, 900);
    }, []);

    useEffect(() => {
        setRotation(0);
        rotationRef.current = 0;
        setInfoOpen(false);
    }, [item?.id, item?.url, item?._assetId]);

    useEffect(() => {
        const sync = () => setHideMediaHostingDomain(isMediaHostingPublicUrlHidden());
        window.addEventListener(MEDIA_HOSTING_DOMAIN_HIDDEN_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_DOMAIN_HIDDEN_EVENT, sync);
    }, []);

    const applyImageTransform = useCallback((nextScale: number, nextTranslate: { x: number; y: number }, nextRotation?: number) => {
        currentScaleRef.current = nextScale;
        hasImageScaleRef.current = true;
        currentTranslateRef.current = nextTranslate;
        const rot = nextRotation ?? rotationRef.current;
        paintLightboxImageFrame(
            imageFrameRef.current,
            imageClipRef.current,
            nextScale,
            nextTranslate,
            rot,
        );
    }, []);

    const syncTransformState = useCallback((nextScale: number, nextTranslate: { x: number; y: number }) => {
        setScale(nextScale);
        setTranslate(nextTranslate);
    }, []);

    const computeFitScale = useCallback((naturalWidth: number, naturalHeight: number) => {
        const container = imageZoomContainerRef.current;
        const bounds = container?.getBoundingClientRect();
        if (!bounds || naturalWidth <= 0 || naturalHeight <= 0) return 1;
        const swapped = rotationRef.current % 180 !== 0;
        const effW = swapped ? naturalHeight : naturalWidth;
        const effH = swapped ? naturalWidth : naturalHeight;
        const area = isCarousel ? { width: container!.clientWidth, height: container!.clientHeight } : getLightboxFitArea(bounds, fitBottomExtra);
        return Math.min(area.width / effW, area.height / effH);
    }, [fitBottomExtra, isCarousel]);

    useEffect(() => {
        const container = imageZoomContainerRef.current;
        if (!isCarousel || currentMediaType !== 'image' || !container) return;
        let width = container.clientWidth;
        let height = container.clientHeight;
        const observer = new ResizeObserver(() => {
            if (container.clientWidth === width && container.clientHeight === height) return;
            width = container.clientWidth;
            height = container.clientHeight;
            const image = imageElementRef.current;
            if (!image?.complete || !image.naturalWidth) return;
            const scale = computeFitScale(image.naturalWidth, image.naturalHeight);
            setFitScale(scale);
            applyImageTransform(scale, { x: 0, y: 0 });
            syncTransformState(scale, { x: 0, y: 0 });
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, [isCarousel, currentMediaType, selectedIndex, computeFitScale, applyImageTransform, syncTransformState]);

    const getPlaylistImageUrl = useCallback(
        (nextIndex: number) => {
            const hi = item as HistoryItem | null;
            const directSlot =
                hi && preferOssOnlyLightbox
                    ? pickHistoryMjSlotOriginalUrl(hi, nextIndex) ||
                      String(hi.mjImages?.[nextIndex] || '').trim()
                    : '';
            return (
                directSlot ||
                (!(item?.preferDisplayUrls || item?._globalOssUrlOnly || preferOssOnlyLightbox)
                    ? localMjOriginalUrls?.[nextIndex]
                    : '') ||
                loadedMjImages[nextIndex] || mjImages[nextIndex] || ''
            );
        },
        [item, localMjOriginalUrls, loadedMjImages, mjImages, preferOssOnlyLightbox],
    );

    // 打开动画结束后解码相邻原图，切页时复用，避免每次点击才开始读图。
    useEffect(() => {
        if (!isCarousel || !viewReady || flyPhase !== 'show') return;
        const count = item?.mjImages?.length || 0;
        if (count < 2) return;
        const cache = preloadedSlidesRef.current;
        const indices = [selectedIndex, (selectedIndex + count - 1) % count, (selectedIndex + 1) % count];
        const keep = new Set(indices.map(getPlaylistImageUrl));
        for (const url of cache.keys()) if (!keep.has(url)) cache.delete(url);
        for (const index of indices.slice(1)) {
            if (getLightboxSlotMediaType(item, index) !== 'image') continue;
            const url = getPlaylistImageUrl(index);
            if (!url || !isSafeMediaElementSrc(url) || cache.has(url)) continue;
            const image = new Image();
            image.decoding = 'async';
            const entry = { image, ready: false };
            cache.set(url, entry);
            image.src = url;
            void image.decode().then(() => { entry.ready = true; }).catch(() => {
                if (cache.get(url) === entry) cache.delete(url);
            });
        }
    }, [flyPhase, getPlaylistImageUrl, isCarousel, item, selectedIndex, viewReady]);

    useEffect(() => () => {
        slideRequestRef.current += 1;
        preloadedSlidesRef.current.clear();
    }, [item?.id]);

    const preloadAndSelectIndex = useCallback(
        (nextIndex: number) => {
            const nextType = getLightboxSlotMediaType(item, nextIndex);
            const nextUrl = getPlaylistImageUrl(nextIndex);
            if (!nextUrl) return;
            const request = ++slideRequestRef.current;
            if (nextType !== 'image') {
                pendingSlotFitRef.current = null;
                setViewReady(false);
                setVideoFrameSize(null);
                setVideoNaturalSize(null);
                setSelectedIndex(nextIndex);
                if (onNavigate) onNavigate(nextIndex);
                return;
            }

            const cached = preloadedSlidesRef.current.get(nextUrl);
            const img = cached?.ready ? cached.image : new Image();
            const select = () => {
                if (request !== slideRequestRef.current) return;
                const natural = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
                const nextFitScale = computeFitScale(natural.width, natural.height);
                const wasFit = !hasImageScaleRef.current || Math.abs(currentScaleRef.current / fitScale - 1) <= .01;
                const nextScale = wasFit ? nextFitScale : currentScaleRef.current;
                // remount 前先藏住；并把缩放比例写入 pending，供下一帧 layout 在 paint 前套上 transform
                pendingSlotFitRef.current = {
                    scale: nextScale,
                    width: natural.width,
                    height: natural.height,
                };
                setViewReady(false);
                currentScaleRef.current = nextScale;
                currentTranslateRef.current = { x: 0, y: 0 };
                lastTransformRef.current = { scale: nextScale, x: 0, y: 0 };
                setImageCssSize(natural);
                setFitScale(nextFitScale);
                syncTransformState(nextScale, { x: 0, y: 0 });
                setSelectedIndex(nextIndex);
                if (onNavigate) onNavigate(nextIndex);
            };
            if (cached?.ready) {
                select();
                return;
            }
            img.decoding = 'async';
            img.onload = () => { void img.decode().then(select).catch(() => {}); };
            img.onerror = () => {
                // 预加载失败时保留当前图，不能先切索引再显示一块黑屏。
                if (request === slideRequestRef.current) pendingSlotFitRef.current = null;
            };
            img.src = nextUrl;
        },
        [
            computeFitScale,
            fitScale,
            getPlaylistImageUrl,
            item,
            onNavigate,
            syncTransformState,
        ],
    );

    const goPlaylistByDelta = useCallback(
        (delta: number) => {
            const len = Math.max(loadedMjImages.length, item?.mjImages?.length || 0);
            if (len <= 1) return;
            const current = selectedIndexRef.current;
            const nextIndex = (current + delta + len) % len;
            preloadAndSelectIndex(nextIndex);
        },
        [item?.mjImages?.length, loadedMjImages.length, preloadAndSelectIndex],
    );

    const resetToFitView = useCallback(() => {
        applyImageTransform(fitScale, { x: 0, y: 0 });
        syncTransformState(fitScale, { x: 0, y: 0 });
        showZoomHud();
    }, [applyImageTransform, fitScale, showZoomHud, syncTransformState]);

    const setCarouselZoomed = useCallback((zoomed: boolean) => {
        const carousel = carouselRef.current;
        if (carousel && carousel.hasAttribute('data-zoomed') !== zoomed) {
            carousel.toggleAttribute('data-zoomed', zoomed);
        }
    }, []);

    useLayoutEffect(() => {
        setCarouselZoomed(currentMediaType === 'image' && Math.abs(scale / fitScale - 1) > .01);
    }, [currentMediaType, scale, fitScale, selectedIndex, setCarouselZoomed]);

    const zoomAroundPoint = useCallback(
        (clientX: number, clientY: number, nextScale: number) => {
            const container = imageZoomContainerRef.current;
            if (!container) return;
            const rect = container.getBoundingClientRect();
            const offsetX = clientX - rect.left - rect.width / 2;
            const offsetY = clientY - rect.top - rect.height / 2;

            const prevScale = currentScaleRef.current;
            const prevTranslate = currentTranslateRef.current;
            if (prevScale <= 0) return;
            const ratio = nextScale / prevScale;

            const nextTranslate = {
                x: offsetX - (offsetX - prevTranslate.x) * ratio,
                y: offsetY - (offsetY - prevTranslate.y) * ratio,
            };

            applyImageTransform(nextScale, nextTranslate);
            setCarouselZoomed(Math.abs(nextScale / fitScale - 1) > .01);
            showZoomHud();
        },
        [applyImageTransform, fitScale, setCarouselZoomed, showZoomHud],
    );

    const zoomFromViewportCenter = useCallback(
        (nextScale: number) => {
            const container = imageZoomContainerRef.current;
            if (!container) return;
            const rect = container.getBoundingClientRect();
            zoomAroundPoint(rect.left + rect.width / 2, rect.top + rect.height / 2, nextScale);
            syncTransformState(currentScaleRef.current, currentTranslateRef.current);
        },
        [syncTransformState, zoomAroundPoint],
    );

    const handleZoomStep = useCallback(
        (factor: number) => {
            const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, currentScaleRef.current * factor));
            zoomFromViewportCenter(next);
        },
        [zoomFromViewportCenter],
    );

    const rotateImage = useCallback(
        (delta: number) => {
            const next = (rotationRef.current + delta + 360) % 360;
            rotationRef.current = next;
            setRotation(next);
            applyImageTransform(currentScaleRef.current, { x: 0, y: 0 }, next);
            syncTransformState(currentScaleRef.current, { x: 0, y: 0 });
            showZoomHud();
        },
        [applyImageTransform, showZoomHud, syncTransformState],
    );

    const handleResetView = useCallback(() => {
        if (currentMediaType === 'video') {
            const nw = videoNaturalSize?.width || 0;
            const nh = videoNaturalSize?.height || 0;
            if (nw > 0 && nh > 0) {
                const bounds =
                    imageZoomContainerRef.current?.getBoundingClientRect() ||
                    new DOMRect(0, 0, window.innerWidth, window.innerHeight);
                const area = getLightboxFitArea(bounds, fitBottomExtra);
                const nextScale = Math.min(area.width / nw, area.height / nh);
                setVideoFrameSize({
                    width: Math.max(120, Math.round(nw * nextScale)),
                    height: Math.max(120, Math.round(nh * nextScale)),
                });
            }
            return;
        }
        rotationRef.current = 0;
        setRotation(0);
        resetToFitView();
    }, [currentMediaType, fitBottomExtra, resetToFitView, videoNaturalSize]);

    // 【性能】仅当 transform 实际变化时写 DOM，减少无意义 layout/paint
    useLayoutEffect(() => {
        const frame = imageFrameRef.current;
        if (!frame) return;
        const s = currentScaleRef.current;
        const t = currentTranslateRef.current;
        const last = lastTransformRef.current;
        if (last.scale === s && last.x === t.x && last.y === t.y) return;
        lastTransformRef.current = { scale: s, x: t.x, y: t.y };
        paintLightboxImageFrame(frame, imageClipRef.current, s, t, rotationRef.current);
    });

    // Vidu/S3 视频：直接使用原始 URL，不查 assetStore
    // 【旧版逻辑】assetId 用 base64 前 50 字符会碰撞，导致双击打开时显示旧缓存；改为始终用原始 URL
    const [videoBlobUrl, setVideoBlobUrl] = useState<string | null>(null);
    const [videoBlobLoading, setVideoBlobLoading] = useState(false);
    const videoBlobUrlRef = useRef<string | null>(null);
    useEffect(() => {
        const url = currentMediaType === 'video' ? (loadedMjImages.length > 0 ? loadedMjImages[selectedIndex] : loadedUrl) : null;
        if (!url || !isViduStyleVideoUrl(url)) {
            if (videoBlobUrlRef.current) {
                URL.revokeObjectURL(videoBlobUrlRef.current);
                videoBlobUrlRef.current = null;
            }
            setVideoBlobUrl(null);
            setVideoBlobLoading(false);
            return;
        }
        setVideoBlobUrl(url);
        setVideoBlobLoading(false);
        videoBlobUrlRef.current = url;
        return () => {
            videoBlobUrlRef.current = null;
            setVideoBlobUrl(null);
            setVideoBlobLoading(false);
        };
    }, [currentMediaType, item?.id, loadedUrl, loadedMjImages.length, selectedIndex, loadedMjImages]);

    // 关闭右键菜单
    useEffect(() => {
        const handleClick = () => setContextMenu(null);
        if (contextMenu) {
            window.addEventListener('click', handleClick);
            return () => window.removeEventListener('click', handleClick);
        }
    }, [contextMenu]);

    // 左键 / 中键拖拽平移：直接跟手，mouseup 时再同步 state
    useEffect(() => {
        if (!isPanning) return;
        const handleMove = (e: MouseEvent) => {
            const dx = e.clientX - panStartRef.current.x;
            const dy = e.clientY - panStartRef.current.y;
            const nextTranslate = {
                x: panStartRef.current.translateX + dx,
                y: panStartRef.current.translateY + dy,
            };
            panTargetRef.current = nextTranslate;
            applyImageTransform(currentScaleRef.current, nextTranslate);
        };

        const handleUp = () => {
            syncTransformState(currentScaleRef.current, panTargetRef.current);
            setIsPanning(false);
        };

        window.addEventListener('mousemove', handleMove, { passive: true });
        window.addEventListener('mouseup', handleUp, { passive: true });
        return () => {
            window.removeEventListener('mousemove', handleMove);
            window.removeEventListener('mouseup', handleUp);
        };
    }, [applyImageTransform, isPanning, syncTransformState]);

    // 复制图片到系统剪贴板（用于 Lightbox 图片界面：Ctrl/Cmd + C 复制原图）— 仅本地缓存，与右键菜单一致
    const copyImageToClipboard = useCallback(async (url: string) => {
        try {
            if (typeof navigator === 'undefined') return;
            const current = itemRef.current;
            if (!current || current.type !== 'image') return;

            const idx = Math.min(
                Math.max(current.selectedMjImageIndex ?? 0, 0),
                Math.max((current._mjAssetIds?.length ?? 1) - 1, 0)
            );
            const mjIds = current._mjAssetIds;
            if (mjIds && mjIds.length > 0 && mjIds[idx]) {
                await copyImageByAssetIdToClipboard(mjIds[idx]);
                return;
            }
            if (current._assetId) {
                await copyImageByAssetIdToClipboard(current._assetId);
                return;
            }
            await copyImageUrlToClipboardWithFallback(url, 'image.png');
        } catch (err) {
            console.warn('[Lightbox] Failed to copy image to clipboard:', err);
            try {
                await navigator.clipboard?.writeText(url);
            } catch {
                /* ignore */
            }
        }
    }, []);

    useLayoutEffect(() => {
        const shot = lightboxMotionRef.current;
        if (!shot || item?.type === 'image') return;
        setFlyDest(lightboxContainRect(shot.rect.width / Math.max(shot.rect.height, 1)));
    }, []);

    useLayoutEffect(() => {
        const shot = lightboxMotionRef.current;
        if (!shot) return undefined;
        const node = document.querySelector(`[data-node-id="${CSS.escape(shot.nodeId)}"]`);
        const layer =
            node?.querySelector('[data-canvas-persistent-media-layer]') ||
            node?.querySelector('[data-compact-gen-preview], [data-input-image-media], [data-dense-media-micro-thumb]');
        const hide = shot.sourceElement?.isConnected ? shot.sourceElement : layer instanceof HTMLElement ? layer : node instanceof HTMLElement ? node : null;
        if (!hide) return undefined;
        const prev = hide.style.visibility;
        hide.style.visibility = 'hidden';
        return () => {
            hide.style.visibility = prev;
        };
    }, []);

    useLayoutEffect(() => {
        if (item?.type !== 'image' || flyPhase !== 'enter' || !lightboxMotionRef.current) return undefined;
        const shot = lightboxMotionRef.current;
        if (isCarousel) {
            const bounds = imageZoomContainerRef.current?.getBoundingClientRect();
            const basisW = shot.naturalAspect && shot.naturalAspect > 0 ? shot.naturalAspect : shot.rect.width;
            const basisH = shot.naturalAspect && shot.naturalAspect > 0 ? 1 : shot.rect.height;
            const scale = computeFitScale(basisW, basisH);
            const width = basisW * scale;
            const height = basisH * scale;
            if (bounds) {
                setFlyDest({ left: bounds.left + (bounds.width - width) / 2, top: bounds.top + (bounds.height - height) / 2, width, height });
            }
        }
        // Commit frame 0 at the thumbnail rect before flipping expanded, while skipping redundant setFlyDest renders for single images.
        let inner = 0;
        let timer = 0;
        const frame = requestAnimationFrame(() => {
            inner = requestAnimationFrame(() => {
                setFlyOn(true);
                timer = window.setTimeout(() => setFlyPhase('show'), openingDuration);
            });
        });
        return () => {
            cancelAnimationFrame(frame);
            cancelAnimationFrame(inner);
            window.clearTimeout(timer);
        };
    }, [flyPhase, item?.type, openingDuration, isCarousel, computeFitScale]);
    useEffect(() => {
        if (item?.type !== 'video' || flyPhase !== 'enter' || !lightboxMotionRef.current) return undefined;
        const shot = lightboxMotionRef.current;
        const natural = videoNaturalSizeRef.current;
        // 已拿到视频真实尺寸就按它包边，缩略卡外框比例可能不对
        const aspect = natural && natural.width > 0 && natural.height > 0
            ? natural.width / natural.height
            : shot.rect.width / Math.max(shot.rect.height, 1);
        const bounds = imageZoomContainerRef.current?.getBoundingClientRect() || new DOMRect(0, 0, window.innerWidth, window.innerHeight);
        const area = getLightboxFitArea(bounds, fitBottomExtra);
        const scale = Math.min(area.width / aspect, area.height);
        const width = Math.max(120, Math.round(aspect * scale));
        const height = Math.max(120, Math.round(scale));
        setVideoFrameSize({ width, height });
        setFlyDest({ left: bounds.left + (bounds.width - width) / 2, top: bounds.top + (bounds.height - height) / 2, width, height });
        setFlyOn(false);
        let inner = 0;
        const frame = requestAnimationFrame(() => {
            inner = requestAnimationFrame(() => setFlyOn(true));
        });
        const timer = window.setTimeout(() => setFlyPhase('show'), openingDuration);
        return () => {
            cancelAnimationFrame(frame);
            cancelAnimationFrame(inner);
            window.clearTimeout(timer);
        };
    }, [fitBottomExtra, flyPhase, item?.type, openingDuration]);

    useEffect(() => {
        if (flyPhase !== 'exit') return undefined;
        if (lightboxMotionRef.current) {
            const frame = requestAnimationFrame(() => {
                requestAnimationFrame(() => setFlyOn(false));
            });
            const timer = window.setTimeout(
                () => realCloseRef.current(),
                UPLOAD_LIGHTBOX_EXIT_MS + 48,
            );
            return () => {
                cancelAnimationFrame(frame);
                window.clearTimeout(timer);
            };
        }
        const timer = window.setTimeout(() => realCloseRef.current(), 220);
        return () => window.clearTimeout(timer);
    }, [flyPhase]);

    onClose = () => {
        if (exitStartedRef.current || flyPhase === 'exit') {
            realCloseRef.current();
            return;
        }
        if (!lightboxMotionRef.current && (item?.type === 'image' || item?.type === 'video')) {
            lightboxMotionRef.current = resolveUploadLightboxMotion(item.id);
        }
        const motion = lightboxMotionRef.current;
        exitStartedRef.current = true;
        if (!motion) {
            setFlyPhase('exit');
            return;
        }
        exitOriginRef.current = motion.rect;
        const imageRect = currentMediaType === 'image' && viewReady ? imageElementRef.current?.getBoundingClientRect() : null;
        if (imageRect && imageRect.width > 0 && imageRect.height > 0) {
            setFlyDest({ left: imageRect.left, top: imageRect.top, width: imageRect.width, height: imageRect.height });
        } else if (!flyDest) {
            setFlyDest(
                lightboxContainRect(motion.rect.width / Math.max(motion.rect.height, 1)),
            );
        }
        setFlyOn(true);
        setFlyPhase('exit');
    };

    // 键盘事件
    useEffect(() => {
        if (!item) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            const currentItem = itemRef.current;
            if (!currentItem) return;

            const target = e.target as HTMLElement;
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;

            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
                return;
            }

            if (viewMode === 'single' && loadedMjImages.length > 1) {
                if (e.key === 'ArrowLeft' || e.key === 'Left' || e.key === 'ArrowUp' || e.key === 'Up') {
                    e.preventDefault();
                    e.stopPropagation();
                    goPlaylistByDelta(-1);
                } else if (e.key === 'ArrowRight' || e.key === 'Right' || e.key === 'ArrowDown' || e.key === 'Down') {
                    e.preventDefault();
                    e.stopPropagation();
                    goPlaylistByDelta(1);
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);

        // Ctrl/Cmd + C：复制原图
        const handleKeyDownCapture = async (e: KeyboardEvent) => {
            // 只处理带 Ctrl/Cmd 的 C
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.key?.toLowerCase() !== 'c') return;

            const target = e.target as HTMLElement | null;
            const isTextInput =
                !!target &&
                (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
            if (isTextInput) return;

            const currentItem = itemRef.current;
            if (!currentItem || getLightboxSlotMediaType(currentItem, selectedIndex) !== 'image') return;

            const urlToCopy = loadedMjImages.length > 0 ? loadedMjImages[selectedIndex] || loadedUrl : loadedUrl;
            if (!urlToCopy) return;

            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            await copyImageToClipboard(urlToCopy);
        };

        window.addEventListener('keydown', handleKeyDownCapture, true);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keydown', handleKeyDownCapture, true);
        };
    }, [item, onNavigate, loadedMjImages, viewMode, selectedIndex, onClose, loadedUrl, copyImageToClipboard, preloadAndSelectIndex, goPlaylistByDelta]);

    // Ctrl + 滚轮翻页；普通滚轮交给图片缩放。
    useEffect(() => {
        const len = Math.max(loadedMjImages.length, item?.mjImages?.length || 0);
        if (!item || viewMode !== 'single' || len <= 1) return;

        const handleWheelNav = (e: WheelEvent) => {
            if (!e.ctrlKey) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('input, textarea, [contenteditable="true"]')) return;
            e.preventDefault();
            e.stopPropagation();
            if (Math.abs(e.deltaY) < 8 && Math.abs(e.deltaX) < 8) return;
            const now = Date.now();
            if (now - playlistWheelLockRef.current < 280) return;
            playlistWheelLockRef.current = now;
            const delta = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) > 0 ? 1 : -1;
            goPlaylistByDelta(delta);
        };

        window.addEventListener('wheel', handleWheelNav, { passive: false, capture: true });
        return () => window.removeEventListener('wheel', handleWheelNav, true);
    }, [item, viewMode, loadedMjImages.length, item?.mjImages?.length, goPlaylistByDelta]);

    // 图片缩放：滚轮（以鼠标为中心 + 指数缩放 + RAF 合并）
    const setImageZoomContainerRef = useCallback(
        (el: HTMLDivElement | null) => {
            const prev = imageZoomContainerRef.current;
            imageZoomContainerRef.current = el;
            if (wheelSyncTimeoutRef.current) {
                clearTimeout(wheelSyncTimeoutRef.current);
                wheelSyncTimeoutRef.current = null;
            }
            if (wheelRafIdRef.current != null) {
                cancelAnimationFrame(wheelRafIdRef.current);
                wheelRafIdRef.current = null;
            }
            pendingWheelEventRef.current = null;
            if (prev && zoomWheelHandlerRef.current) {
                prev.removeEventListener('wheel', zoomWheelHandlerRef.current);
                zoomWheelHandlerRef.current = null;
            }
            if (el) {
                const applyWheelScale = () => {
                    wheelRafIdRef.current = null;
                    const pending = pendingWheelEventRef.current;
                    pendingWheelEventRef.current = null;
                    if (!pending) return;
                    const zoomFactor = Math.exp(-pending.deltaY * WHEEL_ZOOM_INTENSITY);
                    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, currentScaleRef.current * zoomFactor));
                    zoomAroundPoint(pending.clientX, pending.clientY, nextScale);
                    if (wheelSyncTimeoutRef.current) clearTimeout(wheelSyncTimeoutRef.current);
                    wheelSyncTimeoutRef.current = setTimeout(() => {
                        wheelSyncTimeoutRef.current = null;
                        syncTransformState(currentScaleRef.current, currentTranslateRef.current);
                    }, 120);
                };
                const handleWheel = (e: WheelEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const prevPending = pendingWheelEventRef.current;
                    pendingWheelEventRef.current = {
                        clientX: e.clientX,
                        clientY: e.clientY,
                        deltaY: (prevPending?.deltaY ?? 0) + e.deltaY,
                    };
                    if (wheelRafIdRef.current == null) {
                        wheelRafIdRef.current = requestAnimationFrame(applyWheelScale);
                    }
                };
                zoomWheelHandlerRef.current = handleWheel;
                el.addEventListener('wheel', handleWheel, { passive: false });
            }
        },
        [syncTransformState, zoomAroundPoint]
    );

    // 灯箱打开时：画布全屏模式下临时隐藏背后画布 DOM，降低渲染开销
    useEffect(() => {
        if (!isCanvasFullscreen || !canvasContainerRef?.current) return;
        const canvasEl = canvasContainerRef.current;
        const prevVisibility = canvasEl.style.visibility;
        const prevPointerEvents = canvasEl.style.pointerEvents;
        const prevContain = canvasEl.style.contain;

        canvasEl.style.visibility = 'hidden';
        canvasEl.style.pointerEvents = 'none';
        canvasEl.style.contain = 'strict';

        return () => {
            canvasEl.style.visibility = prevVisibility;
            canvasEl.style.pointerEvents = prevPointerEvents;
            canvasEl.style.contain = prevContain;
        };
    }, [canvasContainerRef, isCanvasFullscreen]);

    // 只在切图或适配尺寸变化时更新过渡预览，缩放时不重排带模糊的背景图。
    const carouselImageSize = useMemo(() => currentMediaType === 'image' && imageCssSize ? {
        width: (rotation % 180 === 0 ? imageCssSize.width : imageCssSize.height) * currentScaleRef.current,
        height: (rotation % 180 === 0 ? imageCssSize.height : imageCssSize.width) * currentScaleRef.current,
    } : undefined, [currentMediaType, imageCssSize, rotation, fitScale, selectedIndex]);

    if (!item) return null;

    // 图片/视频 blob 若被缓存成 text/plain，会导致原生右键另存为默认 .txt
    const typedMediaUrl = nativeSaveTypedUrl;
    const nativeSaveUrl =
        (currentMediaType === 'image' || currentMediaType === 'video') &&
        typedMediaUrl &&
        typedMediaUrl.source === rawDisplayUrl
            ? typedMediaUrl.url
            : undefined;
    const displayUrl =
        loadByLocalAssetIdOnly && !localAssetDisplayReady
            ? undefined
            : nativeSaveUrl || rawDisplayUrl;

    // 多图翻页：img 因 displayUrl 变 key 而 remount 时，在 paint 前套上原缩放比例，避免「原图尺寸闪大」
    useLayoutEffect(() => {
        if (currentMediaType !== 'image' || viewMode !== 'single') return;
        const pending = pendingSlotFitRef.current;
        const frame = imageFrameRef.current;
        const img = imageElementRef.current;
        if (!pending || !frame) return;
        frame.style.width = `${pending.width}px`;
        frame.style.height = `${pending.height}px`;
        paintLightboxImageFrame(frame, imageClipRef.current, pending.scale, { x: 0, y: 0 }, rotationRef.current);
        currentScaleRef.current = pending.scale;
        currentTranslateRef.current = { x: 0, y: 0 };
        lastTransformRef.current = { scale: pending.scale, x: 0, y: 0 };
        if (img && img.complete && img.naturalWidth > 0) {
            pendingSlotFitRef.current = null;
            // 本帧 paint 前直接露出（React 的 opacity 要等下一次 render）
            frame.style.opacity = '1';
            setViewReady(true);
        }
    }, [displayUrl, currentMediaType, viewMode]);

    const historyItemForCopy = item as HistoryItem;
    const mjSlotCopyUrl =
        historyItemForCopy.mjImages && historyItemForCopy.mjImages.length > 1
            ? pickHistoryMjSlotOriginalUrl(historyItemForCopy, selectedIndex) ||
              historyItemForCopy.mjImages[selectedIndex] ||
              ''
            : '';
    const copyableImageUrl =
        (mjSlotCopyUrl &&
            (toHistoryOssBareOriginalUrl(mjSlotCopyUrl) ||
                resolveGlobalOssThumbnailToOriginalUrl(mjSlotCopyUrl) ||
                mjSlotCopyUrl)) ||
        resolveHistoryLightboxOssOriginalUrl(historyItemForCopy) ||
        pickHistoryOssOriginalUrl(historyItemForCopy) ||
        resolveGlobalOssThumbnailToOriginalUrl(item?._ossRemoteUrl) ||
        resolveGlobalOssThumbnailToOriginalUrl(item?.originalUrl) ||
        resolveGlobalOssThumbnailToOriginalUrl(item?.url) ||
        item?._ossRemoteUrl ||
        item?.originalUrl ||
        (loadedUrl && isOssPublicHttpUrl(loadedUrl) && !/\/thumbnails\//i.test(loadedUrl) ? loadedUrl : '') ||
        (displayUrl && isOssPublicHttpUrl(displayUrl) && !/\/thumbnails\//i.test(displayUrl) ? displayUrl : '') ||
        '';
    const isCloudDisplay =
        (item?._globalOssUrlOnly ||
            item?.ossUploaded ||
            isHistoryItemCloudStored(historyItemForCopy)) &&
        !!(copyableImageUrl && isOssPublicHttpUrl(copyableImageUrl) && !/\/thumbnails\//i.test(copyableImageUrl));
    const hasDirectPlayableUrl = Boolean(
        sessionResolvedBlobUrl ||
            isLightboxDirectPlayableUrl(initialLoadUrl, item?.type) ||
            isLightboxDirectPlayableUrl(item?.url, item?.type),
    );
    const isLoading = isDemoPlaylist
        ? !rawDisplayUrl && (isMjImagesLoading || isUrlLoading)
        : (!sessionResolvedBlobUrl && localOriginalPending) ||
        (!sessionResolvedBlobUrl && shouldWaitForLocalOriginal) ||
        (loadByLocalAssetIdOnly && !localAssetDisplayReady) ||
        // local-asset 读取失败已有 fallback URL 但 useLazyContent 还在加载中：继续显示 loading 而非「加载失败」
        (localAssetReadFailed && !!localFailedFallbackUrl && isUrlLoading) ||
        ossResolvePending ||
        (!hasDirectPlayableUrl &&
            preferOssOnlyLightbox &&
            (item.type === 'image' || item.type === 'video' || item.type === 'audio') &&
            !!initialLoadUrl &&
            !ossResolvedUrl &&
            !ossResolveAttempted) ||
        (!sessionResolvedBlobUrl && isUrlLoading) ||
        isMjImagesLoading;

    // 已显示的缩图先接管首帧；原图读取、解码完成前持续保留，不能跟着入场动画一起消失。
    const motionPreview = lightboxMotionRef.current && flyDest &&
        (flyPhase !== 'show' || (!skipOpeningAnimation && currentMediaType === 'image' && selectedIndex === openingIndexRef.current && !viewReady)) ? (
        <FlybackImage
            key="lb-motion-preview"
            src={lightboxMotionRef.current.src}
            nodeId={lightboxMotionRef.current.nodeId}
            origin={flyPhase === 'exit' ? exitOriginRef.current ?? lightboxMotionRef.current.rect : lightboxMotionRef.current.rect}
            dest={flyDest}
            expanded={flyOn}
            durationMs={flyPhase === 'exit' ? UPLOAD_LIGHTBOX_EXIT_MS : openingDuration}
            animate={!(flyPhase === 'exit' && flyOn)}
            fast={fastScrim}
        />
    ) : null;
    const previewSrc = currentMediaType === 'image'
        ? (selectedIndex === openingIndexRef.current ? initialMotion?.src : undefined) || (item.mjImages && item.mjImages.length > 1
            ? item.mjThumbnails?.[selectedIndex]
            : item.thumbnailUrl || item._ossThumbnailUrl)
        : undefined;
    const stillPreview = previewSrc && !viewReady ? <img key="lb-still-preview" src={previewSrc} alt={tUi("正在加载原图")} draggable={false}
        className="absolute z-30" onClick={event => event.stopPropagation()}
        style={{ width: 'calc(100% - max(64px, 12%))', height: 'calc(100% - max(144px, 28%))', objectFit: 'contain' }} /> : null;
    const motionBackdrop = lightboxMotionRef.current && flyPhase !== 'show' ? <div
        key="lb-motion-backdrop"
        className="absolute inset-0 z-0"
        style={{
            background: motionBackdropStyle?.background || 'rgba(0, 0, 0, 0.55)',
            backdropFilter: motionBackdropStyle?.backdropFilter || 'blur(20px) saturate(1.1)',
            WebkitBackdropFilter: motionBackdropStyle?.WebkitBackdropFilter || 'blur(20px) saturate(1.1)',
            opacity: flyPhase === 'exit' ? 0 : flyOn ? 1 : 0,
            transition: `opacity ${flyPhase === 'exit' ? UPLOAD_LIGHTBOX_EXIT_MS : openingDuration}ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`,
            willChange: 'opacity',
        }} aria-hidden /> : null;
    const overlayFastClass = fastScrim ? ' sketch-lightbox-overlay--fast' : '';
    const openingBackdropStyle = lightboxMotionRef.current && flyPhase !== 'show'
        ? { background: 'transparent', backdropFilter: 'none', WebkitBackdropFilter: 'none' } : motionBackdropStyle;

    if (item?.status === 'failed') {
        const failedMessage = String(item.errorMsg || '').trim() || '生成失败';
        return (
            <div
                className={`sketch-lightbox sketch-lightbox-overlay${overlayFastClass} fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4`}
                onClick={onClose}
            >
                <div className="sketch-lightbox-status max-w-md px-6 text-center">
                    <div className="mb-2 text-base font-medium text-red-400">{tUi("生成失败")}</div>
                    <div className="sketch-lightbox-status-muted text-sm whitespace-pre-wrap break-words">
                        {failedMessage}
                    </div>
                </div>
                <button type="button" onClick={onClose} className="sketch-lightbox-action">
                    {tUi("关闭")}</button>
            </div>
        );
    }

    if (isLoading || item._ossLightboxPending || item.url === 'pending-oss://resolving') {
        return (
            <div
                className={`sketch-lightbox sketch-lightbox-overlay${overlayFastClass} fixed inset-0 z-[200] flex items-center justify-center`}
                style={openingBackdropStyle}
                onClick={onClose}
            >
                {motionBackdrop}
                {motionPreview || stillPreview || <Loader2 className="w-10 h-10 animate-spin sketch-lightbox-loading" />}
            </div>
        );
    }
    if (typeof item?.url === 'string' && item.url === 'pending-oss://failed') {
        return (
            <div
                className="sketch-lightbox sketch-lightbox-overlay fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4"
                onClick={onClose}
            >
                <div className="sketch-lightbox-status text-center">
                    <div className="text-base mb-2">{tUi("图片加载失败")}</div>
                    <div className="sketch-lightbox-status-muted text-sm">
                        {tUi("未找到 OSS 公网原图链接（画布节点或历史记录中已丢失）")}</div>
                </div>
                <button type="button" onClick={onClose} className="sketch-lightbox-action">
                    {tUi("关闭")}</button>
            </div>
        );
    }

    // 旧会话 URL 失败时，本地 assetId 解析可能已给出新的 displayUrl。
    // 不能让旧 useLazyContent 的 hasError 覆盖这个有效回退，否则会误报“文件已过期”。
    const failedLazySourceStillSelected =
        urlHasError &&
        !loadedMjImages.some(Boolean) &&
        Boolean(lazyLightboxSourceUrl) &&
        displayUrl === lazyLightboxSourceUrl;
    if (!displayUrl || failedLazySourceStillSelected) {
        // 每条目只打一次，避免父级重渲染时控制台刷屏
        const failDiagKey = `${item.id}|${item.url || ''}|${urlHasError ? 1 : 0}`;
        if (lightboxFailDiagLoggedRef.current !== failDiagKey) {
            lightboxFailDiagLoggedRef.current = failDiagKey;
            try {
                console.warn('[Lightbox] 加载失败', {
                    itemId: item.id,
                    itemType: item.type,
                    preferDisplayUrls: item.preferDisplayUrls,
                    _assetId: item._assetId,
                    itemUrlHead: item.url?.slice(0, 160),
                    initialLoadUrlHead: initialLoadUrl?.slice(0, 160),
                    rawDisplayUrlHead: rawDisplayUrl?.slice(0, 160),
                    loadedUrlHead: loadedUrl?.slice(0, 160),
                    urlHasError,
                });
            } catch {/* ignore */}
        }
        return (
            <div
                className="sketch-lightbox sketch-lightbox-overlay fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4"
                onClick={onClose}
            >
                <div className="sketch-lightbox-status text-center">
                    <div className="text-base mb-2">
                        {currentMediaType === 'video' ? tUi("视频") : currentMediaType === 'audio' ? tUi("音频") : tUi("图片")}{tUi("加载失败")}</div>
                    <div className="sketch-lightbox-status-muted text-sm">
                        {tUi("可能是网络问题或文件已过期")}</div>
                </div>
                <button type="button" onClick={onClose} className="sketch-lightbox-action">
                    {tUi("关闭")}</button>
            </div>
        );
    }

    if (!displayUrl) return null;

    // 统一处理网格图片点击
    const handleGridImageClick = (e: React.MouseEvent, idx: number) => {
        e.stopPropagation();

        const isCtrlOrCmd = e.ctrlKey || e.metaKey;
        const isShift = e.shiftKey;

        if (isCtrlOrCmd) {
            // Ctrl/Cmd: 切换选中
            setSelectedGridIndices((prev) => {
                const newIndices = prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx];
                return newIndices;
            });
            setLastClickedIndex(idx);
            return;
        }

        if (isShift) {
            // Shift: 范围选择
            const start = lastClickedIndex !== null ? lastClickedIndex : 0;
            const end = idx;
            const min = Math.min(start, end);
            const max = Math.max(start, end);

            const range = Array.from({ length: max - min + 1 }, (_, i) => min + i);

            setSelectedGridIndices((prev) => {
                const newSet = new Set([...prev, ...range]);
                return Array.from(newSet);
            });
            setLastClickedIndex(idx);
            return;
        }

        // 普通点击：什么都不做，等待可能的双击
        // 不触发任何状态更新，避免闪烁
    };

    // 网格图片双击处理 - 切换到单图查看
    const handleGridImageDoubleClick = (e: React.MouseEvent, idx: number) => {
        e.stopPropagation();
        e.preventDefault();

        // 清除可能的单击定时器
        if (clickTimerRef.current) {
            clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
        }

        // 使用 preloadAndSelectIndex 确保图片正确同步，而不是直接设置 selectedIndex
        // 这样可以避免在 OSS URL 场景下显示错误的图片
        setViewMode('single');
        preloadAndSelectIndex(idx);
    };

    // 网格右键（批量发送到画布）
    const handleGridContextMenu = (e: React.MouseEvent, idx: number) => {
        e.preventDefault();
        e.stopPropagation();
        if (!selectedGridIndices.includes(idx)) {
            setSelectedGridIndices([idx]);
        }
        setContextMenu({
            x: Math.max(8, Math.min(e.clientX, window.innerWidth - 208)),
            y: Math.max(8, Math.min(e.clientY, window.innerHeight - 64)),
        });
    };

    // 渲染网格内容
    const renderGridContent = () => {
        const count = loadedMjImages.length;
        const gridCols = count <= 4 ? 'grid-cols-2' : 'grid-cols-3';
        const maxWidth = count <= 4 ? 'max-w-4xl' : 'max-w-6xl';

        return (
            <div className={`${maxWidth} w-full p-8 select-none`} onClick={(e) => e.stopPropagation()}>
                <div className={`grid ${gridCols} gap-4`}>
                    {loadedMjImages.map((img, idx) => {
                        const isSelected = selectedGridIndices.includes(idx);
                        return (
                            <div
                                key={idx}
                                className={`sketch-lightbox-grid-item group ${
                                    isSelected ? 'sketch-lightbox-grid-item--selected z-10' : ''
                                }`}
                                onClick={(e) => handleGridImageClick(e, idx)}
                                onDoubleClick={(e) => handleGridImageDoubleClick(e, idx)}
                                onContextMenu={(e) => handleGridContextMenu(e, idx)}
                            >
                                <img src={img} alt={`Image ${idx + 1}`} className="w-full h-full object-cover pointer-events-none" />
                                <div
                                    className={`absolute inset-0 transition-colors flex items-center justify-center pointer-events-none ${
                                        isSelected ? 'bg-black/25' : 'bg-black/0 group-hover:bg-black/20'
                                    }`}
                                >
                                    <div
                                        className={`transition-opacity px-3 py-1 rounded-full text-xs pointer-events-none sketch-lightbox-zoom ${
                                            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                        }`}
                                        style={{ position: 'static', border: '1px solid rgba(210, 175, 120, 0.22)' }}
                                    >
                                        {idx + 1}/{count}
                                    </div>
                                </div>
                                {isSelected && (
                                    <div className="sketch-lightbox-grid-check pointer-events-none">✓</div>
                                )}
                            </div>
                        );
                    })}
                </div>
                {/* 操作提示和选中状态 */}
                <div className="mt-4 text-center sketch-lightbox-grid-hint">
                    {selectedGridIndices.length > 0 ? (
                        <div className="text-sm">
                            {tUi("已选中 ")}{selectedGridIndices.length}{tUi(" 张图片")}<button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedGridIndices([]);
                                }}
                                className="ml-4"
                            >
                                {tUi("清除选择")}</button>
                        </div>
                    ) : (
                        <div className="text-xs">
                            {tUi("提示：双击查看大图（底部「发送到画布」）• Ctrl+点击多选 • Shift+范围选择 • 右键批量发送到画布")}</div>
                    )}
                </div>
            </div>
        );
    };

    // 图片平移：左键或中键按下开始（右键保留原生菜单，不拖移）
    const handleImageMouseDown = (e: React.MouseEvent) => {
        imagePressStartedRef.current = imageFrameRef.current?.contains(e.target as Node) ?? false;
        if (!imagePressStartedRef.current || (e.button !== 0 && e.button !== 1)) return;
        e.preventDefault();
        const t = currentTranslateRef.current;
        panStartRef.current = { x: e.clientX, y: e.clientY, translateX: t.x, translateY: t.y };
        panTargetRef.current = { x: t.x, y: t.y };
        setIsPanning(true);
    };
    // 防止中键触发页面滚动
    const handleImageAuxClick = (e: React.MouseEvent) => {
        if (e.button === 1) e.preventDefault();
    };

    const displayFilename = resolveLightboxDisplayFilename(
        currentMediaType === item.type ? item : { ...item, type: currentMediaType },
        displayUrl,
    );
    const displayDimensions = resolveLightboxDimensions(
        item,
        currentMediaType === 'video' ? videoNaturalSize : imageCssSize,
    );
    const carouselPreviewWidth = imageCssSize
        ? (rotation % 180 === 0 ? imageCssSize.width : imageCssSize.height) * fitScale : undefined;

    // 渲染单图内容
    const renderSingleContent = () => {
        return (
            <div
                className="sketch-lightbox-stage pointer-events-auto"
                onClick={(e) => {
                    if (e.target === e.currentTarget) onClose();
                    e.stopPropagation();
                }}
            >
                <div
                    className="sketch-lightbox-image-area"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) onClose();
                    }}
                >
                    {currentMediaType === 'image' ? (
                        <div
                            ref={setImageZoomContainerRef}
                            className="sketch-lightbox-zoom-surface"
                            style={{
                                cursor: 'default',
                            }}
                            onMouseDown={handleImageMouseDown}
                            onAuxClick={handleImageAuxClick}
                            onClick={(e) => {
                                // 从图片起手的拖动即使在空白处松开，也不能触发退出。
                                if (e.button === 0 && e.target === e.currentTarget && !imagePressStartedRef.current) onClose();
                            }}
                            onDoubleClick={(e) => {
                                if (!viewReady || !imageFrameRef.current?.contains(e.target as Node)) return;
                                e.preventDefault();
                                e.stopPropagation();
                                if (Math.abs(currentScaleRef.current - fitScale) < 0.005) {
                                    zoomAroundPoint(e.clientX, e.clientY, 1);
                                    if (wheelSyncTimeoutRef.current) clearTimeout(wheelSyncTimeoutRef.current);
                                    wheelSyncTimeoutRef.current = setTimeout(() => {
                                        wheelSyncTimeoutRef.current = null;
                                        syncTransformState(currentScaleRef.current, currentTranslateRef.current);
                                    }, 60);
                                    return;
                                }
                                resetToFitView();
                            }}
                        >
                            <div
                                ref={imageFrameRef}
                                className="sketch-lightbox-img-frame"
                                style={{
                                    ...LIGHTBOX_IMAGE_BASE_STYLE,
                                    cursor: isPanning ? 'grabbing' : 'grab',
                                    width: imageCssSize ? `${imageCssSize.width}px` : undefined,
                                    height: imageCssSize ? `${imageCssSize.height}px` : undefined,
                                    opacity: viewReady && flyPhase === 'show' ? 1 : 0,
                                }}
                            >
                            <div ref={imageClipRef} className="sketch-lightbox-img-clip">
                            <img
                                key={`${item.id || 'lb'}:${item._assetId || ''}:${displayUrl || ''}`}
                                ref={imageElementRef}
                                data-native-context-menu="media"
                                src={displayUrl}
                                alt={item.prompt}
                                decoding="async"
                                {...getCanvasImageLoadingProps(true)}
                                className="block h-full w-full select-none"
                                draggable={false}
                                onLoad={(e) => {
                                    const img = e.target as HTMLImageElement;
                                    if (imageElementRef.current === img) {
                                        const natural = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
                                        const frame = imageFrameRef.current;
                                        if (frame) {
                                            frame.style.width = `${natural.width}px`;
                                            frame.style.height = `${natural.height}px`;
                                        }
                                        const pending = pendingSlotFitRef.current;
                                        const nextFitScale = computeFitScale(natural.width, natural.height);
                                        const nextScale =
                                            pending &&
                                            pending.width === natural.width &&
                                            pending.height === natural.height
                                                ? pending.scale
                                                : isCarousel && hasImageScaleRef.current ? currentScaleRef.current : nextFitScale;
                                        pendingSlotFitRef.current = null;
                                        applyImageTransform(nextScale, { x: 0, y: 0 });
                                        img.decode()
                                            .catch(() => {})
                                            .finally(() => {
                                                if (imageElementRef.current !== img) return;
                                                setImageCssSize(natural);
                                                setFitScale(nextFitScale);
                                                syncTransformState(nextScale, { x: 0, y: 0 });
                                                setViewReady(true);
                                                showZoomHud();
                                            });
                                    }
                                }}
                                onError={() => {
                                    if (imgRecoverAttemptRef.current || !item?._assetId) return;
                                    imgRecoverAttemptRef.current = true;
                                    void (async () => {
                                        try {
                                            const { resolveInputImageNodeLightboxUrl } = await import(
                                                '../../utils/historyLocalAssetResolve'
                                            );
                                            const fresh = await resolveInputImageNodeLightboxUrl(
                                                item._assetId!,
                                                displayUrl
                                            );
                                            if (fresh) setRecoveredImageUrl(fresh);
                                        } catch {
                                            /* ignore */
                                        }
                                    })();
                                }}
                            />
                            </div>
                            </div>
                        </div>
                    ) : currentMediaType === 'video' ? (
                        <>
                            {isViduStyleVideoUrl(displayUrl) && videoBlobLoading && (
                                <div className="absolute inset-0 flex items-center justify-center z-10" style={{ background: 'rgba(9, 10, 12, 0.72)', opacity: lightboxMotionRef.current && flyPhase !== 'show' ? 0 : 1 }}>
                                    <Loader2 className="w-8 h-8 animate-spin sketch-lightbox-loading" />
                                    <span className="ml-3 text-sm sketch-lightbox-grid-hint">{tUi("加载视频…")}</span>
                                </div>
                            )}
                            <div
                                className="sketch-lightbox-video-frame"
                                data-native-context-menu="media"
                                style={
                                    {
                                        ...(videoFrameSize
                                            ? {
                                                  width: videoFrameSize.width,
                                                  height: videoFrameSize.height,
                                              }
                                            : {
                                                  width: 'min(72vw, 720px)',
                                                  height: 'min(78vh, 1280px)',
                                                  maxWidth: '90vw',
                                                  maxHeight: '85vh',
                                              }),
                                        opacity: lightboxMotionRef.current && flyPhase !== 'show' ? 0 : 1,
                                    }
                                }
                                onClick={(e) => e.stopPropagation()}
                            >
                                <SimpleVideoPlayer
                                    key={`demo-video-${item.id || ''}:${selectedIndex}:${displayUrl || ''}`}
                                    src={
                                        displayUrl.startsWith('blob:') || displayUrl.startsWith('data:')
                                            ? displayUrl
                                            : isViduStyleVideoUrl(displayUrl)
                                              ? videoBlobUrl ?? displayUrl ?? ''
                                              : isAliyunOssMediaUrl(displayUrl) && ossResolvedUrl
                                                ? ossResolvedUrl
                                                : getVideoDisplayUrl(displayUrl) || displayUrl || ''
                                    }
                                    poster={
                                        (item.videoPosterUrl?.trim() &&
                                        !/\.(mp4|webm|mov)(\?|#|$)/i.test(item.videoPosterUrl)
                                            ? item.videoPosterUrl.trim()
                                            : undefined) ||
                                        (item.thumbnailUrl?.trim() &&
                                        !/\.(mp4|webm|mov)(\?|#|$)/i.test(item.thumbnailUrl)
                                            ? item.thumbnailUrl.trim()
                                            : undefined)
                                    }
                                    className="h-full w-full overflow-hidden bg-black"
                                    videoClassName="!h-full !w-full !object-contain"
                                    clipStartSec={item.clipStartSec}
                                    clipEndSec={item.clipEndSec}
                                    autoPlay
                                    defaultControlsVisible
                                    preload="auto"
                                    onLoadedMetadata={(e) => {
                                        const v = e.currentTarget;
                                        const nw = v.videoWidth || 0;
                                        const nh = v.videoHeight || 0;
                                        if (nw > 0 && nh > 0) {
                                            setVideoNaturalSize({ width: nw, height: nh });
                                            const bounds =
                                                imageZoomContainerRef.current?.getBoundingClientRect() ||
                                                new DOMRect(0, 0, window.innerWidth, window.innerHeight);
                                            const area = getLightboxFitArea(bounds, fitBottomExtra);
                                            const scale = Math.min(area.width / nw, area.height / nh);
                                            setVideoFrameSize({
                                                width: Math.max(120, Math.round(nw * scale)),
                                                height: Math.max(120, Math.round(nh * scale)),
                                            });
                                            setViewReady(true);
                                        }
                                        const playMuted = () => {
                                            v.muted = true;
                                            void v.play().catch(() => {});
                                        };
                                        void v.play().catch(playMuted);
                                    }}
                                />
                            </div>
                        </>
                    ) : currentMediaType === 'audio' ? (
                        <div className="flex flex-col items-center gap-3 w-full max-w-2xl px-6">
                            <audio
                                src={displayUrl}
                                controls
                                autoPlay
                                className="w-full"
                                onError={(e) => {
                                    console.error('[Lightbox] Audio load error:', displayUrl);
                                }}
                            />
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (displayUrl) {
                                        downloadAudioAsMp3(displayUrl, `audio-${Date.now()}.mp3`);
                                    }
                                }}
                                className="sketch-lightbox-action"
                                title={tUi("转换为 MP3 并下载")}
                            >
                                <Download size={14} />
                                {tUi("转为 MP3 并下载")}</button>
                        </div>
                    ) : null}

                </div>

            </div>
        );
    };

    const actionTitle = (item.prompt || item.title || displayFilename).trim() || '未命名';
    const imageCount = loadedMjImages.length > 1 ? loadedMjImages.length : 0;
    const zoomPercent = Math.round(scale * 100);
    const sliderMin = Math.round(MIN_SCALE * 100);
    const sliderMax = Math.round(MAX_SCALE * 100);

    const handleDownloadMedia = async (e: React.MouseEvent) => {
        e.stopPropagation();
        const url = displayUrl;
        if (!url || isDownloading) return;

        setIsDownloading(true);
        let toastId: string | undefined;
        try {
            toastId = toastLoading?.('正在下载…');
            const { generateLightboxDownloadFileName } = await import('../../utils/downloadFileName');
            const { downloadLightboxToUserFolder } = await import('../../utils/lightboxDownload');
            const filename = await generateLightboxDownloadFileName({
                ...item, type: currentMediaType,
                originalUrl: imageCount > 1 ? item.mjImages?.[selectedIndex] || url : item.originalUrl,
                _assetId: item._mjAssetIds?.[selectedIndex] || item._assetId,
            }, displayFilename, url);
            const result = await downloadLightboxToUserFolder(url, filename, currentMediaType as 'image' | 'video' | 'audio', {
                assetId: item._assetId || item.id,
            });
            if (toastId) removeToast?.(toastId);

            if (result.ok) {
                toastSuccess?.(`下载成功：${result.filename}\n${result.hint}`, 5000);
            } else {
                toastError?.(result.error || '下载失败，请稍后重试');
            }
        } catch (error) {
            if (toastId) removeToast?.(toastId);
            toastError?.((error as Error)?.message || '下载失败，请稍后重试');
        } finally {
            setIsDownloading(false);
        }
    };

    const renderTopLeftTools = () => {
        if ((currentMediaType !== 'image' && currentMediaType !== 'video') || (currentMediaType === 'image' && !viewReady)) {
            return null;
        }
        const infoLabel = currentMediaType === 'video' ? '视频信息' : '图片信息';
        return (
            <div className="sketch-lightbox-top-left" onClick={(e) => e.stopPropagation()}>
                <div className="sketch-lightbox-pill">
                    <div className="sketch-lightbox-info-wrap">
                        <LightboxIconButton
                            label={tUi(infoLabel)}
                            onClick={(e) => {
                                e.stopPropagation();
                                setInfoOpen((v) => !v);
                            }}
                        >
                            <Info size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                        </LightboxIconButton>
                        {infoOpen ? (
                            <div className="sketch-lightbox-info-popover" onClick={(e) => e.stopPropagation()}>
                                <div className="sketch-lightbox-info-row">
                                    <span>{tUi("分辨率")}</span>
                                    <span>{displayDimensions || '—'}</span>
                                </div>
                                <div className="sketch-lightbox-info-row">
                                    <span>{tUi("大小")}</span>
                                    <span>{formatLightboxFileSize(fileSizeBytes)}</span>
                                </div>
                                {displayFilename ? (
                                    <div className="sketch-lightbox-info-row">
                                        <span>{tUi("文件名")}</span>
                                        <span className="truncate max-w-[120px]" title={displayFilename}>{displayFilename}</span>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                    <span className="sketch-lightbox-pill-divider" aria-hidden />
                    <LightboxIconButton
                        label={currentMediaType === 'video' ? tUi("适应窗口") : tUi("重置视图")}
                        onClick={(e) => {
                            e.stopPropagation();
                            handleResetView();
                        }}
                    >
                        <RefreshCw size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                    </LightboxIconButton>
                </div>
            </div>
        );
    };

    const renderImageTopToolbar = () => (
        <div className="sketch-lightbox-top" onClick={(e) => e.stopPropagation()}>
            <div className="sketch-lightbox-pill">
                <LightboxIconButton label={tUi("逆时针旋转")} onClick={(e) => { e.stopPropagation(); rotateImage(-90); }}>
                    <RotateCcw size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
                <span className="sketch-lightbox-pill-divider" aria-hidden />
                <LightboxIconButton label={tUi("顺时针旋转")} onClick={(e) => { e.stopPropagation(); rotateImage(90); }}>
                    <RotateCw size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
            </div>

            <div className="sketch-lightbox-pill">
                <LightboxIconButton label={tUi("缩小")} onClick={(e) => { e.stopPropagation(); handleZoomStep(0.85); }}>
                    <ZoomOut size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
                <span className="sketch-lightbox-zoom-label">{zoomPercent}%</span>
                <input
                    type="range"
                    className="sketch-lightbox-zoom-slider"
                    min={sliderMin}
                    max={sliderMax}
                    value={Math.min(sliderMax, Math.max(sliderMin, zoomPercent))}
                    onChange={(e) => {
                        e.stopPropagation();
                        zoomFromViewportCenter(Number(e.target.value) / 100);
                    }}
                    aria-label={tUi("缩放")}
                />
                <LightboxIconButton label={tUi("放大")} onClick={(e) => { e.stopPropagation(); handleZoomStep(1.18); }}>
                    <ZoomIn size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
                <span className="sketch-lightbox-pill-divider" aria-hidden />
                <LightboxIconButton label={tUi("适应窗口")} onClick={(e) => { e.stopPropagation(); handleResetView(); }}>
                    <Expand size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
                <LightboxIconButton
                    label={tUi("原始尺寸")}
                    onClick={(e) => {
                        e.stopPropagation();
                        zoomFromViewportCenter(1);
                    }}
                >
                    <Scan size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
            </div>

            <div className="sketch-lightbox-pill">
                <LightboxIconButton label={tUi("下载")} onClick={handleDownloadMedia}>
                    <Download size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
                <span className="sketch-lightbox-pill-divider" aria-hidden />
                <LightboxIconButton label={tUi("关闭 (Esc)")} onClick={(e) => { e.stopPropagation(); onClose(); }}>
                    <X size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
            </div>
        </div>
    );

    const renderMediaTopToolbar = () => (
        <div className="sketch-lightbox-top" onClick={(e) => e.stopPropagation()}>
            <div className="sketch-lightbox-pill">
                {(currentMediaType === 'image' || currentMediaType === 'video') && (
                    <>
                        <LightboxIconButton label={tUi("下载")} onClick={handleDownloadMedia}>
                            <Download size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                        </LightboxIconButton>
                        <span className="sketch-lightbox-pill-divider" aria-hidden />
                    </>
                )}
                <LightboxIconButton label={tUi("关闭 (Esc)")} onClick={(e) => { e.stopPropagation(); onClose(); }}>
                    <X size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                </LightboxIconButton>
            </div>
        </div>
    );

    const renderBottomBar = () => {
        if (imageCount <= 1) return null;
        return (
            <div
                className={`sketch-lightbox-bottom-bar transition-all duration-150 ${
                    viewMode === 'single' && flyPhase !== 'enter' && (currentMediaType !== 'image' || viewReady)
                        ? 'opacity-100 translate-y-0'
                        : 'opacity-0 translate-y-2 pointer-events-none'
                }`}
                style={{
                    opacity: flyPhase === 'exit' ? 0 : undefined,
                    transition: `opacity ${UPLOAD_LIGHTBOX_EXIT_MS}ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`,
                    pointerEvents: flyPhase === 'exit' ? 'none' : undefined,
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <span className="sketch-lightbox-page-text">
                    {selectedIndex + 1} / {imageCount}
                </span>
                <div className="sketch-lightbox-dots">
                    {loadedMjImages.map((_, idx) => (
                        <button
                            key={idx}
                            type="button"
                            className={`sketch-lightbox-dot ${idx === selectedIndex ? 'sketch-lightbox-dot--active' : ''}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                preloadAndSelectIndex(idx);
                            }}
                            aria-label={tUi("第 {0} 项", idx + 1)}
                        />
                    ))}
                </div>
            </div>
        );
    };

    const chromeOpen = flyPhase !== 'enter';
    const chromeFadeStyle = {
        opacity: flyPhase === 'exit' ? 0 : 1,
        transition: `opacity ${UPLOAD_LIGHTBOX_EXIT_MS}ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`,
        pointerEvents: flyPhase === 'exit' ? 'none' : undefined,
    } as const;

    return (
        <div
            className={`sketch-lightbox sketch-lightbox-overlay${overlayFastClass} ${
                isCanvasFullscreen ? 'absolute inset-0 z-[100]' : 'fixed inset-0 z-[200]'
            } flex flex-col items-center justify-center`}
            data-demo-playlist={isCarousel || undefined}
            style={{
                ...motionBackdropStyle,
                ...(lightboxMotionRef.current && flyPhase !== 'show'
                    ? { background: 'transparent', backdropFilter: 'none', WebkitBackdropFilter: 'none' }
                    : undefined),
                ...(!lightboxMotionRef.current && flyPhase === 'exit'
                    ? {
                          opacity: 0,
                          transition: `opacity 220ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`,
                      }
                    : undefined),
            }}
            onClick={() => {
                setInfoOpen(false);
                onClose();
            }}
        >
            {motionBackdrop}
            {motionPreview || stillPreview}
            {/* 背景层 */}
            <div className="absolute inset-0 z-0" aria-hidden />

            {viewMode === 'single' && chromeOpen &&
            ((currentMediaType === 'image' && viewReady) || currentMediaType === 'video')
                ? <div style={chromeFadeStyle}>{renderTopLeftTools()}</div>
                : null}

            {viewMode === 'single' && chromeOpen && currentMediaType === 'image' && viewReady
                ? <div style={chromeFadeStyle}>{renderImageTopToolbar()}</div>
                : chromeOpen
                  ? <div style={chromeFadeStyle}>{renderMediaTopToolbar()}</div>
                  : null}

            {/* 内容层 */}
            <div className="w-full h-full relative overflow-visible flex flex-col items-center justify-center pointer-events-none z-10" style={{ visibility: flyPhase === 'exit' ? 'hidden' : undefined }}>
                <div
                    className={`absolute inset-0 w-full h-full flex flex-col items-center justify-center transition-opacity duration-150 pointer-events-auto ${
                        viewMode === 'single' ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                    }`}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) {
                            setInfoOpen(false);
                            onClose();
                        }
                    }}
                >
                    {isCarousel ? <LightboxDemoCarousel urls={(item.mjImages || []).map((url, index) => loadedMjImages[index] || url)} types={item.mjMediaTypes} thumbnails={item.mjThumbnails} index={selectedIndex} imageSize={carouselImageSize} previewWidth={carouselPreviewWidth} containerRef={carouselRef} ready={viewReady} onSelect={preloadAndSelectIndex}>{renderSingleContent()}</LightboxDemoCarousel> : renderSingleContent()}
                    {isCarousel && imageCount > 1 && chromeOpen && <>
                        <button type="button" className="lightbox-demo-arrow lightbox-demo-arrow--previous" style={chromeFadeStyle} aria-label={tUi('上一张幻灯片')} onClick={(e) => { e.stopPropagation(); goPlaylistByDelta(-1); }}><ChevronLeft size={22} /></button>
                        <button type="button" className="lightbox-demo-arrow lightbox-demo-arrow--next" style={chromeFadeStyle} aria-label={tUi('下一张幻灯片')} onClick={(e) => { e.stopPropagation(); goPlaylistByDelta(1); }}><ChevronRight size={22} /></button>
                    </>}
                </div>
            </div>

            {renderBottomBar()}

            {/* 次要操作栏 — 发送到画布 / 复制等 */}
            <div
                className={`sketch-lightbox-bottom transition-all duration-150 ${
                    viewMode === 'single' && chromeOpen && (currentMediaType !== 'image' || viewReady)
                        ? 'opacity-100 translate-y-0'
                        : 'opacity-0 translate-y-2 pointer-events-none'
                }`}
                style={chromeOpen ? chromeFadeStyle : undefined}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sketch-lightbox-actions">
                    <span className="sketch-lightbox-action-title" title={actionTitle}>
                        <FileImage size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} className="shrink-0 opacity-70" />
                        <span className="truncate">{actionTitle}</span>
                    </span>
                    {isCloudDisplay && copyableImageUrl && !hideMediaHostingDomain ? (
                        <>
                            <span className="sketch-lightbox-action-divider" aria-hidden />
                            <span
                                className="sketch-lightbox-oss-url truncate max-w-[min(42vw,280px)]"
                                title={copyableImageUrl}
                            >
                                {copyableImageUrl.replace(/^https?:\/\//i, '')}
                            </span>
                        </>
                    ) : null}
                    {isCloudDisplay && copyableImageUrl && !hideMediaHostingDomain ? (
                        <>
                            <span className="sketch-lightbox-action-divider" aria-hidden />
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    navigator.clipboard.writeText(copyableImageUrl).then(() => {
                                        console.log('[Lightbox] OSS URL copied');
                                    }).catch((err) => {
                                        console.error('[Lightbox] 复制地址失败:', err);
                                    });
                                }}
                                className="sketch-lightbox-action"
                                title={copyableImageUrl}
                            >
                                <Link2 size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                                {tUi("复制地址")}</button>
                        </>
                    ) : null}
                    {onSendToCanvas && currentMediaType === 'image' && displayUrl ? (
                        <>
                            <span className="sketch-lightbox-action-divider" aria-hidden />
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const sendUrl = resolveLightboxSendToCanvasUrl(
                                        item,
                                        displayUrl,
                                        copyableImageUrl,
                                        selectedIndex,
                                    );
                                    if (sendUrl) onSendToCanvas([sendUrl]);
                                    onClose();
                                }}
                                className="sketch-lightbox-action"
                                title={tUi("将当前预览图发送到画布（新建图片节点）")}
                            >
                                <Send size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                                {tUi("发送到画布")}</button>
                        </>
                    ) : null}
                    {showPromptCopy && <><span className="sketch-lightbox-action-divider" aria-hidden />
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            void (async () => {
                                try {
                                    const { resolveHistoryItemPrompt } = await import('../../utils/historyPersistence');
                                    const text = await resolveHistoryItemPrompt(item);
                                    if (!text) return;
                                    await navigator.clipboard.writeText(text);
                                    console.log('提示词已复制');
                                } catch (err) {
                                    console.error('复制失败:', err);
                                }
                            })();
                        }}
                        className="sketch-lightbox-action"
                        title={tUi("复制提示词")}
                    >
                        <Copy size={LIGHTBOX_TOOLBAR_ICON} strokeWidth={1.5} />
                        {tUi("复制")}</button></>}
                </div>
            </div>

            {contextMenu && (
                <div
                    className="sketch-lightbox-context-menu fixed py-1 min-w-[180px] z-[300]"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        className="w-full px-4 py-2 text-left text-sm transition-colors flex items-center gap-2"
                        onClick={(e) => {
                            e.stopPropagation();
                            const selectedUrls = [...selectedGridIndices]
                                .sort((a, b) => a - b)
                                .map((idx) => loadedMjImages[idx])
                                .filter(Boolean);
                            if (selectedUrls.length > 0 && onSendToCanvas) {
                                onSendToCanvas(selectedUrls);
                                onClose();
                            }
                            setContextMenu(null);
                        }}
                    >
                        <Grid size={14} strokeWidth={1.5} />
                        {tUi("发送到画布 (")}{selectedGridIndices.length}{tUi("张)")}</button>
                </div>
            )}
        </div>
    );
}

function areLightboxPropsEqual(prev: LightboxProps, next: LightboxProps): boolean {
    if (prev.item !== next.item) {
        if (!prev.item || !next.item) return false;
        if (prev.item.type !== next.item.type || prev.item.url !== next.item.url) return false;
        if (prev.item.originalUrl !== next.item.originalUrl) return false;
        if (prev.item.thumbnailUrl !== next.item.thumbnailUrl || prev.item._ossThumbnailUrl !== next.item._ossThumbnailUrl) return false;
        if (prev.item._ossLightboxPending !== next.item._ossLightboxPending) return false;
        if (prev.item._ossRemoteUrl !== next.item._ossRemoteUrl) return false;
        if (prev.item._globalOssUrlOnly !== next.item._globalOssUrlOnly) return false;
        if (prev.item.ossUploaded !== next.item.ossUploaded) return false;
        if (prev.item.id !== next.item.id || prev.item._assetId !== next.item._assetId || prev.item.fallbackAssetId !== next.item.fallbackAssetId) return false;
        const prevMjKey = (prev.item.mjImages ?? []).join('\u0000');
        const nextMjKey = (next.item.mjImages ?? []).join('\u0000');
        if (prevMjKey !== nextMjKey) return false;
        if ((prev.item.mjThumbnails ?? []).join('\u0000') !== (next.item.mjThumbnails ?? []).join('\u0000')) return false;
        if (prev.item.selectedMjImageIndex !== next.item.selectedMjImageIndex) return false;
        if (prev.item.preferDisplayUrls !== next.item.preferDisplayUrls) return false;
        const prevTypes = (prev.item.mjMediaTypes ?? []).join('\u0000');
        const nextTypes = (next.item.mjMediaTypes ?? []).join('\u0000');
        if (prevTypes !== nextTypes) return false;
    }
    return (
        prev.onClose === next.onClose &&
        prev.onNavigate === next.onNavigate &&
        prev.onSendToCanvas === next.onSendToCanvas &&
        prev.showPromptCopy === next.showPromptCopy &&
        prev.openingMotion === next.openingMotion &&
        prev.quickOpen === next.quickOpen &&
        prev.fastBackdrop === next.fastBackdrop &&
        prev.skipOpeningAnimation === next.skipOpeningAnimation &&
        prev.isCanvasFullscreen === next.isCanvasFullscreen &&
        prev.canvasContainerRef === next.canvasContainerRef &&
        prev.toastLoading === next.toastLoading &&
        prev.toastSuccess === next.toastSuccess &&
        prev.toastError === next.toastError &&
        prev.removeToast === next.removeToast &&
        prev.fitBottomExtra === next.fitBottomExtra
    );
}

export const Lightbox = React.memo(LightboxInner, areLightboxPropsEqual);
export default Lightbox;
