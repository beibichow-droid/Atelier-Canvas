import React, { useCallback, useRef, useState, useEffect, useLayoutEffect, useDeferredValue, memo, useMemo } from 'react';
import { X, FolderOpen, LayoutGrid, Trash2, Check, RefreshCw, Copy, Play, RotateCw, Loader2, Download, HardDrive, Settings, Cloud, AlertCircle, Search, Box, Layers, Maximize2 } from 'lucide-react';
import { openThreeDHistoryPreview } from '../../features/threeD/openThreeDHistoryPreview';
import { isFalImageHistoryItem } from '../../utils/falImageHistory';
import { AudioPlayer, SlidingSegmentedRow } from '../UI';
import './historyCard.css';
import { useHistoryPanelStyle, type HistoryPanelStyle } from '../../utils/historyPanelStyle';
import { HistoryGenerationProgress } from '../UI/HistoryGenerationProgress';
import { FailBot } from '../nodes/genImageVideo/GenNodeFailureOverlay';
import { OssDisplayImage } from '../UI/OssDisplayImage';
import { stashUploadLightboxMotion } from '../nodes/inputImage/UploadFullscreenView';
import type { CanvasNode, HistoryItem, LocalServerConfig } from '../../types';
import { useRuntimeTask, useRuntimeTaskStatus } from '../../stores/taskRuntimeStore';
import { useLazyContent, useLazyContents } from '../../hooks/useLazyContent';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { subscribeMediaBlobInvalidation } from '../../utils/mediaBlobInvalidation';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { enqueueDeleteCachesForHistoryItem } from '../../utils/historyCacheDelete';
import { resolveHistoryItemPrompt } from '../../utils/historyPersistence';
import { initializeHistory } from '../../utils/stateInitializers';
import {
    getHistoryAudioAssetId,
    formatHistoryItemDisplayTime,
    sortHistoryItemsNewestFirst,
    truncateMusicTitleForHistory,
} from '../../utils/historySort';
import { getJimengCliProviderLabel } from '../../utils/jimengCliUrl';
import { useHistoryOssBackup } from '../../hooks/useHistoryOssBackup';
import { useMediaHostingBackupUi } from '../../hooks/useMediaHostingBackupUi';
import {
    HISTORY_OSS_RESTORED_EVENT,
    coldReadHistoryItemFromOss,
    isAliyunOssHttpsUrlForHistory,
    isHistoryOssPublicUrlKnownMissing,
} from '../../utils/historyOssBackup';
import {
    getHistoryListResolvedCache,
    patchHistoryListResolvedCache,
} from '../../utils/historyListResolvedCache';
import {
    hasOssServerThumbProcess,
    historyItemSkipsLocalAssetRestore,
    isHistoryGlobalOssDisplay,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    pickHistoryHybridListThumb,
    pickHistoryVideoListCoverUrl,
    pickHistoryOssHttpsUrl,
    pickHistoryOssOriginalUrl,
    pickHistoryOssThumbUrl,
    pickHistoryMjSlotOriginalUrl,
    pickHistoryMjSlotThumbUrl,
    resolveHistoryLightboxOssOriginalUrl,
    isHistoryLightboxOssOnlyMode,
    resolveGlobalOssThumbnailToOriginalUrl,
    toHistoryOssBareOriginalUrl,
    healHistoryMjImagesFromStoredThumbs,
    readHistoryHybridListThumbnail,
    backfillGlobalOssListThumbnailFromOssUrl,
    ensureHistoryVideoListCoverWebp,
    ensureHistoryImageListCoverWebp,
    isHistoryImageCoverEnsureDone,
    markHistoryImageCoverEnsureDone,
    tryBeginHistoryImageCoverEnsure,
    resetHistoryImageCoverEnsure,
    isGlobalOssUploadEnabled,
    isHistoryItemCloudStored,
    shouldShowHistoryCloudBackupBadge,
    shouldShowHistoryLocalCacheBadge,
    filterHistoryByCurrentStorageMode,
    adoptRemoteVideoResultToGlobalOss,
    historyPatchFromAdoptedVideo,
} from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../../utils/mediaHostingOss';
import { isPosHostedHttpUrl } from '../../utils/posS3';
import { isHistoryBackupFolderOssUrl } from '../../utils/historyOssBackup';
import {
    acceptHistoryListDisplayUrl,
    acceptThreeDHistoryListCoverUrl,
    acceptStableHistoryAudioPlayUrl,
    isHistoryPromptPreview,
    isStableHistoryListDisplayUrl,
    pickSafeLegacyHistoryListThumbnail,
    pickStableHistoryAudioPlayUrl,
    shouldResolveHistoryListOriginal,
} from '../../utils/historyListLoadPolicy';
import { acquireHistoryListMediaIo } from '../../utils/historyRemoteFetchGate';
import { yieldToMain } from '../../utils/yieldToMain';
import { awaitCanvasViewportGestureIdle, isCanvasViewInteracting } from '../../utils/canvasDragState';
import { attachHistoryPanelInteraction } from './historyPanelInteraction';
import {
    areHistoryCardGridLayoutsEqual,
    getHistoryVisibleRows,
    type HistoryCardGridLayout,
} from './historyVirtualRows';
import { createHistoryPanelStorageFilter } from './historyPanelStorageFilter';
import {
    captureHistoryScroll, restoreHistoryScroll, historyPanelViewState,
    rememberHistoryScroll, persistHistoryPanelView, type HistoryMediaTypeFilter,
} from './historyPanelViewState';
import type { HistoryProjectScope } from './historyPanelViewState';
import { useStudioShellValue } from '../../app/studioShell/studioShellStore';

/** 阿里云 OSS 公网直链：WebView 中会被 CORS 拦截，不可直接作 img/video src */
function isAliyunOssHttpsUrl(url: string | undefined): boolean {
    return !!url && /^https?:\/\//i.test(url) && /aliyuncs\.com/i.test(url);
}

/** 本应用图床封面候选 */
function isAppOssThumbCandidate(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    return (
        !!u &&
        isOssPublicHttpUrl(u) &&
        Boolean(acceptHistoryListDisplayUrl(u))
    );
}

/** 是否为可作封面/缩略图的图片 URL（避免把 OSS 上不存在的 preview 或 mp4 当列表图） */
function isLikelyImageDisplayUrl(url: string | undefined): boolean {
    if (!url) return false;
    if (url.startsWith('data:image') || url.startsWith('blob:')) return true;
    const lower = url.toLowerCase();
    if (lower.startsWith('data:video/')) return false;
    return (
        /\.(jpe?g|png|webp|gif|bmp)(\?|$)/i.test(lower) ||
        lower.includes('/thumbnails/')
    );
}

/** 本地 blob/data 优先于 OSS，避免灯箱用 originalUrl 直连 aliyuncs 导致加载失败 */
function isLocalDisplayUrl(url: string | undefined): boolean {
    if (!url) return false;
    return url.startsWith('blob:') || url.startsWith('data:') || (!isOssPublicHttpUrl(url) && !isAliyunOssHttpsUrl(url));
}

import {
    healStaleGeneratingHistoryItem,
    isHistoryItemStaleGenerating,
    formatHistoryDurationMs,
    historyItemHasDisplayableResult,
} from '../../utils/historyTaskLifecycle';
import { isGrokImageModel } from '../../config/api.constants';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 合并磁盘与内存历史：内存中已终态（completed/failed）不被磁盘旧 generating 覆盖 */
function mergeHistoryItemPreferMemoryTerminal(
    memory: HistoryItem | undefined,
    disk: HistoryItem
): HistoryItem {
    if (!memory) return healStaleGeneratingHistoryItem(disk);
    const merged = { ...disk, ...memory };
    const memTerminal = memory.status === 'completed' || memory.status === 'failed';
    const diskStaleGenerating = disk.status === 'generating';
    if (memTerminal && diskStaleGenerating) {
        merged.status = memory.status;
        merged.progress =
            memory.progress ??
            (memory.status === 'completed' ? 100 : 0);
        if (memory.url) merged.url = memory.url;
        if (memory.errorMsg) merged.errorMsg = memory.errorMsg;
        if (memory.durationMs != null) merged.durationMs = memory.durationMs;
        if (memory.generationTime) merged.generationTime = memory.generationTime;
    } else if (
        memory.status === 'generating' &&
        disk.status === 'generating' &&
        (memory.progress ?? 0) > (disk.progress ?? 0)
    ) {
        merged.progress = memory.progress;
    }
    return healStaleGeneratingHistoryItem(merged);
}

/** 抽出来的云端封面写回历史，删除时才能一起删掉 thumbnails/ 对象。 */
function rememberHistoryCloudPoster(
    item: HistoryItem,
    cover: string | null | undefined,
    onSetHistory: (updater: (prev: HistoryItem[]) => HistoryItem[]) => void,
): void {
    const url = String(cover || '').trim();
    if (!url || !/\/thumbnails\//i.test(url)) return;
    if (item.thumbnailUrl === url || item._ossThumbnailUrl === url || item.videoPosterUrl === url) return;
    onSetHistory((prev) =>
        prev.map((h) =>
            h.id === item.id
                ? { ...h, thumbnailUrl: url, _ossThumbnailUrl: url, videoPosterUrl: url }
                : h,
        ),
    );
}

/** 过滤会话内已确认 404 的 OSS URL，并拒绝列表 blob:（对齐路径化小图） */
function pickSafeHistoryListDisplayUrl(url: string | undefined | null): string | undefined {
    const u = String(url || '').trim();
    if (!u) return undefined;
    if (isOssPublicHttpUrl(u) && isHistoryOssPublicUrlKnownMissing(u)) return undefined;
    return acceptHistoryListDisplayUrl(u);
}

/** 生成历史 → 灯箱：云端 OSS 只出网原图/原视频（对齐特稳：禁止 data/blob 冒充全局 OSS 链） */
function buildHistoryLightboxPayload(
    item: HistoryItem,
    opts: {
        localResolvedUrl: string | null;
        loadedOriginalUrl?: string;
        localResolvedMjUrls?: string[] | null;
        displayMjOriginals?: string[];
        mjIndex?: number;
    }
): HistoryItem {
    // 删除切图节点并刷新后：先用缩略图 dedup 自愈四槽 images/
    item =
        isHistoryLightboxOssOnlyMode(item) || item._globalOssUrlOnly || item.ossUploaded
            ? healHistoryMjImagesFromStoredThumbs(item)
            : item;
    const mjIndex = opts.mjIndex ?? item.selectedMjImageIndex ?? 0;
    const ossOnly = isHistoryLightboxOssOnlyMode(item);
    const mjAssetIds = (item as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds;
    const selectedAssetId = mjAssetIds?.[mjIndex] || item._assetId || item.id;
    const ossRemoteRaw =
        (item.mjImages && item.mjImages.length > 1
            ? pickHistoryMjSlotOriginalUrl(item, mjIndex)
            : null) ||
        resolveHistoryLightboxOssOriginalUrl(item) ||
        undefined;
    // 剥掉列表封面 l_512 / imageView2，灯箱与发送到画布一律裸 images/ 原图（HTTPS 直连，不进 JS blob）
    const ossRemote =
        (ossRemoteRaw && toHistoryOssBareOriginalUrl(ossRemoteRaw)) || ossRemoteRaw || undefined;

    const candidates: (string | undefined)[] = [
        opts.localResolvedUrl || undefined,
        opts.loadedOriginalUrl,
    ];
    if (item.mjImages && item.mjImages.length > 1) {
        candidates.unshift(
            opts.displayMjOriginals?.[mjIndex],
            opts.localResolvedMjUrls?.[mjIndex],
            pickHistoryMjSlotOriginalUrl(item, mjIndex) || undefined
        );
    }

    let mainUrl: string | undefined;
    if (ossOnly) {
        // 与 19-特稳一致：全局 OSS 灯箱只认公网原图 HTTPS
        mainUrl = ossRemote;
    } else if (
        item.mjImages &&
        item.mjImages.length > 1 &&
        mjAssetIds?.[mjIndex] &&
        selectedAssetId
    ) {
        // MJ 本地四图：主图句柄交给 Lightbox 按 _assetId 读原图；勿把列表 preview 当大图
        // local-asset:// 仅作内部句柄，禁止写入 mjImages（会被 <img src> 直接加载 → ERR_UNKNOWN_URL_SCHEME）
        mainUrl = `local-asset://${encodeURIComponent(selectedAssetId)}`;
    } else {
        mainUrl = candidates.find((u) => u && isLocalDisplayUrl(u) && !u.startsWith('local-asset://'));
        if (!mainUrl) {
            mainUrl = ossRemote;
        }
        if (!mainUrl && selectedAssetId) {
            mainUrl = `local-asset://${encodeURIComponent(selectedAssetId)}`;
        }
    }
    if (item.type === 'video' && mainUrl) {
        mainUrl = getVideoDisplayUrl(mainUrl) || mainUrl;
    }
    const displayUrl = ossOnly ? ossRemote || '' : mainUrl || item.url || '';

    // mjImages：每槽位裸原图 HTTPS（切宫格后的单张）；禁止把复合图 _ossRemoteUrl 填进所有槽位
    const lightboxMjImages = (() => {
        if (!(item.mjImages && item.mjImages.length > 1)) return [] as string[];
        const fromDisplay = opts.displayMjOriginals?.filter(
            (u) => u && !u.startsWith('local-asset://'),
        );
        if (fromDisplay && fromDisplay.length === item.mjImages.length) return fromDisplay;
        return item.mjImages.map((u, i) => {
            const picked = pickHistoryMjSlotOriginalUrl(item, i) || u || '';
            if (!picked || picked.startsWith('local-asset://')) return '';
            if (ossOnly && isOssPublicHttpUrl(picked)) {
                const bare =
                    toHistoryOssBareOriginalUrl(picked) ||
                    resolveGlobalOssThumbnailToOriginalUrl(picked) ||
                    '';
                // 禁止把 thumbnails/-list.webp 塞进灯箱 mjImages
                if (
                    bare &&
                    !/\/thumbnails\//i.test(bare) &&
                    !/-list\.webp(?:$|\?)/i.test(bare)
                ) {
                    return bare;
                }
                if (
                    !/\/thumbnails\//i.test(picked) &&
                    !/-list\.webp(?:$|\?)/i.test(picked) &&
                    !hasOssServerThumbProcess(picked)
                ) {
                    return picked;
                }
                return '';
            }
            return picked;
        });
    })();

    return {
        ...item,
        url: displayUrl,
        originalUrl: ossOnly ? ossRemote || displayUrl : mainUrl || displayUrl,
        // 多图时 _ossRemoteUrl 与当前槽位对齐，避免底栏/复制仍显示复合图
        _ossRemoteUrl: ossRemote || item._ossRemoteUrl,
        _ossThumbnailUrl:
            item.mjImages && item.mjImages.length > 1
                ? pickHistoryMjSlotThumbUrl(item, mjIndex) || item._ossThumbnailUrl
                : item._ossThumbnailUrl,
        _globalOssUrlOnly: ossOnly ? true : item._globalOssUrlOnly,
        ossUploaded: item.ossUploaded,
        _assetId: ossOnly ? undefined : selectedAssetId,
        // 全局 OSS：灯箱直连 images/ HTTPS，避免冷读 blob 导致原生「复制图像链接」抄到 blob:
        ...(ossOnly &&
        ossRemote &&
        isOssPublicHttpUrl(ossRemote) &&
        !/\/thumbnails\//i.test(ossRemote) &&
        !hasOssServerThumbProcess(ossRemote)
            ? { preferDisplayUrls: true }
            : {}),
        ...(item.mjImages && item.mjImages.length > 1
            ? {
                  // OSS：绝不回退到可能被污染的 item.mjImages（thumbnails/-list.webp / 本地 preview）
                  mjImages: ossOnly
                      ? lightboxMjImages
                      : lightboxMjImages.filter(Boolean).length > 0
                        ? lightboxMjImages
                        : item.mjImages,
                  selectedMjImageIndex: mjIndex,
                  // OSS 灯箱禁止再走 _mjAssetIds → 本地 preview_-list.webp
                  _mjAssetIds: ossOnly ? undefined : mjAssetIds,
              }
            : {}),
    };
}

function withHistoryLightboxPreview(item: HistoryItem, source: HTMLElement): HistoryItem {
    if (item.type !== 'image') return item;
    const image = source instanceof HTMLImageElement ? source : source.querySelector('img');
    const src = image?.currentSrc || image?.getAttribute('src') || undefined;
    const rect = image?.getBoundingClientRect();
    const index = item.selectedMjImageIndex ?? 0;
    stashUploadLightboxMotion(item.id, src && rect && rect.width > 2 && rect.height > 2
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? {
            nodeId: `history-preview-${item.id}-${index}`, src,
            rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        } : null);
    const multiple = (item.mjImages?.length || 0) > 1;
    const thumbnailUrl = src || (multiple ? item.mjThumbnails?.[index] : item.thumbnailUrl);
    const mjThumbnails = multiple && src ? [...(item.mjThumbnails || [])] : item.mjThumbnails;
    if (multiple && src && mjThumbnails) mjThumbnails[index] = src;
    return { ...item, thumbnailUrl, mjThumbnails };
}

function resolveHistoryMjGridUrls(item: HistoryItem): { thumbs: string[]; originals: string[] } {
    if (!item.mjImages || item.mjImages.length <= 1) {
        return { thumbs: [], originals: [] };
    }
    const thumbs = item.mjImages.map((_, index) => {
            const explicit = item.mjThumbnails?.[index];
            if (explicit) {
                return pickSafeHistoryListDisplayUrl(
                    normalizeOssPublicHttpUrl(explicit) || explicit
                ) || '';
            }
            const fromPick = pickHistoryMjSlotThumbUrl(item, index);
            // 本地 preview（asset.localhost / preview_）走 accept；勿仅用 legacy /thumbnails/ 闸门
            return (
                pickSafeHistoryListDisplayUrl(fromPick) ||
                pickSafeHistoryListDisplayUrl(pickSafeLegacyHistoryListThumbnail(fromPick)) ||
                ''
            );
        });
    // 必须保留槽位，filter(Boolean) 会让后续索引错位并重复显示同一张。
    const originals = item.mjImages.map(
        (_, i) => pickHistoryMjSlotOriginalUrl(item, i) || item.mjImages![i] || '',
    );
    return { thumbs, originals };
}

function emitHistoryItemDragStart(
    e: React.DragEvent,
    ctx: {
        item: HistoryItem;
        displayOriginalUrl: string | undefined;
        displayAudioUrl: string;
        displayMjItems: string[];
        displayMjOriginals: string[];
        localResolvedMjUrls: string[] | null;
        loadedMjOriginals: string[];
        localResolvedUrl: string | null;
        dragIndex?: number;
    }
): void {
    const { item, dragIndex } = ctx;
    const preferOssOnly = item._globalOssUrlOnly || historyItemSkipsLocalAssetRestore(item);
    const selectedIndex = dragIndex ?? item.selectedMjImageIndex ?? 0;
    const slotRemote = pickHistoryMjSlotOriginalUrl(item, selectedIndex);
    const ossRemoteForDrag =
        slotRemote || item._ossRemoteUrl || item.originalUrl || pickHistoryOssOriginalUrl(item) || '';

    let actualUrl = preferOssOnly ? ossRemoteForDrag || ctx.displayOriginalUrl : ctx.displayOriginalUrl;
    if (item.type === 'audio') {
        actualUrl = ctx.displayAudioUrl || item.audioUrl || item.url || actualUrl;
    }
    let isFromLocalCache =
        !isHistoryItemCloudStored(item) && !preferOssOnly && !!ctx.localResolvedUrl;

    if (item.mjImages && item.mjImages.length > 1) {
        actualUrl = preferOssOnly
            ? ossRemoteForDrag || actualUrl
            : ctx.displayMjOriginals[selectedIndex] ||
              ctx.localResolvedMjUrls?.[selectedIndex] ||
              ctx.loadedMjOriginals[selectedIndex] ||
              pickHistoryMjSlotOriginalUrl(item, selectedIndex) ||
              item.mjImages[selectedIndex] ||
              ctx.displayOriginalUrl;
        if (
            !preferOssOnly &&
            (ctx.displayMjOriginals[selectedIndex] || ctx.localResolvedMjUrls?.[selectedIndex])
        ) {
            isFromLocalCache = true;
        }
    }

    const dragUrl = actualUrl || '';
    e.dataTransfer.effectAllowed = 'copy';
    const localOriginalUrlHint = [
        slotRemote || undefined,
        item.url,
        item.originalUrl,
        item._ossRemoteUrl,
    ].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/\/thumbnails\//i.test(u));
    const mjAssetIds = (item as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds;
    const dragAssetId =
        !preferOssOnly && item.mjImages && mjAssetIds && mjAssetIds.length > 0
            ? mjAssetIds[Math.min(selectedIndex, mjAssetIds.length - 1)] || mjAssetIds[0]
            : !preferOssOnly
              ? (item as HistoryItem & { _assetId?: string })._assetId || item.id
              : undefined;
    const canonicalMjOriginals =
        item.mjImages?.map(
            (u, idx) => pickHistoryMjSlotOriginalUrl(item, idx) || u || '',
        ) || [];

    const cardImg = e.currentTarget instanceof Element
        ? e.currentTarget.querySelector('img')
        : null;
    const cardW = cardImg && cardImg.naturalWidth > 0 ? cardImg.naturalWidth : 0;
    const cardH = cardImg && cardImg.naturalHeight > 0 ? cardImg.naturalHeight : 0;
    const cardPreviewUrl = cardW && cardH ? cardImg?.currentSrc || cardImg?.src : undefined;
    const dragWidth = Number(item.width) > 0 ? item.width : cardW || undefined;
    const dragHeight = Number(item.height) > 0 ? item.height : cardH || undefined;

    e.dataTransfer.setData(
        'application/json',
        JSON.stringify({
            type: 'history-item',
            item: {
                id: item.id,
                url: dragUrl,
                type: item.type,
                prompt: item.prompt,
                width: dragWidth,
                height: dragHeight,
                ratio: item.ratio,
                videoPosterUrl: item.type === 'video' ? cardPreviewUrl || item.videoPosterUrl : item.videoPosterUrl,
                modelName: item.modelName,
                ...(item.type === 'audio'
                    ? {
                          audioUrl: ctx.displayAudioUrl || item.audioUrl || dragUrl,
                          musicTitle: item.musicTitle,
                      }
                    : {}),
                ...(item.type === '3d'
                    ? {
                          url: item.url || dragUrl,
                          originalUrl: item.originalUrl || item.url || dragUrl,
                          thumbnailUrl: item._ossThumbnailUrl || item.thumbnailUrl,
                          threeDFormat: item.threeDFormat,
                          threeDFiles: item.threeDFiles,
                      }
                    : {}),
                originalUrl: isFromLocalCache ? undefined : slotRemote || item.originalUrl,
                thumbnailUrl:
                    (item.type === 'video' ? cardPreviewUrl : undefined) ||
                    pickHistoryMjSlotThumbUrl(item, selectedIndex) || item.thumbnailUrl,
                ossUploaded: isFromLocalCache ? false : item.ossUploaded,
                _globalOssUrlOnly: isFromLocalCache ? false : item._globalOssUrlOnly,
                _ossRemoteUrl: isFromLocalCache ? undefined : slotRemote || item._ossRemoteUrl,
                _ossThumbnailUrl: isFromLocalCache
                    ? undefined
                    : pickHistoryMjSlotThumbUrl(item, selectedIndex) || item._ossThumbnailUrl,
                _preferLocalCache: isFromLocalCache,
                _localOriginalUrlHint: isFromLocalCache ? localOriginalUrlHint : undefined,
                _historySelectedOriginalUrl: slotRemote || undefined,
                _historySelectedThumbUrl:
                    pickHistoryMjSlotThumbUrl(item, selectedIndex) || undefined,
                mjImages:
                    (item.mjImages?.length ?? 0) > 1
                        ? preferOssOnly
                            ? canonicalMjOriginals
                            : ctx.displayMjOriginals.some(Boolean)
                              ? ctx.displayMjOriginals.map(
                                    (u, idx) => u || canonicalMjOriginals[idx] || '',
                                )
                              : canonicalMjOriginals
                        : (item.mjImages ?? []),
                mjThumbnails: item.mjThumbnails,
                mjImageInfo: item.mjImageInfo,
                selectedMjImageIndex: selectedIndex,
                _assetId: dragAssetId,
                _mjAssetIds: preferOssOnly ? undefined : mjAssetIds,
            },
        })
    );

    if (cardImg && cardImg.naturalWidth > 0) {
        e.dataTransfer.setDragImage(
            cardImg,
            Math.min(40, Math.round(cardImg.clientWidth / 2) || 40),
            Math.min(40, Math.round(cardImg.clientHeight / 2) || 40),
        );
    }
}

// ============================================
// 虚拟列表优化的历史记录列表
// ============================================
interface HistoryVirtualListProps {
    history: HistoryItem[];
    viewKey: string;
    isDark: boolean;
    panelStyle?: HistoryPanelStyle;
    emptyLabel?: string;
    selectedItemId?: string | null;
    onSelectItem?: (item: HistoryItem | null) => void;
    /** 面板打开时才允许加载/显示 OSS/本地媒体。不要绑画布拖动/缩放：关掉会卸载已显示缩略图并转圈。交互期新 I/O 由 useLazyContent 自行暂停。 */
    mediaLoadEnabled?: boolean;
    thumbnailsRefreshTrigger?: number; // 用于手动刷新缩略图
    hasMoreHistory?: boolean;
    onLoadMoreHistory?: () => void;
    onSetLightboxItem: (item: HistoryItem | null) => void;
    onSetLightboxOpen: (open: boolean) => void;
    onSetHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    onHistoryContextMenu: (e: React.MouseEvent, item: HistoryItem) => void;
    onRefreshVideo?: (item: HistoryItem) => void;
    onRefreshAudio?: (item: HistoryItem) => void;
    onRefresh3d?: (item: HistoryItem) => void;
    onRefreshFalImage?: (item: HistoryItem) => void;
    onRefreshMjImage?: (item: HistoryItem) => void;
    onRefreshComfyTask?: (item: HistoryItem) => void;
    onRefreshNanoBanana?: (item: HistoryItem) => void;
}

const ITEM_HEIGHT = 104; // 新版画廊：沉浸双列纯图瓦片高度
const CLASSIC_ITEM_HEIGHT = 200; // 旧版卡片：内边距 8 + 预览 140 + 文字区约 48 + 间距 4
const CLASSIC_CODEX_ITEM_HEIGHT = 216; // 旧版 Codex 卡片额外展示可复制的任务 ID
const ITEM_GAP = 6;
const CLASSIC_ITEM_GAP = 8;
const LIST_PADDING_X = 8;
const MIN_CARD_WIDTH = 96; // 新版 240px 侧栏下稳定展示 2 列高密度画廊
const CLASSIC_MIN_CARD_WIDTH = 150; // 旧版 240px 侧栏下展示单列大图卡片
const OVERSCAN = 2; // 双列模式下上下各预渲染 2 行（约 220px），避免过多屏外图片纹理在拖画布时与画布节点争抢 GPU 瓦片显存
const CLASSIC_OVERSCAN = 3;

type CardVisibilityRegistrar = (el: Element, onVisible: () => void) => () => void;

function getHistoryItemHeight(item: HistoryItem, isClassic: boolean): number {
    if (isClassic) {
        if (String(item.modelName || '').toLowerCase().includes('codex')) return CLASSIC_CODEX_ITEM_HEIGHT;
        return CLASSIC_ITEM_HEIGHT;
    }
    return ITEM_HEIGHT;
}

const HistoryVirtualList: React.FC<HistoryVirtualListProps> = memo(({
    history,
    viewKey,
    isDark,
    panelStyle = 'gallery',
    emptyLabel = '暂无生成历史',
    selectedItemId = null,
    onSelectItem,
    mediaLoadEnabled = true,
    thumbnailsRefreshTrigger,
    hasMoreHistory = false,
    onLoadMoreHistory,
    onSetLightboxItem,
    onSetLightboxOpen,
    onSetHistory,
    onHistoryContextMenu,
    onRefreshVideo,
    onRefreshAudio,
    onRefresh3d,
    onRefreshFalImage,
    onRefreshMjImage,
    onRefreshComfyTask,
    onRefreshNanoBanana,
}) => {
    useUiLanguage();
    const containerRef = useRef<HTMLDivElement>(null);
    const [scrollRevision, setScrollRevision] = useState(0);
    const [containerHeight, setContainerHeight] = useState(500);
    const [containerWidth, setContainerWidth] = useState(238);
    const scrollTopRef = useRef(historyPanelViewState.positions[viewKey]?.top ?? 0);
    useEffect(() => {
        if (containerRef.current) return attachHistoryPanelInteraction(containerRef.current);
    }, []);

    // 共享单个 IntersectionObserver：避免滚动时每张卡片频繁创建/销毁独立 observer
    const observerCallbacksRef = useRef<Map<Element, () => void>>(new Map());
    const sharedObserverRef = useRef<IntersectionObserver | null>(null);
    useEffect(() => {
        const root = containerRef.current;
        if (!root) return;
        const callbacks = observerCallbacksRef.current;
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const cb = callbacks.get(entry.target);
                    if (!cb) continue;
                    callbacks.delete(entry.target);
                    observer.unobserve(entry.target);
                    cb();
                }
            },
            {
                root,
                // 接近视口才挂 src；预取约两行高度，滚到时已解码完成，避免边滚边弹图
                rootMargin: '240px 0px',
                threshold: 0,
            }
        );
        sharedObserverRef.current = observer;
        for (const el of callbacks.keys()) {
            observer.observe(el);
        }
        return () => {
            observer.disconnect();
            sharedObserverRef.current = null;
        };
    }, [viewKey]);

    const registerCardVisibility = useCallback<CardVisibilityRegistrar>((el, onVisible) => {
        const callbacks = observerCallbacksRef.current;
        callbacks.set(el, onVisible);
        sharedObserverRef.current?.observe(el);
        return () => {
            callbacks.delete(el);
            sharedObserverRef.current?.unobserve(el);
        };
    }, []);
    
    // 监听容器尺寸变化（宽高）
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        
        const updateSize = () => {
            if (container.clientHeight > 0) setContainerHeight(container.clientHeight);
            if (container.clientWidth > 0) setContainerWidth(container.clientWidth);
        };
        
        updateSize();
        const resizeObserver = new ResizeObserver(updateSize);
        resizeObserver.observe(container);
        
        return () => resizeObserver.disconnect();
    }, []);
    
    const isClassic = panelStyle === 'classic';
    const activeGap = isClassic ? CLASSIC_ITEM_GAP : ITEM_GAP;
    const activeOverscan = isClassic ? CLASSIC_OVERSCAN : OVERSCAN;

    // 响应式列数：新版默认 2 列画廊网格；旧版在 240px 侧栏中保持单列大图卡片
    const cols = isClassic
        ? Math.max(1, Math.floor((containerWidth - 12) / (CLASSIC_MIN_CARD_WIDTH + activeGap)))
        : Math.max(2, Math.floor((containerWidth - LIST_PADDING_X * 2 + activeGap) / (MIN_CARD_WIDTH + activeGap)));
    const cardWidth = isClassic
        ? (cols > 1 ? (containerWidth - 12 - activeGap * (cols - 1)) / cols : containerWidth - 24)
        : Math.max(64, (containerWidth - LIST_PADDING_X * 2 - activeGap * (cols - 1)) / cols);

    const { rowHeights, rowOffsets, totalHeight } = useMemo(() => {
        const rowCount = Math.ceil(history.length / cols) || 0;
        const heights: number[] = [];
        for (let row = 0; row < rowCount; row++) {
            let maxH = 0;
            for (let col = 0; col < cols; col++) {
                const idx = row * cols + col;
                if (idx >= history.length) break;
                maxH = Math.max(maxH, getHistoryItemHeight(history[idx], isClassic));
            }
            heights.push(maxH);
        }
        const offsets: number[] = [];
        let acc = activeGap;
        for (const h of heights) {
            offsets.push(acc);
            acc += h + activeGap;
        }
        return { rowHeights: heights, rowOffsets: offsets, totalHeight: acc };
    }, [history, cols, isClassic, activeGap]);

    useLayoutEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const saved = historyPanelViewState.positions[viewKey];
        const top = Math.min(restoreHistoryScroll(history, saved, rowOffsets, cols), Math.max(0, totalHeight + 12 - container.clientHeight));
        container.scrollTop = top;
        if (scrollTopRef.current !== top) {
            scrollTopRef.current = top;
            setScrollRevision(value => value + 1);
        }
        // Keep the record anchor while delayed pages are still loading.
        if (history.length && (!saved?.id || history.some(item => item.id === saved.id) || !hasMoreHistory)) {
            rememberHistoryScroll(viewKey, captureHistoryScroll(history, top, rowOffsets, cols));
        }
    }, [history, viewKey, rowOffsets, cols, totalHeight, containerHeight, hasMoreHistory]);

    useEffect(() => {
        const saved = historyPanelViewState.positions[viewKey];
        if (hasMoreHistory && saved?.id && !history.some(item => item.id === saved.id)) onLoadMoreHistory?.();
    }, [history, viewKey, hasMoreHistory, onLoadMoreHistory]);

    useEffect(() => {
        window.addEventListener('pagehide', persistHistoryPanelView);
        return () => {
            window.removeEventListener('pagehide', persistHistoryPanelView);
            persistHistoryPanelView();
        };
    }, []);

    useEffect(() => {
        const focusHistoryItem = (historyId: string) => {
            const index = history.findIndex((item) => String(item.id) === String(historyId));
            const container = containerRef.current;
            if (index < 0 || !container) return;
            const row = Math.floor(index / cols);
            const top = Math.max(0, (rowOffsets[row] ?? 0) - container.clientHeight * .28);
            container.scrollTo({ top, behavior: 'smooth' });
            try { sessionStorage.removeItem('projectMemoryHistoryFocus'); } catch { /* ignore */ }
            window.setTimeout(() => {
                const card = document.querySelector<HTMLElement>(`[data-history-item-id="${String(historyId).replace(/["\\]/g, '\\$&')}"]`);
                card?.animate(
                    [{ boxShadow: '0 0 0 1px rgba(249,115,22,.85)' }, { boxShadow: '0 0 0 9px rgba(249,115,22,0)' }],
                    { duration: 950, easing: 'ease-out' },
                );
            }, 180);
        };
        const onFocus = (event: Event) => {
            const historyId = String((event as CustomEvent<{ historyId?: string }>).detail?.historyId || '').trim();
            if (historyId) focusHistoryItem(historyId);
        };
        window.addEventListener('projectMemoryHistoryFocusRequested', onFocus);
        let pending = '';
        try { pending = sessionStorage.getItem('projectMemoryHistoryFocus') || ''; } catch { /* ignore */ }
        if (pending) window.setTimeout(() => focusHistoryItem(pending), 0);
        return () => window.removeEventListener('projectMemoryHistoryFocusRequested', onFocus);
    }, [cols, history, rowOffsets]);

    // 计算可见范围（按行动态高度）
    const { visibleStartRow, visibleEndRow } = useMemo(
        () => getHistoryVisibleRows(rowOffsets, rowHeights, scrollTopRef.current, containerHeight, activeOverscan),
        [scrollRevision, containerHeight, rowOffsets, rowHeights, activeOverscan],
    );

    const startIndex = visibleStartRow * cols;
    const endIndex = Math.min(history.length - 1, (visibleEndRow + 1) * cols - 1);
    
    // scroll 交由原生合成线程驱动；虚拟窗口扩展走 startTransition，避免挂载新行阻塞滚动帧
    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        const el = e.currentTarget;
        const newScrollTop = el.scrollTop;
        if (scrollTopRef.current !== newScrollTop) {
            scrollTopRef.current = newScrollTop;
            rememberHistoryScroll(viewKey, captureHistoryScroll(history, newScrollTop, rowOffsets, cols));
            const next = getHistoryVisibleRows(rowOffsets, rowHeights, newScrollTop, containerHeight, activeOverscan);
            if (next.visibleStartRow !== visibleStartRow || next.visibleEndRow !== visibleEndRow) {
                React.startTransition(() => {
                    setScrollRevision(value => value + 1);
                });
            }
        }

        if (hasMoreHistory && onLoadMoreHistory && !isCanvasViewInteracting()) {
            const remain = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (remain < 480) {
                onLoadMoreHistory();
            }
        }
    }, [hasMoreHistory, onLoadMoreHistory, history, viewKey, cols, rowOffsets, rowHeights, containerHeight, visibleStartRow, visibleEndRow, activeOverscan]);
    
    // 构建可见项
    const visibleItems: Array<{ item: HistoryItem; index: number }> = [];
    for (let i = startIndex; i <= endIndex && i < history.length; i++) {
        visibleItems.push({ item: history[i], index: i });
    }
    
    return (
        <div 
            ref={containerRef}
            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar"
            data-history-scroll="true"
            style={{ overflowAnchor: 'none' }}
            onScroll={handleScroll}
        >
            {history.length === 0 && <div className={`text-center py-8 text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                {tUi(emptyLabel)}
                {hasMoreHistory && <button type="button" className="block mx-auto mt-3 underline" onClick={onLoadMoreHistory}>{tUi("加载更多")}</button>}
            </div>}
            <div 
                className="relative p-1.5"
                style={{ height: totalHeight + 12 }} // 加上padding
            >
                {visibleItems.map(({ item, index }) => {
                    const row = Math.floor(index / cols);
                    const col = index % cols;
                    return (
                    <HistoryItemCard
                        key={item.id}
                        item={item}
                        index={index}
                        isDark={isDark}
                        isClassic={isClassic}
                        isSelected={!isClassic && selectedItemId === item.id}
                        onSelectItem={isClassic ? undefined : onSelectItem}
                        itemHeight={getHistoryItemHeight(item, isClassic)}
                        gridLayout={{
                            row,
                            col,
                            cols,
                            cardWidth,
                            rowHeight: rowHeights[row] ?? (isClassic ? CLASSIC_ITEM_HEIGHT : ITEM_HEIGHT),
                            rowOffset: rowOffsets[row] ?? activeGap,
                            gap: activeGap,
                        }}
                        scrollRootRef={containerRef}
                        registerCardVisibility={registerCardVisibility}
                        shouldLoadMedia={mediaLoadEnabled}
                        thumbnailsRefreshTrigger={thumbnailsRefreshTrigger}
                        onSetLightboxItem={onSetLightboxItem}
                        onSetLightboxOpen={onSetLightboxOpen}
                        onSetHistory={onSetHistory}
                        onHistoryContextMenu={onHistoryContextMenu}
                        onRefreshVideo={onRefreshVideo}
                        onRefreshAudio={onRefreshAudio}
                        onRefresh3d={onRefresh3d}
                        onRefreshFalImage={onRefreshFalImage}
                        onRefreshMjImage={onRefreshMjImage}
                        onRefreshComfyTask={onRefreshComfyTask}
                        onRefreshNanoBanana={onRefreshNanoBanana}
                    />
                );})}
            </div>
        </div>
    );
});

HistoryVirtualList.displayName = 'HistoryVirtualList';

// ============================================
// 单个历史记录卡片（memo优化）
// ============================================
type GridLayout = HistoryCardGridLayout;

interface HistoryItemCardProps {
    item: HistoryItem;
    index: number;
    isDark: boolean;
    isClassic?: boolean;
    isSelected?: boolean;
    onSelectItem?: (item: HistoryItem | null) => void;
    itemHeight: number;
    gridLayout?: GridLayout;
    /** 历史面板打开且卡片进入滚动可视区时才加载 OSS/本地缩略图 */
    shouldLoadMedia?: boolean;
    scrollRootRef?: React.RefObject<HTMLElement | null>;
    registerCardVisibility?: CardVisibilityRegistrar;
    thumbnailsRefreshTrigger?: number;
    onSetLightboxItem: (item: HistoryItem | null) => void;
    onSetLightboxOpen: (open: boolean) => void;
    onSetHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    onHistoryContextMenu: (e: React.MouseEvent, item: HistoryItem) => void;
    onRefreshVideo?: (item: HistoryItem) => void;
    onRefreshAudio?: (item: HistoryItem) => void;
    onRefresh3d?: (item: HistoryItem) => void;
    onRefreshFalImage?: (item: HistoryItem) => void;
    onRefreshMjImage?: (item: HistoryItem) => void;
    onRefreshComfyTask?: (item: HistoryItem) => void;
    onRefreshNanoBanana?: (item: HistoryItem) => void;
}

// 安全转换任何值为字符串，避免对象渲染错误
const safeString = (value: unknown): string => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value === 'object') {
        if ('message' in value && typeof (value as {message: unknown}).message === 'string') {
            return (value as {message: string}).message;
        }
        try {
            return JSON.stringify(value);
        } catch {
            return '[Object]';
        }
    }
    return String(value);
};

const resolveHistoryItemModelLabel = (item: HistoryItem): string => {
    const fromJimengId = getJimengCliProviderLabel(item.apiConfig?.modelId);
    if (fromJimengId) return fromJimengId;
    return safeString(item.modelName);
};

const isCodexHistoryItem = (item: HistoryItem): boolean =>
    String(item.modelName || '').toLowerCase().includes('codex') ||
    item.apiConfig?.modelId === 'codex-image';

/** 生成历史类型筛选：图片 / 视频 / 音频 / 3D */

const HISTORY_MEDIA_TYPE_TABS: ReadonlyArray<{ id: HistoryMediaTypeFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'image', label: '图片' },
    { id: 'video', label: '视频' },
    { id: 'audio', label: '音频' },
    { id: '3d', label: '3D' },
];
const HISTORY_MEDIA_TYPE_LABELS = HISTORY_MEDIA_TYPE_TABS.map((tab) => tab.label);

/** 生成历史范围：全部 SQL 历史 / 仅当前画布项目 */
const HISTORY_PROJECT_SCOPE_TABS: ReadonlyArray<{ id: HistoryProjectScope; label: string }> = [
    { id: 'all', label: '全部历史' },
    { id: 'project', label: '当前项目' },
];

/** 媒体引用归一：去掉查询串与 hash，按文件名尾部比较本地路径 */
function normalizeHistoryMediaRef(value: unknown): string {
    if (typeof value !== 'string') return '';
    const v = value.trim();
    if (!v || v.startsWith('data:')) return '';
    return v.split(/[?#]/)[0].replace(/\\/g, '/');
}

/** 收集画布节点上的 ID、assetId、媒体地址，用于判断历史条目是否在当前画布上 */
function collectCanvasHistoryKeys(nodes: readonly CanvasNode[]): { nodeIds: Set<string>; media: Set<string> } {
    const nodeIds = new Set<string>();
    const media = new Set<string>();
    const add = (value: unknown) => {
        const ref = normalizeHistoryMediaRef(value);
        if (ref) media.add(ref);
    };
    for (const node of nodes) {
        nodeIds.add(String(node.id));
        add(node.content);
        add(node.thumbnailUrl);
        add(node.videoPosterUrl);
        add(node._localFilePath);
        add(node._contentAssetId);
        add(node._selectedImageAssetId);
        add(node._selectedVideoAssetId);
        add(node.selectedPreviewImage);
        add(node.selectedPreviewVideo);
        node.previewMjImages?.forEach(add);
        node.previewMjVideos?.forEach(add);
        node._previewMjAssetIds?.forEach(add);
    }
    return { nodeIds, media };
}

function historyItemOnCanvas(item: HistoryItem, keys: { nodeIds: Set<string>; media: Set<string> }): boolean {
    if (item.sourceNodeId && keys.nodeIds.has(String(item.sourceNodeId))) return true;
    if (item.targetPreviewId && keys.nodeIds.has(String(item.targetPreviewId))) return true;
    if (keys.media.size === 0) return false;
    const refs: unknown[] = [
        item.url, item.originalUrl, item.thumbnailUrl, item.videoPosterUrl, item.localCacheUrl, item.localFilePath,
        item.audioUrl, item._assetId, item._audioAssetId, item._thumbnailAssetId, item._ossRemoteUrl, item._ossThumbnailUrl,
        item.mjOriginalUrl, ...(item.mjImages ?? []), ...(item.mjThumbnails ?? []), ...(item._mjAssetIds ?? []),
    ];
    return refs.some((ref) => {
        const key = normalizeHistoryMediaRef(ref);
        return !!key && keys.media.has(key);
    });
}


function historyItemMatchesSearch(item: HistoryItem, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const prompt = String(item.prompt || (item as { positivePrompt?: string }).positivePrompt || '').toLowerCase();
    const model = resolveHistoryItemModelLabel(item).toLowerCase();
    const music = String(item.musicTitle || '').toLowerCase();
    const time = String(item.time || '').toLowerCase();
    const id = String(item.id || '').toLowerCase();
    const remoteTaskId = String(item.remoteTaskId || '').toLowerCase();
    const type = String(item.type || '').toLowerCase();
    return (
        prompt.includes(q) ||
        model.includes(q) ||
        music.includes(q) ||
        time.includes(q) ||
        id.includes(q) ||
        remoteTaskId.includes(q) ||
        type.includes(q)
    );
}

const areHistoryItemCardPropsEqual = (prev: HistoryItemCardProps, next: HistoryItemCardProps): boolean => {
    const prevItem = prev.item as any;
    const nextItem = next.item as any;
    const prevGrid = prev.gridLayout;
    const nextGrid = next.gridLayout;

    return (
        prevItem.id === nextItem.id &&
        prevItem.type === nextItem.type &&
        prevItem.status === nextItem.status &&
        prevItem.progress === nextItem.progress &&
        // remoteTaskId 写入时常不改 progress（已模拟到高进度）；漏比会导致刷新/取消轮询按钮永不出现
        prevItem.remoteTaskId === nextItem.remoteTaskId &&
        prevItem.jimengStatus === nextItem.jimengStatus &&
        prevItem.errorMsg === nextItem.errorMsg &&
        prevItem.url === nextItem.url &&
        prevItem.thumbnailUrl === nextItem.thumbnailUrl &&
        prevItem.videoPosterUrl === nextItem.videoPosterUrl &&
        prevItem.originalUrl === nextItem.originalUrl &&
        prevItem.localCacheUrl === nextItem.localCacheUrl &&
        prevItem._assetId === nextItem._assetId &&
        prevItem._thumbnailAssetId === nextItem._thumbnailAssetId &&
        prevItem._localCacheReady === nextItem._localCacheReady &&
        prevItem.ossUploaded === nextItem.ossUploaded &&
        prevItem.generationTime === nextItem.generationTime &&
        prevItem.modelName === nextItem.modelName &&
        // 卡片标题/音频名直接展示这些字段：漏比会导致提示词从预览变全文、或改歌名后卡片仍旧
        prevItem.prompt === nextItem.prompt &&
        prevItem.musicTitle === nextItem.musicTitle &&
        prevItem.apiConfig?.modelId === nextItem.apiConfig?.modelId &&
        prevItem.selectedMjImageIndex === nextItem.selectedMjImageIndex &&
        prevItem.mjImages === nextItem.mjImages &&
        prevItem.mjThumbnails === nextItem.mjThumbnails &&
        prevItem.layerSplitCount === nextItem.layerSplitCount &&
        prev.isDark === next.isDark &&
        prev.isClassic === next.isClassic &&
        prev.isSelected === next.isSelected &&
        prev.shouldLoadMedia === next.shouldLoadMedia &&
        prev.thumbnailsRefreshTrigger === next.thumbnailsRefreshTrigger &&
        prev.index === next.index &&
        prev.itemHeight === next.itemHeight &&
        areHistoryCardGridLayoutsEqual(prevGrid, nextGrid)
    );
};

const HistoryItemProgress = memo(({ taskId, progress, isDark }: { taskId: string; progress?: number; isDark: boolean }) => {
    const task = useRuntimeTask(taskId);
    return <HistoryGenerationProgress progress={task?.progress ?? progress ?? 0} isDark={isDark} />;
});

const HistoryItemCard: React.FC<HistoryItemCardProps> = memo(({
    item,
    index,
    isDark,
    isClassic = false,
    isSelected = false,
    onSelectItem,
    itemHeight,
    gridLayout,
    shouldLoadMedia = true,
    scrollRootRef,
    registerCardVisibility,
    thumbnailsRefreshTrigger,
    onSetLightboxItem,
    onSetLightboxOpen,
    onSetHistory,
    onHistoryContextMenu,
    onRefreshVideo,
    onRefreshAudio,
    onRefresh3d,
    onRefreshFalImage,
    onRefreshMjImage,
    onRefreshComfyTask,
    onRefreshNanoBanana,
}) => {
    useUiLanguage();
    const cardRef = useRef<HTMLDivElement>(null);
    const effectiveItemStatus =
        item.status === 'generating' && isHistoryItemStaleGenerating(item) ? 'completed' : item.status;
    const localCacheListMode = !isGlobalOssUploadEnabled();
    const skipNetworkLazyLoad =
        !localCacheListMode &&
        (item._globalOssUrlOnly ||
            (isHistoryGlobalOssDisplay(item) && Boolean(pickHistoryOssHttpsUrl(item))));
    const sessionResolvedEarly = getHistoryListResolvedCache(item.id);
    const hasCachedListMedia =
        !!sessionResolvedEarly?.localCheckComplete &&
        !!(
            sessionResolvedEarly.thumbnail ||
            sessionResolvedEarly.mjThumbnails?.length ||
            (item.type === 'audio' && (sessionResolvedEarly.audioUrl || sessionResolvedEarly.url))
        );
    // 已有会话缓存的卡片直接首帧可读，免去一次 IntersectionObserver 往返与二次重渲染
    const [isIntersecting, setIsIntersecting] = useState(() => Boolean(shouldLoadMedia && hasCachedListMedia));
    const canLoadMedia = shouldLoadMedia && isIntersecting && effectiveItemStatus !== 'generating';

    useEffect(() => {
        if (!shouldLoadMedia) {
            setIsIntersecting(false);
            return;
        }
        if (isIntersecting) return;
        const target = cardRef.current;
        if (!target) return;

        let cancelled = false;
        const reveal = () => {
            if (cancelled) return;
            React.startTransition(() => setIsIntersecting(true));
        };
        const onVisible = () => {
            if (isCanvasViewInteracting()) {
                void awaitCanvasViewportGestureIdle().then(reveal);
                return;
            }
            reveal();
        };

        if (registerCardVisibility) {
            const unregister = registerCardVisibility(target, onVisible);
            return () => {
                cancelled = true;
                unregister();
            };
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (!(entries.at(-1)?.isIntersecting ?? false)) return;
                observer.disconnect();
                onVisible();
            },
            {
                root: scrollRootRef?.current ?? null,
                rootMargin: '240px 0px',
                threshold: 0,
            }
        );
        observer.observe(target);
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [shouldLoadMedia, isIntersecting, registerCardVisibility, scrollRootRef, item.id]);

    // 【新增】本地状态，用于立即响应可灵 O1 完成事件（首帧直接对齐 healed 状态，避免挂载后立刻二次渲染）
    const [localStatus, setLocalStatus] = useState(() => {
        const healed = healStaleGeneratingHistoryItem(item);
        return healed.status ?? item.status;
    });
    const [localProgress, setLocalProgress] = useState(() => {
        const healed = healStaleGeneratingHistoryItem(item);
        const st = healed.status ?? item.status;
        if (st !== 'generating') return healed.progress ?? item.progress ?? (st === 'completed' ? 100 : 0);
        return item.progress ?? 0;
    });
    const runtimeStatus = useRuntimeTaskStatus(String(item.id));
    const displayedStatus = runtimeStatus ?? localStatus;
    // 用 state 存冻结耗时，而非 ref：确保首次设值后触发重渲染，JSX 不再走 item.durationMs 后备路径
    const [frozenDurationLabel, setFrozenDurationLabel] = useState<string | null>(() => {
        const cached = getHistoryListResolvedCache(item.id);
        if (cached?.durationLabel) return cached.durationLabel;
        if (item.status === 'completed') {
            return item.generationTime || formatHistoryDurationMs(item.durationMs) || null;
        }
        return null;
    });
    const frozenDurationLabelRef = useRef<string | null>(frozenDurationLabel);
    const durationFreezeAttemptedRef = useRef(!!getHistoryListResolvedCache(item.id)?.durationLabel);
    const staleHealPersistedRef = useRef<string | null>(null);
    const [localMjIndex, setLocalMjIndex] = useState(() => item.selectedMjImageIndex ?? 0);

    useEffect(() => {
        const nextIdx = item.selectedMjImageIndex ?? 0;
        setLocalMjIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    }, [item.id, item.selectedMjImageIndex]);
    
    // item.id 变化时（切换了不同任务卡片）才重置冻结值
    const prevItemIdRef = useRef<string | number | null>(null);
    useEffect(() => {
        if (prevItemIdRef.current !== null && prevItemIdRef.current !== item.id) {
            frozenDurationLabelRef.current = null;
            setFrozenDurationLabel(null);
            durationFreezeAttemptedRef.current = false;
        }
        prevItemIdRef.current = item.id;
    }, [item.id]);

    // 同步 props → 本地态：终态立即对齐；生成中仅向上更新进度，避免列表闪烁
    useEffect(() => {
        const healed = healStaleGeneratingHistoryItem(item);
        const nextStatus = healed.status ?? item.status;
        setLocalStatus((prev) => (prev === nextStatus ? prev : nextStatus));
        if (nextStatus !== 'generating') {
            const nextProgress = healed.progress ?? item.progress ?? (nextStatus === 'completed' ? 100 : 0);
            setLocalProgress((prev) => (prev === nextProgress ? prev : nextProgress));
            if (nextStatus === 'completed' && !durationFreezeAttemptedRef.current) {
                durationFreezeAttemptedRef.current = true;
                const label =
                    healed.generationTime ||
                    item.generationTime ||
                    formatHistoryDurationMs(healed.durationMs ?? item.durationMs) ||
                    null;
                frozenDurationLabelRef.current = label;
                setFrozenDurationLabel((prev) => (prev === label ? prev : label));
                patchHistoryListResolvedCache(item.id, { durationLabel: label });
            }
        } else {
            setLocalProgress((prev) => {
                const next = item.progress ?? prev ?? 0;
                const clamped = prev != null && next < prev ? prev : next;
                return prev === clamped ? prev : clamped;
            });
        }

        if (isHistoryItemStaleGenerating(item) && staleHealPersistedRef.current !== String(item.id)) {
            staleHealPersistedRef.current = String(item.id);
            onSetHistory((prev) =>
                prev.map((h) => (String(h.id) === String(item.id) ? healStaleGeneratingHistoryItem(h) : h))
            );
        }
    }, [item, onSetHistory]);

    const handleHistoryTaskTerminal = useCallback(
        (taskId: string, status: 'completed' | 'failed', progress?: number) => {
            if (String(taskId) !== String(item.id)) return;
            setLocalStatus(status);
            setLocalProgress(progress ?? (status === 'completed' ? 100 : 0));
            if (status === 'completed' && !durationFreezeAttemptedRef.current) {
                durationFreezeAttemptedRef.current = true;
                const label = item.generationTime || formatHistoryDurationMs(item.durationMs) || frozenDurationLabelRef.current;
                frozenDurationLabelRef.current = label;
                setFrozenDurationLabel(label);
                patchHistoryListResolvedCache(item.id, { durationLabel: label });
            }
        },
        [item.id, item.generationTime, item.durationMs]
    );

    // 可灵 O1 / 通用生成终态：仅生成中卡片挂监听，避免可视区外每卡都挂全局 listener
    useEffect(() => {
        if (!shouldLoadMedia) return;
        if (displayedStatus !== 'generating' && item.status !== 'generating') return;

        const handleKlingO1Complete = (e: CustomEvent) => {
            const { taskId } = e.detail;
            if (String(taskId) !== String(item.id)) return;
            window.setTimeout(() => {
                handleHistoryTaskTerminal(taskId, 'completed', 100);
                onSetHistory((prev) =>
                    prev.map((h) =>
                        String(h.id) === String(taskId)
                            ? { ...h, status: 'completed' as const, progress: 100 }
                            : h
                    )
                );
            }, 0);
        };

        const handleGenHistoryTerminal = (e: CustomEvent) => {
            const { taskId, status, progress } = e.detail as {
                taskId: string;
                status: 'completed' | 'failed';
                progress?: number;
            };
            window.setTimeout(() => {
                handleHistoryTaskTerminal(taskId, status, progress);
            }, 0);
        };

        window.addEventListener('klingO1VideoComplete', handleKlingO1Complete as EventListener);
        window.addEventListener('genHistoryTaskTerminal', handleGenHistoryTerminal as EventListener);

        return () => {
            window.removeEventListener('klingO1VideoComplete', handleKlingO1Complete as EventListener);
            window.removeEventListener('genHistoryTaskTerminal', handleGenHistoryTerminal as EventListener);
        };
    }, [item.id, item.status, displayedStatus, shouldLoadMedia, onSetHistory, handleHistoryTaskTerminal]);

    const mjAssetIds = (item as unknown as Record<string, unknown>)._mjAssetIds as string[] | undefined;
    const audioAssetId = getHistoryAudioAssetId(item);
    const hasAssetIds = !!(item._assetId || mjAssetIds?.length || audioAssetId);
    const cachedResolved = getHistoryListResolvedCache(item.id);
    const [isCachedLocally, setIsCachedLocally] = useState(cachedResolved?.isCachedLocally ?? false);
    const [localResolvedThumbnail, setLocalResolvedThumbnail] = useState<string | null>(
        cachedResolved?.thumbnail ?? null
    );
    const [localResolvedUrl, setLocalResolvedUrl] = useState<string | null>(
        item.type === 'audio' ? cachedResolved?.url ?? null : null
    );
    const [localResolvedMjThumbnails, setLocalResolvedMjThumbnails] = useState<string[] | null>(
        cachedResolved?.mjThumbnails ?? null
    );
    const [localResolvedMjUrls, setLocalResolvedMjUrls] = useState<string[] | null>(null);
    const [localResolvedAudioUrl, setLocalResolvedAudioUrl] = useState<string | null>(
        cachedResolved?.audioUrl ?? null
    );
    const [cacheVersion, setCacheVersion] = useState(0);

    useEffect(() => {
        return subscribeMediaBlobInvalidation(() => {
            setLocalResolvedThumbnail(null);
            setLocalResolvedUrl(null);
            setLocalResolvedMjThumbnails(null);
            setLocalResolvedMjUrls(null);
            setLocalResolvedAudioUrl(null);
            setLocalCheckComplete(false);
            setIsCachedLocally(false);
            resolvedMediaRef.current = { complete: false, thumbnail: null, url: null };
            setCacheVersion((v) => v + 1);
        });
    }, []);

    const resolvedMediaRef = useRef({
        complete: cachedResolved?.localCheckComplete ?? false,
        thumbnail: cachedResolved?.thumbnail ?? null as string | null,
        url: item.type === 'audio' ? cachedResolved?.url ?? null : null as string | null,
    });
    const cacheVersionBumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const ossBlobUrlsRef = useRef<string[]>([]);
    const ossThumbBackfillStartedRef = useRef<Set<string>>(new Set());
    const videoCoverEnsureStartedRef = useRef<Set<string>>(new Set());
    const [localCheckComplete, setLocalCheckComplete] = useState(
        cachedResolved?.localCheckComplete ?? !hasAssetIds
    );

    const isVideoItem = item.type === 'video';
    /** 列表只拉封面图，不懒加载 mp4（灯箱/拖拽用 localResolvedUrl / OSS 原片） */
    const videoListCoverLazyUrl = isVideoItem
        ? pickSafeHistoryListDisplayUrl(item.thumbnailUrl) ||
          pickSafeHistoryListDisplayUrl(item.videoPosterUrl) ||
          pickSafeHistoryListDisplayUrl(item._ossThumbnailUrl) ||
          pickHistoryOssThumbUrl(item) ||
          undefined
        : undefined;
    const lazyLoadEnabled =
        canLoadMedia &&
        !skipNetworkLazyLoad &&
        !hasCachedListMedia &&
        localCheckComplete &&
        !isCachedLocally &&
        !isStableHistoryListDisplayUrl(localResolvedThumbnail);
    const legacyListThumbnail = pickSafeLegacyHistoryListThumbnail(item.url);
    const imageListThumbnailLazyUrl = localCacheListMode
        ? undefined
        : pickSafeHistoryListDisplayUrl(item.thumbnailUrl) ||
          pickSafeHistoryListDisplayUrl(item._ossThumbnailUrl) ||
          pickHistoryOssThumbUrl(item) ||
          legacyListThumbnail;
    const { content: loadedThumbnail, isLoading: isThumbnailLoading } = useLazyContent(
        lazyLoadEnabled ? (isVideoItem ? videoListCoverLazyUrl : imageListThumbnailLazyUrl) : undefined,
        {
            useThumbnail: false,
            enabled:
                lazyLoadEnabled &&
                (isVideoItem ? Boolean(videoListCoverLazyUrl) : Boolean(imageListThumbnailLazyUrl)),
        }
    );
    
    // 懒加载音频URL：本地缓存模式禁止拉 OSS HTTPS，只播本地解析结果
    const audioLazySource =
        canLoadMedia && !localCacheListMode
            ? item.audioUrl
            : canLoadMedia && item.audioUrl && !isOssPublicHttpUrl(item.audioUrl)
              ? item.audioUrl
              : undefined;
    const { content: loadedAudioUrl } = useLazyContent(audioLazySource, {
        enabled: Boolean(audioLazySource) && localCheckComplete,
    });
    
    // 【修复】懒加载 MJ 多图：已有本地稳态缩略图则不再走网络 lazy
    const mjImages = (item.mjImages as string[]) || [];
    const isLayerSplitHistory = item.type === 'image' && item.modelName?.startsWith('图层分解');
    const layerSplitCount = isLayerSplitHistory
        ? Math.max(item.layerSplitCount || 0, mjImages.length, item.mjThumbnails?.length || 0, item._mjAssetIds?.length || 0)
        : 0;
    const mjThumbSources = mjImages.map((_, index) => {
        const explicit = item.mjThumbnails?.[index];
        if (explicit) {
            return acceptHistoryListDisplayUrl(explicit) || explicit;
        }
        const fromPick = pickHistoryMjSlotThumbUrl(item, index);
        return (
            acceptHistoryListDisplayUrl(fromPick) ||
            pickSafeLegacyHistoryListThumbnail(fromPick) ||
            ''
        );
    });
    const isVideoType = item.type === 'video';
    const hasLocalMjThumbs =
        (localResolvedMjThumbnails?.filter((u) => u && isStableHistoryListDisplayUrl(u)).length ?? 0) > 0;
    const lazyMjThumbnails = useLazyContents(
        lazyLoadEnabled && !hasLocalMjThumbs ? mjThumbSources : [],
        {
            useThumbnail: false,
            enabled: lazyLoadEnabled && !hasLocalMjThumbs,
        }
    );
    // 保留与 mjImages 相同的槽位索引；不能 filter(Boolean)。
    const loadedMjThumbnails = lazyMjThumbnails.map((r) => r.content || '');
    const isMjImagesLoading = !isVideoType && lazyMjThumbnails.some(r => r.isLoading);
    
    // 原图不在列表阶段加载；拖拽/双击携带 assetId，由目标交互按需解析。
    const loadedMjOriginals: string[] = [];
    
    // 监听 assetStore：已有稳态封面则不再听，避免列表态无意义 bump
    useEffect(() => {
        if (!shouldLoadMedia || !canLoadMedia) return;
        if (
            hasCachedListMedia &&
            isStableHistoryListDisplayUrl(sessionResolvedEarly?.thumbnail || localResolvedThumbnail)
        ) {
            return;
        }
        const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
        const viduAssetId = isViduVideo && item.url
            ? `${item.id}_vidu_${(item.url.split('/').pop() || item.url).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || Date.now()}`
            : null;
        const candidates = new Set(
            [
                item._assetId,
                viduAssetId,
                ...(item.type !== 'audio' ? [item.id] : []),
                ...(mjAssetIds || []),
                audioAssetId,
            ].filter(Boolean) as string[]
        );
        if (candidates.size === 0) return;
        
        let unsubscribe: (() => void) | null = null;
        import('../../utils/assetStore').then(({ assetStore }) => {
            unsubscribe = assetStore.addListener((savedAssetId: string) => {
                if (!candidates.has(savedAssetId)) return;
                const resolved = resolvedMediaRef.current;
                if (resolved.complete && isStableHistoryListDisplayUrl(resolved.thumbnail)) return;
                if (cacheVersionBumpTimerRef.current) clearTimeout(cacheVersionBumpTimerRef.current);
                cacheVersionBumpTimerRef.current = setTimeout(() => {
                    cacheVersionBumpTimerRef.current = null;
                    setCacheVersion((v) => v + 1);
                }, 400);
            });
        });
        return () => {
            if (cacheVersionBumpTimerRef.current) clearTimeout(cacheVersionBumpTimerRef.current);
            unsubscribe?.();
        };
    // 【Vidu 修复】item.url 变化时重新监听（新视频有不同 viduAssetId）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        shouldLoadMedia,
        canLoadMedia,
        hasCachedListMedia,
        item._assetId,
        item.id,
        item.url,
        mjAssetIds?.length,
        audioAssetId,
        localResolvedThumbnail,
    ]);

    useEffect(() => {
        resolvedMediaRef.current = {
            complete: localCheckComplete,
            thumbnail: localResolvedThumbnail,
            url: localResolvedUrl,
        };
    }, [localCheckComplete, localResolvedThumbnail, localResolvedUrl]);

    // 历史列表复用同一组件实例时，优先从会话缓存恢复；首次挂载已由 useState 初始化，跳过冗余 setState
    const mediaResetKeyRef = useRef<string | null>(null);
    useEffect(() => {
        const nextKey = `${item.id}|${item._assetId ?? ''}|${item.url ?? ''}|${mjAssetIds?.length ?? 0}|${audioAssetId ?? ''}`;
        if (mediaResetKeyRef.current === null) {
            mediaResetKeyRef.current = nextKey;
            return;
        }
        if (mediaResetKeyRef.current === nextKey) return;
        mediaResetKeyRef.current = nextKey;

        const nextHasAssetIds = !!(item._assetId || mjAssetIds?.length || audioAssetId);
        const nextCached = getHistoryListResolvedCache(item.id);
        const cachedThumb = String(nextCached?.thumbnail || '').trim();
        const cachedThumbIsTauriAsset =
            /asset\.localhost/i.test(cachedThumb) ||
            /^asset:/i.test(cachedThumb) ||
            /^https?:\/\/asset\./i.test(cachedThumb);
        if (nextCached && !cachedThumbIsTauriAsset) {
            setLocalResolvedThumbnail(nextCached.thumbnail);
            setLocalResolvedUrl(
                item.type === 'audio'
                    ? acceptStableHistoryAudioPlayUrl(nextCached.url) || null
                    : null,
            );
            setLocalResolvedMjThumbnails(nextCached.mjThumbnails);
            setLocalResolvedMjUrls(null);
            setLocalResolvedAudioUrl(
                acceptStableHistoryAudioPlayUrl(nextCached.audioUrl) || null,
            );
            setIsCachedLocally(nextCached.isCachedLocally);
            setLocalCheckComplete(nextCached.localCheckComplete);
            return;
        }
        setLocalResolvedThumbnail(null);
        setLocalResolvedUrl(null);
        setLocalResolvedMjThumbnails(null);
        setLocalResolvedMjUrls(null);
        setLocalResolvedAudioUrl(null);
        setIsCachedLocally(false);
        setLocalCheckComplete(!nextHasAssetIds);
    }, [item.id, item._assetId, item.url, mjAssetIds?.length, audioAssetId]);

    const syncResolvedCache = useCallback(
        (patch: Parameters<typeof patchHistoryListResolvedCache>[1]) => {
            patchHistoryListResolvedCache(item.id, patch);
        },
        [item.id]
    );

    useEffect(() => {
        if (
            !localCheckComplete &&
            !localResolvedThumbnail &&
            !localResolvedUrl &&
            !localResolvedAudioUrl &&
            !localResolvedMjThumbnails?.length &&
            !localResolvedMjUrls?.length
        ) {
            return;
        }
        syncResolvedCache({
            thumbnail: localResolvedThumbnail,
            url: item.type === 'audio' ? localResolvedUrl : null,
            mjThumbnails: localResolvedMjThumbnails,
            mjUrls: null,
            audioUrl: localResolvedAudioUrl,
            isCachedLocally,
            localCheckComplete,
            durationLabel: frozenDurationLabel,
        });
    }, [
        localResolvedThumbnail,
        localResolvedUrl,
        localResolvedMjThumbnails,
        localResolvedMjUrls,
        localResolvedAudioUrl,
        isCachedLocally,
        localCheckComplete,
        frozenDurationLabel,
        item.type,
        syncResolvedCache,
    ]);
    
    // 统一的缓存检查 + URL 解析（初始加载 + 缓存事件触发时重新执行）
    // 【关键】优先 localCacheManager，有则只用本地，不访问 assetStore/IDB/后端
    useEffect(() => {
        if (!canLoadMedia) return;
        const sessionCached = getHistoryListResolvedCache(item.id);
        const sessionThumb = String(sessionCached?.thumbnail || '').trim();
        // convertFileSrc 路径会随 preview 换名失效；会话缓存里的 asset.localhost 不可跳过重解析
        const sessionThumbIsTauriAsset =
            /asset\.localhost/i.test(sessionThumb) ||
            /^asset:/i.test(sessionThumb) ||
            /^https?:\/\/asset\./i.test(sessionThumb);
        if (
            (thumbnailsRefreshTrigger === undefined || thumbnailsRefreshTrigger === 0) &&
            sessionCached?.localCheckComplete &&
            (sessionCached.thumbnail ||
                sessionCached.audioUrl ||
                sessionCached.mjThumbnails?.length) &&
            !sessionThumbIsTauriAsset
        ) {
            return;
        }
        // 音频已有稳态公网/asset 链：跳过本地原文件解析，避免打开历史整段读盘进堆
        if (
            item.type === 'audio' &&
            !audioAssetId &&
            pickStableHistoryAudioPlayUrl(item) &&
            (thumbnailsRefreshTrigger === undefined || thumbnailsRefreshTrigger === 0)
        ) {
            if (!localCheckComplete) setLocalCheckComplete(true);
            return;
        }
        let cancelled = false;
        let mainResolved = false;
        let audioResolved = false;
        let healedLocalThumbnail: string | null = null;
        // 手动刷新时先清空，避免短暂显示旧裂图（全局 OSS 仅展示远程缩略图，无需清空重拉）
        if (
            thumbnailsRefreshTrigger !== undefined &&
            thumbnailsRefreshTrigger > 0 &&
            !skipNetworkLazyLoad
        ) {
            setLocalResolvedThumbnail(null);
            setLocalResolvedMjThumbnails(null);
            videoCoverEnsureStartedRef.current.delete(item.id);
            resetHistoryImageCoverEnsure(item.id);
        }
        (async () => {
            try {
                if (
                    !localCacheListMode &&
                    (item._globalOssUrlOnly ||
                        historyItemSkipsLocalAssetRestore(item) ||
                        isHistoryGlobalOssDisplay(item))
                ) {
                    await localCacheManager.ensureRestored();
                    let workingItem = item;
                    // 可灵等厂商临时链在 POS / 全局图床下进不了灯箱。打开历史时补转存到 videos/。
                    const vendorVideoUrl = String(workingItem.url || workingItem.originalUrl || '').trim();
                    if (
                        workingItem.type === 'video' &&
                        canLoadMedia &&
                        workingItem.status === 'completed' &&
                        !isHistoryItemCloudStored(workingItem) &&
                        isGlobalOssUploadEnabled() &&
                        /^https?:\/\//i.test(vendorVideoUrl) &&
                        !isOssPublicHttpUrl(vendorVideoUrl) &&
                        !ossThumbBackfillStartedRef.current.has(`vendor-video:${item.id}`)
                    ) {
                        ossThumbBackfillStartedRef.current.add(`vendor-video:${item.id}`);
                        try {
                            const pack = await adoptRemoteVideoResultToGlobalOss(vendorVideoUrl, item.id);
                            if (pack && !cancelled) {
                                const patch = historyPatchFromAdoptedVideo(pack, vendorVideoUrl);
                                workingItem = { ...workingItem, ...patch, _assetId: undefined };
                                onSetHistory((prev) =>
                                    prev.map((h) =>
                                        h.id === item.id
                                            ? { ...h, ...patch, status: 'completed', progress: 100, _assetId: undefined }
                                            : h,
                                    ),
                                );
                            } else if (!pack) {
                                ossThumbBackfillStartedRef.current.delete(`vendor-video:${item.id}`);
                            }
                        } catch (e) {
                            ossThumbBackfillStartedRef.current.delete(`vendor-video:${item.id}`);
                            console.warn('[HistoryPanel] 厂商视频转入当前图床失败:', item.id, e);
                        }
                    }
                    let localThumb = await readHistoryHybridListThumbnail(workingItem);
                    const ossThumb =
                        pickHistoryOssThumbUrl(workingItem) ||
                        (isAppOssThumbCandidate(workingItem._ossThumbnailUrl)
                            ? workingItem._ossThumbnailUrl
                            : null) ||
                        (isAppOssThumbCandidate(workingItem.thumbnailUrl)
                            ? workingItem.thumbnailUrl
                            : null) ||
                        pickSafeLegacyHistoryListThumbnail(workingItem.url) ||
                        null;
                    if (
                        item.type === 'video' &&
                        canLoadMedia &&
                        !videoCoverEnsureStartedRef.current.has(item.id)
                    ) {
                        videoCoverEnsureStartedRef.current.add(item.id);
                        const cover = await ensureHistoryVideoListCoverWebp(workingItem);
                        if (cover && !cancelled) {
                            localThumb = cover;
                            rememberHistoryCloudPoster(workingItem, cover, onSetHistory);
                        }
                    } else if (
                        !localThumb &&
                        canLoadMedia &&
                        ossThumb &&
                        isOssPublicHttpUrl(ossThumb) &&
                        !isHistoryOssPublicUrlKnownMissing(ossThumb) &&
                        !ossThumbBackfillStartedRef.current.has(item.id) &&
                        // 全局 OSS 下 POS 原图不会写入本地 preview，下载只会把列表卡在转圈。
                        !(isGlobalOssUploadEnabled() && isPosHostedHttpUrl(ossThumb))
                    ) {
                        ossThumbBackfillStartedRef.current.add(item.id);
                        const ok = await backfillGlobalOssListThumbnailFromOssUrl(
                            item.id,
                            ossThumb,
                        );
                        if (ok && !cancelled) {
                            localThumb = await readHistoryHybridListThumbnail(workingItem);
                        }
                    }
                    const mainCandidatesEarly = [
                        workingItem._assetId,
                        ...(workingItem.type !== 'audio' ? [workingItem.id] : []),
                    ].filter(Boolean) as string[];
                    const hasLocalDisk =
                        (localCacheManager.isAvailable() &&
                            mainCandidatesEarly.some((id) => localCacheManager.hasAsset(id)));
                    if (!cancelled) {
                        setLocalResolvedThumbnail(
                            pickSafeHistoryListDisplayUrl(
                                pickHistoryHybridListThumb(workingItem, localThumb) ||
                                    pickHistoryOssThumbUrl(workingItem) ||
                                    (isAppOssThumbCandidate(ossThumb) ? ossThumb : null)
                            ) ?? null
                        );
                        setLocalResolvedUrl(null);
                        if (workingItem.mjImages && workingItem.mjImages.length > 1) {
                            const { thumbs } = resolveHistoryMjGridUrls(workingItem);
                            if (thumbs.length > 0) {
                                setLocalResolvedMjThumbnails(
                                    thumbs.map((t) => acceptHistoryListDisplayUrl(t) || '').filter(Boolean)
                                );
                            }
                        }
                        setIsCachedLocally(hasLocalDisk);
                        setLocalCheckComplete(true);
                    }
                    return;
                }

                if (!localCacheListMode && isHistoryGlobalOssDisplay(item)) {
                    // 上一分支已覆盖 _globalOssUrlOnly；此处仅处理其余云端展示项
                    await localCacheManager.ensureRestored();
                    let localThumb = await readHistoryHybridListThumbnail(item);
                    if (
                        item.type === 'video' &&
                        canLoadMedia &&
                        !videoCoverEnsureStartedRef.current.has(item.id)
                    ) {
                        videoCoverEnsureStartedRef.current.add(item.id);
                        const cover = await ensureHistoryVideoListCoverWebp(item);
                        if (cover && !cancelled) {
                            localThumb = cover;
                            rememberHistoryCloudPoster(item, cover, onSetHistory);
                        }
                    }
                    const thumb = pickSafeHistoryListDisplayUrl(
                        pickHistoryHybridListThumb(item, localThumb) ||
                            pickHistoryOssThumbUrl(item) ||
                            (isAppOssThumbCandidate(item._ossThumbnailUrl)
                                ? item._ossThumbnailUrl
                                : null) ||
                            (isAppOssThumbCandidate(item.thumbnailUrl)
                                ? item.thumbnailUrl
                                : null) ||
                            pickSafeLegacyHistoryListThumbnail(item.url)
                    );
                    const mainCandidatesEarly = [
                        item._assetId,
                        ...(item.type !== 'audio' ? [item.id] : []),
                    ].filter(Boolean) as string[];
                    const hasLocalDisk =
                        (localCacheManager.isAvailable() &&
                            mainCandidatesEarly.some((id) => localCacheManager.hasAsset(id)));
                    if (!cancelled) {
                        if (thumb) setLocalResolvedThumbnail(thumb);
                        setLocalResolvedUrl(null);
                        if (item.mjImages && item.mjImages.length > 1) {
                            const { thumbs } = resolveHistoryMjGridUrls(item);
                            if (thumbs.length > 0) {
                                setLocalResolvedMjThumbnails(
                                    thumbs.map((t) => acceptHistoryListDisplayUrl(t) || '').filter(Boolean)
                                );
                            }
                        }
                        setIsCachedLocally(hasLocalDisk);
                        setLocalCheckComplete(true);
                    }
                    return;
                }

                await localCacheManager.ensureRestored();
                const { getViduVideoAssetId } = await import('../../utils/assetDownloader');
                
                // 【本地优先】缩略图用 256px（thumbnails/），原图用 assets/
                const tryLocalThumbnail = async (id: string) => {
                    if (!(localCacheManager.isAvailable() && localCacheManager.hasThumbnail(id, 'preview'))) {
                        return null;
                    }
                    const raw = await localCacheManager.readThumbnail(id, 'preview');
                    return acceptHistoryListDisplayUrl(raw) ?? null;
                };

                // —— 1. 列表只解析 256px 缩略图；原图由灯箱/拖拽/下载按需读取。
                const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
                const viduAssetId = isViduVideo && item.url ? getViduVideoAssetId(item.id, item.url) : null;
                const mainCandidates = [item._assetId, viduAssetId].filter(Boolean) as string[];
                if (!isViduVideo && item.type !== 'audio') mainCandidates.push(item.id);
                for (const cid of mainCandidates) {
                    if (cancelled) return;
                    const thumb = await tryLocalThumbnail(cid);
                    if (thumb && !cancelled) {
                        healedLocalThumbnail = thumb;
                        setLocalResolvedThumbnail(thumb);
                        mainResolved = true;
                    }
                    if (thumb) break;
                }
                // 有原图无 preview：用 Rust/convertFileSrc 生成列表缩略图（勿依赖易失效的 item.url blob）
                if (!mainResolved && item.type !== 'audio' && item.type !== 'video') {
                    try {
                        const { ensureLocalPreviewDisplayUrl } = await import(
                            '../../utils/historyLocalAssetResolve'
                        );
                        for (const cid of mainCandidates) {
                            if (cancelled) return;
                            const preview = acceptHistoryListDisplayUrl(
                                await ensureLocalPreviewDisplayUrl(cid, { maxDim: 256 })
                            );
                            if (preview && !cancelled) {
                                healedLocalThumbnail = preview;
                                setLocalResolvedThumbnail(preview);
                                mainResolved = true;
                                break;
                            }
                        }
                    } catch {
                        /* ignore */
                    }
                }
                // 不再用 item.url 的 blob 作为缩略图：blob 易被撤销，会导致刷新时大量 ERR_FILE_NOT_FOUND，只使用从本地缓存读出的 URL
                
                // —— 2. MJ 多图也只解析缩略图（按 _mjAssetIds 槽位对齐；缺 preview 时现生成）——
                if (mjAssetIds && mjAssetIds.length > 0) {
                    const { ensureLocalPreviewDisplayUrl } = await import(
                        '../../utils/historyLocalAssetResolve'
                    );
                    const thumbnails = await Promise.all(
                        mjAssetIds.map(async (aid) => {
                            const existing = await tryLocalThumbnail(aid);
                            if (existing) return existing;
                            try {
                                return (
                                    acceptHistoryListDisplayUrl(
                                        await ensureLocalPreviewDisplayUrl(aid, { maxDim: 256 }),
                                    ) ?? null
                                );
                            } catch {
                                return null;
                            }
                        }),
                    );
                    // 保留槽位对齐，勿 filter 掉空位导致「2 格灰 / 顺序错乱」
                    if (!cancelled && thumbnails.some((u) => !!u)) {
                        setLocalResolvedMjThumbnails(thumbnails.map((u) => u || ''));
                        mainResolved = true;
                    }
                }
                
                // —— 3. 解析音频 URL（列表只用 convertFileSrc，禁止整段音频进 JS 堆）——
                if (audioAssetId && !cancelled) {
                    let url: string | null = null;
                    if (shouldResolveHistoryListOriginal(item.type)) {
                        try {
                            await localCacheManager.ensureRestored();
                            if (
                                localCacheManager.isAvailable() &&
                                localCacheManager.hasAsset(audioAssetId)
                            ) {
                                url = await localCacheManager.getConvertFileSrcForAsset(audioAssetId);
                            }
                        } catch {
                            url = null;
                        }
                    }
                    const stable = acceptStableHistoryAudioPlayUrl(url);
                    if (stable && !cancelled) {
                        setLocalResolvedAudioUrl(stable);
                        audioResolved = true;
                    }
                }
                
                // —— 4. 检查本地缓存标记 ——
                const hasAssetStoreCache = mainResolved || audioResolved;
                if (!cancelled) {
                    let locallyCached = hasAssetStoreCache;
                    try {
                        if (localCacheManager.isAvailable()) {
                            const allIds = [
                                item._assetId,
                                ...(item.type !== 'audio' ? [item.id] : []),
                                ...(mjAssetIds || []),
                                audioAssetId,
                            ].filter(Boolean) as string[];
                            let cached = allIds.some(id => localCacheManager.hasAsset(id));
                            locallyCached = cached || hasAssetStoreCache;
                            setIsCachedLocally(locallyCached);
                        } else {
                            setIsCachedLocally(hasAssetStoreCache);
                        }
                    } catch {
                        setIsCachedLocally(hasAssetStoreCache);
                    }
                    // 磁盘 preview 现路径与 SQLite 里旧 convertFileSrc 不一致时回写，避免打开历史反复 500
                    const resolvedThumb = healedLocalThumbnail;
                    const staleStoredThumb = String(item.thumbnailUrl || '').trim();
                    if (
                        resolvedThumb &&
                        staleStoredThumb &&
                        resolvedThumb !== staleStoredThumb &&
                        (/asset\.localhost/i.test(staleStoredThumb) ||
                            /^asset:/i.test(staleStoredThumb) ||
                            /^https?:\/\/asset\./i.test(staleStoredThumb))
                    ) {
                        onSetHistory((prev) =>
                            prev.map((h) =>
                                h.id === item.id
                                    ? {
                                          ...h,
                                          thumbnailUrl: resolvedThumb,
                                          url: h.url || resolvedThumb,
                                          _thumbnailAssetId:
                                              h._thumbnailAssetId ||
                                              (h._assetId ? `preview_${h._assetId}` : undefined),
                                      }
                                    : h,
                            ),
                        );
                    }
                    if (locallyCached && (healedLocalThumbnail || localResolvedThumbnail)) {
                        markHistoryImageCoverEnsureDone(item.id);
                    }
                    setLocalCheckComplete(true);
                }
            } catch {
                setLocalCheckComplete(true);
            }
        })();
        return () => { cancelled = true; };
    // 【Vidu 修复】item.url 变化时（刷新返回新视频）重新解析；thumbnailsRefreshTrigger 用于手动刷新缩略图
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [item._assetId, item.id, item.url, mjAssetIds?.length, audioAssetId, cacheVersion, thumbnailsRefreshTrigger, canLoadMedia, skipNetworkLazyLoad, localCacheListMode]);
    
    // 释放 OSS 冷读产生的 blob URL
    useEffect(() => {
        return () => {
            ossBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
            ossBlobUrlsRef.current = [];
        };
    }, [item.id]);

    // 【OSS 备份冷读】图片/视频列表不冷读原文件。
    // 音频：已有稳态 HTTPS / asset 链时禁止再拉整段进 blob（打开历史 JS 暴涨主因之一）
    useEffect(() => {
        if (!canLoadMedia) return;
        if (localCacheListMode) return;
        if (item._globalOssUrlOnly) return;
        if (item.type !== 'audio') return;
        if (!item.ossUploaded || !localCheckComplete) return;
        if (pickStableHistoryAudioPlayUrl(item) || acceptStableHistoryAudioPlayUrl(localResolvedAudioUrl)) {
            return;
        }
        const needMain = !localResolvedUrl || isAliyunOssHttpsUrlForHistory(localResolvedUrl);
        if (!needMain && localResolvedThumbnail && !isAliyunOssHttpsUrlForHistory(localResolvedThumbnail)) return;

        let cancelled = false;

        (async () => {
            const oss = await coldReadHistoryItemFromOss(item, {
                localMainUrl: localResolvedUrl,
                localPosterUrl: localResolvedThumbnail,
            });
            if (cancelled) {
                oss.blobUrls.forEach((u) => URL.revokeObjectURL(u));
                return;
            }
            oss.blobUrls.forEach((u) => ossBlobUrlsRef.current.push(u));
            // 列表播放走 audioUrl 槽位，勿只写 localResolvedUrl（否则仍转圈）
            if (oss.mainUrl) {
                const stable = acceptStableHistoryAudioPlayUrl(oss.mainUrl);
                if (stable) setLocalResolvedAudioUrl(stable);
                else setLocalResolvedUrl(oss.mainUrl);
            }
            if (oss.posterUrl) setLocalResolvedThumbnail(oss.posterUrl);
        })();

        return () => {
            cancelled = true;
        };
    }, [
        item.ossUploaded,
        localCheckComplete,
        localResolvedThumbnail,
        localResolvedUrl,
        localResolvedAudioUrl,
        item.id,
        item._assetId,
        item.type,
        item.url,
        item.audioUrl,
        item._ossRemoteUrl,
        canLoadMedia,
        localCacheListMode,
    ]);

    // 旧视频：进入可视区后生成/升级 WebP 列表封面（不重复拉 mp4）
    useEffect(() => {
        if (!canLoadMedia || item.type !== 'video' || !localCheckComplete) return;
        if (isStableHistoryListDisplayUrl(localResolvedThumbnail)) {
            videoCoverEnsureStartedRef.current.add(item.id);
            return;
        }
        if (videoCoverEnsureStartedRef.current.has(item.id)) return;
        videoCoverEnsureStartedRef.current.add(item.id);
        let cancelled = false;
        (async () => {
            const cover = acceptHistoryListDisplayUrl(
                await ensureHistoryVideoListCoverWebp(item, {
                    localVideoPlayUrl: localResolvedUrl || undefined,
                })
            );
            if (!cancelled && cover) {
                setLocalResolvedThumbnail(cover);
                rememberHistoryCloudPoster(item, cover, onSetHistory);
            } else if (!cancelled && !cover) {
                videoCoverEnsureStartedRef.current.delete(item.id);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        canLoadMedia,
        item.type,
        item.id,
        item.thumbnailUrl,
        item.videoPosterUrl,
        item._ossThumbnailUrl,
        localCheckComplete,
        localResolvedUrl,
        localResolvedThumbnail,
        thumbnailsRefreshTrigger,
    ]);

    // 旧图片 / MJ 多图：进入可视区后生成/升级 WebP 列表缩略图
    useEffect(() => {
        if (!canLoadMedia || item.type === 'video' || item.type === 'audio' || !localCheckComplete) {
            return;
        }
        // URL-only / 全局 OSS 历史已经持有 thumbnails/ 公网封面。
        // 禁止后台 cover ensure 再下载 images/ 原图并写入本地缩略图缓存。
        if (item._globalOssUrlOnly || isHistoryGlobalOssDisplay(item)) {
            markHistoryImageCoverEnsureDone(item.id);
            return;
        }
        if (isStableHistoryListDisplayUrl(localResolvedThumbnail)) {
            markHistoryImageCoverEnsureDone(item.id);
            return;
        }
        const isLocalCacheListItem =
            !isHistoryGlobalOssDisplay(item) &&
            !item._globalOssUrlOnly &&
            !historyItemSkipsLocalAssetRestore(item);
        const hasResolvedListThumbnail =
            !!localResolvedThumbnail ||
            !!localResolvedMjThumbnails?.some((u) => u && isLocalDisplayUrl(u));
        if (isHistoryImageCoverEnsureDone(item.id)) {
            if (!isLocalCacheListItem || hasResolvedListThumbnail) return;
            // 派生缩略图可能已被存储清理工具删除；原图仍在时允许可视区重新生成。
            resetHistoryImageCoverEnsure(item.id);
        }
        if (isCachedLocally && (!isLocalCacheListItem || localResolvedThumbnail)) {
            markHistoryImageCoverEnsureDone(item.id);
            return;
        }
        if (
            localResolvedUrl &&
            isLocalDisplayUrl(localResolvedUrl) &&
            (!isLocalCacheListItem || localResolvedThumbnail)
        ) {
            markHistoryImageCoverEnsureDone(item.id);
            return;
        }
        if (item.mjImages && item.mjImages.length > 1) {
            const needCount = Math.min(4, item.mjImages.length);
            const haveLocal =
                (localResolvedMjThumbnails?.filter((u) => u && isStableHistoryListDisplayUrl(u)).length ?? 0) >= needCount ||
                (localResolvedMjThumbnails?.filter((u) => u && isLocalDisplayUrl(u)).length ?? 0) >= needCount ||
                (localResolvedMjUrls?.filter((u) => u && isLocalDisplayUrl(u)).length ?? 0) >= needCount;
            if (haveLocal) {
                markHistoryImageCoverEnsureDone(item.id);
                return;
            }
        } else if (localResolvedThumbnail && isLocalDisplayUrl(localResolvedThumbnail)) {
            markHistoryImageCoverEnsureDone(item.id);
            return;
        }
        if (!tryBeginHistoryImageCoverEnsure(item.id)) {
            return;
        }
        let cancelled = false;
        (async () => {
            if (item.mjImages && item.mjImages.length > 1) {
                const nextMj: string[] = [];
                for (let idx = 0; idx < Math.min(4, item.mjImages.length); idx++) {
                    if (cancelled) return;
                    const cover = acceptHistoryListDisplayUrl(
                        await ensureHistoryImageListCoverWebp(item, {
                            mjIndex: idx,
                            localImageUrl: localResolvedMjUrls?.[idx] || item.mjImages?.[idx],
                        })
                    );
                    if (cover) nextMj[idx] = cover;
                }
                if (!cancelled && nextMj.some(Boolean)) {
                    setLocalResolvedMjThumbnails((prev) => {
                        const base = prev?.length ? [...prev] : [];
                        nextMj.forEach((url, i) => {
                            if (url) base[i] = url;
                        });
                        return base;
                    });
                }
            } else {
                const cover = acceptHistoryListDisplayUrl(
                    await ensureHistoryImageListCoverWebp(item, {
                        localImageUrl: localResolvedUrl || localResolvedThumbnail || undefined,
                    })
                );
                if (!cancelled && cover) {
                    setLocalResolvedThumbnail(cover);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        canLoadMedia,
        item.type,
        item.id,
        item.thumbnailUrl,
        item._ossThumbnailUrl,
        item.mjImages?.length,
        localCheckComplete,
        localResolvedUrl,
        localResolvedThumbnail,
        localResolvedMjThumbnails,
        localResolvedMjUrls,
        isCachedLocally,
        thumbnailsRefreshTrigger,
    ]);

    // 列表展示：图片/视频封面只用缩略图 WebP；mp4 仅灯箱/拖拽/下载
    const globalOssListThumb = pickSafeHistoryListDisplayUrl(
        isHistoryGlobalOssDisplay(item)
            ? pickHistoryOssThumbUrl(item) ||
                  item._ossThumbnailUrl ||
                  item.thumbnailUrl ||
                  pickSafeLegacyHistoryListThumbnail(item.url)
            : undefined
    );
    const pickDisplayUrl = (...candidates: (string | undefined | null)[]) => {
        const preferOss = isHistoryGlobalOssDisplay(item);
        if (preferOss) {
            for (const u of candidates) {
                const safe = pickSafeHistoryListDisplayUrl(u);
                if (safe && !isOssPublicHttpUrl(safe) && isLikelyImageDisplayUrl(safe)) return safe;
            }
            for (const u of candidates) {
                const safe = pickSafeHistoryListDisplayUrl(u);
                if (safe && isOssPublicHttpUrl(safe)) return safe;
            }
            for (const u of candidates) {
                const safe = pickSafeHistoryListDisplayUrl(u);
                if (safe && isLikelyImageDisplayUrl(safe)) return safe;
            }
            for (const u of candidates) {
                const safe = pickSafeHistoryListDisplayUrl(u);
                if (safe) return safe;
            }
            return undefined;
        }
        for (const u of candidates) {
            if (u && !isAliyunOssHttpsUrl(u)) {
                const accepted = acceptHistoryListDisplayUrl(u) || (!u.startsWith('blob:') ? u : undefined);
                // 本地模式：优先稳态路径；拒绝裸 blob 封面
                if (accepted) return accepted;
            }
        }
        return undefined;
    };

    const displayVideoPoster =
        item.type === 'video'
            ? pickHistoryVideoListCoverUrl(
                  localResolvedThumbnail,
                  localCheckComplete && isLikelyImageDisplayUrl(loadedThumbnail ?? undefined)
                      ? loadedThumbnail ?? undefined
                      : undefined,
                  globalOssListThumb,
                  item.thumbnailUrl,
                  item.videoPosterUrl,
                  item._ossThumbnailUrl
              )
            : undefined;
    const displayThumbnail =
        item.type === 'video'
            ? displayVideoPoster
             : pickDisplayUrl(
                  globalOssListThumb,
                  localResolvedThumbnail,
                  localCheckComplete ? loadedThumbnail : undefined,
                  // 本地 asset.localhost 可能因 preview 换名失效；未解析完成前勿用 SQLite 旧路径
                  localCacheListMode &&
                      (/asset\.localhost/i.test(String(item.thumbnailUrl || '')) ||
                          /^asset:/i.test(String(item.thumbnailUrl || '')) ||
                          /^https?:\/\/asset\./i.test(String(item.thumbnailUrl || '')))
                      ? undefined
                      : item.thumbnailUrl,
                  pickSafeLegacyHistoryListThumbnail(item.url)
              );
    const canShowResolvedLocal =
        shouldLoadMedia &&
        !!(
            localResolvedThumbnail ||
            localResolvedUrl ||
            localResolvedAudioUrl ||
            localResolvedMjThumbnails?.length
        );
    const canRenderMedia = canLoadMedia || canShowResolvedLocal;
    const displayVideoCoverUrl =
        item.type === 'video' && displayVideoPoster && canRenderMedia
            ? isOssPublicHttpUrl(displayVideoPoster)
                ? normalizeOssPublicHttpUrl(displayVideoPoster)
                : displayVideoPoster
            : undefined;
    const displayThumbnailForImageRaw = pickSafeHistoryListDisplayUrl(
        localResolvedThumbnail ||
            globalOssListThumb ||
            displayThumbnail ||
            (item.type !== 'video'
                ? item.mjThumbnails?.[0] || item.mjOriginalUrl || item.mjImages?.[0]
                : undefined)
    ) || (item.type === '3d' ? acceptThreeDHistoryListCoverUrl(item._ossThumbnailUrl || item.thumbnailUrl || item.url) : undefined);
    const displayThumbnailForImage =
        canRenderMedia && displayThumbnailForImageRaw
            ? isOssPublicHttpUrl(displayThumbnailForImageRaw)
                ? normalizeOssPublicHttpUrl(displayThumbnailForImageRaw)
                : displayThumbnailForImageRaw
            : undefined;
    const showLocalCacheBadge = shouldShowHistoryLocalCacheBadge(item, {
        isCachedLocally,
        localResolvedUrl,
        localResolvedThumbnail,
    });
    // 本地列表模式不展示「云端备份」（与音频卡片一致）
    const showCloudBackupBadge =
        !localCacheListMode && shouldShowHistoryCloudBackupBadge(item);
    // 双击/拖拽：全局 OSS 批次始终用远程原图；其余本地优先
    const displayOriginalUrl =
        item._globalOssUrlOnly || historyItemSkipsLocalAssetRestore(item)
            ? pickHistoryOssOriginalUrl(item) ||
              (item._ossRemoteUrl && !isHistoryBackupFolderOssUrl(item._ossRemoteUrl)
                  ? item._ossRemoteUrl
                  : undefined) ||
              (item.originalUrl && !isHistoryBackupFolderOssUrl(item.originalUrl)
                  ? item.originalUrl
                  : undefined) ||
              (item.url && !isHistoryBackupFolderOssUrl(item.url) ? item.url : undefined)
            : item._ossRemoteUrl ||
              item.originalUrl ||
              pickHistoryOssOriginalUrl(item) ||
              item.url;
    // 稳态 HTTPS / asset 立即可播，不等人交叉/本地检查完再挂（消转圈 + 少拉 blob）
    const stableItemAudioUrl = (() => {
        const u = pickStableHistoryAudioPlayUrl(item);
        if (!u) return undefined;
        if (localCacheListMode && isOssPublicHttpUrl(u)) return undefined;
        return u;
    })();
    const loadedAudioSafe =
        loadedAudioUrl &&
        (!localCacheListMode || !isOssPublicHttpUrl(loadedAudioUrl))
            ? acceptStableHistoryAudioPlayUrl(loadedAudioUrl) ||
              (!localCacheListMode ? loadedAudioUrl : undefined)
            : undefined;
    const displayAudioUrl =
        acceptStableHistoryAudioPlayUrl(localResolvedAudioUrl) ||
        loadedAudioSafe ||
        stableItemAudioUrl ||
        '';
    // 【MJ 多图】列表展示优先 256px 缩略图，无则原图；双击/拖拽用 displayMjOriginals
    const itemMjOriginals =
        item.mjImages && item.mjImages.length > 1
            ? item.mjImages.map((_, i) => pickHistoryMjSlotOriginalUrl(item, i) || item.mjImages![i] || '')
            : [];
    const lazyMjDisplay =
        loadedMjThumbnails.some(Boolean) ? loadedMjThumbnails : mjThumbSources;
    const displayMjItems = (localResolvedMjThumbnails && localResolvedMjThumbnails.length > 0
        ? localResolvedMjThumbnails
        : null) || (mjAssetIds?.length && !localCheckComplete ? [] : lazyMjDisplay);
    const displayMjOriginals = itemMjOriginals;
    const hasDisplayContent =
        canRenderMedia &&
        (item.type === 'video'
            ? !!displayVideoCoverUrl
            : item.type === 'audio'
              ? !!displayAudioUrl
              : displayThumbnail || (item.mjImages && item.mjImages.length > 1 && displayMjItems.length > 0));
    const isLoading =
        shouldLoadMedia &&
        !hasDisplayContent &&
        (!localCheckComplete || (canLoadMedia && (isThumbnailLoading || (item.type !== 'video' && isMjImagesLoading))));

    // 复制提示词：列表只存 160 字预览，全文从磁盘 / 源节点按需取，避免冷索引截断进剪贴板
    const copyPrompt = (e: React.MouseEvent) => {
        e.stopPropagation();
        void (async () => {
            try {
                const text = await resolveHistoryItemPrompt(item);
                if (text) {
                    await navigator.clipboard.writeText(text);
                }
            } catch (err) {
                console.warn('[HistoryPanel] 复制提示词失败:', err);
                if (item.prompt && typeof item.prompt === 'string' && !isHistoryPromptPreview(item.prompt)) {
                    try {
                        await navigator.clipboard.writeText(item.prompt);
                    } catch {
                        // ignore
                    }
                }
            }
        })();
    };

    const layout = gridLayout ?? {
        row: index,
        col: 0,
        cols: 1,
        cardWidth: 0,
        rowHeight: itemHeight,
        rowOffset: index * (itemHeight + ITEM_GAP) + ITEM_GAP,
        gap: ITEM_GAP,
    };
    const top = layout.rowOffset;
    const left = isClassic
        ? (layout.cols > 1 ? layout.col * (layout.cardWidth + layout.gap) + layout.gap / 2 : layout.gap)
        : (layout.cols > 1 ? LIST_PADDING_X + layout.col * (layout.cardWidth + layout.gap) : LIST_PADDING_X);
    const width = layout.cols > 1 ? layout.cardWidth : undefined;

    const handleDeleteItem = (e: React.MouseEvent) => {
        e.stopPropagation();
        const taskId = String(item.id);
        if (isSelected) onSelectItem?.(null);
        // 先乐观移除卡片，墓碑/落盘由 App.setHistory 空闲路径写，避免点击卡顿
        if (item.remoteTaskId || item.status === 'generating') {
            try {
                window.dispatchEvent(
                    new CustomEvent('cancelPolling', { detail: { taskId: item.id } })
                );
            } catch (err) {
                console.warn('[HistoryPanel] cancelPolling dispatch failed:', err);
            }
        }
        onSetHistory((prev) => prev.filter((h) => String(h.id) !== taskId));
        enqueueDeleteCachesForHistoryItem(item, (err) => {
            console.warn('[HistoryPanel] 删除本地缓存失败:', err);
        });
    };

    const showMjRefreshBtn =
        item.type === 'image' &&
        ((item.apiConfig?.modelId?.startsWith('jimeng-cli-') && item.remoteTaskId) ||
            ((item.url || item.mjOriginalUrl) &&
                ((item.mjImages && Array.isArray(item.mjImages) && item.mjImages.length > 0) ||
                    item.mjNeedsSplit ||
                    (item.modelName &&
                        (item.modelName.toLowerCase().includes('midjourney') ||
                            item.modelName.toLowerCase().includes('mj') ||
                            item.modelName.toLowerCase().includes('jimeng')))))) &&
        Boolean(onRefreshMjImage);

    const showNanoBananaRefreshBtn =
        item.type === 'image' &&
        Boolean(item.remoteTaskId) &&
        Boolean(onRefreshNanoBanana) &&
        Boolean(
            item.modelName &&
                (Boolean(item.apiConfig?.customProtocol?.poll) ||
                    item.modelName.toLowerCase().includes('nano banana') ||
                    item.modelName.toLowerCase().includes('nano-banana') ||
                    item.apiConfig?.modelId?.includes('nano-banana') ||
                    item.apiConfig?.modelId?.includes('gemini-3.1-flash-image-preview') ||
                    item.apiConfig?.modelId?.includes('gemini-3.1-flash-lite-image') ||
                    isGrokImageModel(item.apiConfig?.modelId) ||
                    item.modelName.toLowerCase().includes('grok 4.1 image') ||
                    item.modelName.toLowerCase().includes('grok 4.2 image') ||
                    item.modelName.toLowerCase().includes('grok-imagine') ||
                    item.modelName.toLowerCase().includes('grok-quality') ||
                    item.modelName.toLowerCase().includes('grok imagine') ||
                    item.modelName.toLowerCase().includes('grok quality') ||
                    item.apiConfig?.modelId?.includes('gpt-image') ||
                    item.modelName.toLowerCase().includes('gpt image') ||
                    item.modelName.toLowerCase().includes('gpt-4o') ||
                    item.apiConfig?.modelId?.includes('qwen-image-edit') ||
                    item.modelName.toLowerCase().includes('qwen image') ||
                    item.apiConfig?.modelId?.includes('flux-kontext') ||
                    item.modelName.toLowerCase().includes('flux'))
        );

    const promptLabel = safeString(item.prompt) || tUi('无提示词');
    const modelShortLabel = resolveHistoryItemModelLabel(item).replace(/^[^/]+\//, '');
    const displayTimeLabel = formatHistoryItemDisplayTime(item);

    return (
        <div
            ref={cardRef}
            data-history-item-id={item.id}
            className={`hcard ${isDark ? '' : 'hcard--light'} ${isClassic ? 'hcard--classic flex flex-col p-1' : ''} ${isSelected ? 'hcard--selected' : ''} group/card overflow-hidden cursor-pointer`}
            style={{
                top,
                left,
                right: layout.cols > 1 ? undefined : (isClassic ? layout.gap : LIST_PADDING_X),
                width: layout.cols > 1 ? width : undefined,
                height: isClassic ? itemHeight - 4 : itemHeight,
            }}
            onClick={isClassic ? undefined : () => onSelectItem?.(isSelected ? null : item)}
            onContextMenu={(e) =>
                onHistoryContextMenu(e, {
                    ...item,
                    selectedMjImageIndex: localMjIndex,
                    // 把卡片已显示的稳态缩略图带上，供「发送到对话」即时封面
                    thumbnailUrl:
                        (item.type === 'video'
                            ? displayVideoPoster
                            : displayThumbnailForImage) ||
                        item.thumbnailUrl,
                    _assetId:
                        (item as HistoryItem & { _assetId?: string })._assetId || item.id,
                })
            }
            draggable={!(item.type === 'video' && item.mjImages && item.mjImages.length > 1)}
            onDragStart={(e) => {
                if (item.type === 'video' && item.mjImages && item.mjImages.length > 1) {
                    e.preventDefault();
                    return;
                }
                emitHistoryItemDragStart(e, {
                    item,
                    displayOriginalUrl,
                    displayAudioUrl,
                    displayMjItems,
                    displayMjOriginals,
                    localResolvedMjUrls,
                    loadedMjOriginals,
                    localResolvedUrl,
                });
            }}
            onDragEnd={() => {
                // 拖拽结束
            }}
        >
            {/* 媒体预览区：新版为全画幅瓦片（h-full），旧版为经典 140px 预览图 */}
            {displayedStatus === 'generating' ? (
                <div className={`hcard-media hcard-media--pending ${isClassic ? 'h-[140px]' : 'h-full'} w-full flex flex-col items-center justify-center relative gap-1.5`}>
                    <HistoryItemProgress taskId={String(item.id)} progress={localProgress} isDark={isDark} />
                    {item.apiConfig?.modelId?.startsWith('jimeng-cli-') && (
                        <span
                            role="status"
                            className={`text-[9px] text-center w-full px-1.5 truncate ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}
                            title={tUi("{0}{1}\n进度环为预计进度，完成状态以即梦返回结果为准", item.jimengStatus?.message || '正在准备生成任务', item.jimengStatus?.checkedAt ? `\n最近查询：${new Date(item.jimengStatus.checkedAt).toLocaleTimeString(getUiLocale(), { hour12: false })}` : '')}
                        >
                            {item.jimengStatus?.message || (item.remoteTaskId ? tUi("已提交云端") : tUi("准备中"))}
                        </span>
                    )}
                </div>
            ) : displayedStatus === 'failed' ? (
                <div className={`gen-fail ${isDark ? 'gen-fail--on-dark' : ''} hcard-media ${isClassic ? 'h-[140px] p-3' : 'h-full p-2'} w-full flex flex-col items-center justify-center gap-1`}>
                    <FailBot size={isClassic ? 26 : 20} />
                    <span className={`gen-fail-title ${isClassic ? 'text-xs' : 'text-[11px]'}`}>{tUi("生成失败")}</span>
                    {item.errorMsg && (
                        <span
                            className={`gen-fail-msg ${isClassic ? 'text-[10px] px-2 line-clamp-2' : 'text-[9px] px-1 line-clamp-1'} text-center w-full overflow-hidden`}
                            title={safeString(item.errorMsg)}
                        >
                            {safeString(item.errorMsg).length > (isClassic ? 150 : 80)
                                ? safeString(item.errorMsg).substring(0, isClassic ? 150 : 80) + '...'
                                : safeString(item.errorMsg)}
                        </span>
                    )}
                    {(item.type === '3d' && onRefresh3d) || (isFalImageHistoryItem(item) && onRefreshFalImage) ? (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                if (item.type === '3d') onRefresh3d?.(item);
                                else onRefreshFalImage?.(item);
                            }}
                            className={`mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] transition-colors ${
                                isDark
                                    ? 'bg-zinc-700 text-zinc-200 hover:bg-zinc-600'
                                    : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                            }`}
                        >
                            <RotateCw size={9} />
                            {tUi("刷新")}
                        </button>
                    ) : null}
                </div>
            ) : (item.type === 'video' && mjImages.length > 1) || layerSplitCount > 1 ? (
                <div className={`hcard-media ${isClassic ? 'h-[140px]' : 'h-full'} w-full grid grid-cols-2 ${isLayerSplitHistory && layerSplitCount === 2 ? 'grid-rows-1' : 'grid-rows-2'} gap-px relative`}>
                    {isMjImagesLoading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 z-10">
                            <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                        </div>
                    )}
                    {Array.from({ length: isLayerSplitHistory ? Math.min(4, layerSplitCount) : 4 }, (_, idx) => {
                        const mediaUrl = canLoadMedia ? displayMjItems[idx] : undefined;
                        const isMjSelected = localMjIndex === idx;
                        const isVideoItem = item.type === 'video';
                        return (
                            <div
                                key={idx}
                                className={`mj-grid-quadrant relative w-full h-full cursor-pointer border transition-colors overflow-hidden ${
                                    isMjSelected
                                        ? 'border-blue-500'
                                        : 'border-transparent hover:border-blue-500/50'
                                }`}
                                draggable={canLoadMedia && !isVideoItem}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setLocalMjIndex(idx);
                                    onSelectItem?.(item);
                                    onSetHistory((prev) =>
                                        prev.map((h) =>
                                            h.id === item.id ? { ...h, selectedMjImageIndex: idx } : h
                                        )
                                    );
                                }}
                                onDragStart={(e) => {
                                    e.stopPropagation();
                                    setLocalMjIndex(idx);
                                    onSetHistory((prev) =>
                                        prev.map((h) =>
                                            h.id === item.id ? { ...h, selectedMjImageIndex: idx } : h
                                        )
                                    );
                                    emitHistoryItemDragStart(e, {
                                        item: { ...item, selectedMjImageIndex: idx },
                                        displayOriginalUrl,
                                        displayAudioUrl,
                                        displayMjItems,
                                        displayMjOriginals,
                                        localResolvedMjUrls,
                                        loadedMjOriginals,
                                        localResolvedUrl,
                                        dragIndex: idx,
                                    });
                                }}
                                onContextMenu={(e) => {
                                    e.stopPropagation();
                                    setLocalMjIndex(idx);
                                    onSetHistory((prev) =>
                                        prev.map((h) =>
                                            h.id === item.id ? { ...h, selectedMjImageIndex: idx } : h
                                        )
                                    );
                                    const mjThumb =
                                        localResolvedMjThumbnails?.[idx] ||
                                        item.mjThumbnails?.[idx] ||
                                        displayThumbnailForImage ||
                                        item.thumbnailUrl;
                                    const mjAssetId =
                                        (item as HistoryItem & { _mjAssetIds?: string[] })._mjAssetIds?.[idx] ||
                                        (item as HistoryItem & { _assetId?: string })._assetId ||
                                        item.id;
                                    onHistoryContextMenu(e, {
                                        ...item,
                                        selectedMjImageIndex: idx,
                                        thumbnailUrl: mjThumb,
                                        _assetId: mjAssetId,
                                    });
                                }}
                                onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    const lightboxOrig =
                                        pickHistoryMjSlotOriginalUrl(item, idx) ||
                                        displayMjOriginals[idx] ||
                                        loadedMjOriginals[idx] ||
                                        item.mjImages?.[idx];
                                    onSetLightboxItem(
                                        withHistoryLightboxPreview(buildHistoryLightboxPayload(item, {
                                            localResolvedUrl: lightboxOrig ?? localResolvedUrl,
                                            localResolvedMjUrls,
                                            displayMjOriginals,
                                            mjIndex: idx,
                                        }), e.currentTarget)
                                    );
                                    onSetLightboxOpen(true);
                                }}
                            >
                                {isVideoItem ? (
                                    (() => {
                                        const coverRaw =
                                            (mediaUrl && isLikelyImageDisplayUrl(mediaUrl) ? mediaUrl : undefined) ||
                                            displayVideoCoverUrl;
                                        return coverRaw ? (
                                            <OssDisplayImage
                                                src={coverRaw}
                                                enabled={canLoadMedia}
                                                assetId={`${item.id}_${idx}`}
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            <div className="w-full h-full bg-zinc-800/80" />
                                        );
                                    })()
                                ) : mediaUrl ? (
                                    <OssDisplayImage
                                        src={mediaUrl}
                                        enabled={canLoadMedia}
                                        assetId={`${item.id}_${idx}`}
                                        className={`w-full h-full ${isLayerSplitHistory ? 'object-contain' : 'object-cover'}`}
                                        alt={tUi("生成图 {0}", idx + 1)}
                                    />
                                ) : (
                                    <div className="w-full h-full bg-zinc-800/80" />
                                )}
                                {isMjSelected && (
                                    <div className="absolute top-0.5 right-0.5 w-2.5 h-2.5 bg-blue-500 rounded-full flex items-center justify-center z-10">
                                        <Check size={7} className="text-white" />
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {isLayerSplitHistory && (
                        <div className="pointer-events-none absolute top-1 left-1 z-20 flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] hcard-chip" title={`共 ${layerSplitCount} 个图层，双击查看全部`}>
                            <Layers size={9} />{layerSplitCount}
                        </div>
                    )}
                </div>
            ) : displayThumbnail || item.type === 'video' || item.type === 'audio' || item.type === '3d' || displayedStatus === 'completed' ? (
                <div className={`relative hcard-media ${isClassic ? 'h-[140px]' : 'h-full'} w-full`}>
                    {isLoading && item.type !== 'audio' && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 z-10">
                            <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                        </div>
                    )}

                    {item.type === 'video' ? (
                        <>
                            {displayVideoCoverUrl ? (
                                <OssDisplayImage
                                    src={displayVideoCoverUrl}
                                    enabled={canLoadMedia}
                                    assetId={item.id}
                                    className="w-full h-full object-cover hcard-img"
                                    onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        onSetLightboxItem(
                                            buildHistoryLightboxPayload(item, {
                                                localResolvedUrl,
                                                localResolvedMjUrls,
                                                displayMjOriginals,
                                            })
                                        );
                                        onSetLightboxOpen(true);
                                    }}
                                />
                            ) : (
                                <div
                                    className="w-full h-full flex items-center justify-center bg-zinc-800/80"
                                    onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        onSetLightboxItem(
                                            buildHistoryLightboxPayload(item, {
                                                localResolvedUrl,
                                                localResolvedMjUrls,
                                                displayMjOriginals,
                                            })
                                        );
                                        onSetLightboxOpen(true);
                                    }}
                                    title={tUi("封面未就绪，双击播放视频")}
                                >
                                    <Play size={18} className="text-zinc-500" />
                                </div>
                            )}
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                <div className="w-7 h-7 rounded-full hcard-chip flex items-center justify-center">
                                    <Play size={12} className="text-white ml-0.5" fill="white" />
                                </div>
                            </div>
                        </>
                    ) : item.type === '3d' ? (
                        <div
                            className="relative h-full w-full cursor-pointer"
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (!openThreeDHistoryPreview(item)) {
                                    onSetLightboxItem(
                                        buildHistoryLightboxPayload(item, {
                                            localResolvedUrl: displayThumbnailForImage || localResolvedUrl,
                                            localResolvedMjUrls,
                                            displayMjOriginals,
                                        })
                                    );
                                    onSetLightboxOpen(true);
                                }
                            }}
                            title={item.url || item.thumbnailUrl ? tUi("双击预览 3D 模型") : tUi("3D 模型")}
                        >
                            {displayThumbnailForImage ? (
                                <OssDisplayImage
                                    src={displayThumbnailForImage}
                                    enabled={canLoadMedia}
                                    assetId={item.id}
                                    className="w-full h-full object-cover hcard-img"
                                />
                            ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-800/80 gap-1">
                                    <Box size={18} className="text-zinc-400" />
                                    <span className="text-[9px] text-zinc-500">{tUi("3D 模型")}</span>
                                </div>
                            )}
                            <div className="pointer-events-none absolute top-1.5 left-1.5 z-10 flex items-center gap-0.5 px-1.5 py-0.5 rounded hcard-chip text-[8.5px] font-medium">
                                <Box size={8} />
                                3D
                            </div>
                        </div>
                    ) : item.type === 'audio' ? (
                        <div
                            className="flex h-full w-full items-stretch overflow-hidden"
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                onSetLightboxItem(
                                    buildHistoryLightboxPayload(item, {
                                        localResolvedUrl: displayAudioUrl || localResolvedUrl,
                                        loadedOriginalUrl: loadedAudioUrl,
                                    })
                                );
                                onSetLightboxOpen(true);
                            }}
                        >
                            {displayAudioUrl ? (
                                <AudioPlayer
                                    audioUrl={displayAudioUrl}
                                    isDark={isDark}
                                    className="h-full w-full"
                                    variant="card"
                                    initialDuration={item.duration}
                                    onDurationResolved={(d) => {
                                        if (!item.duration || item.duration <= 0) {
                                            onSetHistory((prev) =>
                                                prev.map((h) =>
                                                    h.id === item.id ? { ...h, duration: d } : h,
                                                ),
                                            );
                                        }
                                    }}
                                />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                    <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                                </div>
                            )}
                        </div>
                    ) : (
                        <>
                            {displayThumbnailForImage ? (
                                <OssDisplayImage
                                    src={displayThumbnailForImage}
                                    enabled={canLoadMedia}
                                    assetId={item.id}
                                    className="w-full h-full object-cover hcard-img"
                                    onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        onSetLightboxItem(
                                            withHistoryLightboxPreview(buildHistoryLightboxPayload(item, {
                                                localResolvedUrl,
                                                localResolvedMjUrls,
                                                displayMjOriginals,
                                            }), e.currentTarget)
                                        );
                                        onSetLightboxOpen(true);
                                    }}
                                />
                            ) : (
                                <div
                                    className="w-full h-full flex flex-col items-center justify-center bg-zinc-800/80 cursor-pointer gap-1"
                                    onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        onSetLightboxItem(
                                            withHistoryLightboxPreview(buildHistoryLightboxPayload(item, {
                                                localResolvedUrl,
                                                localResolvedMjUrls,
                                                displayMjOriginals,
                                            }), e.currentTarget)
                                        );
                                        onSetLightboxOpen(true);
                                    }}
                                    title={tUi("缩略图未就绪，双击查看原图")}
                                >
                                    {isHistoryGlobalOssDisplay(item) &&
                                    pickHistoryOssOriginalUrl(item) ? (
                                        <Loader2 size={18} className="text-zinc-500 animate-spin" />
                                    ) : (
                                        <LayoutGrid size={18} className="text-zinc-500" />
                                    )}
                                </div>
                            )}
                        </>
                    )}
                    {isClassic && showLocalCacheBadge && (
                        <div title={tUi("本地缓存")} className="absolute bottom-1.5 left-1.5 z-20 flex h-5 w-5 items-center justify-center rounded-full hcard-chip text-emerald-300">
                            <HardDrive size={10} />
                        </div>
                    )}
                    {isClassic && showCloudBackupBadge && (
                        <div
                            title={tUi("云端备份")}
                            className={`absolute bottom-1.5 z-20 flex h-5 w-5 items-center justify-center rounded-full hcard-chip ${
                                showLocalCacheBadge ? 'left-8' : 'left-1.5'
                            }`}
                        >
                            <Cloud size={10} />
                        </div>
                    )}
                </div>
            ) : null}

            {isClassic ? (
                <>
                    {/* 旧版卡片：提示词与悬停操作行 */}
                    <div className="px-1.5 pt-1.5 flex items-center gap-1.5">
                        <p
                            className="hcard-prompt flex-1 min-w-0 truncate"
                            title={safeString(item.prompt) || undefined}
                        >
                            {promptLabel}
                        </p>
                        <div className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
                            displayedStatus === 'generating' ? '' : 'opacity-0 group-hover/card:opacity-100 focus-within:opacity-100'
                        }`}>
                            <button
                                type="button"
                                onClick={handleDeleteItem}
                                className={`p-1 rounded-md transition-colors ${
                                    isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-red-400' : 'hover:bg-black/5 text-zinc-400 hover:text-red-500'
                                }`}
                                title={tUi("删除（含本地缓存的缩略图与原图/视频/音频）")}
                            >
                                <Trash2 size={13} />
                            </button>
                            <button
                                type="button"
                                onClick={copyPrompt}
                                className={`p-1 rounded-md transition-colors ${
                                    isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-zinc-200' : 'hover:bg-black/5 text-zinc-400 hover:text-zinc-700'
                                }`}
                                title={tUi("复制提示词")}
                            >
                                <Copy size={13} />
                            </button>
                            {item.status === 'generating' && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        try {
                                            window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: item.id } }));
                                        } catch (err) {
                                            console.warn('[HistoryPanel] cancelPolling dispatch failed:', err);
                                        }
                                        onSetHistory(prev => prev.map(h =>
                                            h.id === item.id ? { ...h, status: 'failed' as const, progress: 0, errorMsg: '已取消轮询（任务可能仍在后台执行）' } : h
                                        ));
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-red-400' : 'hover:bg-black/5 text-zinc-400 hover:text-red-500'
                                    }`}
                                    title={tUi("取消轮询（仅停止前端轮询）")}
                                >
                                    <X size={13} />
                                </button>
                            )}
                            {item.type === 'video' && item.remoteTaskId && onRefreshVideo && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshVideo(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-green-400' : 'hover:bg-black/5 text-zinc-400 hover:text-green-600'
                                    }`}
                                    title={item.apiConfig?.modelId?.startsWith('jimeng-cli-') ? tUi("查询即梦任务进度与结果") : tUi("刷新视频状态")}
                                >
                                    <RotateCw size={11} />
                                </button>
                            )}
                            {item.modelName === 'RH ComfyUI' && onRefreshComfyTask && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshComfyTask(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-blue-400' : 'hover:bg-black/5 text-zinc-400 hover:text-blue-600'
                                    }`}
                                    title={tUi("重新获取任务状态")}
                                >
                                    <RefreshCw size={13} />
                                </button>
                            )}
                            {item.type === 'audio' && onRefreshAudio && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshAudio(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-green-400' : 'hover:bg-black/5 text-zinc-400 hover:text-green-600'
                                    }`}
                                    title={tUi("刷新音频状态")}
                                >
                                    <RotateCw size={11} />
                                </button>
                            )}
                            {item.type === '3d' && onRefresh3d && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefresh3d(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-green-400' : 'hover:bg-black/5 text-zinc-400 hover:text-green-600'
                                    }`}
                                    title={tUi("刷新 3D 任务，轮询完整结果")}
                                >
                                    <RotateCw size={11} />
                                </button>
                            )}
                            {isFalImageHistoryItem(item) && onRefreshFalImage && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshFalImage(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-green-400' : 'hover:bg-black/5 text-zinc-400 hover:text-green-600'
                                    }`}
                                    title={tUi("刷新 Fal 图片任务，轮询完整结果")}
                                >
                                    <RotateCw size={11} />
                                </button>
                            )}
                            {showMjRefreshBtn && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshMjImage?.(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-blue-400' : 'hover:bg-black/5 text-zinc-400 hover:text-blue-600'
                                    }`}
                                    title={
                                        item.apiConfig?.modelId?.startsWith('jimeng-cli-')
                                            ? tUi("查询即梦任务进度与结果")
                                            : item.modelName && (item.modelName.toLowerCase().includes('midjourney') || item.modelName.toLowerCase().includes('mj'))
                                                ? tUi("重新裁切MJ图片")
                                                : tUi("重新裁切多图")
                                    }
                                >
                                    <RefreshCw size={13} />
                                </button>
                            )}
                            {showNanoBananaRefreshBtn && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onRefreshNanoBanana?.(item);
                                    }}
                                    className={`p-1 rounded-md transition-colors ${
                                        isDark ? 'hover:bg-white/10 text-zinc-500 hover:text-green-400' : 'hover:bg-black/5 text-zinc-400 hover:text-green-600'
                                    }`}
                                    title={tUi("刷新任务状态，获取图片链接")}
                                >
                                    <RefreshCw size={13} />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* 旧版卡片：信息行（左侧：时间·模型；右侧：耗时） */}
                    <div className="px-1.5 pb-1.5">
                        <div className="hcard-meta flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span>{displayTimeLabel}</span>
                                <span className="hcard-meta-sep">·</span>
                                <span className="truncate">{resolveHistoryItemModelLabel(item)}</span>
                                {(() => {
                                    const shortTitle =
                                        item.type === 'audio' ? truncateMusicTitleForHistory(item.musicTitle) : null;
                                    if (!shortTitle) return null;
                                    return (
                                        <>
                                            <span className="hcard-meta-sep">·</span>
                                            <span className="truncate max-w-[4rem]">{shortTitle}</span>
                                        </>
                                    );
                                })()}
                            </div>
                            {displayedStatus === 'completed' && frozenDurationLabel ? (
                                <span className="hcard-duration shrink-0">
                                    {frozenDurationLabel}
                                </span>
                            ) : null}
                        </div>
                    </div>
                    {isCodexHistoryItem(item) ? (() => {
                        const taskId = String(item.remoteTaskId || item.id || '').trim();
                        if (!taskId) return null;
                        const shortId = taskId.length > 22 ? `${taskId.slice(0, 10)}…${taskId.slice(-8)}` : taskId;
                        return (
                            <button
                                type="button"
                                title={tUi("Codex 任务 ID：{0}（点击复制）", taskId)}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    void navigator.clipboard.writeText(taskId);
                                }}
                                className={`mx-2 mb-1 flex max-w-[calc(100%-1rem)] items-center gap-1 text-[9px] leading-none ${
                                    isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'
                                }`}
                            >
                                <span className="shrink-0">{tUi("任务 ID")}</span>
                                <span className="truncate font-mono">{shortId}</span>
                                <Copy size={9} className="shrink-0" />
                            </button>
                        );
                    })() : null}
                </>
            ) : (
                <>
                    {/* 新版画廊：悬停右上角快捷操作（渐进式披露，静息零噪点） */}
                    <div
                        className={`absolute top-1.5 right-1.5 z-20 flex items-center gap-1 transition-opacity duration-150 ${
                            displayedStatus === 'generating'
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/card:opacity-100 focus-within:opacity-100'
                        }`}
                    >
                        {item.status === 'generating' && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    try {
                                        window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: item.id } }));
                                    } catch (err) {
                                        console.warn('[HistoryPanel] cancelPolling dispatch failed:', err);
                                    }
                                    onSetHistory(prev => prev.map(h =>
                                        h.id === item.id ? { ...h, status: 'failed' as const, progress: 0, errorMsg: '已取消轮询（任务可能仍在后台执行）' } : h
                                    ));
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-red-400"
                                title={tUi("取消轮询（仅停止前端轮询）")}
                            >
                                <X size={11} />
                            </button>
                        )}
                        {item.type === 'video' && item.remoteTaskId && onRefreshVideo && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshVideo(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-emerald-300"
                                title={item.apiConfig?.modelId?.startsWith('jimeng-cli-') ? tUi("查询即梦任务进度与结果") : tUi("刷新视频状态")}
                            >
                                <RotateCw size={10} />
                            </button>
                        )}
                        {item.modelName === 'RH ComfyUI' && onRefreshComfyTask && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshComfyTask(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-blue-300"
                                title={tUi("重新获取任务状态")}
                            >
                                <RefreshCw size={10} />
                            </button>
                        )}
                        {item.type === 'audio' && onRefreshAudio && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshAudio(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-emerald-300"
                                title={tUi("刷新音频状态")}
                            >
                                <RotateCw size={10} />
                            </button>
                        )}
                        {item.type === '3d' && onRefresh3d && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefresh3d(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-emerald-300"
                                title={tUi("刷新 3D 任务，轮询完整结果")}
                            >
                                <RotateCw size={10} />
                            </button>
                        )}
                        {isFalImageHistoryItem(item) && onRefreshFalImage && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshFalImage(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-emerald-300"
                                title={tUi("刷新 Fal 图片任务，轮询完整结果")}
                            >
                                <RotateCw size={10} />
                            </button>
                        )}
                        {showMjRefreshBtn && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshMjImage?.(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-blue-300"
                                title={
                                    item.apiConfig?.modelId?.startsWith('jimeng-cli-')
                                        ? tUi("查询即梦任务进度与结果")
                                        : item.modelName && (item.modelName.toLowerCase().includes('midjourney') || item.modelName.toLowerCase().includes('mj'))
                                            ? tUi("重新裁切MJ图片")
                                            : tUi("重新裁切多图")
                                }
                            >
                                <RefreshCw size={10} />
                            </button>
                        )}
                        {showNanoBananaRefreshBtn && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRefreshNanoBanana?.(item);
                                }}
                                className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-emerald-300"
                                title={tUi("刷新任务状态，获取图片链接")}
                            >
                                <RefreshCw size={10} />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={copyPrompt}
                            className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors"
                            title={tUi("复制提示词")}
                        >
                            <Copy size={10} />
                        </button>
                        <button
                            type="button"
                            onClick={handleDeleteItem}
                            className="w-5 h-5 rounded-md hcard-chip flex items-center justify-center transition-colors hover:text-red-400"
                            title={tUi("删除（含本地缓存的缩略图与原图/视频/音频）")}
                        >
                            <Trash2 size={10} />
                        </button>
                    </div>

                    {/* 新版画廊：悬停底部渐隐浮层（提示词 + 模型短名/时间） */}
                    {displayedStatus === 'completed' && item.type !== 'audio' && (
                        <div className="hcard-scrim pointer-events-none absolute inset-x-0 bottom-0 z-10 px-2 pb-1.5 pt-5 opacity-0 group-hover/card:opacity-100 transition-opacity duration-150">
                            <div className="text-[10px] font-medium text-white truncate leading-tight">
                                {promptLabel}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[8.5px] font-mono text-zinc-300/80 tabular-nums">
                                <span className="truncate">{modelShortLabel}</span>
                                <span className="shrink-0">{displayTimeLabel}</span>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}, areHistoryItemCardPropsEqual);

HistoryItemCard.displayName = 'HistoryItemCard';

// ============================================
// 主面板组件
// ============================================
export interface HistoryPanelProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    history: HistoryItem[];
    localCacheServerConnected: boolean;
    localCacheSettingsOpen: boolean;
    localServerConfig: LocalServerConfig;
    onSetLocalCacheSettingsOpen: (value: boolean) => void;
    onSetLocalServerConfig: React.Dispatch<React.SetStateAction<LocalServerConfig>>;
    /** 「当前项目」筛选：读取当前画布节点，匹配画布上已有的生成结果 */
    getCanvasNodes?: () => CanvasNode[];
    onSetHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    /** 模式切换 / 全量重载：不写删除墓碑 */
    onReplaceHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    onSetLightboxItem: (item: HistoryItem | null) => void;
    onSetLightboxOpen: (open: boolean) => void;
    onSetBatchManageOpen: (value: boolean) => void;
    onHistoryContextMenu: (e: React.MouseEvent, item: HistoryItem) => void;
    onRefreshVideo?: (item: HistoryItem) => void;
    onRefreshAudio?: (item: HistoryItem) => void;
    onRefresh3d?: (item: HistoryItem) => void;
    onRefreshFalImage?: (item: HistoryItem) => void;
    onRefreshMjImage?: (item: HistoryItem) => void;
    onRefreshComfyTask?: (item: HistoryItem) => void;
    onRefreshNanoBanana?: (item: HistoryItem) => void;
    /** SQLite 分页：是否还有更多（按当前本地/OSS 模式） */
    hasMoreHistory?: boolean;
    onLoadMoreHistory?: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
    isOpen,
    onClose,
    isDark,
    history,
    localCacheServerConnected,
    localCacheSettingsOpen,
    localServerConfig,
    onSetLocalCacheSettingsOpen,
    onSetLocalServerConfig,
    getCanvasNodes,
    onSetHistory,
    onReplaceHistory,
    onSetLightboxItem,
    onSetLightboxOpen,
    onSetBatchManageOpen,
    onHistoryContextMenu,
    onRefreshVideo,
    onRefreshAudio,
    onRefresh3d,
    onRefreshFalImage,
    onRefreshMjImage,
    onRefreshComfyTask,
    onRefreshNanoBanana,
    hasMoreHistory = false,
    onLoadMoreHistory,
}) => {
    useUiLanguage();
    // 关闭时立即卸载虚拟列表，避免绝对定位卡片残留在画布；再打开由 historyListResolvedCache 恢复缩略图
    // 首帧只画壳（标题栏），虚拟列表让出主线程后再挂，避免与开合同帧堵死
    const [bodyReady, setBodyReady] = useState(false);
    useEffect(() => {
        if (!isOpen) {
            setBodyReady(false);
            return;
        }
        let cancelled = false;
        void yieldToMain().then(async () => {
            if (!cancelled && isCanvasViewInteracting()) await awaitCanvasViewportGestureIdle();
            if (!cancelled) React.startTransition(() => setBodyReady(true));
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen]);
    const shouldRenderContent = isOpen && bodyReady;
    const [thumbnailsRefreshTrigger] = useState(0);
    const [storageModeRevision, setStorageModeRevision] = useState(0);
    const globalOssListMode = isGlobalOssUploadEnabled();
    const [filterStoredHistory] = useState(createHistoryPanelStorageFilter);

    useEffect(() => {
        const sync = () => setStorageModeRevision(value => value + 1);
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    const handleReloadHistoryIfEmpty = useCallback(async () => {
        try {
            const { loadAllHistoryPages } = await import('../../utils/historyPersistence');
            const { sanitizeHistoryItemOnLoad } = await import('../../utils/globalOssMaterial');
            const page = await loadAllHistoryPages({ pageSize: 500 });
            let loaded = page.items.map((h) => sanitizeHistoryItemOnLoad(h));
            if (loaded.length === 0 && history.length === 0) {
                loaded = initializeHistory();
            }
            if (loaded.length > 0) {
                (onReplaceHistory || onSetHistory)(loaded);
            }
        } catch (e) {
            console.warn('[HistoryPanel] 重新加载生成历史失败:', e);
        }
    }, [history.length, onSetHistory, onReplaceHistory]);

    const {
        settings: historyOssSettings,
        updateSettings: updateHistoryOssSettings,
        ossBusy,
        ossMessage,
        ossProgress,
        ossAvailable,
        uploadToCloud,
        downloadFromCloud,
        pendingQueueCount,
        activeQueueTaskId,
    } = useHistoryOssBackup();
    const { getEnableLabel: getBackupEnableLabel, configHint: backupConfigHint } = useMediaHostingBackupUi();
    const panelStyle = useHistoryPanelStyle();
    const isClassic = panelStyle === 'classic';
    const [showHistoryOssSettings, setShowHistoryOssSettings] = useState(false);
    const [deletingFailedHistory, setDeletingFailedHistory] = useState(false);
    const [mediaTypeFilter, setMediaTypeFilter] = useState<HistoryMediaTypeFilter>(historyPanelViewState.filter);
    const [historySearch, setHistorySearch] = useState(historyPanelViewState.search);
    const [searchOpen, setSearchOpen] = useState(() => Boolean(historyPanelViewState.search.trim()));
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
    const [copiedSelectedPrompt, setCopiedSelectedPrompt] = useState(false);
    const [projectScope, setProjectScope] = useState<HistoryProjectScope>(historyPanelViewState.scope);
    const activeProjectId = useStudioShellValue('activeCanvasId');
    const deferredSearch = useDeferredValue(historySearch.trim());
    // 切换「全部历史 / 当前项目」时，按钮立即高亮（projectScope），
    // 重算画布匹配与列表重挂让给延迟值，避免点击当帧阻塞绘制。
    const deferredScope = useDeferredValue(projectScope);
    const scopeKey = deferredScope === 'project' ? `project:${activeProjectId ?? ''}` : 'all';
    const viewKey = JSON.stringify([panelStyle, globalOssListMode ? 'oss' : 'local', mediaTypeFilter, deferredSearch, scopeKey]);
    useEffect(() => {
        Object.assign(historyPanelViewState, { filter: mediaTypeFilter, search: historySearch, scope: projectScope });
        persistHistoryPanelView();
    }, [mediaTypeFilter, historySearch, projectScope]);

    const handleDeleteFailedHistory = useCallback(async () => {
        if (deletingFailedHistory) return;
        setDeletingFailedHistory(true);
        try {
            const {
                deleteFailedHistoryByStorageMode,
                addDeletedHistoryIds,
                addDeletedHistoryUrls,
                persistHistoryToStorage,
            } = await import('../../utils/historyPersistence');
            const sqlFailedIds = await deleteFailedHistoryByStorageMode();
            const localFailed = filterHistoryByCurrentStorageMode(history).filter(
                // 已有可展示结果的条目（如 MCP 自动重发后成功、但残留上次 errorMsg 的视频）不算失败
                (h) => (h.status === 'failed' || !!(h.errorMsg && String(h.errorMsg).trim())) &&
                    !historyItemHasDisplayableResult({ ...h, status: 'completed' }),
            );
            const failedIdSet = new Set([
                ...sqlFailedIds.map(String),
                ...localFailed.map((h) => String(h.id)),
            ]);
            if (failedIdSet.size === 0) return;
            const failedItems = history.filter((h) => failedIdSet.has(String(h.id)));
            addDeletedHistoryIds(failedIdSet);
            if (failedItems.length > 0) {
                addDeletedHistoryUrls(failedItems);
            }
            void import('../../utils/historyOssBackup').then(({ removeHistoryItemsFromOssManifest }) =>
                removeHistoryItemsFromOssManifest([...failedIdSet]),
            );
            onSetHistory((prev) => {
                const next = prev.filter((h) => !failedIdSet.has(String(h.id)));
                void persistHistoryToStorage(next);
                return next;
            });
            if (failedItems.length > 0) {
                void import('../../utils/historyCacheDelete').then(({ deleteCachesForHistoryItems }) =>
                    deleteCachesForHistoryItems(failedItems).catch((err) => {
                        console.warn('[HistoryPanel] 删除失败项缓存失败:', err);
                    }),
                );
            }
        } finally {
            setDeletingFailedHistory(false);
        }
    }, [deletingFailedHistory, history, onSetHistory]);

    // 监听恢复事件自动重新加载历史记录（精准内存级更新，防止覆盖正在生图的进度）
    useEffect(() => {
        const handleRestored = (e: Event) => {
            const customEvent = e as CustomEvent<{ taskId?: string; ossUploaded?: boolean }>;
            const taskId = customEvent.detail?.taskId;
            const uploadedFlag = customEvent.detail?.ossUploaded;
            
            if (taskId) {
                void (async () => {
                    const { patchHistoryItemOssUrlFields } = await import('../../utils/historyOssBackup');
                    onSetHistory((prev) =>
                        prev.map((h) => {
                            if (String(h.id) !== String(taskId)) return h;
                            if (uploadedFlag === false) {
                                return { ...h, ossUploaded: false };
                            }
                            // 全局 OSS URL-only：实体在 canvas-materials/，禁止 patch 写入 Generation History 假链
                            if (h._globalOssUrlOnly) {
                                return { ...h, ossUploaded: true };
                            }
                            const patched = { ...h, ossUploaded: true, ...patchHistoryItemOssUrlFields(h) };
                            return patched;
                        })
                    );
                })();
            } else {
                // 全量恢复：合并当前列表与磁盘，尊重删除墓碑，不把已删失败项拉回
                void (async () => {
                    const { loadHistoryFromAllSources, filterDeletedHistoryItems, persistHistoryToStorage } =
                        await import('../../utils/historyPersistence');
                    const { isTeachingVisible } = await import('../../utils/teachingMode');
                    const fromDisk = (await loadHistoryFromAllSources()).filter(isTeachingVisible);
                    onSetHistory((prev) => {
                        const map = new Map<string, HistoryItem>();
                        for (const h of prev) map.set(String(h.id), h);
                        for (const h of fromDisk) {
                            const id = String(h.id);
                            map.set(id, mergeHistoryItemPreferMemoryTerminal(map.get(id), h));
                        }
                        const merged = sortHistoryItemsNewestFirst(
                            filterDeletedHistoryItems([...map.values()])
                        );
                        void persistHistoryToStorage(merged);
                        return merged;
                    });
                })();
            }
        };
        window.addEventListener(HISTORY_OSS_RESTORED_EVENT, handleRestored);
        return () => {
            window.removeEventListener(HISTORY_OSS_RESTORED_EVENT, handleRestored);
        };
    }, [onSetHistory]);

    const historyPanelWasOpenRef = useRef(false);
    useEffect(() => {
        if (!isOpen) return;
        return acquireHistoryListMediaIo();
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) {
            historyPanelWasOpenRef.current = false;
            return;
        }
        const justOpened = !historyPanelWasOpenRef.current;
        historyPanelWasOpenRef.current = true;
        if (!justOpened) return;
        const id = setTimeout(() => {
            if (history.length === 0) {
                void handleReloadHistoryIfEmpty();
            }
        }, 100);
        return () => clearTimeout(id);
    }, [isOpen, handleReloadHistoryIfEmpty, history.length]);

    // 切换全局素材上传后若当前模式列表为空，主动按模式重拉一次（含 JSON→SQLite 标志回填）
    const modeReloadKeyRef = useRef<string>('');
    useEffect(() => {
        if (!isOpen || !bodyReady) return;
        const key = `${globalOssListMode ? 'oss' : 'local'}`;
        if (modeReloadKeyRef.current === key) return;
        const filtered = filterStoredHistory(history);
        if (filtered.length > 0) {
            modeReloadKeyRef.current = key;
            return;
        }
        modeReloadKeyRef.current = key;
        const id = window.setTimeout(() => {
            void handleReloadHistoryIfEmpty();
        }, 120);
        return () => window.clearTimeout(id);
    }, [isOpen, bodyReady, globalOssListMode, handleReloadHistoryIfEmpty, history, filterStoredHistory]);

    // 内容仅在面板打开时渲染，滚动虚拟列表 + 可视区懒加载 OSS 缩略图
    
    // 【新增】去重历史记录，防止刷新时出现重复
    const uniqueHistory = useMemo(() => {
        const seen = new Set<string>();
        const deduped = history.filter(item => {
            if (seen.has(item.id)) {
                console.warn('[HistoryPanel] Duplicate history item detected:', item.id);
                return false;
            }
            seen.add(item.id);
            return true;
        });
        return deduped;
    }, [history]);

    const sortedHistory = useMemo(
        () => sortHistoryItemsNewestFirst(filterStoredHistory(uniqueHistory)),
        [uniqueHistory, globalOssListMode, storageModeRevision, filterStoredHistory]
    );

    // 「当前项目」命中集合：仅在进入该范围时扫描一次画布节点；
    // 退出或按类型/搜索过滤时不再重复扫描。
    const canvasHistoryKeys = useMemo(
        () => (deferredScope === 'project' ? collectCanvasHistoryKeys(getCanvasNodes?.() ?? []) : null),
        [deferredScope, getCanvasNodes, isOpen, activeProjectId]
    );

    const filteredHistory = useMemo(() => {
        let byScope = sortedHistory;
        if (deferredScope === 'project' && canvasHistoryKeys) {
            byScope = sortedHistory.filter(
                (item) => (!!activeProjectId && item.projectId === activeProjectId) || historyItemOnCanvas(item, canvasHistoryKeys),
            );
        }
        const byType =
            mediaTypeFilter === 'all'
                ? byScope
                : byScope.filter((item) => item.type === mediaTypeFilter);
        if (!deferredSearch) return byType;
        return byType.filter((item) => historyItemMatchesSearch(item, deferredSearch));
    }, [sortedHistory, mediaTypeFilter, deferredSearch, deferredScope, canvasHistoryKeys, activeProjectId]);

    const historyEmptyLabel = (() => {
        if (filteredHistory.length === 0 && sortedHistory.length > 0) {
            if (historySearch.trim()) return '无匹配的生成历史';
            if (projectScope === 'project') return '当前画布暂无生成历史';
            if (mediaTypeFilter === 'image') return '暂无图片生成历史';
            if (mediaTypeFilter === 'video') return '暂无视频生成历史';
            if (mediaTypeFilter === 'audio') return '暂无音频生成历史';
            if (mediaTypeFilter === '3d') return '暂无 3D 生成历史';
        }
        return globalOssListMode ? '暂无云端生成历史' : '暂无本地生成历史';
    })();

    const selectedItem = useMemo(
        () => (selectedItemId ? filteredHistory.find((h) => h.id === selectedItemId) ?? null : null),
        [filteredHistory, selectedItemId]
    );

    const handleSelectItem = useCallback((next: HistoryItem | null) => {
        setSelectedItemId(next ? next.id : null);
        setCopiedSelectedPrompt(false);
    }, []);

    const handleToggleSearch = useCallback(() => {
        setSearchOpen((prev) => {
            const next = !prev;
            if (!next) {
                setHistorySearch('');
            } else {
                window.setTimeout(() => searchInputRef.current?.focus(), 0);
            }
            return next;
        });
    }, []);

    const handleCopySelectedPrompt = useCallback((item: HistoryItem) => {
        void (async () => {
            try {
                const text = await resolveHistoryItemPrompt(item);
                if (text) {
                    await navigator.clipboard.writeText(text);
                    setCopiedSelectedPrompt(true);
                    window.setTimeout(() => setCopiedSelectedPrompt(false), 1400);
                }
            } catch (err) {
                console.warn('[HistoryPanel] 复制提示词失败:', err);
            }
        })();
    }, []);

    const handleOpenSelectedPreview = useCallback((item: HistoryItem) => {
        if (item.type === '3d' && openThreeDHistoryPreview(item)) return;
        onSetLightboxItem(
            buildHistoryLightboxPayload(item, {
                localResolvedUrl: null,
            })
        );
        onSetLightboxOpen(true);
    }, [onSetLightboxItem, onSetLightboxOpen]);

    const handleDeleteSelectedItem = useCallback((item: HistoryItem) => {
        const taskId = String(item.id);
        setSelectedItemId(null);
        if (item.remoteTaskId || item.status === 'generating') {
            try {
                window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: item.id } }));
            } catch (err) {
                console.warn('[HistoryPanel] cancelPolling dispatch failed:', err);
            }
        }
        onSetHistory((prev) => prev.filter((h) => String(h.id) !== taskId));
        enqueueDeleteCachesForHistoryItem(item, (err) => {
            console.warn('[HistoryPanel] 删除本地缓存失败:', err);
        });
    }, [onSetHistory]);

    const containerBase = `side-panel-shell sketch-history-panel sketch-history-enter z-40 flex flex-col rounded-2xl overflow-hidden ${
        isClassic
            ? (isDark ? 'bg-[#121214] border border-zinc-800 shadow-none' : 'bg-zinc-50 border border-[rgba(0,0,0,0.18)] shadow-none')
            : (isDark ? 'bg-[#111113] border border-white/[0.08] shadow-none' : 'bg-zinc-50 border border-[rgba(0,0,0,0.14)] shadow-none')
    }`;

    const innerContent = (
        <>
            {isClassic ? (
                <>
                    {/* 旧版顶栏：经典标签栏 + 常驻分段筛选与搜索框 */}
                    <div className="p-3 flex justify-between items-center gap-2 select-none shrink-0">
                        <div role="tablist" aria-label={tUi("生成历史范围")} className="flex items-center gap-3 min-w-0 pl-1">
                            {HISTORY_PROJECT_SCOPE_TABS.map((tab) => {
                                const selected = tab.id === projectScope;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        onClick={() => setProjectScope(tab.id)}
                                        className={`relative py-1 text-[12px] leading-none whitespace-nowrap transition-colors ${
                                            selected
                                                ? (isDark ? 'text-zinc-100 font-medium' : 'text-zinc-900 font-medium')
                                                : (isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600')
                                        }`}
                                    >
                                        {tUi(tab.label)}
                                        <span
                                            aria-hidden
                                            className={`pointer-events-none absolute left-0 right-0 -bottom-1 h-[2px] rounded-full origin-center transition-[transform,opacity] duration-200 ease-out ${
                                                isDark ? 'bg-zinc-100' : 'bg-zinc-900'
                                            } ${selected ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'}`}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                            {pendingQueueCount > 0 && !showHistoryOssSettings && (
                                <span className="text-blue-500 animate-pulse flex items-center justify-center p-1.5" title={tUi("正在后台自动上传新生成的历史资源... 剩余 {0} 项", pendingQueueCount)}>
                                    <Cloud size={14} className="animate-bounce" />
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowHistoryOssSettings(!showHistoryOssSettings)}
                                className={`p-1.5 rounded transition-colors ${
                                    showHistoryOssSettings
                                        ? (isDark ? 'text-blue-400 bg-zinc-800' : 'text-blue-600 bg-zinc-200')
                                        : (isDark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800' : 'text-zinc-500 hover:text-zinc-700 hover:bg-zinc-200')
                                }`}
                                title={tUi("生成历史 OSS 备份设置")}
                            >
                                <Settings size={14} />
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDeleteFailedHistory()}
                                disabled={deletingFailedHistory}
                                className={`p-1.5 rounded transition-colors disabled:opacity-40 ${
                                    isDark
                                        ? 'text-zinc-400 hover:text-red-400 hover:bg-zinc-800'
                                        : 'text-zinc-500 hover:text-red-600 hover:bg-zinc-200'
                                }`}
                                title={tUi("删除失败任务")}
                                aria-label={tUi("删除失败任务")}
                            >
                                {deletingFailedHistory ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </button>
                            <button type="button" onClick={onClose} title={tUi("关闭")}>
                                <X size={12} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                            </button>
                        </div>
                    </div>

                    <div className="px-3 pb-2 shrink-0 space-y-2">
                        <SlidingSegmentedRow
                            options={HISTORY_MEDIA_TYPE_LABELS}
                            value={HISTORY_MEDIA_TYPE_TABS.find((tab) => tab.id === mediaTypeFilter)?.label ?? '全部'}
                            isDark={isDark}
                            ariaLabel={tUi("生成历史类型")}
                            onChange={(label) => {
                                const next = HISTORY_MEDIA_TYPE_TABS.find((tab) => tab.label === label);
                                if (next) setMediaTypeFilter(next.id);
                            }}
                        />
                        <div
                            className={`h-6 rounded-full border px-2 flex items-center gap-1.5 ${
                                isDark
                                    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-300'
                                    : 'border-zinc-300 bg-zinc-100 text-zinc-500'
                            }`}
                        >
                            <Search size={11} className="shrink-0 opacity-70" />
                            <input
                                value={historySearch}
                                onChange={(e) => setHistorySearch(e.target.value)}
                                placeholder={tUi("搜索历史")}
                                className={`w-full bg-transparent text-[11px] leading-none outline-none placeholder:opacity-60 ${
                                    isDark ? 'text-zinc-200 placeholder:text-zinc-500' : 'text-zinc-700 placeholder:text-zinc-400'
                                }`}
                            />
                        </div>
                    </div>
                </>
            ) : (
                <>
                    {/* 新版画廊顶栏：极简作用域切换 + 紧凑工具图标（搜索默认折叠） */}
                    <div className="px-3 pt-2.5 pb-1.5 flex justify-between items-center gap-1.5 select-none shrink-0">
                        <div role="tablist" aria-label={tUi("生成历史范围")} className="flex items-center gap-2.5 min-w-0">
                            {HISTORY_PROJECT_SCOPE_TABS.map((tab) => {
                                const selected = tab.id === projectScope;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        onClick={() => setProjectScope(tab.id)}
                                        className={`relative py-1 text-[12px] leading-none whitespace-nowrap transition-colors ${
                                            selected
                                                ? (isDark ? 'text-zinc-100 font-medium' : 'text-zinc-900 font-medium')
                                                : (isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600')
                                        }`}
                                    >
                                        {tUi(tab.label)}
                                        <span
                                            aria-hidden
                                            className={`pointer-events-none absolute left-0 right-0 -bottom-0.5 h-[1.5px] rounded-full origin-center transition-[transform,opacity] duration-200 ease-out ${
                                                isDark ? 'bg-zinc-100' : 'bg-zinc-900'
                                            } ${selected ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'}`}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                            {pendingQueueCount > 0 && !showHistoryOssSettings && (
                                <span className="text-blue-500 animate-pulse flex items-center justify-center p-1" title={tUi("正在后台自动上传新生成的历史资源... 剩余 {0} 项", pendingQueueCount)}>
                                    <Cloud size={12} className="animate-bounce" />
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={handleToggleSearch}
                                className={`p-1 rounded-md transition-colors ${
                                    searchOpen || historySearch.trim()
                                        ? (isDark ? 'text-zinc-100 bg-white/[0.1]' : 'text-zinc-900 bg-black/[0.08]')
                                        : (isDark ? 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-zinc-400 hover:text-zinc-700 hover:bg-black/[0.05]')
                                }`}
                                title={tUi("搜索历史")}
                                aria-label={tUi("搜索历史")}
                            >
                                <Search size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowHistoryOssSettings(!showHistoryOssSettings)}
                                className={`p-1 rounded-md transition-colors ${
                                    showHistoryOssSettings
                                        ? (isDark ? 'text-blue-400 bg-white/[0.08]' : 'text-blue-600 bg-black/[0.06]')
                                        : (isDark ? 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-zinc-400 hover:text-zinc-700 hover:bg-black/[0.05]')
                                }`}
                                title={tUi("生成历史 OSS 备份设置")}
                            >
                                <Settings size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDeleteFailedHistory()}
                                disabled={deletingFailedHistory}
                                className={`p-1 rounded-md transition-colors disabled:opacity-40 ${
                                    isDark
                                        ? 'text-zinc-500 hover:text-red-400 hover:bg-white/[0.06]'
                                        : 'text-zinc-400 hover:text-red-600 hover:bg-black/[0.05]'
                                }`}
                                title={tUi("删除失败任务")}
                                aria-label={tUi("删除失败任务")}
                            >
                                {deletingFailedHistory ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className={`p-1 rounded-md transition-colors ${
                                    isDark ? 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]' : 'text-zinc-400 hover:text-zinc-700 hover:bg-black/[0.05]'
                                }`}
                                title={tUi("关闭")}
                            >
                                <X size={12} />
                            </button>
                        </div>
                    </div>

                    {/* 折叠式搜索栏 */}
                    {(searchOpen || historySearch.length > 0) && (
                        <div className="px-2.5 pb-1.5 shrink-0">
                            <div
                                className={`h-7 rounded-lg border px-2 flex items-center gap-1.5 transition-colors ${
                                    isDark
                                        ? 'border-white/[0.08] bg-white/[0.04] text-zinc-300 focus-within:border-white/25'
                                        : 'border-black/[0.1] bg-black/[0.03] text-zinc-600 focus-within:border-black/25'
                                }`}
                            >
                                <Search size={11} className="shrink-0 opacity-60" />
                                <input
                                    ref={searchInputRef}
                                    value={historySearch}
                                    onChange={(e) => setHistorySearch(e.target.value)}
                                    placeholder={tUi("搜索历史")}
                                    className={`w-full bg-transparent text-[11px] leading-none outline-none placeholder:opacity-60 ${
                                        isDark ? 'text-zinc-200 placeholder:text-zinc-500' : 'text-zinc-800 placeholder:text-zinc-400'
                                    }`}
                                />
                                {historySearch && (
                                    <button
                                        type="button"
                                        onClick={() => setHistorySearch('')}
                                        className={isDark ? 'text-zinc-500 hover:text-zinc-200' : 'text-zinc-400 hover:text-zinc-700'}
                                        title={tUi("清空")}
                                    >
                                        <X size={11} />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* 极轻文字型筛选标签 */}
                    <div
                        role="tablist"
                        aria-label={tUi("生成历史类型")}
                        className={`px-2.5 pb-2 shrink-0 flex items-center gap-0.5 border-b ${
                            isDark ? 'border-white/[0.06]' : 'border-black/[0.07]'
                        }`}
                    >
                        {HISTORY_MEDIA_TYPE_TABS.map((tab) => {
                            const active = tab.id === mediaTypeFilter;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => setMediaTypeFilter(tab.id)}
                                    className={`flex-1 py-1 rounded-md text-[11px] leading-none text-center whitespace-nowrap transition-colors ${
                                        active
                                            ? (isDark ? 'bg-white/[0.11] text-zinc-100 font-medium' : 'bg-black/[0.08] text-zinc-900 font-medium')
                                            : (isDark ? 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.04]' : 'text-zinc-500 hover:text-zinc-800 hover:bg-black/[0.04]')
                                    }`}
                                >
                                    {tUi(tab.label)}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}

            {/* 首帧壳：标题栏先出；OSS 设置与虚拟列表延帧 */}
            {!bodyReady ? (
                <div className="flex-1 min-h-0" aria-hidden />
            ) : (
                <>
                    {/* 生成历史 OSS 备份设置面板 */}
                    {showHistoryOssSettings && (
                        <div className={`px-3.5 py-3 border-b text-xs space-y-3 shrink-0 ${
                            isDark ? 'border-zinc-800 bg-zinc-900/40 text-zinc-300' : 'border-zinc-200 bg-zinc-50 text-zinc-700'
                        }`}>
                            <div className="flex items-center justify-between">
                                <label className="flex items-center gap-2 cursor-pointer font-medium">
                                    <input
                                        type="checkbox"
                                        checked={historyOssSettings.enabled}
                                        onChange={(e) => updateHistoryOssSettings({ enabled: e.target.checked })}
                                        className="rounded accent-blue-600"
                                    />
                                    <Cloud size={14} className="text-blue-500" />
                                    {getBackupEnableLabel('生成历史 ')}
                                </label>
                                {pendingQueueCount > 0 && (
                                    <span className="text-[10px] text-blue-500 font-medium animate-pulse flex items-center gap-1">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        {tUi("后台同步中... (")}{pendingQueueCount})
                                    </span>
                                )}
                            </div>

                            {!ossAvailable && historyOssSettings.enabled && (
                                <div className={`flex items-start gap-1.5 p-2 rounded text-[10px] ${
                                    isDark ? 'bg-amber-950/20 text-amber-400' : 'bg-amber-50 text-amber-800'
                                }`}>
                                    <AlertCircle size={12} className="shrink-0 mt-0.5" />
                                    <p>{backupConfigHint}</p>
                                </div>
                            )}

                            {historyOssSettings.enabled && ossAvailable && (
                                <div className="pt-1 flex gap-2">
                                    <button
                                        type="button"
                                        disabled={ossBusy}
                                        onClick={uploadToCloud}
                                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded text-xs font-medium transition-colors ${
                                            isDark 
                                                ? 'bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50' 
                                                : 'bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50'
                                        }`}
                                    >
                                        {ossBusy && ossMessage.includes('上传') ? (
                                            <>
                                                <Loader2 size={13} className="animate-spin animate-spin-fast" />
                                                <span>{ossProgress}%</span>
                                            </>
                                        ) : (
                                            <span>{tUi("备份到云端")}</span>
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={ossBusy}
                                        onClick={downloadFromCloud}
                                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded text-xs font-medium border transition-colors ${
                                            isDark 
                                                ? 'border-zinc-700 hover:bg-zinc-800 text-zinc-200 disabled:opacity-50' 
                                                : 'border-zinc-300 hover:bg-zinc-100 text-zinc-700 disabled:opacity-50'
                                        }`}
                                    >
                                        {ossBusy && ossMessage.includes('拉取') ? (
                                            <>
                                                <Loader2 size={13} className="animate-spin animate-spin-fast" />
                                                <span>{ossProgress}%</span>
                                            </>
                                        ) : (
                                            <span>{tUi("从云端恢复")}</span>
                                        )}
                                    </button>
                                </div>
                            )}

                            {ossMessage && (
                                <div className={`text-[10px] px-1.5 py-1 rounded font-mono break-all ${
                                    ossMessage.includes('失败')
                                        ? (isDark ? 'bg-red-950/20 text-red-400' : 'bg-red-50 text-red-600')
                                        : ossMessage.includes('成功')
                                            ? (isDark ? 'bg-green-950/20 text-green-400' : 'bg-green-50 text-green-600')
                                            : (isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-600')
                                }`}>
                                    {ossMessage}
                                </div>
                            )}
                        </div>
                    )}

                    {/* 只在面板打开且内容应该渲染时才渲染虚拟列表 */}
                    {shouldRenderContent ? (
                        <HistoryVirtualList
                            key={viewKey}
                            viewKey={viewKey}
                            history={filteredHistory}
                            isDark={isDark}
                            panelStyle={panelStyle}
                            emptyLabel={historyEmptyLabel}
                            selectedItemId={selectedItemId}
                            onSelectItem={handleSelectItem}
                            // 拖动/缩放时保持已解码缩略图；绑 canvasLazyPaused 会卸 img 并露出灰转圈
                            mediaLoadEnabled={isOpen}
                            thumbnailsRefreshTrigger={thumbnailsRefreshTrigger}
                            hasMoreHistory={hasMoreHistory}
                            onLoadMoreHistory={onLoadMoreHistory}
                            onSetLightboxItem={onSetLightboxItem}
                            onSetLightboxOpen={onSetLightboxOpen}
                            onSetHistory={onSetHistory}
                            onHistoryContextMenu={onHistoryContextMenu}
                            onRefreshVideo={onRefreshVideo}
                            onRefreshAudio={onRefreshAudio}
                            onRefresh3d={onRefresh3d}
                            onRefreshFalImage={onRefreshFalImage}
                            onRefreshMjImage={onRefreshMjImage}
                            onRefreshComfyTask={onRefreshComfyTask}
                            onRefreshNanoBanana={onRefreshNanoBanana}
                        />
                    ) : (
                        <div className="flex-1" />
                    )}

                    {/* 新版画廊底部轻量化参数条：单击选中卡片时浮现完整信息与高频操作 */}
                    {!isClassic && selectedItem && (
                        <div
                            className={`px-3 py-2.5 border-t shrink-0 select-none ${
                                isDark
                                    ? 'border-white/[0.08] bg-[#161619] text-zinc-200'
                                    : 'border-black/[0.08] bg-white text-zinc-800'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <p
                                    className="text-[11px] font-medium leading-snug line-clamp-2 min-w-0 flex-1"
                                    title={safeString(selectedItem.prompt) || undefined}
                                >
                                    {safeString(selectedItem.prompt) || tUi('无提示词')}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setSelectedItemId(null)}
                                    className={`p-0.5 rounded transition-colors shrink-0 ${
                                        isDark ? 'text-zinc-500 hover:text-zinc-200' : 'text-zinc-400 hover:text-zinc-700'
                                    }`}
                                    title={tUi("关闭详情")}
                                >
                                    <X size={12} />
                                </button>
                            </div>
                            <div className={`mt-1 flex items-center gap-1.5 text-[10px] font-mono tabular-nums ${
                                isDark ? 'text-zinc-400' : 'text-zinc-500'
                            }`}>
                                <span className="truncate">{resolveHistoryItemModelLabel(selectedItem)}</span>
                                {(() => {
                                    const dur =
                                        selectedItem.durationMs != null
                                            ? formatHistoryDurationMs(selectedItem.durationMs)
                                            : selectedItem.generationTime || null;
                                    if (!dur) return null;
                                    return (
                                        <>
                                            <span className="opacity-50">·</span>
                                            <span className="shrink-0">{dur}</span>
                                        </>
                                    );
                                })()}
                                <span className="opacity-50">·</span>
                                <span className="shrink-0">{formatHistoryItemDisplayTime(selectedItem)}</span>
                                {(selectedItem.ossUploaded || selectedItem._globalOssUrlOnly) && (
                                    <span title={tUi("云端备份")} className="shrink-0 opacity-75">
                                        <Cloud size={10} />
                                    </span>
                                )}
                            </div>
                            {isCodexHistoryItem(selectedItem) && (() => {
                                const taskId = String(selectedItem.remoteTaskId || selectedItem.id || '').trim();
                                if (!taskId) return null;
                                const shortId = taskId.length > 20 ? `${taskId.slice(0, 9)}…${taskId.slice(-7)}` : taskId;
                                return (
                                    <button
                                        type="button"
                                        title={tUi("Codex 任务 ID：{0}（点击复制）", taskId)}
                                        onClick={() => void navigator.clipboard.writeText(taskId)}
                                        className={`mt-1 flex items-center gap-1 text-[9.5px] font-mono transition-colors ${
                                            isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-700'
                                        }`}
                                    >
                                        <span>{tUi("任务 ID")}</span>
                                        <span className="truncate">{shortId}</span>
                                        <Copy size={9} />
                                    </button>
                                );
                            })()}
                            <div className="mt-2 flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => handleOpenSelectedPreview(selectedItem)}
                                    className={`flex-1 py-1 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                                        isDark
                                            ? 'bg-zinc-100 text-zinc-950 hover:bg-white'
                                            : 'bg-zinc-900 text-white hover:bg-zinc-800'
                                    }`}
                                >
                                    <Maximize2 size={11} />
                                    <span>{selectedItem.type === '3d' ? tUi("预览 3D") : tUi("查看大图")}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleCopySelectedPrompt(selectedItem)}
                                    className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition-colors ${
                                        isDark
                                            ? 'bg-white/[0.07] text-zinc-200 hover:bg-white/[0.12]'
                                            : 'bg-black/[0.06] text-zinc-700 hover:bg-black/[0.1]'
                                    }`}
                                    title={tUi("复制提示词")}
                                >
                                    {copiedSelectedPrompt ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDeleteSelectedItem(selectedItem)}
                                    className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition-colors ${
                                        isDark
                                            ? 'bg-white/[0.07] text-zinc-400 hover:text-red-400 hover:bg-red-500/15'
                                            : 'bg-black/[0.06] text-zinc-500 hover:text-red-600 hover:bg-red-500/10'
                                    }`}
                                    title={tUi("删除")}
                                >
                                    <Trash2 size={11} />
                                </button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </>
    );

    return (
        <div
            className={`absolute left-0 top-2 bottom-2 w-[240px] ${containerBase}`}
            style={{
                display: isOpen ? undefined : 'none',
                pointerEvents: isOpen ? 'auto' : 'none',
            }}
        >
            <div className="flex flex-col flex-1 min-h-0 overflow-hidden rounded-[inherit]">
                {innerContent}
            </div>
        </div>
    );
};

export default memo(HistoryPanel);
