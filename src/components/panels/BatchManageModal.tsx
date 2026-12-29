import { RoundedSelect } from '../UI/RoundedSelect';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useDeferredValue, startTransition, memo } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    Eye,
    Check,
    Copy,
    CheckCheck,
    Music,
    ImagePlus,
    RefreshCw,
    Download,
    HardDrive,
    Cloud,
    Layers,
    MoreHorizontal,
    Trash2,
    LayoutGrid,
    Columns3,
    List,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Info,
    Maximize2,
    Search,
    Star,
    Clock,
    Image as ImageIcon,
    Video,
    CalendarDays,
    ArrowUp,
    ArrowUpNarrowWide,
    ArrowDownWideNarrow,
    Play,
    Send,
    SlidersHorizontal,
    AlertCircle,
    Grid3x3,
    Grid2x2,
    Square,
} from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { layoutMaterialWaterfall, type MaterialTileRect } from './batchManageLayout';
import { deleteCachesForHistoryItems } from '../../utils/historyCacheDelete';
import { acquireHistoryListMediaIo } from '../../utils/historyRemoteFetchGate';
import {
    getHistoryItemSortTime,
    sortHistoryItemsNewestFirst,
    sortHistoryItemsOldestFirst,
} from '../../utils/historySort';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { AudioPlayer } from '../UI/AudioPlayer';
import { preloadLightbox } from '../../app/LightboxHost';
import { stashUploadLightboxMotion } from '../nodes/inputImage/UploadFullscreenView';
import { ArtisticProgress } from '../UI/ArtisticProgress';
import { OssDisplayImage } from '../UI/OssDisplayImage';
import { getVideoDisplayUrl } from '../../utils/helpers';
import {
    coldReadHistoryItemFromOss,
    checkHistoryItemLocallyCached,
    HISTORY_OSS_RESTORED_EVENT,
} from '../../utils/historyOssBackup';
import {
    historyItemSkipsLocalAssetRestore,
    applyCanvasOssRemoteHealToHistoryItem,
    isHistoryGlobalOssDisplay,
    isGlobalOssUploadEnabled,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    mergeExtraHistoryItemsForOssLookup,
    pickHistoryHybridListThumb,
    pickHistoryVideoListCoverUrl,
    pickHistoryOssHttpsUrl,
    pickHistoryMjSlotOriginalUrl,
    pickHistoryMjSlotThumbUrl,
    pickHistoryOssOriginalUrl,
    pickHistoryOssThumbUrl,
    readHistoryHybridListThumbnail,
    resolveGlobalOssThumbnailToOriginalUrl,
    resolveHistoryGlobalOssLightboxUrl,
    healHistoryMjImagesFromStoredThumbs,
    historyItemHasDistinctMjOssOriginals,
    backfillGlobalOssListThumbnailFromOssUrl,
    ensureHistoryVideoListCoverWebp,
    ensureHistoryImageListCoverWebp,
    isLocalVideoOriginalUrl,
    shouldShowHistoryCloudBackupBadge,
    shouldShowHistoryLocalCacheBadge,
    filterHistoryByCurrentStorageMode,
} from '../../utils/globalOssMaterial';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../../utils/mediaHostingOss';
import { yieldToMain } from '../../utils/yieldToMain';
import {
    isCanvasLocalCacheMode,
    isTauriAssetProtocolUrl,
} from '../../utils/canvasStorageMode';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { useMaterialSearch } from '../../features/materialSearch/useMaterialSearch';
import { MaterialSearchControls, MaterialSearchMode } from '../../features/materialSearch/MaterialSearchControls';
import { rankVisualItems } from '../../features/materialSearch/materialSearch';
import { createBatchMediaQueue, formatMaterialDuration, indexBatchAssetOwners, matchesBatchLibraryFilters, readBatchCatalogPages, type BatchItemResolvePatch } from './batchManageRuntime';


/** 阿里云 OSS 公网直链：WebView 中会被 CORS 拦截，不可直接作 img/video src */
function isAliyunOssHttpsUrl(url: string | undefined): boolean {
    return !!url && /^https?:\/\//i.test(url) && /aliyuncs\.com/i.test(url);
}

/**
 * 本地历史缓存模式：历史项上残留的 asset.localhost 可能在 scope 未登记/路径失效时刷 500。
 * 一律等本轮 resolve 产出后再挂，不提前用 thumbnails/preview 旧链。
 */
function pickLegacyBatchUrl(
    url: string | undefined | null,
    opts?: { allowAssetProtocol?: boolean },
): string | undefined {
    const value = String(url || '').trim();
    if (!value || value.startsWith('blob:')) return undefined;
    if (!opts?.allowAssetProtocol && isTauriAssetProtocolUrl(value) && isCanvasLocalCacheMode()) {
        return undefined;
    }
    return value;
}

/** 打开弹窗期间单飞：避免每条素材 resolve 都重复 ensureRestored + register scope */
let batchLocalScopePreparePromise: Promise<void> | null = null;

async function prepareBatchLocalAssetScope(): Promise<void> {
    if (batchLocalScopePreparePromise) return batchLocalScopePreparePromise;
    batchLocalScopePreparePromise = (async () => {
        try {
            await localCacheManager.ensureRestored();
            if (localCacheManager.isAvailable()) {
                await localCacheManager.registerAssetProtocolScope();
            }
        } catch (e) {
            console.warn('[BatchManageModal] 登记 asset protocol scope 失败:', e);
        }
    })();
    return batchLocalScopePreparePromise;
}

function resetBatchLocalAssetScopePrepare(): void {
    batchLocalScopePreparePromise = null;
}

/** 是否为可作封面/缩略图的图片 URL（避免把 mp4 或无效 preview 当 video src） */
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

function pickNonOssUrl(...candidates: (string | undefined | null)[]): string | undefined {
    for (const u of candidates) {
        if (u && !isAliyunOssHttpsUrl(u)) return u;
    }
    return undefined;
}

/** 与生成历史一致：全局 OSS / 云端 URL-only 时优先 OSS 直链展示，不触发本地恢复与冷读 */
function pickBatchDisplayUrl(
    item: HistoryItem,
    ...candidates: (string | undefined | null)[]
): string | undefined {
    const preferOss = isHistoryGlobalOssDisplay(item);
    if (preferOss) {
        for (const u of candidates) {
            if (u && (isOssPublicHttpUrl(u) || isLikelyImageDisplayUrl(u))) return u;
        }
        for (const u of candidates) {
            if (u) return u;
        }
        return pickHistoryOssThumbUrl(item) || pickHistoryOssHttpsUrl(item) || undefined;
    }
    return pickNonOssUrl(...candidates);
}

type MediaTypeFilter = 'all' | 'image' | 'video' | 'audio';

const isImageLike = (item: HistoryItem) => item.type === 'image' || (item.mjImages?.length ?? 0) > 0;
const isVideoLike = (item: HistoryItem) => item.type === 'video';

type SidebarNavKey = 'all' | 'favorites' | 'recent7' | 'failed' | `type:${MediaTypeFilter}`;

const BATCH_FAVORITES_KEY = 'qiaodoumayi_batch_manage_favorites';
const BATCH_DATE_LAYER_KEY = 'qiaodoumayi_batch_manage_date_layer';
const BATCH_DATE_SORT_KEY = 'qiaodoumayi_batch_manage_date_sort';
const BATCH_SELECTION_MODE_KEY = 'qiaodoumayi_batch_manage_selection_mode';
const BATCH_DENSITY_KEY = 'qiaodoumayi_batch_manage_density';
const MAX_BATCH_SEND_TO_CANVAS = 48;

type DateSortDir = 'desc' | 'asc';
type MaterialDensity = 'compact' | 'normal' | 'large';

const MATERIAL_DENSITY_METRICS: Record<MaterialDensity, {
    gridMin: number;
    waterfallCol: number;
    nonDateMin: number;
    gap: number;
    radius: number;
    label: string;
}> = {
    compact: { gridMin: 128, waterfallCol: 144, nonDateMin: 176, gap: 8, radius: 8, label: '紧凑' },
    normal: { gridMin: 176, waterfallCol: 196, nonDateMin: 224, gap: 12, radius: 10, label: '标准' },
    large: { gridMin: 248, waterfallCol: 268, nonDateMin: 296, gap: 16, radius: 12, label: '舒展' },
};

function readMaterialDensity(): MaterialDensity {
    try {
        const raw = localStorage.getItem(BATCH_DENSITY_KEY);
        if (raw === 'compact' || raw === 'normal' || raw === 'large') return raw;
    } catch {
        /* ignore */
    }
    return 'normal';
}

function formatCardSpecLabel(item: HistoryItem): string {
    if (item.type === 'audio') return formatMaterialDuration(item.duration) || '';
    if (item.width && item.height) return `${item.width}×${item.height}`;
    return item.ratio || item.mjRatio || '';
}

function readDateSortDir(): DateSortDir {
    try {
        const raw = localStorage.getItem(BATCH_DATE_SORT_KEY);
        if (raw === 'asc' || raw === 'desc') return raw;
    } catch {
        /* ignore */
    }
    return 'desc';
}

function readSelectionMode(): boolean {
    try {
        return localStorage.getItem(BATCH_SELECTION_MODE_KEY) === '1';
    } catch {
        return false;
    }
}

function readFavoriteIds(): Set<string> {
    try {
        const raw = localStorage.getItem(BATCH_FAVORITES_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
        return new Set();
    }
}

function writeFavoriteIds(ids: Set<string>) {
    try {
        localStorage.setItem(BATCH_FAVORITES_KEY, JSON.stringify([...ids]));
    } catch {
        /* ignore */
    }
}

function readDateLayering(): boolean {
    try {
        const raw = localStorage.getItem(BATCH_DATE_LAYER_KEY);
        if (raw === '0') return false;
        if (raw === '1') return true;
    } catch {
        /* ignore */
    }
    return true;
}

/** 与生产历史一致：timestamp / startTime，再回退可解析的 time（含 ISO） */
function historyItemTimestamp(item: HistoryItem): number {
    return getHistoryItemSortTime(item);
}

function formatHistoryDateLabel(ts: number): { key: string; label: string } {
    if (!ts) return { key: 'unknown', label: '未知日期' };
    const d = new Date(ts);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = `${d.getMonth() + 1}月${d.getDate()}日`;
    return { key, label };
}

function groupHistoryByDate(items: HistoryItem[]): Array<{ key: string; label: string; items: HistoryItem[] }> {
    const map = new Map<string, { key: string; label: string; items: HistoryItem[] }>();
    for (const item of items) {
        const { key, label } = formatHistoryDateLabel(historyItemTimestamp(item));
        let g = map.get(key);
        if (!g) {
            g = { key, label, items: [] };
            map.set(key, g);
        }
        g.items.push(item);
    }
    return [...map.values()];
}

function historyItemMatchesLibrarySearch(item: HistoryItem, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const hay = `${item.prompt || ''} ${item.modelName || ''} ${item.id} ${item.type} ${item.musicTitle || ''} ${item.time || ''}`.toLowerCase();
    return hay.includes(q);
}

/** 单条历史素材解析（批量管理按需调用，避免打开弹窗时全量 OSS/本地解析） */
async function resolveBatchItemAssets(item: HistoryItem): Promise<BatchItemResolvePatch> {
    const patch: BatchItemResolvePatch = {};
    const blobUrls: string[] = [];

    if (item._globalOssUrlOnly || historyItemSkipsLocalAssetRestore(item)) {
        let localThumb = await readHistoryHybridListThumbnail(item);
        const ossThumbOnly =
            pickHistoryOssThumbUrl(item) ||
            item._ossThumbnailUrl ||
            item.thumbnailUrl ||
            (item.type !== 'video' ? item.url : undefined);
        if (item.type === 'video') {
            const cover = await ensureHistoryVideoListCoverWebp(item);
            if (cover) localThumb = cover;
        } else if (item.type !== 'audio') {
            const cover = await ensureHistoryImageListCoverWebp(item);
            if (cover) localThumb = cover;
        } else if (!localThumb && ossThumbOnly && isOssPublicHttpUrl(ossThumbOnly)) {
            const ok = await backfillGlobalOssListThumbnailFromOssUrl(item.id, ossThumbOnly);
            if (ok) localThumb = await readHistoryHybridListThumbnail(item);
        }
        const thumb = pickHistoryHybridListThumb(item, localThumb) || ossThumbOnly;
        const orig = pickHistoryOssOriginalUrl(item) || item._ossRemoteUrl || item.url;
        if (item.type === 'video') {
            if (orig) patch.main = orig;
            if (thumb) patch.poster = thumb;
        } else if (thumb) {
            patch.main = thumb;
        }
        await localCacheManager.ensureRestored();
        const { assetStore } = await import('../../utils/assetStore');
        const mainCandidates = [item._assetId, ...(item.type !== 'audio' ? [item.id] : [])].filter(
            Boolean
        ) as string[];
        // 网格已有封面时不要把原图读进 JS（assetStore.getAssetUrl 会造整图 blob）。
        // 关弹窗后这些 blob 仍挂在缓存里，回画布拖动就会掉帧。
        const skipOriginalBlob =
            item.type !== 'video' && item.type !== 'audio' && Boolean(patch.main);
        let localOrig: string | null = null;
        if (!skipOriginalBlob) {
            for (const cid of mainCandidates) {
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(cid)) {
                    localOrig = await localCacheManager.readAssetAsUrl(cid);
                }
                if (!localOrig) localOrig = await assetStore.getAssetUrl(cid);
                if (item.type === 'video') {
                    if (localOrig && isLocalVideoOriginalUrl(localOrig)) break;
                } else if (localOrig) break;
                localOrig = null;
            }
        }
        if (localOrig) {
            if (item.type === 'video') patch.main = localOrig;
            else if (!patch.main) patch.main = localOrig;
        }
        if (item.type === 'video') {
            patch.localCached = isLocalVideoOriginalUrl(localOrig || patch.main);
        } else {
            patch.localCached =
                !!localOrig ||
                (localCacheManager.isAvailable() &&
                    mainCandidates.some((id) => localCacheManager.hasAsset(id)));
        }
        if (item.mjImages && item.mjImages.length > 1) {
            const mjLocal = await Promise.all(
                item.mjImages.map((_, idx) =>
                    readHistoryHybridListThumbnail(
                        { ...item, id: item.id, selectedMjImageIndex: idx },
                        idx
                    )
                )
            );
            patch.mj = item.mjImages.map((ossUrl, idx) => {
                const slotThumb = pickHistoryMjSlotThumbUrl(item, idx);
                return mjLocal[idx] || slotThumb || ossUrl;
            });
        }
        return patch;
    }

    await prepareBatchLocalAssetScope();
    const { assetStore } = await import('../../utils/assetStore');
    const tryLocalThumbnail = (id: string) =>
        localCacheManager.isAvailable() && localCacheManager.hasThumbnail(id, 'preview')
            ? localCacheManager.readThumbnail(id, 'preview')
            : Promise.resolve(null);
    const tryLocalOriginal = (id: string) =>
        localCacheManager.isAvailable() && localCacheManager.hasAsset(id)
            ? localCacheManager.readAssetAsUrl(id)
            : Promise.resolve(null);

    const mjAssetIds = (item as unknown as Record<string, unknown>)._mjAssetIds as string[] | undefined;
    const audioAssetId = (item as unknown as Record<string, unknown>)._audioAssetId as string | undefined;
    const mainCandidates = [item._assetId, item.id].filter(Boolean) as string[];
    let resolvedFromStore = false;

    for (const cid of mainCandidates) {
        const thumb = await tryLocalThumbnail(cid);
        const needOriginal = item.type === 'video' || item.type === 'audio' || !thumb;
        let orig: string | null = null;
        if (needOriginal) {
            orig = await tryLocalOriginal(cid);
            if (!orig) orig = await assetStore.getAssetUrl(cid);
        }
        if (orig) resolvedFromStore = true;
        if (item.type === 'video') {
            if (orig) {
                patch.main = orig;
                if (thumb) patch.poster = thumb;
                break;
            }
            if (thumb) patch.poster = thumb;
        } else {
            // 网格优先封面，禁止把原图 blob 挂到卡片上
            if (thumb) {
                patch.main = thumb;
                patch.poster = thumb;
                resolvedFromStore = true;
                break;
            }
            if (orig) {
                patch.main = orig;
                break;
            }
        }
    }

    if (mjAssetIds?.length) {
        const urls = await Promise.all(
            mjAssetIds.map(async (aid) => {
                const o = await tryLocalOriginal(aid);
                return o || assetStore.getAssetUrl(aid);
            })
        );
        const valid = urls.filter(Boolean) as string[];
        if (valid.length) {
            patch.mj = valid;
            if (!patch.main) patch.main = valid[0];
            resolvedFromStore = true;
        }
    }

    if (audioAssetId) {
        let url = await tryLocalOriginal(audioAssetId);
        if (!url) url = await assetStore.getAssetUrl(audioAssetId);
        if (url) {
            patch.audio = url;
            resolvedFromStore = true;
        }
    }

    if (item.type === 'video') {
        patch.localCached = isLocalVideoOriginalUrl(patch.main);
    } else {
        patch.localCached = await checkHistoryItemLocallyCached(item, {
            mjAssetIds,
            audioAssetId,
            hasResolvedFromStore: resolvedFromStore,
        });
    }

    if (item.ossUploaded && !item._globalOssUrlOnly && !historyItemSkipsLocalAssetRestore(item)) {
        const oss = await coldReadHistoryItemFromOss(item, {
            localMainUrl: patch.main,
            localPosterUrl: patch.poster,
            posterOnly: item.type === 'video',
        });
        if (oss.blobUrls.length) blobUrls.push(...oss.blobUrls);
        if (oss.mainUrl) patch.main = oss.mainUrl;
        if (oss.posterUrl) patch.poster = oss.posterUrl;
    } else if (isHistoryGlobalOssDisplay(item)) {
        const thumb =
            pickHistoryOssThumbUrl(item) || item._ossThumbnailUrl || item.thumbnailUrl;
        const orig = pickHistoryOssOriginalUrl(item) || item._ossRemoteUrl || item.url;
        if (item.type === 'video') {
            if (orig && !patch.main) patch.main = orig;
            if (thumb && !patch.poster) patch.poster = thumb;
        } else if (thumb && !patch.main) {
            patch.main = thumb;
        }
    }

    if (item.type === 'video') {
        const cover = await ensureHistoryVideoListCoverWebp(item, {
            localVideoPlayUrl: patch.main,
        });
        if (cover) patch.poster = cover;
    } else if (item.type !== 'audio') {
        if (item.mjImages && item.mjImages.length > 1) {
            const mjCovers = await Promise.all(
                item.mjImages.slice(0, 4).map((_, idx) =>
                    ensureHistoryImageListCoverWebp(item, {
                        mjIndex: idx,
                        localImageUrl: patch.mj?.[idx] || item.mjImages?.[idx],
                    })
                )
            );
            const merged = item.mjImages.map(
                (fallback, idx) => mjCovers[idx] || patch.mj?.[idx] || fallback
            );
            patch.mj = merged;
            if (!patch.main) patch.main = merged[0];
        } else {
            const cover = await ensureHistoryImageListCoverWebp(item, {
                localImageUrl: patch.main || patch.poster,
            });
            if (cover) {
                patch.poster = cover;
                if (!patch.main || isOssPublicHttpUrl(patch.main)) {
                    patch.main = cover;
                }
            }
        }
    }

    if (blobUrls.length) patch.blobUrls = blobUrls;
    return patch;
}

function ossDisplayUrl(url: string | undefined): string | undefined {
    if (!url) return undefined;
    return isOssPublicHttpUrl(url) ? normalizeOssPublicHttpUrl(url) : url;
}

/** 从已有 URL / 类型推断展示用格式（不发起额外请求） */
function guessMediaFormatLabel(item: HistoryItem): string | null {
    const url = item.url || item.originalUrl || item._ossRemoteUrl || '';
    const m = url.match(/\.(jpe?g|png|webp|gif|bmp|mp4|webm|mp3|wav|ogg)(\?|#|$)/i);
    if (m) {
        const ext = m[1].toUpperCase();
        return ext === 'JPEG' ? 'JPG' : ext;
    }
    if (item.type === 'video') return 'MP4';
    if (item.type === 'audio') return 'MP3';
    if (item.type === 'image') return null;
    return null;
}

// ---------- 虚拟网格 / 列表（仅渲染可视区，节约 OSS 流量） ----------
const BATCH_CARD_INFO_HEIGHT = 50;
// 解析走 120ms 稳定窗后，视口外预加载余量放宽到 2 行：快速滚动时新卡片已提前解析/挂载，边缘少白闪
const BATCH_OVERSCAN = 2;
const BATCH_LIST_ROW_HEIGHT = 68;
const BATCH_LIST_ROW_GAP = 0;

// ---------- 日期分组网格：按日期分批仅挂载可视区段，避免素材多时整网格一次挂载全部卡片 ----------
// 与页面日期网格共用几何参数，避免 CSS 间距与虚拟滚动估算不一致。
const BATCH_DATE_HEADER_EST = 40; // 日期头行(28px) + 上下 margin(4+8) 的真实高度(px)，估算须与渲染一致
const BATCH_DATE_SECTION_EST_PADDING = 20; // section padding-top/bottom(4+16)
const BATCH_DATE_OVERSCAN = 520; // 视口外两侧仍挂载的像素，减少滚动时闪白色
const BATCH_WATERFALL_OVERSCAN = 360; // 瀑布流预挂载缓冲区（约上下各 1~2 行），避免一次挂载过多解码媒体层
const BATCH_DATE_CONTAINER_PAD_X = 24; // 网格容器左右 padding(24px)，用于算网格可用宽
const BATCH_DATE_OVERSCAN_ROWS = 2; // 单日内再虚拟化：可视行上下多挂载 2 行卡片，平衡预加载与合成负担
const BATCH_VIDEO_HOVER_DELAY_MS = 220; // 悬停意图延迟：快速扫过视频卡片时不反复创建/销毁硬件视频覆盖层

type AssetsViewMode = 'grid' | 'waterfall' | 'list';

const BATCH_MANAGE_VIEW_MODE_STORAGE_KEY = 'qiaodoumayi_batch_manage_view_mode';

function readBatchManageViewMode(): AssetsViewMode {
    try {
        const stored = localStorage.getItem(BATCH_MANAGE_VIEW_MODE_STORAGE_KEY);
        if (stored === 'list' || stored === 'grid' || stored === 'waterfall') return stored;
    } catch {
        /* ignore */
    }
    return 'grid';
}

interface BatchManageVirtualGridProps {
    items: HistoryItem[];
    isDark: boolean;
    mediaLoadEnabled: boolean;
    density: MaterialDensity;
    onScrollTopChange?: (scrollTop: number) => void;
    resolvedMainUrls: Record<string, string>;
    resolvedPosterUrls: Record<string, string>;
    resolvedMjUrls: Record<string, string[]>;
    batchSelectedIds: Set<string>;
    selectionMode: boolean;
    onRequestResolve: (item: HistoryItem) => void;
    onSelectItem: (item: HistoryItem, e: React.MouseEvent) => void;
    onThumbnailDoubleClick: (item: HistoryItem) => void;
    onOpenInLightbox: (item: HistoryItem, mjIndex?: number) => void;
    onSetDetailItem: (item: HistoryItem) => void;
    onImageError: (itemId: string) => void;
    resolveEpoch: number;
    favoriteIds?: Set<string>;
    onToggleFavorite?: (item: HistoryItem) => void;
    onSendItemToCanvas?: (item: HistoryItem) => void;
    onSendItemsToCanvas?: (items: HistoryItem[]) => void;
}

interface BatchManageSharedItemProps {
    item: HistoryItem;
    isDark: boolean;
    shouldLoadMedia: boolean;
    scrollRootRef: React.RefObject<HTMLElement | null>;
    // 按 item 传单值（而非整表 Record / Set），使 memo 卡片在其它条目 resolve 或勾选时不被整网格重渲染
    resolvedMainUrl: string | undefined;
    resolvedPosterUrl: string | undefined;
    resolvedMjUrls: string[] | undefined;
    selected: boolean;
    selectionMode: boolean;
    onRequestResolve: (item: HistoryItem) => void;
    onSelectItem: (item: HistoryItem, e: React.MouseEvent) => void;
    onThumbnailDoubleClick: (item: HistoryItem) => void;
    onOpenInLightbox: (item: HistoryItem, mjIndex?: number) => void;
    onSetDetailItem: (item: HistoryItem) => void;
    onImageError: (itemId: string) => void;
    resolveEpoch: number;
    favorite?: boolean;
    onToggleFavorite?: (item: HistoryItem) => void;
    onSendItemToCanvas?: (item: HistoryItem) => void;
}

interface BatchManageGridCardProps extends BatchManageSharedItemProps {
    /** 缺省时走文档流（日期分层网格） */
    gridLayout?: { row: number; col: number; cols: number; cardWidth: number; cardHeight: number; rowHeight: number; gap: number };
    waterfallLayout?: MaterialTileRect;
}

interface BatchManageListRowProps extends BatchManageSharedItemProps {
    listLayout: { top: number; rowHeight: number; gap: number };
}

function useBatchManageItemMedia(
    item: HistoryItem,
    shouldLoadMedia: boolean,
    scrollRootRef: React.RefObject<HTMLElement | null>,
    onRequestResolve: (item: HistoryItem) => void,
    resolveEpoch: number,
    resolvedMainUrl: string | undefined,
    resolvedPosterUrl: string | undefined,
    resolvedMjUrls: string[] | undefined
) {
    // 虚拟网格只会挂载「可视区 ± overscan」内的卡片 → 挂载即视为可见。
    // 不再为每张卡各建一个 IntersectionObserver：快速滚动时观察器回调 + setState
    // 会在每帧成批触发，是滚动卡顿的来源之一。
    const rowRef = useRef<HTMLDivElement>(null);
    const canLoadMedia = shouldLoadMedia;

    // 资源解析加 120ms 稳定窗：快速滚动一闪而过的卡片不触发解析（避免解析风暴抢占主线程）；
    // 已解析的同一版本由共享队列复用。
    useEffect(() => {
        if (!canLoadMedia) return;
        const timer = window.setTimeout(() => onRequestResolve(item), 120);
        return () => window.clearTimeout(timer);
    }, [canLoadMedia, item, onRequestResolve, resolveEpoch]);

    const preferOss = isHistoryGlobalOssDisplay(item);
    // 本地模式：历史项上的 asset.localhost 可能失效，等 resolve 后再挂图
    const legacyThumb = preferOss
        ? item.thumbnailUrl
        : pickLegacyBatchUrl(item.thumbnailUrl);
    const legacyVideoPoster = preferOss
        ? item.videoPosterUrl
        : pickLegacyBatchUrl(item.videoPosterUrl);
    const legacyUrl = preferOss
        ? item.url && !item.url.startsWith('blob:')
            ? item.url
            : undefined
        : pickLegacyBatchUrl(item.url);
    const globalOssListThumb = preferOss
        ? pickHistoryOssThumbUrl(item) ||
          item._ossThumbnailUrl ||
          item.thumbnailUrl ||
          (item.type !== 'video' ? item.url : undefined)
        : undefined;
    const displayVideoPoster =
        item.type === 'video'
            ? pickHistoryVideoListCoverUrl(
                  canLoadMedia && isLikelyImageDisplayUrl(resolvedPosterUrl)
                      ? resolvedPosterUrl
                      : undefined,
                  globalOssListThumb,
                  legacyThumb,
                  legacyVideoPoster,
                  preferOss ? item._ossThumbnailUrl : undefined,
              )
            : undefined;
    const displayVideoCoverUrl =
        item.type === 'video' && displayVideoPoster && canLoadMedia
            ? ossDisplayUrl(displayVideoPoster)
            : undefined;
    const rawVideoPlay =
        item.type === 'video'
            ? pickBatchDisplayUrl(
                  item,
                  canLoadMedia ? resolvedMainUrl : undefined,
                  legacyUrl,
                  preferOss ? item._ossRemoteUrl : undefined,
                  preferOss ? item.originalUrl : pickLegacyBatchUrl(item.originalUrl),
                  preferOss ? pickHistoryOssOriginalUrl(item) : undefined,
              )
            : undefined;
    const displayVideoPlayUrl =
        item.type === 'video' && rawVideoPlay && canLoadMedia
            ? getVideoDisplayUrl(rawVideoPlay) || rawVideoPlay
            : undefined;
    const displayUrl =
        item.type === 'video'
            ? undefined
            : pickBatchDisplayUrl(
                  item,
                  globalOssListThumb,
                  canLoadMedia ? resolvedPosterUrl : undefined,
                  legacyThumb,
                  // 仅 OSS 展示模式下 resolvedMainUrl 是缩略图；本地模式下它是原图（大解码 + 大内存）。
                  // 网格卡只用 poster/preview 缩略图，不把原图塞进 220px 卡片 —— 否则滚动时每屏
                  // 新卡片都要解码整张原图并常驻内存，是滚动掉帧和内存飙升的来源。
                  canLoadMedia && preferOss ? resolvedMainUrl : undefined,
                  legacyUrl,
              );
    const legacyMj =
        item.mjThumbnails?.length
            ? item.mjThumbnails.map(
                  (u) => (preferOss ? u : pickLegacyBatchUrl(u)) || '',
              )
            : item.mjImages?.length && !item.mjImages[0]?.startsWith('blob:')
              ? item.mjImages.map(
                    (u) => (preferOss ? u : pickLegacyBatchUrl(u)) || '',
                )
              : [];
    const displayMj =
        (canLoadMedia && resolvedMjUrls?.length ? resolvedMjUrls : null) ??
        legacyMj;
    const imageSrc = canLoadMedia ? ossDisplayUrl(displayUrl) : undefined;

    return { rowRef, canLoadMedia, displayVideoCoverUrl, displayVideoPlayUrl, displayMj, imageSrc };
}

/**
 * 滚动空闲后按滚动方向预解析下一屏（约 2.5 视口高）素材的 URL/缩略图：
 * Eagle 式体验 —— 滚动进新区域时缩略图已就绪，不再闪「加载中」占位。
 * 只解析尚未解析过的条目（已解析/在飞中的由 requestResolveItem 去重）。
 */
function useBatchManagePrefetchLookahead(params: {
    items: HistoryItem[];
    containerRef: React.RefObject<HTMLElement | null>;
    resolvedMainUrls: Record<string, string>;
    resolvedPosterUrls: Record<string, string>;
    resolvedMjUrls: Record<string, string[]>;
    onRequestResolve: (item: HistoryItem) => void;
    /** 返回当前布局的列数与行高（px）——各网格按自己的布局规则提供（每渲染更新，无过期闭包） */
    getLayout: () => { cols: number; rowHeight: number };
}) {
    const latest = useRef(params);
    latest.current = params;
    const scrollTopRef = useRef(0);
    const dirRef = useRef(1);
    const timerRef = useRef<number | null>(null);

    const notifyScroll = useCallback((scrollTop: number) => {
        dirRef.current = scrollTop - scrollTopRef.current >= 0 ? 1 : -1;
        scrollTopRef.current = scrollTop;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            const p = latest.current;
            const { items, containerRef, resolvedMainUrls, resolvedPosterUrls, resolvedMjUrls, onRequestResolve, getLayout } = p;
            if (items.length === 0) return;
            const el = containerRef.current;
            if (!el) return;
            const viewportH = el.clientHeight || 500;
            const { cols, rowHeight } = getLayout();
            if (!cols || !rowHeight) return;
            const vpRows = Math.max(1, Math.ceil(viewportH / rowHeight));
            const ahead = Math.ceil(vpRows * 2);
            const behind = Math.ceil(vpRows * 1.2);
            const top = scrollTopRef.current;
            const fromRow = Math.max(
                0,
                Math.floor(top / rowHeight) - (dirRef.current >= 0 ? behind : ahead),
            );
            const toRow = Math.max(
                fromRow,
                Math.ceil((top + viewportH) / rowHeight) + (dirRef.current >= 0 ? ahead : behind),
            );
            const from = Math.min(items.length - 1, fromRow * cols);
            const to = Math.min(items.length - 1, (toRow + 1) * cols - 1);
            // 预算限制：避免一次预取太多，把 10 并发解析闸门占满、拖慢真正进入视口的卡片
            let budget = 40;
            for (let i = from; i <= to && budget > 0; i++) {
                const it = items[i];
                if (!it) continue;
                if (
                    resolvedMainUrls[it.id] ||
                    resolvedPosterUrls[it.id] ||
                    (resolvedMjUrls[it.id] && resolvedMjUrls[it.id].length > 0)
                ) {
                    continue;
                }
                onRequestResolve(it);
                budget -= 1;
            }
        }, 160);
    }, []);

    useEffect(
        () => () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }
        },
        [],
    );

    return notifyScroll;
}


/** 全局仅允许一个缩略图悬停播放，避免滚轮/快速划过时多个视频残留 */
let batchManageActiveHoverStop: (() => void) | null = null;

function stopBatchManageHoverVideo(v: HTMLVideoElement | null) {
    if (!v) return;
    try {
        v.pause();
        v.currentTime = 0;
        v.removeAttribute('src');
        v.load();
    } catch {
        /* ignore */
    }
}

const BatchManageVideoThumb = memo(function BatchManageVideoThumb({
    itemId,
    canLoadMedia,
    coverUrl,
    playUrl,
    durationLabel,
}: {
    itemId: string;
    canLoadMedia: boolean;
    coverUrl?: string;
    playUrl?: string;
    durationLabel?: string;
}) {
    useUiLanguage();
    const [hovering, setHovering] = useState(false);
    const [videoReady, setVideoReady] = useState(false);
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hoveringRef = useRef(false);
    const hoverTimerRef = useRef<number | null>(null);
    const stopHoverRef = useRef<() => void>(() => {});

    const clearHoverTimer = useCallback(() => {
        if (hoverTimerRef.current !== null) {
            window.clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = null;
        }
    }, []);

    const stopHover = useCallback(() => {
        clearHoverTimer();
        if (!hoveringRef.current) return;
        hoveringRef.current = false;
        setHovering(false);
        setVideoReady(false);
        stopBatchManageHoverVideo(videoRef.current);
        if (batchManageActiveHoverStop === stopHoverRef.current) {
            batchManageActiveHoverStop = null;
        }
    }, [clearHoverTimer]);
    stopHoverRef.current = stopHover;

    const activateHover = useCallback(() => {
        if (!playUrl || !canLoadMedia) return;
        if (hoveringRef.current) return;
        const selfStop = stopHoverRef.current;
        if (batchManageActiveHoverStop && batchManageActiveHoverStop !== selfStop) {
            batchManageActiveHoverStop();
        }
        batchManageActiveHoverStop = selfStop;
        hoveringRef.current = true;
        setVideoReady(false);
        setHovering(true);
    }, [canLoadMedia, playUrl]);

    const scheduleHover = useCallback(() => {
        if (!playUrl || !canLoadMedia) return;
        if (hoveringRef.current || hoverTimerRef.current !== null) return;
        hoverTimerRef.current = window.setTimeout(() => {
            hoverTimerRef.current = null;
            const el = wrapRef.current;
            if (!el?.matches(':hover')) return;
            activateHover();
        }, BATCH_VIDEO_HOVER_DELAY_MS);
    }, [activateHover, canLoadMedia, playUrl]);

    // 离开视口 / 无播放地址时立刻停；地址稍后就绪且仍悬停则延迟补开播
    useEffect(() => {
        if (!canLoadMedia || !playUrl) {
            stopHover();
            return;
        }
        const el = wrapRef.current;
        if (el?.matches(':hover')) scheduleHover();
    }, [canLoadMedia, playUrl, scheduleHover, stopHover]);

    // 滚动时不会触发 mouseleave：用 :hover 即时纠偏并停掉悬停播放
    useEffect(() => {
        if (!hovering) return;
        const el = wrapRef.current;
        if (!el) return;

        const syncHover = () => {
            if (!hoveringRef.current) return;
            if (el.matches(':hover')) return;
            stopHover();
        };

        window.addEventListener('scroll', syncHover, true);
        window.addEventListener('wheel', syncHover, { capture: true, passive: true });
        window.addEventListener('pointermove', syncHover, { passive: true });
        return () => {
            window.removeEventListener('scroll', syncHover, true);
            window.removeEventListener('wheel', syncHover, true);
            window.removeEventListener('pointermove', syncHover);
        };
    }, [hovering, stopHover]);

    useEffect(() => {
        const v = videoRef.current;
        if (!v) return;
        if (hovering && playUrl) {
            v.muted = true;
            void v.play().catch(() => {});
            return;
        }
        stopBatchManageHoverVideo(v);
    }, [hovering, playUrl]);

    useEffect(() => {
        return () => {
            stopHover();
            stopBatchManageHoverVideo(videoRef.current);
        };
    }, [stopHover]);

    return (
        <div
            ref={wrapRef}
            className="sketch-asset-video-thumb"
            onPointerEnter={scheduleHover}
            onPointerLeave={stopHover}
            onMouseEnter={scheduleHover}
            onMouseLeave={stopHover}
        >
            {/* 封面始终垫底，视频首帧解码就绪后再叠层淡入，消除悬停切入/离开的黑闪 */}
            {coverUrl ? (
                <OssDisplayImage
                    src={coverUrl}
                    enabled={canLoadMedia}
                    assetId={itemId}
                    className="w-full h-full object-cover"
                    loading={canLoadMedia ? 'eager' : 'lazy'}
                    fetchPriority={canLoadMedia ? 'high' : 'low'}
                />
            ) : !(hovering && playUrl) ? (
                <div className="sketch-asset-thumb-placeholder" aria-hidden>
                    {canLoadMedia ? <span>{tUi("加载中…")}</span> : null}
                </div>
            ) : null}
            {hovering && playUrl && (
                <video
                    ref={videoRef}
                    src={playUrl}
                    poster={coverUrl}
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    onLoadedData={() => setVideoReady(true)}
                    onPlaying={() => setVideoReady(true)}
                    className={`sketch-asset-hover-video${videoReady ? ' is-ready' : ''}`}
                />
            )}
            {!(hovering && playUrl && videoReady) && (
                <div className={`sketch-asset-video-pill${durationLabel ? ' has-duration' : ''}`} aria-hidden>
                    <Play size={10} fill="currentColor" strokeWidth={0} />
                    {durationLabel ? <span>{durationLabel}</span> : null}
                </div>
            )}
        </div>
    );
});

const BatchManageThumbContent = memo(function BatchManageThumbContent({
    item,
    canLoadMedia,
    displayVideoCoverUrl,
    displayVideoPlayUrl,
    displayMj,
    imageSrc,
    onOpenInLightbox,
    onImageError,
}: {
    item: HistoryItem;
    canLoadMedia: boolean;
    displayVideoCoverUrl?: string;
    displayVideoPlayUrl?: string;
    displayMj: string[];
    imageSrc?: string;
    onOpenInLightbox: (item: HistoryItem, mjIndex?: number) => void;
    onImageError: (itemId: string) => void;
}) {
    useUiLanguage();
    if (item.type === 'video') {
        return (
            <BatchManageVideoThumb
                itemId={item.id}
                canLoadMedia={canLoadMedia}
                coverUrl={displayVideoCoverUrl}
                playUrl={displayVideoPlayUrl}
                durationLabel={formatMaterialDuration(item.duration)}
            />
        );
    }
    if (item.type === 'audio') {
        return (
            <div className="sketch-asset-audio-cover">
                <div className="sketch-asset-audio-disc" aria-hidden>
                    <Music size={18} strokeWidth={1.75} />
                </div>
                <span className="sketch-asset-audio-name" title={item.musicTitle || item.prompt || tUi('音频素材')}>{item.musicTitle || item.prompt || tUi('音频素材')}</span>
                <span className="sketch-asset-audio-duration">{formatMaterialDuration(item.duration) || tUi('音频')}</span>
            </div>
        );
    }
    if (displayMj.length > 1) {
        return (
            <div className="w-full h-full grid grid-cols-2 grid-rows-2 gap-0">
                {Array.from({ length: 4 }, (_, idx) => {
                    const imgUrl = canLoadMedia ? displayMj[idx] : undefined;
                    return (
                        <div
                            key={idx}
                            data-mj-index={idx}
                            className="mj-grid-quadrant relative cursor-pointer hover:opacity-90 transition-opacity"
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                onOpenInLightbox(item, idx);
                            }}
                        >
                            {imgUrl ? (
                                <OssDisplayImage
                                    src={ossDisplayUrl(imgUrl)}
                                    enabled={canLoadMedia}
                                    assetId={`${item.id}_${idx}`}
                                    className="w-full h-full object-cover"
                                    loading={canLoadMedia ? 'eager' : 'lazy'}
                                    fetchPriority={canLoadMedia ? 'high' : 'low'}
                                    onError={() => onImageError(item.id)}
                                />
                            ) : (
                                <div className="w-full h-full bg-zinc-200/60" />
                            )}
                        </div>
                    );
                })}
            </div>
        );
    }
    if (imageSrc) {
        return (
            <OssDisplayImage
                src={imageSrc}
                enabled={canLoadMedia}
                assetId={item.id}
                className="w-full h-full object-cover"
                loading={canLoadMedia ? 'eager' : 'lazy'}
                fetchPriority={canLoadMedia ? 'high' : 'low'}
                onError={() => onImageError(item.id)}
            />
        );
    }
    if (item.status === 'generating' || (item.status === 'failed' && !item.url && !item._assetId)) {
        return <div className="sketch-asset-thumb-placeholder" title={item.errorMsg}>
            <span>{tUi(item.status === 'generating' ? '生成中' : '生成失败')}</span>
        </div>;
    }
    return (
        <div className="sketch-asset-thumb-placeholder" aria-hidden>
            {canLoadMedia ? <span>{tUi("加载中…")}</span> : null}
        </div>
    );
});

const BatchManageItemActions = memo(function BatchManageItemActions({
    item,
    onSetDetailItem,
    favorite,
    onToggleFavorite,
    onSendItemToCanvas,
}: {
    item: HistoryItem;
    onSetDetailItem: (item: HistoryItem) => void;
    favorite?: boolean;
    onToggleFavorite?: (item: HistoryItem) => void;
    onSendItemToCanvas?: (item: HistoryItem) => void;
}) {
    useUiLanguage();
    return (
        <div className="sketch-asset-hover-actions">
            {onSendItemToCanvas && (
                <button
                    type="button"
                    className="sketch-asset-action-btn"
                    title={tUi("发送到画布")}
                    onClick={(e) => {
                        e.stopPropagation();
                        onSendItemToCanvas(item);
                    }}
                >
                    <Send size={13} />
                </button>
            )}
            {onToggleFavorite && (
                <button
                    type="button"
                    className={`sketch-asset-action-btn sketch-asset-action-fav${favorite ? ' is-fav' : ''}`}
                    title={favorite ? tUi("取消收藏") : tUi("收藏")}
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(item);
                    }}
                >
                    <Star
                        size={13}
                        fill={favorite ? 'currentColor' : 'none'}
                        strokeWidth={2}
                    />
                </button>
            )}
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onSetDetailItem(item);
                }}
                className="sketch-asset-action-btn"
                title={tUi("详细信息")}
            >
                <Info size={13} />
            </button>
        </div>
    );
});

const BatchManageGridCard = memo(function BatchManageGridCard({
    item,
    shouldLoadMedia,
    scrollRootRef,
    gridLayout,
    waterfallLayout,
    favorite,
    onToggleFavorite,
    resolvedMainUrl,
    resolvedPosterUrl,
    resolvedMjUrls,
    selected,
    selectionMode,
    onRequestResolve,
    onSelectItem,
    onThumbnailDoubleClick,
    onOpenInLightbox,
    onSetDetailItem,
    onImageError,
    resolveEpoch,
    onSendItemToCanvas,
}: BatchManageGridCardProps) {
    useUiLanguage();
    const { rowRef, canLoadMedia, displayVideoCoverUrl, displayVideoPlayUrl, displayMj, imageSrc } =
        useBatchManageItemMedia(
            item,
            shouldLoadMedia,
            scrollRootRef,
            onRequestResolve,
            resolveEpoch,
            resolvedMainUrl,
            resolvedPosterUrl,
            resolvedMjUrls
        );

    const flow = !gridLayout && !waterfallLayout;
    const top = gridLayout ? gridLayout.row * gridLayout.rowHeight + 6 : 0;
    const left = gridLayout
        ? BATCH_DATE_CONTAINER_PAD_X + gridLayout.col * (gridLayout.cardWidth + gridLayout.gap)
        : 0;

    const isSelected = selected;
    const specLabel = formatCardSpecLabel(item);
    const metaTime =
        item.type === 'audio' && item.duration ? formatMaterialDuration(item.duration) || `${Math.floor(item.duration)}s` : item.time;
    const cardTitle = (item.musicTitle || item.prompt || tUi('无提示词')).trim();
    const showSelectMark = selectionMode || isSelected;
    const showFavPin = !!favorite;

    return (
        <div
            ref={rowRef}
            style={
                waterfallLayout
                    ? { position: 'absolute', ...waterfallLayout }
                    : flow
                    ? undefined
                    : {
                          position: 'absolute',
                          top,
                          left,
                          width: gridLayout!.cardWidth,
                          height: gridLayout!.cardHeight,
                      }
            }
            data-batch-asset-id={item.id}
            onClick={(e) => onSelectItem(item, e)}
            onDoubleClick={(e) => {
                e.stopPropagation();
                onThumbnailDoubleClick(item);
            }}
            className={`sketch-asset-card group${flow ? ' sketch-asset-card-flow' : ''}${isSelected ? ' selected' : ''}${selectionMode ? ' selection-mode' : ''}`}
        >
            <div
                className={`sketch-asset-thumb ${item.type === 'audio' ? 'aspect-square' : 'aspect-video'}`}
            >
                <BatchManageThumbContent
                    item={item}
                    canLoadMedia={canLoadMedia}
                    displayVideoCoverUrl={displayVideoCoverUrl}
                    displayVideoPlayUrl={displayVideoPlayUrl}
                    displayMj={displayMj}
                    imageSrc={imageSrc}
                    onOpenInLightbox={onOpenInLightbox}
                    onImageError={onImageError}
                />

                {showSelectMark && (
                    <div className="sketch-asset-select-mark" aria-label={isSelected ? tUi("已选中") : tUi("未选中")}>
                        <Check size={12} strokeWidth={2.6} />
                    </div>
                )}

                {showFavPin && (
                    <span
                        className={`sketch-asset-fav-pin${showSelectMark ? ' is-shifted' : ''}`}
                        aria-label={tUi("已收藏")}
                    >
                        <Star size={11} fill="currentColor" strokeWidth={0} />
                    </span>
                )}

                <BatchManageItemActions
                    item={item}
                    onSetDetailItem={onSetDetailItem}
                    favorite={favorite}
                    onToggleFavorite={onToggleFavorite}
                    onSendItemToCanvas={onSendItemToCanvas}
                />

                <div className="sketch-asset-hover-meta" aria-hidden>
                    <p className="sketch-asset-hover-title">{cardTitle}</p>
                    <p className="sketch-asset-hover-sub">
                        {[item.modelName || tUi("未知模型"), specLabel].filter(Boolean).join(' · ')}
                    </p>
                </div>
            </div>
            <div className="sketch-asset-info">
                <p className="sketch-asset-title">{cardTitle}</p>
                <p className="sketch-asset-meta">
                    {[item.modelName || tUi("未知模型"), specLabel || metaTime].filter(Boolean).join(' · ')}
                </p>
            </div>
        </div>
    );
});

type DateSectionLayoutBlock = {
    key: string;
    top: number;
    height: number;
    rows: number;
    collapsed: boolean;
};

const BatchManageDateGroupedGrid = memo(function BatchManageDateGroupedGrid(
    props: BatchManageVirtualGridProps & {
        favoriteIds: Set<string>;
        onToggleFavorite: (item: HistoryItem) => void;
    },
) {
    useUiLanguage();
    const {
        items,
        isDark,
        mediaLoadEnabled,
        density,
        onScrollTopChange,
        resolveEpoch,
        favoriteIds,
        onToggleFavorite,
        resolvedMainUrls,
        resolvedPosterUrls,
        resolvedMjUrls,
        batchSelectedIds,
        selectionMode,
        onRequestResolve,
        onSelectItem,
        onThumbnailDoubleClick,
        onOpenInLightbox,
        onSetDetailItem,
        onImageError,
        onSendItemToCanvas,
        onSendItemsToCanvas,
    } = props;
    const metrics = MATERIAL_DENSITY_METRICS[density];
    const measuredDensityRef = useRef<MaterialDensity>(density);

    const containerRef = useRef<HTMLDivElement>(null);
    const groups = useMemo(() => groupHistoryByDate(items), [items]);
    const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(() => new Set());
    const [scrollTop, setScrollTop] = useState(0);
    const [containerHeight, setContainerHeight] = useState(500);
    const [containerWidth, setContainerWidth] = useState(600);
    const scrollTopRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    // 已挂载 section 的真实高度（px）——首帧用估计值，渲染后测量校正，避免整网格全量挂载
    const sectionHeightsRef = useRef<Record<string, number>>({});
    // 滚动中不执行区块高度实测修正（避免布局位移造成回弹）；空闲 250ms 后才允许测量
    const scrollingRef = useRef(false);
    const scrollIdleTimerRef = useRef<number | null>(null);
    // 空闲后 bump 一次强制重渲染，让测量 effect 在非滚动状态下补跑
    const [, setScrollIdleTick] = useState(0);
    const [sectionHeights, setSectionHeights] = useState<Record<string, number>>({});
    const mountedSectionsRef = useRef(new Map<string, HTMLElement>());
    const measuredWidthRef = useRef(0);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const updateSize = () => {
            const w = container.clientWidth;
            const h = container.clientHeight;
            // 隐藏切换期间瞬态 0 宽高不能清空实测高度或触发 1 列塌缩闪屏
            if (w <= 0 || h <= 0) return;
            // 侧栏展开/收起或密度切换改变列数；离屏日期区块不能继续使用旧布局下的实测高度。
            if (measuredWidthRef.current !== w || measuredDensityRef.current !== density) {
                measuredWidthRef.current = w;
                measuredDensityRef.current = density;
                sectionHeightsRef.current = {};
                setSectionHeights({});
            }
            setContainerHeight(h);
            setContainerWidth(w);
        };
        updateSize();
        const ro = new ResizeObserver(updateSize);
        ro.observe(container);
        return () => ro.disconnect();
    }, [density]);

    const handleScroll = useCallback(
        (e: React.UIEvent<HTMLDivElement>) => {
            const el = e.currentTarget;
            scrollTopRef.current = el.scrollTop;
            onScrollTopChange?.(el.scrollTop);
            prefetchNotifyScroll(el.scrollTop);
            // 滚动期间冻结实测修正：避免新挂载区块的高度校正导致布局位移 → 回弹
            scrollingRef.current = true;
            if (scrollIdleTimerRef.current !== null) {
                window.clearTimeout(scrollIdleTimerRef.current);
            }
            scrollIdleTimerRef.current = window.setTimeout(() => {
                scrollIdleTimerRef.current = null;
                scrollingRef.current = false;
                setScrollIdleTick((t) => t + 1);
            }, 250);
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            rafRef.current = requestAnimationFrame(() => {
                setScrollTop(scrollTopRef.current);
                rafRef.current = null;
            });
        },
        [onScrollTopChange],
    );

    useEffect(
        () => () => {
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            if (scrollIdleTimerRef.current !== null) {
                window.clearTimeout(scrollIdleTimerRef.current);
                scrollIdleTimerRef.current = null;
            }
        },
        [],
    );

    const toggleGroup = useCallback((key: string) => {
        setCollapsedKeys((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }, []);

    // 渲染后测量挂载中的 section 高度（收敛后不再触发 setState）。
    // 仅当挂载集合 / 折叠 / 宽度 / 条目数变化时才读取 offsetHeight，避免滚动时每帧强制布局。
    // 滚动期间冻结测量：高度修正会位移下方所有区块，造成回弹；空闲后（scrollIdleTick bump）才补测。
    const lastMeasureSigRef = useRef('');
    useLayoutEffect(() => {
        if (scrollingRef.current) return;
        const sig =
            [...mountedSectionsRef.current.keys()].sort().join('|') +
            '|' +
            [...collapsedKeys].sort().join('|') +
            '|' +
            containerWidth +
            '|' +
            density +
            '|' +
            items.length;
        if (sig === lastMeasureSigRef.current) return;
        lastMeasureSigRef.current = sig;
        let dirty = false;
        const updates: Record<string, number> = {};
        mountedSectionsRef.current.forEach((el, key) => {
            const h = el.offsetHeight;
            if (h > 0 && Math.abs(h - (sectionHeightsRef.current[key] || 0)) > 0.5) {
                updates[key] = h;
                dirty = true;
            }
        });
        if (dirty) {
            sectionHeightsRef.current = { ...sectionHeightsRef.current, ...updates };
            setSectionHeights(sectionHeightsRef.current);
        }
    });

    // 布局：按目标列数估算每个日期区块的高度（已测量的用真实值），折叠区块只算日期头。
    // 同时算出网格几何(列数/卡宽/行高)，供分区内做「行级窗口化」只挂载可视行卡片。
    const layout = useMemo(() => {
        const GD = metrics.gap;
        const contentWidth = Math.max(0, containerWidth - 2 * BATCH_DATE_CONTAINER_PAD_X);
        const cols = Math.max(
            1,
            Math.floor((contentWidth + GD) / (metrics.gridMin + GD)),
        );
        const trackW = (contentWidth - GD * (cols - 1)) / cols;
        const cardHeight = Math.max(40, trackW); // 库内缩略图为正方形、隐藏 info → 卡高=卡宽
        const rowH = cardHeight + GD;
        const byKey = new Map(groups.map((g) => [g.key, g]));
        const blocks: DateSectionLayoutBlock[] = [];
        let top = 0;
        for (const group of groups) {
            const collapsed = collapsedKeys.has(group.key);
            const measured = sectionHeights[group.key];
            const rows = collapsed ? 0 : Math.ceil(group.items.length / cols);
            // 估算必须与真实渲染几何一致（网格行高=rows*cardHeight+(rows-1)*GD），
            // 否则滚动时新挂载区块被实测修正 → 下方所有区块位移 → 列表「弹一弹」。
            const est =
                BATCH_DATE_HEADER_EST +
                (rows > 0 ? rows * cardHeight + (rows - 1) * GD : 0) +
                BATCH_DATE_SECTION_EST_PADDING; // section padding 折叠时也存在，恒包含
            const blockHeight = measured ?? est;
            blocks.push({ key: group.key, top, height: blockHeight, rows, collapsed });
            top += blockHeight;
        }
        return { blocks, totalHeight: top, cols, rowH, cardHeight, byKey };
    }, [groups, collapsedKeys, sectionHeights, containerWidth, metrics.gap, metrics.gridMin]);

    // 滚动空闲后预解析滚动方向下一屏素材（Eagle 式预加载，进视口时缩略图已就绪）
    const prefetchNotifyScroll = useBatchManagePrefetchLookahead({
        items,
        containerRef,
        resolvedMainUrls,
        resolvedPosterUrls,
        resolvedMjUrls,
        onRequestResolve,
        getLayout: () => ({ cols: layout.cols, rowHeight: layout.rowH }),
    });

    if (items.length === 0) {
        return <div className="sketch-assets-empty">{tUi("当前筛选下暂无素材")}</div>;
    }

    // 可视区（含上下 overscan）内的区块才真实挂载；其余用定高占位，避免一次性建几千个卡片
    const visibleTop = scrollTop - BATCH_DATE_OVERSCAN;
    const visibleBottom = scrollTop + containerHeight + BATCH_DATE_OVERSCAN;
    const renderSet = new Set<string>();
    for (const b of layout.blocks) {
        if (b.top + b.height >= visibleTop && b.top <= visibleBottom) renderSet.add(b.key);
    }

    return (
        <div
            ref={containerRef}
            className="sketch-assets-grid custom-scrollbar"
            tabIndex={0}
            role="region"
            aria-label={tUi("素材列表")}
            onScroll={handleScroll}
        >
            <div className="relative sketch-assets-virtual" style={{ height: layout.totalHeight + metrics.gap }}>
                {layout.blocks.map((b) => {
                    const group = layout.byKey.get(b.key)!;
                    if (!renderSet.has(b.key)) {
                        return (
                            <div
                                key={`spacer-${b.key}`}
                                aria-hidden
                                style={{
                                    position: 'absolute',
                                    top: b.top,
                                    left: 0,
                                    right: 0,
                                    height: b.height,
                                }}
                            />
                        );
                    }
                    const collapsed = b.collapsed;
                    const GD = metrics.gap;
                    const cols = layout.cols;
                    const rows = b.rows;
                    const cardHeight = layout.cardHeight;
                    const rowH = layout.rowH;
                    // 单日内行级窗口化：只挂载可视行(±overscan)的卡片，其余行用两个隐形 grid 占位撑高，
                    // 从而保持 CSS grid 精确布局，又不把整日上千张卡片一次挂载。
                    const sectionScroll = Math.max(
                        0,
                        scrollTop - b.top - BATCH_DATE_HEADER_EST,
                    );
                    const visStart = Math.max(
                        0,
                        Math.floor(sectionScroll / rowH) - BATCH_DATE_OVERSCAN_ROWS,
                    );
                    const visEnd = Math.min(
                        rows - 1,
                        Math.ceil((sectionScroll + containerHeight) / rowH) + BATCH_DATE_OVERSCAN_ROWS,
                    );
                    const startIdx = visStart * cols;
                    const endIdx = Math.min(group.items.length - 1, (visEnd + 1) * cols - 1);
                    const leadingRows = visStart;
                    const trailingRows = rows - 1 - visEnd;
                    const leadingH =
                        leadingRows > 0
                            ? leadingRows * cardHeight + Math.max(0, leadingRows - 1) * GD
                            : 0;
                    const trailingH =
                        trailingRows > 0
                            ? trailingRows * cardHeight + Math.max(0, trailingRows - 1) * GD
                            : 0;
                    return (
                        <section
                            key={b.key}
                            ref={(el) => {
                                if (el) mountedSectionsRef.current.set(b.key, el);
                                else mountedSectionsRef.current.delete(b.key);
                            }}
                            className="sketch-assets-date-section"
                            style={{ position: 'absolute', top: b.top, left: 0, right: 0 }}
                        >
                            <div className="sketch-assets-date-head-row">
                                <button
                                    type="button"
                                    className="sketch-assets-date-head"
                                    aria-expanded={!collapsed}
                                    onClick={() => toggleGroup(b.key)}
                                >
                                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                    <span>{tUi(group.label)}</span>
                                    <em className="sketch-assets-date-count">{group.items.length}</em>
                                </button>
                                <span className="sketch-assets-date-rule" aria-hidden="true" />
                                {onSendItemsToCanvas && (
                                    <button
                                        type="button"
                                        className="sketch-assets-date-send"
                                        title={tUi("将 {0} 的 {1} 项发送到画布", group.label, group.items.length)}
                                        onClick={() => onSendItemsToCanvas(group.items)}
                                    >
                                        <Send size={11} />
                                        <span>{tUi("发送到画布")}</span>
                                    </button>
                                )}
                            </div>
                            {!collapsed && (
                                <div className="sketch-assets-date-grid">
                                    {leadingH > 0 && (
                                        <div
                                            key="date-grid-leading-spacer"
                                            aria-hidden
                                            style={{
                                                gridRow: `1 / span ${leadingRows}`,
                                                gridColumn: '1 / -1',
                                                height: leadingH,
                                            }}
                                        />
                                    )}
                                    {group.items.slice(startIdx, endIdx + 1).map((item) => (
                                        <BatchManageGridCard
                                            key={item.id}
                                            item={item}
                                            isDark={isDark}
                                            shouldLoadMedia={mediaLoadEnabled}
                                            scrollRootRef={containerRef}
                                            resolvedMainUrl={resolvedMainUrls[item.id]}
                                            resolvedPosterUrl={resolvedPosterUrls[item.id]}
                                            resolvedMjUrls={resolvedMjUrls[item.id]}
                                            selected={batchSelectedIds.has(item.id)}
                                            selectionMode={selectionMode}
                                            onRequestResolve={onRequestResolve}
                                            onSelectItem={onSelectItem}
                                            onThumbnailDoubleClick={onThumbnailDoubleClick}
                                            onOpenInLightbox={onOpenInLightbox}
                                            onSetDetailItem={onSetDetailItem}
                                            onImageError={onImageError}
                                            resolveEpoch={resolveEpoch}
                                            favorite={favoriteIds.has(item.id)}
                                            onToggleFavorite={onToggleFavorite}
                                            onSendItemToCanvas={onSendItemToCanvas}
                                        />
                                    ))}
                                    {trailingH > 0 && (
                                        <div
                                            key="date-grid-trailing-spacer"
                                            aria-hidden
                                            style={{
                                                gridRow: `${visEnd + 2} / span ${trailingRows}`,
                                                gridColumn: '1 / -1',
                                                height: trailingH,
                                            }}
                                        />
                                    )}
                                </div>
                            )}
                        </section>
                    );
                })}
            </div>
        </div>
    );
});

const BatchManageVirtualGrid = memo(function BatchManageVirtualGrid(props: BatchManageVirtualGridProps & { waterfall?: boolean; dateLayering?: boolean }) {
    useUiLanguage();
    const {
        items,
        isDark,
        mediaLoadEnabled,
        density,
        onScrollTopChange,
        resolveEpoch,
        favoriteIds,
        onToggleFavorite,
    } = props;
    const metrics = MATERIAL_DENSITY_METRICS[density];
    const containerRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [containerHeight, setContainerHeight] = useState(500);
    const [containerWidth, setContainerWidth] = useState(600);
    const scrollTopRef = useRef(0);
    const rafRef = useRef<number | null>(null);

    const [collapsedDates, setCollapsedDates] = useState<Set<string>>(() => new Set());
    const waterfall = useMemo(() => {
        if (!props.waterfall) return null;
        const groups = props.dateLayering ? groupHistoryByDate(items) : [{ key: 'all', label: '', items }];
        const tiles: { item: HistoryItem; index: number; rect: MaterialTileRect }[] = [];
        let top = 6;
        let index = 0;
        const sections = groups.map(group => {
            const sectionTop = top;
            const collapsed = !!props.dateLayering && collapsedDates.has(group.key);
            if (props.dateLayering) top += BATCH_DATE_HEADER_EST;
            const layout = layoutMaterialWaterfall(
                collapsed ? [] : group.items,
                Math.max(1, containerWidth - 2 * BATCH_DATE_CONTAINER_PAD_X),
                { columnWidth: metrics.waterfallCol, gap: metrics.gap },
            );
            layout.tiles.forEach((rect, i) => tiles.push({ item: group.items[i], index: index + i, rect: { ...rect, left: rect.left + BATCH_DATE_CONTAINER_PAD_X, top: top + rect.top } }));
            index += group.items.length;
            top += layout.height + (props.dateLayering ? BATCH_DATE_SECTION_EST_PADDING : 24);
            return { ...group, top: sectionTop, height: top - sectionTop, collapsed };
        });
        return { tiles, sections, height: top };
    }, [items, props.waterfall, props.dateLayering, collapsedDates, containerWidth, metrics.waterfallCol, metrics.gap]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const updateSize = () => {
            const w = container.clientWidth;
            const h = container.clientHeight;
            if (w <= 0 || h <= 0) return;
            setContainerHeight(h);
            setContainerWidth(w);
        };
        updateSize();
        const ro = new ResizeObserver(updateSize);
        ro.observe(container);
        return () => ro.disconnect();
    }, []);

    const contentWidth = Math.max(1, containerWidth - 2 * BATCH_DATE_CONTAINER_PAD_X);
    const cols = Math.max(2, Math.floor((contentWidth + metrics.gap) / (metrics.nonDateMin + metrics.gap)));
    const cardWidth = (contentWidth - metrics.gap * (cols - 1)) / cols;
    // 素材库内缩略图已被 CSS 强制 1:1 正方形（.sketch-assets-lib .aspect-video → 1/1），
    // 卡高 = 卡宽 + info 区高度；旧的 9/16 假设会让卡片内容被固定高度裁掉。
    const cardHeight = Math.ceil(cardWidth) + BATCH_CARD_INFO_HEIGHT;
    const rowHeight = cardHeight + metrics.gap;
    const rows = Math.ceil(items.length / cols);
    const totalHeight = rows * rowHeight + metrics.gap;

    // 布局对象缓存为稳定引用（仅列数/卡宽变化时重建）：滚动时卡片 memo 才不会因
    // gridLayout 每次都新建对象而全部失效重渲染（此前每帧重建 → 全网格卡片每帧重渲染）。
    const gridLayouts = useMemo(() => {
        const arr: NonNullable<BatchManageGridCardProps['gridLayout']>[] = new Array(items.length);
        for (let i = 0; i < items.length; i++) {
            arr[i] = {
                row: Math.floor(i / cols),
                col: i % cols,
                cols,
                cardWidth,
                cardHeight,
                rowHeight,
                gap: metrics.gap,
            };
        }
        return arr;
    }, [items.length, cols, cardWidth, cardHeight, rowHeight, metrics.gap]);

    // 滚动空闲后预解析滚动方向下一屏素材（Eagle 式预加载）
    const prefetchNotifyScroll = useBatchManagePrefetchLookahead({
        items,
        containerRef,
        resolvedMainUrls: props.resolvedMainUrls,
        resolvedPosterUrls: props.resolvedPosterUrls,
        resolvedMjUrls: props.resolvedMjUrls,
        onRequestResolve: props.onRequestResolve,
        getLayout: () => ({ cols, rowHeight }),
    });

    const visibleStartRow = Math.max(0, Math.floor(scrollTop / rowHeight) - BATCH_OVERSCAN);
    const visibleEndRow = Math.min(rows - 1, Math.ceil((scrollTop + containerHeight) / rowHeight) + BATCH_OVERSCAN);
    const startIndex = visibleStartRow * cols;
    const endIndex = Math.min(items.length - 1, (visibleEndRow + 1) * cols - 1);

    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        const el = e.currentTarget;
        scrollTopRef.current = el.scrollTop;
        onScrollTopChange?.(el.scrollTop);
        prefetchNotifyScroll(el.scrollTop);
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
            setScrollTop(scrollTopRef.current);
            rafRef.current = null;
        });
    }, [onScrollTopChange]);

    useEffect(() => () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }, []);

    if (items.length === 0) {
        return (
            <div className="sketch-assets-empty">
                {tUi("当前筛选下暂无素材")}</div>
        );
    }

    const visibleItems: { item: HistoryItem; index: number; rect?: MaterialTileRect }[] = [];
    if (waterfall) {
        visibleItems.push(...waterfall.tiles.filter(({ rect }) => rect.top + rect.height >= scrollTop - BATCH_WATERFALL_OVERSCAN && rect.top <= scrollTop + containerHeight + BATCH_WATERFALL_OVERSCAN));
    } else {
        for (let i = startIndex; i <= endIndex && i < items.length; i++) {
            visibleItems.push({ item: items[i], index: i });
        }
    }

    return (
        <div ref={containerRef} className={`sketch-assets-grid custom-scrollbar${waterfall ? ' is-waterfall' : ' is-uniform-grid'}`} onScroll={handleScroll} tabIndex={0} role="region" aria-label={tUi("素材列表")}>
            <div className="relative sketch-assets-virtual" style={{ height: waterfall?.height ?? totalHeight + metrics.gap }}>
                {props.dateLayering && waterfall?.sections.filter(group => group.top + group.height >= scrollTop - BATCH_WATERFALL_OVERSCAN && group.top <= scrollTop + containerHeight + BATCH_WATERFALL_OVERSCAN).map(group => (
                    <div key={group.key} className="sketch-assets-date-head-row" style={{ position: 'absolute', top: group.top, left: BATCH_DATE_CONTAINER_PAD_X, right: BATCH_DATE_CONTAINER_PAD_X }}>
                        <button type="button" className="sketch-assets-date-head" aria-expanded={!group.collapsed} onClick={() => setCollapsedDates(previous => {
                            const next = new Set(previous);
                            if (next.has(group.key)) next.delete(group.key); else next.add(group.key);
                            return next;
                        })}>
                            {group.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                            <span>{tUi(group.label)}</span>
                            <em className="sketch-assets-date-count">{group.items.length}</em>
                        </button>
                        <span className="sketch-assets-date-rule" aria-hidden="true" />
                        {props.onSendItemsToCanvas && (
                            <button
                                type="button"
                                className="sketch-assets-date-send"
                                title={tUi("将 {0} 的 {1} 项发送到画布", group.label, group.items.length)}
                                onClick={() => props.onSendItemsToCanvas?.(group.items)}
                            >
                                <Send size={11} />
                                <span>{tUi("发送到画布")}</span>
                            </button>
                        )}
                    </div>
                ))}
                {visibleItems.map(({ item, index, rect }) => (
                    <BatchManageGridCard
                        key={item.id}
                        item={item}
                        isDark={isDark}
                        shouldLoadMedia={mediaLoadEnabled}
                        scrollRootRef={containerRef}
                        gridLayout={waterfall ? undefined : gridLayouts[index]}
                        waterfallLayout={rect}
                        resolvedMainUrl={props.resolvedMainUrls[item.id]}
                        resolvedPosterUrl={props.resolvedPosterUrls[item.id]}
                        resolvedMjUrls={props.resolvedMjUrls[item.id]}
                        selected={props.batchSelectedIds.has(item.id)}
                        selectionMode={props.selectionMode}
                        onRequestResolve={props.onRequestResolve}
                        onSelectItem={props.onSelectItem}
                        onThumbnailDoubleClick={props.onThumbnailDoubleClick}
                        onOpenInLightbox={props.onOpenInLightbox}
                        onSetDetailItem={props.onSetDetailItem}
                        onImageError={props.onImageError}
                        resolveEpoch={resolveEpoch}
                        favorite={favoriteIds?.has(item.id)}
                        onToggleFavorite={onToggleFavorite}
                        onSendItemToCanvas={props.onSendItemToCanvas}
                    />
                ))}
            </div>
        </div>
    );
});

const BatchManageListRow = memo(function BatchManageListRow({
    item,
    shouldLoadMedia,
    scrollRootRef,
    listLayout,
    resolvedMainUrl,
    resolvedPosterUrl,
    resolvedMjUrls,
    selected,
    selectionMode,
    onRequestResolve,
    onSelectItem,
    onThumbnailDoubleClick,
    onOpenInLightbox,
    onSetDetailItem,
    onImageError,
    resolveEpoch,
    favorite,
    onToggleFavorite,
    onSendItemToCanvas,
}: BatchManageListRowProps) {
    useUiLanguage();
    const { rowRef, canLoadMedia, displayVideoCoverUrl, displayVideoPlayUrl, displayMj, imageSrc } =
        useBatchManageItemMedia(
            item,
            shouldLoadMedia,
            scrollRootRef,
            onRequestResolve,
            resolveEpoch,
            resolvedMainUrl,
            resolvedPosterUrl,
            resolvedMjUrls
        );

    const isSelected = selected;
    const metaTime =
        item.type === 'audio' && item.duration ? formatMaterialDuration(item.duration) || `${Math.floor(item.duration)}s` : item.time;
    const specLabel = formatCardSpecLabel(item);
    const cardTitle = (item.musicTitle || item.prompt || tUi('无提示词')).trim();
    const typeLabel = item.type === 'video' ? '视频' : item.type === 'audio' ? '音频' : '图片';
    const isFailed = item.status === 'failed' || !!(item.errorMsg && String(item.errorMsg).trim());

    return (
        <div
            ref={rowRef}
            style={{
                position: 'absolute',
                top: listLayout.top,
                left: 0,
                right: 0,
                height: BATCH_LIST_ROW_HEIGHT,
            }}
            data-batch-asset-id={item.id}
            onClick={(e) => onSelectItem(item, e)}
            onDoubleClick={(e) => {
                e.stopPropagation();
                onThumbnailDoubleClick(item);
            }}
            className={`sketch-asset-list-row group${isSelected ? ' selected' : ''}${selectionMode ? ' selection-mode' : ''}${isFailed ? ' is-failed' : ''}`}
        >
            <div
                className={`sketch-asset-list-thumb ${item.type === 'audio' ? 'is-audio' : ''}`}
            >
                <BatchManageThumbContent
                    item={item}
                    canLoadMedia={canLoadMedia}
                    displayVideoCoverUrl={displayVideoCoverUrl}
                    displayVideoPlayUrl={displayVideoPlayUrl}
                    displayMj={displayMj}
                    imageSrc={imageSrc}
                    onOpenInLightbox={onOpenInLightbox}
                    onImageError={onImageError}
                />
            </div>
            <div className="sketch-asset-list-body">
                <p className="sketch-asset-title" title={cardTitle}>
                    {favorite && <Star className="sketch-asset-list-fav" size={11} fill="currentColor" strokeWidth={0} aria-label={tUi("已收藏")} />}
                    {cardTitle}
                </p>
                <p className="sketch-asset-meta">
                    <span>{item.modelName || tUi("未知模型")}</span>
                    {isFailed && <span className="sketch-asset-list-err">{tUi("生成失败")}</span>}
                </p>
            </div>
            <div className="sketch-asset-list-spec">{specLabel || '—'}</div>
            <div className="sketch-asset-list-type">{tUi(typeLabel)}</div>
            <div className="sketch-asset-list-time">{metaTime || '—'}</div>
            <div className="sketch-asset-list-side">
                <BatchManageItemActions
                    item={item}
                    onSetDetailItem={onSetDetailItem}
                    favorite={favorite}
                    onToggleFavorite={onToggleFavorite}
                    onSendItemToCanvas={onSendItemToCanvas}
                />
                {(selectionMode || isSelected) && (
                    <div className="sketch-asset-select-mark" aria-label={isSelected ? tUi("已选中") : tUi("未选中")}>
                        <Check size={12} strokeWidth={2.5} />
                    </div>
                )}
            </div>
        </div>
    );
});

const BatchManageVirtualList = memo(function BatchManageVirtualList(props: BatchManageVirtualGridProps) {
    useUiLanguage();
    const {
        items,
        isDark,
        mediaLoadEnabled,
        onScrollTopChange,
        resolveEpoch,
        favoriteIds,
        onToggleFavorite,
    } = props;
    const containerRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [containerHeight, setContainerHeight] = useState(500);
    const scrollTopRef = useRef(0);
    const rafRef = useRef<number | null>(null);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        const updateSize = () => {
            const h = container.clientHeight;
            if (h <= 0) return;
            setContainerHeight(h);
        };
        updateSize();
        const ro = new ResizeObserver(updateSize);
        ro.observe(container);
        return () => ro.disconnect();
    }, []);

    const rowHeight = BATCH_LIST_ROW_HEIGHT + BATCH_LIST_ROW_GAP;
    const totalHeight = items.length * rowHeight + BATCH_LIST_ROW_GAP;

    // 行布局缓存为稳定引用（仅行数/行高变化时重建）：滚动时行 memo 不因 listLayout 新对象失效
    const listLayouts = useMemo(() => {
        const arr: BatchManageListRowProps['listLayout'][] = new Array(items.length);
        for (let i = 0; i < items.length; i++) {
            arr[i] = {
                top: i * rowHeight + BATCH_LIST_ROW_GAP / 2,
                rowHeight,
                gap: BATCH_LIST_ROW_GAP,
            };
        }
        return arr;
    }, [items.length, rowHeight]);

    // 滚动空闲后预解析滚动方向下一屏素材（Eagle 式预加载）
    const prefetchNotifyScroll = useBatchManagePrefetchLookahead({
        items,
        containerRef,
        resolvedMainUrls: props.resolvedMainUrls,
        resolvedPosterUrls: props.resolvedPosterUrls,
        resolvedMjUrls: props.resolvedMjUrls,
        onRequestResolve: props.onRequestResolve,
        getLayout: () => ({ cols: 1, rowHeight }),
    });

    const visibleStartIndex = Math.max(
        0,
        Math.floor(scrollTop / rowHeight) - BATCH_OVERSCAN
    );
    const visibleEndIndex = Math.min(
        items.length - 1,
        Math.ceil((scrollTop + containerHeight) / rowHeight) + BATCH_OVERSCAN
    );

    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        const el = e.currentTarget;
        scrollTopRef.current = el.scrollTop;
        onScrollTopChange?.(el.scrollTop);
        prefetchNotifyScroll(el.scrollTop);
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
            setScrollTop(scrollTopRef.current);
            rafRef.current = null;
        });
    }, [onScrollTopChange]);

    useEffect(() => () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }, []);

    if (items.length === 0) {
        return (
            <div className="sketch-assets-empty">
                {tUi("当前筛选下暂无素材")}</div>
        );
    }

    const visibleItems: { item: HistoryItem; index: number }[] = [];
    for (let i = visibleStartIndex; i <= visibleEndIndex && i < items.length; i++) {
        visibleItems.push({ item: items[i], index: i });
    }

    return (
        <div ref={containerRef} className="sketch-assets-list custom-scrollbar" onScroll={handleScroll} tabIndex={0} role="region" aria-label={tUi("素材列表")}>
            <div className="relative sketch-assets-virtual" style={{ height: totalHeight }}>
                {visibleItems.map(({ item, index }) => (
                    <BatchManageListRow
                        key={item.id}
                        item={item}
                        isDark={isDark}
                        shouldLoadMedia={mediaLoadEnabled}
                        scrollRootRef={containerRef}
                        listLayout={listLayouts[index]}
                        resolvedMainUrl={props.resolvedMainUrls[item.id]}
                        resolvedPosterUrl={props.resolvedPosterUrls[item.id]}
                        resolvedMjUrls={props.resolvedMjUrls[item.id]}
                        selected={props.batchSelectedIds.has(item.id)}
                        selectionMode={props.selectionMode}
                        onRequestResolve={props.onRequestResolve}
                        onSelectItem={props.onSelectItem}
                        onThumbnailDoubleClick={props.onThumbnailDoubleClick}
                        onOpenInLightbox={props.onOpenInLightbox}
                        onSetDetailItem={props.onSetDetailItem}
                        onImageError={props.onImageError}
                        resolveEpoch={resolveEpoch}
                        favorite={favoriteIds?.has(item.id)}
                        onToggleFavorite={onToggleFavorite}
                        onSendItemToCanvas={props.onSendItemToCanvas}
                    />
                ))}
            </div>
        </div>
    );
});

interface BatchManageModalProps {
    workspaceTabs?: React.ReactNode;
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    history: HistoryItem[];
    nodes: CanvasNode[];
    batchSelectedIds: Set<string>;
    onSetBatchSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    onSetHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    onSetLightboxItem: (item: HistoryItem | null) => void;
    onSetLightboxOpen: (open: boolean) => void;
    toastSuccess?: (msg: string) => void;
    toastError?: (msg: string) => void;
    onSendHistoryItemsToCanvas?: (items: HistoryItem[]) => Promise<boolean>;
}

export const BatchManageModal: React.FC<BatchManageModalProps> = ({
    workspaceTabs,
    isOpen,
    onClose,
    isDark,
    history,
    nodes,
    batchSelectedIds,
    onSetBatchSelectedIds,
    onSetHistory,
    onSetLightboxItem,
    onSetLightboxOpen,
    toastSuccess,
    toastError,
    onSendHistoryItemsToCanvas,
}) => {
    const language = useUiLanguage();
    const [detailItem, setDetailItem] = useState<HistoryItem | null>(null);
    const [copiedPrompt, setCopiedPrompt] = useState(false);
    // 追踪图片加载失败的项
    const [brokenImageIds, setBrokenImageIds] = useState<Set<string>>(new Set());
    // 点选的“操作目标”素材（用于显示下载按钮）
    const [actionTargetId, setActionTargetId] = useState<string | null>(null);
    /** 光标位置：悬停空格开灯箱用（无需先点击选中） */
    const pointerPosRef = useRef({ x: 0, y: 0 });
    const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaTypeFilter>('all');
    const [assetsViewMode, setAssetsViewMode] = useState<AssetsViewMode>(readBatchManageViewMode);
    const [density, setDensity] = useState<MaterialDensity>(readMaterialDensity);
    const [modelsExpanded, setModelsExpanded] = useState(false);
    const [showBackToTop, setShowBackToTop] = useState(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [sidebarNav, setSidebarNav] = useState<SidebarNavKey>('all');
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filtersRef = useRef<HTMLDivElement>(null);
    const [modelFilter, setModelFilter] = useState('');
    const [timeFilter, setTimeFilter] = useState(0);
    const [ratioFilter, setRatioFilter] = useState('');
    const [librarySearch, setLibrarySearch] = useState('');
    const deferredSearch = useDeferredValue(librarySearch);
    const gridWrapRef = useRef<HTMLDivElement>(null);
    const [dateLayering, setDateLayering] = useState(readDateLayering);
    const [dateSortDir, setDateSortDir] = useState<DateSortDir>(readDateSortDir);
    const [selectionMode, setSelectionMode] = useState(readSelectionMode);
    const selectionAnchorIdRef = useRef<string | null>(null);
    const [favoriteIds, setFavoriteIds] = useState<Set<string>>(readFavoriteIds);
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const moreMenuRef = useRef<HTMLDivElement>(null);
    const [eagleImportProgress, setEagleImportProgress] = useState<{
        visible: boolean;
        progress: number;
        status: string;
    }>({ visible: false, progress: 0, status: '' });
    const eagleImportingRef = useRef(false);
    const [canvasSending, setCanvasSending] = useState(false);
    const canvasSendingRef = useRef(false);
    const [batchDownloading, setBatchDownloading] = useState(false);
    const batchDownloadingRef = useRef(false);
    const downloadCancelRef = useRef(false);
    const [downloadProgress, setDownloadProgress] = useState<{
        visible: boolean;
        progress: number;
        status: string;
    }>({ visible: false, progress: 0, status: '' });

    // 首帧只画标题栏，工具栏+网格让出主线程后再挂，避免与开合同帧堵死
    const [bodyReady, setBodyReady] = useState(false);
    useEffect(() => {
        if (!isOpen) {
            setBodyReady(false);
            return;
        }
        let cancelled = false;
        void yieldToMain().then(() => {
            if (!cancelled) {
                setBodyReady(true);
                preloadLightbox();
            }
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen]);

    // 【与生成历史一致】优先显示本地缓存：从 assetStore 解析出的 URL（视频：main=mp4，poster=封面）
    const [resolvedMainUrls, setResolvedMainUrls] = useState<Record<string, string>>({});
    const [resolvedPosterUrls, setResolvedPosterUrls] = useState<Record<string, string>>({});
    const [resolvedMjUrls, setResolvedMjUrls] = useState<Record<string, string[]>>({});
    const [resolvedAudioUrls, setResolvedAudioUrls] = useState<Record<string, string>>({});
    const [localCachedItemIds, setLocalCachedItemIds] = useState<Set<string>>(() => new Set());
    const [cacheVersion, setCacheVersion] = useState(0);
    const ossBlobUrlsRef = useRef<string[]>([]);
    const [thumbnailsRefreshTrigger, setThumbnailsRefreshTrigger] = useState(0); // 本地缓存模式：手动刷新缩略图
    const [globalOssListMode, setGlobalOssListMode] = useState(() => isGlobalOssUploadEnabled());
    /** SQLite 分页目录（与生成历史面板对齐，不依赖 App 热窗口） */
    const [catalog, setCatalog] = useState<HistoryItem[]>([]);
    const [catalogLoading, setCatalogLoading] = useState(true);
    const [catalogError, setCatalogError] = useState(false);
    const catalogRequestRef = useRef(0);
    const catalogIncomplete = catalogLoading || catalogError || librarySearch !== deferredSearch;
    const historyPropRef = useRef(history);
    historyPropRef.current = history;

    useEffect(() => {
        const sync = () => setGlobalOssListMode(isGlobalOssUploadEnabled());
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    const hydrateCatalog = useCallback(async () => {
        if (!isOpen) return;
        const request = ++catalogRequestRef.current;
        const isCurrent = () => request === catalogRequestRef.current;
        const storageMode = isGlobalOssUploadEnabled() ? 'oss' : 'local';
        setCatalogLoading(true);
        setCatalogError(false);
        try {
            const { loadHistoryPage, mergeHistoryItemSnapshots } = await import('../../utils/historyPersistence');
            const { sanitizeHistoryItemOnLoad } = await import('../../utils/globalOssMaterial');
            const pendingRest: HistoryItem[] = [];
            let lastFlushAt = performance.now();
            const flushItems = (items: HistoryItem[], replaceWithHotWindow: boolean, done: boolean) => {
                if (items.length > 0) mergeExtraHistoryItemsForOssLookup(items);
                startTransition(() => {
                    if (items.length > 0 || replaceWithHotWindow) {
                        setCatalog(prev => {
                            if (!isCurrent()) return prev;
                            const byId = new Map((replaceWithHotWindow ? filterHistoryByCurrentStorageMode(historyPropRef.current) : prev).map(h => [h.id, h]));
                            for (const item of items) {
                                const current = byId.get(item.id);
                                byId.set(item.id, current ? mergeHistoryItemSnapshots(current, item) : item);
                            }
                            return sortHistoryItemsNewestFirst([...byId.values()]);
                        });
                    }
                    if (done) setCatalogLoading(previous => isCurrent() ? false : previous);
                });
            };
            await readBatchCatalogPages(
                offset => loadHistoryPage({ storageMode, offset, limit: 500 }),
                (page, first) => {
                    const items = page.items.map(h => sanitizeHistoryItemOnLoad(h));
                    if (first) {
                        // 首屏 500 条立即上屏，后续页攒批提交，避免数千条素材灌入期间连环重排瀑布流与容器高度
                        lastFlushAt = performance.now();
                        flushItems(items, true, !page.hasMore);
                        return;
                    }
                    pendingRest.push(...items);
                    const now = performance.now();
                    if (!page.hasMore || pendingRest.length >= 2500 || now - lastFlushAt >= 450) {
                        const batch = pendingRest.splice(0, pendingRest.length);
                        lastFlushAt = now;
                        flushItems(batch, false, !page.hasMore);
                    }
                },
                isCurrent,
            );
        } catch (e) {
            if (!isCurrent()) return;
            console.warn('[BatchManageModal] SQLite 分页灌入失败:', e);
            setCatalogLoading(false);
            setCatalogError(true);
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) {
            setCatalog([]);
            resetBatchLocalAssetScopePrepare();
            return;
        }
        // 先用 App 热窗口立刻铺网格，避免 SQLite 灌入前主区空黑一帧
        setCatalog(
            sortHistoryItemsNewestFirst(
                filterHistoryByCurrentStorageMode(historyPropRef.current),
            ),
        );
        // scope 与 catalog 并行；网格不挂未验证的 asset.localhost，resolve 内会 await scope
        void prepareBatchLocalAssetScope();
        void hydrateCatalog();
        return () => { catalogRequestRef.current++; };
    }, [isOpen, hydrateCatalog]);

    useEffect(() => {
        if (!isOpen) return;
        const onMode = () => {
            void hydrateCatalog();
        };
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, onMode);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, onMode);
    }, [isOpen, hydrateCatalog]);

    // App 热窗口有新增/终态时合并进目录，避免批量管理打开期间漏掉刚完成的任务
    useEffect(() => {
        if (!isOpen || history.length === 0) return;
        const modeFiltered = filterHistoryByCurrentStorageMode(history);
        if (modeFiltered.length === 0) return;
        setCatalog((prev) => {
            const byId = new Map(prev.map((h) => [String(h.id), h]));
            let changed = false;
            for (const h of modeFiltered) {
                const id = String(h.id);
                const old = byId.get(id);
                if (!old) {
                    byId.set(id, h);
                    changed = true;
                    continue;
                }
                if (
                    old.status !== h.status ||
                    old.progress !== h.progress ||
                    old.url !== h.url ||
                    old.thumbnailUrl !== h.thumbnailUrl
                ) {
                    byId.set(id, { ...old, ...h });
                    changed = true;
                }
            }
            return changed ? sortHistoryItemsNewestFirst([...byId.values()]) : prev;
        });
    }, [history, isOpen, globalOssListMode]);

    // SQLite 目录已按模式分页；再滤一次作安全网
    const sortedHistory = useMemo(() => {
        const base = filterHistoryByCurrentStorageMode(catalog);
        return dateSortDir === 'asc'
            ? sortHistoryItemsOldestFirst(base)
            : sortHistoryItemsNewestFirst(base);
    }, [catalog, globalOssListMode, dateSortDir]);

    const mediaCounts = useMemo(() => ({
        all: sortedHistory.length,
        image: sortedHistory.filter(isImageLike).length,
        video: sortedHistory.filter(isVideoLike).length,
        audio: sortedHistory.filter(item => item.type === 'audio').length,
    }), [sortedHistory]);

    // 侧栏计数须与列表同口径：先套用顶部「图片/视频/音频」类型芯片，再计数，避免徽标与可见列表不一致。
    const countBase = useMemo(() => {
        if (mediaTypeFilter === 'all') return sortedHistory;
        return sortedHistory.filter((h) => {
            if (mediaTypeFilter === 'image') return isImageLike(h);
            if (mediaTypeFilter === 'video') return h.type === 'video';
            return h.type === 'audio';
        });
    }, [sortedHistory, mediaTypeFilter]);

    const recent7DaysMs = 7 * 24 * 60 * 60 * 1000;
    const sidebarCounts = useMemo(() => {
        const now = Date.now();
        let recent7 = 0;
        let failed = 0;
        const modelMap = new Map<string, number>();
        for (const h of countBase) {
            const ts = historyItemTimestamp(h);
            if (ts > 0 && now - ts <= recent7DaysMs) recent7 += 1;
            // 与 filteredHistory 的 failed 分支同口径：裂图（brokenImageIds）也算失败
            if (h.status === 'failed' || brokenImageIds.has(h.id) || !!(h.errorMsg && String(h.errorMsg).trim())) failed += 1;
            const model = String(h.modelName || '未知模型').trim() || '未知模型';
            modelMap.set(model, (modelMap.get(model) || 0) + 1);
        }
        const models = [...modelMap.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([name, count]) => ({ name, count }));
        return {
            all: countBase.length,
            favorites: countBase.filter((h) => favoriteIds.has(h.id)).length,
            recent7,
            failed,
            models,
        };
    }, [countBase, favoriteIds, brokenImageIds]);

    const visualSearch = useMaterialSearch(sortedHistory, globalOssListMode ? 'oss' : 'local', deferredSearch, isOpen);
    const browseByDate = dateLayering && !visualSearch.active;

    const filteredHistory = useMemo(() => {
        const now = Date.now();
        let items = sortedHistory;
        if (sidebarNav === 'favorites') {
            items = items.filter((h) => favoriteIds.has(h.id));
        } else if (sidebarNav === 'recent7') {
            items = items.filter((h) => {
                const ts = historyItemTimestamp(h);
                return ts > 0 && now - ts <= recent7DaysMs;
            });
        } else if (sidebarNav === 'failed') {
            items = items.filter(
                (h) =>
                    h.status === 'failed' ||
                    brokenImageIds.has(h.id) ||
                    !!(h.errorMsg && String(h.errorMsg).trim()),
            );
        } else if (sidebarNav.startsWith('type:')) {
            const t = sidebarNav.slice(5) as MediaTypeFilter;
            if (t === 'image') items = items.filter(isImageLike);
            else if (t === 'video') items = items.filter((h) => h.type === 'video');
            else if (t === 'audio') items = items.filter((h) => h.type === 'audio');
        }

        if (mediaTypeFilter === 'image') items = items.filter(isImageLike);
        else if (mediaTypeFilter === 'video') items = items.filter((h) => h.type === 'video');
        else if (mediaTypeFilter === 'audio') items = items.filter((h) => h.type === 'audio');

        if (modelFilter || timeFilter || ratioFilter) {
            items = items.filter(item => matchesBatchLibraryFilters(item, modelFilter, timeFilter, ratioFilter, now));
        }

        if (visualSearch.active) return rankVisualItems(items, visualSearch.hits);
        if (deferredSearch.trim()) {
            items = items.filter((h) => historyItemMatchesLibrarySearch(h, deferredSearch));
        }
        return items;
    }, [
        sortedHistory,
        sidebarNav,
        favoriteIds,
        mediaTypeFilter,
        deferredSearch,
        brokenImageIds,
        recent7DaysMs,
        visualSearch.active,
        visualSearch.hits,
        modelFilter,
        timeFilter,
        ratioFilter,
    ]);

    const sidebarLabel = useMemo(() => {
        let base = '全部素材';
        if (sidebarNav === 'favorites') base = '收藏内容';
        else if (sidebarNav === 'recent7') base = '最近 7 天';
        else if (sidebarNav === 'failed') base = '生成失败';
        else if (sidebarNav === 'type:image') base = '图片';
        else if (sidebarNav === 'type:video') base = '视频';
        else if (sidebarNav === 'type:audio') base = '音频';
        let label = tUi(base);
        // 顶栏类型芯片与侧栏叠加时，文案要反映真实筛选（避免「全部素材」却只剩 7 条视频）
        if (sidebarNav === 'all' || sidebarNav === 'recent7' || sidebarNav === 'favorites') {
            if (mediaTypeFilter === 'image') label += ` · ${tUi('图片')}`;
            else if (mediaTypeFilter === 'video') label += ` · ${tUi('视频')}`;
            else if (mediaTypeFilter === 'audio') label += ` · ${tUi('音频')}`;
        }
        return label;
    }, [sidebarNav, mediaTypeFilter, language]);

    const toggleFavorite = useCallback((item: HistoryItem) => {
        setFavoriteIds((prev) => {
            const next = new Set(prev);
            if (next.has(item.id)) next.delete(item.id);
            else next.add(item.id);
            writeFavoriteIds(next);
            return next;
        });
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(BATCH_DATE_SORT_KEY, dateSortDir);
        } catch {
            /* ignore */
        }
    }, [dateSortDir]);

    useEffect(() => {
        try {
            localStorage.setItem(BATCH_SELECTION_MODE_KEY, selectionMode ? '1' : '0');
        } catch {
            /* ignore */
        }
    }, [selectionMode]);

    const filteredHistoryRef = useRef(filteredHistory);
    filteredHistoryRef.current = filteredHistory;

    const handleSelectItem = useCallback(
        (item: HistoryItem, e: React.MouseEvent) => {
            const orderedIds = filteredHistoryRef.current.map((h) => h.id);
            const clickedIndex = orderedIds.findIndex((id) => String(id) === String(item.id));

            if (e.shiftKey && selectionAnchorIdRef.current != null && clickedIndex >= 0) {
                const anchorIndex = orderedIds.findIndex(
                    (id) => String(id) === String(selectionAnchorIdRef.current),
                );
                if (anchorIndex >= 0) {
                    const lo = Math.min(anchorIndex, clickedIndex);
                    const hi = Math.max(anchorIndex, clickedIndex);
                    const rangeIds = orderedIds.slice(lo, hi + 1);
                    onSetBatchSelectedIds((prev) => {
                        if (selectionMode) {
                            const next = new Set(prev);
                            for (const id of rangeIds) next.add(id);
                            return next;
                        }
                        return new Set(rangeIds);
                    });
                    setActionTargetId(item.id);
                    return;
                }
            }

            selectionAnchorIdRef.current = item.id;

            if (!selectionMode) {
                onSetBatchSelectedIds(new Set([item.id]));
                setActionTargetId(item.id);
                return;
            }

            onSetBatchSelectedIds((prev) => {
                const next = new Set(prev);
                if (next.has(item.id)) {
                    next.delete(item.id);
                    setActionTargetId((prevTarget) => (prevTarget === item.id ? null : prevTarget));
                } else {
                    next.add(item.id);
                    setActionTargetId(item.id);
                }
                return next;
            });
        },
        [selectionMode, onSetBatchSelectedIds],
    );

    useEffect(() => {
        try {
            localStorage.setItem(BATCH_DATE_LAYER_KEY, dateLayering ? '1' : '0');
        } catch {
            /* ignore */
        }
    }, [dateLayering]);

    // Reset the scroll position, not the grid instance, when the applied query changes.
    useLayoutEffect(() => {
        setShowBackToTop(false);
        gridWrapRef.current?.querySelector<HTMLElement>('[aria-label="素材列表"]')?.scrollTo({ top: 0 });
    }, [mediaTypeFilter, sidebarNav, deferredSearch, dateSortDir, globalOssListMode, modelFilter, timeFilter, ratioFilter]);

    useEffect(() => {
        try {
            localStorage.setItem(BATCH_MANAGE_VIEW_MODE_STORAGE_KEY, assetsViewMode);
        } catch {
            /* ignore */
        }
    }, [assetsViewMode]);

    useEffect(() => {
        try {
            localStorage.setItem(BATCH_DENSITY_KEY, density);
        } catch {
            /* ignore */
        }
    }, [density]);

    const handleGridScrollTop = useCallback((top: number) => {
        setShowBackToTop(prev => (top > 480 ? true : prev ? false : prev));
    }, []);

    useEffect(() => {
        setCopiedPrompt(false);
    }, [detailItem?.id]);

    useEffect(() => {
        if (!actionTargetId) return;
        const alive = catalog.some((h) => h.id === actionTargetId);
        if (!alive) setActionTargetId(null);
    }, [actionTargetId, catalog]);

    // 关闭弹窗时清空解析缓存，避免占用内存
    useEffect(() => {
        if (isOpen) return;
        eagleImportingRef.current = false;
        setEagleImportProgress({ visible: false, progress: 0, status: '' });
    }, [isOpen]);

    // 打开批量管理时持有列表媒体 I/O；关闭后停掉排队中的远程/补建
    useEffect(() => {
        if (!isOpen) return;
        return acquireHistoryListMediaIo();
    }, [isOpen]);

    const pendingResolvePatchesRef = useRef<Array<{ itemId: string; patch: BatchItemResolvePatch }>>([]);
    const resolveFlushRafRef = useRef<number | null>(null);
    const resolveFlushEpochRef = useRef(0);

    const cancelPendingResolveFlush = useCallback(() => {
        resolveFlushEpochRef.current += 1;
        for (const { patch } of pendingResolvePatchesRef.current) {
            patch.blobUrls?.forEach((u) => URL.revokeObjectURL(u));
        }
        pendingResolvePatchesRef.current = [];
        if (resolveFlushRafRef.current !== null) {
            cancelAnimationFrame(resolveFlushRafRef.current);
            resolveFlushRafRef.current = null;
        }
    }, []);

    const flushResolvePatches = useCallback((epoch: number) => {
        resolveFlushRafRef.current = null;
        if (epoch !== resolveFlushEpochRef.current) return;
        const batch = pendingResolvePatchesRef.current;
        if (batch.length === 0) return;
        pendingResolvePatchesRef.current = [];

        const mainUpdates: Record<string, string> = {};
        const posterUpdates: Record<string, string> = {};
        const mjUpdates: Record<string, string[]> = {};
        const audioUpdates: Record<string, string> = {};
        const localCachedAdds: string[] = [];
        let hasMain = false;
        let hasPoster = false;
        let hasMj = false;
        let hasAudio = false;

        for (const { itemId, patch } of batch) {
            if (patch.main) {
                mainUpdates[itemId] = patch.main;
                hasMain = true;
            }
            if (patch.poster) {
                posterUpdates[itemId] = patch.poster;
                hasPoster = true;
            }
            if (patch.mj?.length) {
                mjUpdates[itemId] = patch.mj;
                hasMj = true;
            }
            if (patch.audio) {
                audioUpdates[itemId] = patch.audio;
                hasAudio = true;
            }
            if (patch.localCached) {
                localCachedAdds.push(itemId);
            }
            if (patch.blobUrls?.length) {
                ossBlobUrlsRef.current.push(...patch.blobUrls);
            }
        }

        if (hasMain) {
            setResolvedMainUrls((prev) => {
                let changed = false;
                for (const id in mainUpdates) {
                    if (prev[id] !== mainUpdates[id]) { changed = true; break; }
                }
                return changed ? { ...prev, ...mainUpdates } : prev;
            });
        }
        if (hasPoster) {
            setResolvedPosterUrls((prev) => {
                let changed = false;
                for (const id in posterUpdates) {
                    if (prev[id] !== posterUpdates[id]) { changed = true; break; }
                }
                return changed ? { ...prev, ...posterUpdates } : prev;
            });
        }
        if (hasMj) {
            setResolvedMjUrls((prev) => {
                let changed = false;
                for (const id in mjUpdates) {
                    if (prev[id]?.join('\n') !== mjUpdates[id].join('\n')) { changed = true; break; }
                }
                return changed ? { ...prev, ...mjUpdates } : prev;
            });
        }
        if (hasAudio) {
            setResolvedAudioUrls((prev) => {
                let changed = false;
                for (const id in audioUpdates) {
                    if (prev[id] !== audioUpdates[id]) { changed = true; break; }
                }
                return changed ? { ...prev, ...audioUpdates } : prev;
            });
        }
        if (localCachedAdds.length > 0) {
            setLocalCachedItemIds((prev) => {
                let changed = false;
                for (const id of localCachedAdds) {
                    if (!prev.has(id)) { changed = true; break; }
                }
                if (!changed) return prev;
                const next = new Set(prev);
                for (const id of localCachedAdds) next.add(id);
                return next;
            });
        }
    }, []);

    // 将并发返回的缩略图解析结果按动画帧合批提交，避免单屏加载触发数十次连续整树重渲染
    const applyResolvePatch = useCallback((itemId: string, patch: BatchItemResolvePatch) => {
        pendingResolvePatchesRef.current.push({ itemId, patch });
        if (resolveFlushRafRef.current === null) {
            const epoch = resolveFlushEpochRef.current;
            resolveFlushRafRef.current = requestAnimationFrame(() => flushResolvePatches(epoch));
        }
    }, [flushResolvePatches]);

    const mediaQueue = useMemo(() => createBatchMediaQueue(
        resolveBatchItemAssets, applyResolvePatch,
        (id, error) => console.warn('[BatchManageModal] 解析素材失败:', id, error),
    ), [applyResolvePatch]);
    const requestResolveItem = mediaQueue.request;
    const assetOwnersRef = useRef(new Map<string, HistoryItem[]>());
    assetOwnersRef.current = useMemo(() => indexBatchAssetOwners(catalog), [catalog]);

    useEffect(() => {
        cancelPendingResolveFlush();
        mediaQueue.reset();
        setResolvedMainUrls({});
        setResolvedPosterUrls({});
        setResolvedMjUrls({});
        setResolvedAudioUrls({});
        setLocalCachedItemIds(new Set());
        return () => {
            cancelPendingResolveFlush();
            mediaQueue.reset();
        };
    }, [isOpen, globalOssListMode, mediaQueue, cancelPendingResolveFlush]);

    // 手动刷新：仅本地缓存模式重新解析（全局 OSS 不重拉）
    useEffect(() => {
        if (!isOpen || thumbnailsRefreshTrigger === 0) return;
        if (isGlobalOssUploadEnabled()) return;
        cancelPendingResolveFlush();
        mediaQueue.reset();
        setResolvedMainUrls({});
        setResolvedPosterUrls({});
        setResolvedMjUrls({});
        setResolvedAudioUrls({});
        setLocalCachedItemIds(new Set());
    }, [isOpen, thumbnailsRefreshTrigger, mediaQueue, cancelPendingResolveFlush]);

    // 详情弹窗打开时解析当前条（可能不在可视网格内）
    useEffect(() => {
        if (!isOpen || !detailItem) return;
        void requestResolveItem(detailItem);
    }, [isOpen, detailItem?.id, requestResolveItem, detailItem]);

    // A cache save refreshes only its owners; unrelated covers remain mounted and resolved.
    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        let unsubscribe: (() => void) | null = null;
        import('../../utils/assetStore').then(({ assetStore }) => {
            if (cancelled) return;
            unsubscribe = assetStore.addListener((assetId, record) => {
                const owners = new Set([
                    ...(assetOwnersRef.current.get(assetId) || []),
                    ...(assetOwnersRef.current.get(record.remoteUrl) || []),
                ]);
                owners.forEach(item => mediaQueue.refresh(item));
            });
        });
        return () => { cancelled = true; unsubscribe?.(); };
    }, [isOpen, mediaQueue]);

    // OSS 恢复/上传完成后刷新（与生成历史一致）
    useEffect(() => {
        if (!isOpen) return;
        const onRestored = (event: Event) => {
            const id = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
            if (id) assetOwnersRef.current.get(id)?.forEach(item => mediaQueue.refresh(item));
            else {
                cancelPendingResolveFlush();
                mediaQueue.reset();
                setCacheVersion(v => v + 1);
            }
        };
        window.addEventListener(HISTORY_OSS_RESTORED_EVENT, onRestored);
        return () => window.removeEventListener(HISTORY_OSS_RESTORED_EVENT, onRestored);
    }, [isOpen, mediaQueue, cancelPendingResolveFlush]);

    useEffect(() => {
        return () => {
            cancelPendingResolveFlush();
            ossBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
            ossBlobUrlsRef.current = [];
        };
    }, [cancelPendingResolveFlush]);

    const resolveEpoch = cacheVersion + thumbnailsRefreshTrigger;

    // 打开后预热首屏一批（不等 IntersectionObserver），减少「一片加载中」
    useEffect(() => {
        if (!isOpen || !bodyReady || filteredHistory.length === 0) return;
        const warmup = filteredHistory.slice(0, 24);
        for (const item of warmup) {
            void requestResolveItem(item);
        }
    }, [isOpen, bodyReady, filteredHistory, requestResolveItem, resolveEpoch]);


    useEffect(() => {
        if (!moreMenuOpen) return;
        const handleClickOutside = (event: MouseEvent) => {
            if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
                setMoreMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [moreMenuOpen]);

    useEffect(() => {
        if (!filtersOpen) return;
        const outside = (event: MouseEvent) => {
            if (!filtersRef.current?.contains(event.target as Node)) setFiltersOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setFiltersOpen(false);
            filtersRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
        };
        document.addEventListener('mousedown', outside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('mousedown', outside);
            document.removeEventListener('keydown', escape);
        };
    }, [filtersOpen]);

    // 复制提示词到剪贴板
    const handleCopyPrompt = async (prompt: string) => {
        try {
            await navigator.clipboard.writeText(prompt);
            setCopiedPrompt(true);
            setTimeout(() => setCopiedPrompt(false), 2000);
        } catch (err) {
            console.error('复制失败:', err);
            alert(tUi("复制失败，请手动复制"));
        }
    };

    // 标记图片加载失败（保持引用稳定，避免击穿卡片 React.memo）
    const handleImageError = useCallback((itemId: string) => {
        setBrokenImageIds((prev) => (prev.has(itemId) ? prev : new Set(prev).add(itemId)));
    }, []);

    /** 与生产历史右键导入一致：从 assetStore 解析历史条目的可播放 URL */
    const resolveHistoryItemUrl = async (item: HistoryItem): Promise<string> => {
        const ossOriginal = pickHistoryOssOriginalUrl(item);
        if (ossOriginal) return ossOriginal;

        const fallback = item.url || item.audioUrl || '';
        if (item.type === 'audio' && (item as any)._audioAssetId) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const url = await assetStore.getAssetUrl((item as any)._audioAssetId);
                if (url) return url;
            } catch {}
        }
        const mainCandidates = [(item as any)._assetId, item.id].filter(Boolean) as string[];
        for (const cid of mainCandidates) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const url = await assetStore.getAssetUrl(cid);
                if (url) return url;
            } catch {}
        }
        const mjIds = (item as any)._mjAssetIds as string[] | undefined;
        if (item.mjImages && mjIds?.length && item.mjImages.length > 0) {
            const selectedIndex = item.selectedMjImageIndex ?? 0;
            const aid = mjIds[selectedIndex] ?? mjIds[0];
            if (aid) {
                try {
                    const { assetStore } = await import('../../utils/assetStore');
                    const url = await assetStore.getAssetUrl(aid);
                    if (url) return url;
                } catch {}
            }
        }
        if (item.mjImages && item.mjImages.length > 1) {
            const selectedIndex = item.selectedMjImageIndex ?? 0;
            return item.mjImages[selectedIndex] || item.mjImages[0] || fallback;
        }
        return fallback;
    };

    /** 将 blob/本地 URL 转为 base64 data URL，与生产历史发送到 Eagle 一致 */
    const urlToDataUrl = async (url: string): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`无法加载: ${res.status}`);
        const blob = await res.blob();
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    };

    /** Eagle 无法拉 blob / asset.localhost；本地资源必须物化为 data: */
    const materializeUrlForEagle = async (
        url: string,
        preferredAssetId?: string,
    ): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const aid = String(preferredAssetId || '').trim();
        if (aid) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const blob = await assetStore.getAssetBlob(aid);
                if (blob) {
                    return await new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result as string);
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                    });
                }
            } catch {
                /* fall through */
            }
        }
        const { isTauriAssetProtocolUrl } = await import('../../utils/canvasStorageMode');
        const needsMaterialize =
            url.startsWith('blob:') ||
            isTauriAssetProtocolUrl(url) ||
            (url.startsWith('/') && !url.startsWith('http')) ||
            !/^https?:\/\//i.test(url);
        if (needsMaterialize) return urlToDataUrl(url);
        return url;
    };

    const getExtensionFromMime = (mime: string, fallback: string) => {
        if (!mime) return fallback;
        if (mime.startsWith('image/')) return mime.split('/')[1] || fallback;
        if (mime.startsWith('video/')) return mime.split('/')[1] || fallback;
        if (mime.startsWith('audio/')) return mime.split('/')[1] || fallback;
        return fallback;
    };

    const downloadBlobInBrowser = (blob: Blob, filename: string) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const handleDownloadItem = async (item: HistoryItem) => {
        try {
            const url = await resolveHistoryItemUrl(item);
            if (!url) {
                (toastError || alert)('无法解析素材地址（请确认本地缓存有效）');
                return;
            }
            const res = await fetch(url);
            if (!res.ok) throw new Error(`下载失败: ${res.status}`);
            const blob = await res.blob();
            const fallbackExt = item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'png';
            const ext = getExtensionFromMime(blob.type, fallbackExt);
            const filename = `Material-${item.id}.${ext}`;

            if ((window as any).__TAURI__) {
                const { saveToDisk } = await import('../../utils/nativeStore');
                const savedPath = await saveToDisk(blob, filename);
                (toastSuccess || alert)(`已保存：${savedPath}`);
                return;
            }

            downloadBlobInBrowser(blob, filename);
        } catch (e) {
            (toastError || alert)(e instanceof Error ? e.message : '下载失败');
        }
    };

    const hideDownloadProgress = () => {
        downloadCancelRef.current = false;
        batchDownloadingRef.current = false;
        setBatchDownloading(false);
        setDownloadProgress({ visible: false, progress: 0, status: '' });
    };

    const fetchHistoryItemBlob = async (item: HistoryItem): Promise<{ blob: Blob; filename: string } | null> => {
        const url = await resolveHistoryItemUrl(item);
        if (!url) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const fallbackExt = item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'png';
        const ext = getExtensionFromMime(blob.type, fallbackExt).replace(/[^a-z0-9]/gi, '') || fallbackExt;
        return { blob, filename: `Material-${item.id}.${ext}` };
    };

    const handleDownloadSelected = async () => {
        if (catalogIncomplete) return;
        if (batchDownloadingRef.current) return;
        const selected = catalog.filter((h) => batchSelectedIds.has(h.id));
        const valid = selected.filter(
            (h) => h.type === 'image' || h.type === 'video' || h.type === 'audio' || !!(h.mjImages?.length),
        );
        if (valid.length === 0) {
            (toastError || alert)('请先勾选要下载的图片、视频或音频');
            return;
        }

        downloadCancelRef.current = false;
        batchDownloadingRef.current = true;
        setBatchDownloading(true);
        setDownloadProgress({ visible: true, progress: 0, status: `准备下载 ${valid.length} 项…` });
        await yieldToUi();

        try {
            const files: { blob: Blob; filename: string }[] = [];
            let failed = 0;
            for (let i = 0; i < valid.length; i++) {
                if (downloadCancelRef.current) return;
                setDownloadProgress({
                    visible: true,
                    progress: Math.round((i / valid.length) * 80),
                    status: `正在读取素材 (${i + 1}/${valid.length})…`,
                });
                await yieldToUi();
                try {
                    const file = await fetchHistoryItemBlob(valid[i]);
                    if (file) files.push(file);
                    else failed += 1;
                } catch {
                    failed += 1;
                }
            }
            if (downloadCancelRef.current) return;
            if (files.length === 0) {
                (toastError || alert)('没有可下载的素材（请确认本地缓存或云端地址有效）');
                return;
            }

            if ((window as any).__TAURI__) {
                setDownloadProgress({ visible: true, progress: 88, status: `正在保存 ${files.length} 个文件…` });
                await yieldToUi();
                const { saveBatchToDisk } = await import('../../utils/nativeStore');
                const paths = await saveBatchToDisk(files);
                if (downloadCancelRef.current) return;
                const saved = paths.length;
                (toastSuccess || alert)(
                    failed > 0 || saved < files.length
                        ? `已保存 ${saved} 个文件，${failed + (files.length - saved)} 项失败`
                        : `已保存 ${saved} 个文件到下载目录`,
                );
                return;
            }

            setDownloadProgress({ visible: true, progress: 88, status: '正在打包…' });
            await yieldToUi();
            const JSZip = (await import('jszip')).default;
            const zip = new JSZip();
            files.forEach((file) => zip.file(file.filename, file.blob));
            const blob = await zip.generateAsync({ type: 'blob' });
            if (downloadCancelRef.current) return;
            downloadBlobInBrowser(blob, `materials-${Date.now()}.zip`);
            toastSuccess?.(failed > 0 ? `已打包 ${files.length} 个文件，${failed} 项失败` : `已打包 ${files.length} 个文件`);
        } catch (e) {
            if (!downloadCancelRef.current) {
                (toastError || alert)(e instanceof Error ? e.message : '批量下载失败');
            }
        } finally {
            hideDownloadProgress();
        }
    };

    const yieldToUi = () => new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    });

    const hideEagleImportProgress = () => {
        eagleImportingRef.current = false;
        setEagleImportProgress({ visible: false, progress: 0, status: '' });
    };

    const pickSendableBatchItems = useCallback((items: HistoryItem[]) => {
        return items.filter((h) => {
            if (h.status === 'failed' || brokenImageIds.has(h.id)) return false;
            return h.type === 'image' || h.type === 'video' || h.type === 'audio' || !!(h.mjImages?.length);
        });
    }, [brokenImageIds]);

    const handleSendItemsToCanvas = useCallback(async (items: HistoryItem[]) => {
        if (!onSendHistoryItemsToCanvas || canvasSendingRef.current) return;
        const sendable = pickSendableBatchItems(items);
        if (sendable.length === 0) {
            (toastError || alert)('当前没有可发送到画布的图片、视频或音频');
            return;
        }
        if (sendable.length > MAX_BATCH_SEND_TO_CANVAS) {
            (toastError || alert)(`一次最多发送 ${MAX_BATCH_SEND_TO_CANVAS} 项，请先勾选要发送的素材`);
            return;
        }
        canvasSendingRef.current = true;
        setCanvasSending(true);
        try {
            const ok = await onSendHistoryItemsToCanvas(sendable);
            if (ok) {
                toastSuccess?.(`已发送 ${sendable.length} 项到画布`);
                onClose();
            }
        } catch (e) {
            (toastError || alert)(e instanceof Error ? e.message : '发送到画布失败');
        } finally {
            canvasSendingRef.current = false;
            setCanvasSending(false);
        }
    }, [onClose, onSendHistoryItemsToCanvas, pickSendableBatchItems, toastError, toastSuccess]);

    const handleSendCurrentToCanvas = useCallback(() => {
        if (catalogIncomplete) return;
        const source = batchSelectedIds.size > 0
            ? catalog.filter((h) => batchSelectedIds.has(h.id))
            : filteredHistory;
        void handleSendItemsToCanvas(source);
    }, [batchSelectedIds, catalog, catalogIncomplete, filteredHistory, handleSendItemsToCanvas]);

    const handleSendItemsToCanvasRef = useRef(handleSendItemsToCanvas);
    handleSendItemsToCanvasRef.current = handleSendItemsToCanvas;

    const handleSendItemToCanvas = useCallback((item: HistoryItem) => {
        void handleSendItemsToCanvasRef.current([item]);
    }, []);

    /** Eagle 批量导入：调取本地缓存图片+提示词，与生产历史右键「发送到Eagle端」逻辑一致 */
    const handleEagleBulkImport = async () => {
        if (catalogIncomplete || eagleImportingRef.current) return;

        const toExport = batchSelectedIds.size > 0
            ? catalog.filter(h => batchSelectedIds.has(h.id))
            : catalog;
        const validItems = toExport.filter(h => h.type === 'image' || h.type === 'video' || (h.mjImages?.length));
        if (validItems.length === 0) {
            (toastError || alert)(batchSelectedIds.size > 0 ? '当前选中项中没有可导入的图片/视频' : '暂无图片或视频素材可导入');
            return;
        }

        eagleImportingRef.current = true;
        setEagleImportProgress({
            visible: true,
            progress: 0,
            status: `准备导入 ${validItems.length} 条素材…`,
        });
        await yieldToUi();

        try {
            const { checkEagleAvailable, addItemsToEagle } = await import('../../services/eagleService');
            setEagleImportProgress((prev) => ({ ...prev, progress: 5, status: '正在检测 Eagle…' }));
            await yieldToUi();

            const ok = await checkEagleAvailable();
            if (!ok) {
                (toastError || alert)('请先启动 Eagle 应用');
                hideEagleImportProgress();
                return;
            }

            const eagleItems: { url: string; name: string; annotation?: string }[] = [];
            for (let itemIdx = 0; itemIdx < validItems.length; itemIdx++) {
                const item = validItems[itemIdx];
                setEagleImportProgress({
                    visible: true,
                    progress: 8 + Math.round(((itemIdx + 1) / validItems.length) * 62),
                    status: `正在准备素材 (${itemIdx + 1}/${validItems.length})…`,
                });
                await yieldToUi();

                const urlsToSend: { url: string; assetId?: string }[] = [];
                if (item.mjImages && item.mjImages.length > 0) {
                    const mjIds = (item as { _mjAssetIds?: string[] })._mjAssetIds;
                    if (mjIds?.length) {
                        const { assetStore } = await import('../../utils/assetStore');
                        for (let i = 0; i < item.mjImages.length; i++) {
                            try {
                                const aid = mjIds[i] ?? mjIds[0];
                                const blob = await assetStore.getAssetBlob(aid);
                                if (blob) {
                                    const dataUrl = await new Promise<string>((resolve, reject) => {
                                        const reader = new FileReader();
                                        reader.onload = () => resolve(reader.result as string);
                                        reader.onerror = reject;
                                        reader.readAsDataURL(blob);
                                    });
                                    urlsToSend.push({ url: dataUrl, assetId: aid });
                                    continue;
                                }
                                const url = await assetStore.getAssetUrl(aid);
                                if (url) urlsToSend.push({ url, assetId: aid });
                            } catch {}
                        }
                    }
                    if (!urlsToSend.length) {
                        const idx = Math.min(item.selectedMjImageIndex ?? 0, item.mjImages.length - 1);
                        const fallbackUrl = item.mjImages[idx] || item.mjImages[0];
                        if (fallbackUrl) urlsToSend.push({ url: fallbackUrl });
                    }
                } else {
                    const aid =
                        String((item as { _assetId?: string })._assetId || item.id || '').trim() ||
                        undefined;
                    if (aid) {
                        try {
                            const { assetStore } = await import('../../utils/assetStore');
                            const blob = await assetStore.getAssetBlob(aid);
                            if (blob) {
                                const dataUrl = await new Promise<string>((resolve, reject) => {
                                    const reader = new FileReader();
                                    reader.onload = () => resolve(reader.result as string);
                                    reader.onerror = reject;
                                    reader.readAsDataURL(blob);
                                });
                                urlsToSend.push({ url: dataUrl, assetId: aid });
                            }
                        } catch {}
                    }
                    if (!urlsToSend.length) {
                        const mainUrl = await resolveHistoryItemUrl(item);
                        if (mainUrl) urlsToSend.push({ url: mainUrl, assetId: aid });
                    }
                }
                const prompt = (item.prompt || (item as { positivePrompt?: string }).positivePrompt || '').trim() || undefined;
                for (let i = 0; i < urlsToSend.length; i++) {
                    let finalUrl: string;
                    try {
                        finalUrl = await materializeUrlForEagle(urlsToSend[i].url, urlsToSend[i].assetId);
                    } catch {
                        continue;
                    }
                    const dataMime = finalUrl.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase() || '';
                    let ext = item.type === 'video' ? 'mp4' : 'jpg';
                    if (dataMime === 'image/jpeg' || dataMime === 'image/jpg') ext = 'jpg';
                    else if (dataMime === 'image/png') ext = 'png';
                    else if (dataMime === 'image/webp') ext = 'webp';
                    else if (dataMime === 'image/gif') ext = 'gif';
                    else if (dataMime.startsWith('video/')) ext = dataMime.includes('webm') ? 'webm' : 'mp4';
                    else {
                        const pathExt = (finalUrl.split('?')[0] || '').match(/\.([a-z0-9]{2,5})$/i)?.[1];
                        if (pathExt) ext = pathExt.toLowerCase() === 'jpeg' ? 'jpg' : pathExt.toLowerCase();
                    }
                    eagleItems.push({
                        url: finalUrl,
                        name: `Generated-${item.id}${urlsToSend.length > 1 ? `-${i + 1}` : ''}.${ext}`,
                        annotation: prompt,
                    });
                }
            }

            if (eagleItems.length === 0) {
                (toastError || alert)('无法解析素材地址（请确认本地缓存有效）');
                hideEagleImportProgress();
                return;
            }

            const EAGLE_UPLOAD_BATCH = 3;
            let uploaded = 0;
            for (let i = 0; i < eagleItems.length; i += EAGLE_UPLOAD_BATCH) {
                const batch = eagleItems.slice(i, i + EAGLE_UPLOAD_BATCH);
                setEagleImportProgress({
                    visible: true,
                    progress: 72 + Math.round((uploaded / eagleItems.length) * 26),
                    status: `正在导入 Eagle (${uploaded}/${eagleItems.length})…`,
                });
                await yieldToUi();
                await addItemsToEagle(batch);
                uploaded += batch.length;
                setEagleImportProgress({
                    visible: true,
                    progress: 72 + Math.round((uploaded / eagleItems.length) * 26),
                    status: `正在导入 Eagle (${uploaded}/${eagleItems.length})…`,
                });
                await yieldToUi();
            }

            setEagleImportProgress({
                visible: true,
                progress: 100,
                status: `已导入 ${eagleItems.length} 个素材`,
            });
            (toastSuccess || alert)(`已导入 ${eagleItems.length} 个素材到 Eagle`);
            window.setTimeout(() => hideEagleImportProgress(), 600);
        } catch (e) {
            hideEagleImportProgress();
            (toastError || alert)(e instanceof Error ? e.message : '导入 Eagle 失败');
        }
    };

    /** 打开全局灯箱（原图/原视频 + 滚轮缩放 + 左键拖动），与生成历史一致 */
    const openInLightbox = useCallback(async (item: HistoryItem, mjIndex?: number) => {
        const currentMjIndex = mjIndex ?? item.selectedMjImageIndex ?? 0;
        if (isGlobalOssUploadEnabled()) {
            try {
                const { hydrateGlobalOssUploadDedupFromSqlite } = await import(
                    '../../utils/globalOssUploadDedup'
                );
                await hydrateGlobalOssUploadDedupFromSqlite();
            } catch {
                /* 继续走画布节点恢复 */
            }
            // 刷新后无切图节点：先靠 mjThumbnails dedup 自愈四槽 images/
            item = healHistoryMjImagesFromStoredThumbs({
                ...item,
                selectedMjImageIndex: currentMjIndex,
                _globalOssUrlOnly: true,
                ossUploaded: true,
            });
            // 刷新后批量管理拿到的可能是 SQLite 旧记录：再用画布上传节点恢复 images/，
            // 再在必要时冷读 OSS 权威记录。全局 OSS 模式绝不能退回本地缓存提示。
            item = applyCanvasOssRemoteHealToHistoryItem(item, nodes);
            if (!historyItemHasDistinctMjOssOriginals(item)) {
                const resolved = await resolveHistoryGlobalOssLightboxUrl(item, nodes);
                if (resolved) {
                    item = healHistoryMjImagesFromStoredThumbs({
                        ...resolved.item,
                        selectedMjImageIndex: currentMjIndex,
                        _globalOssUrlOnly: true,
                        ossUploaded: true,
                    });
                }
            }
            // 自愈成功后写回目录与 App 历史，避免下次再失败
            if (historyItemHasDistinctMjOssOriginals(item)) {
                onSetHistory((prev) => {
                    const next = prev.map((h) =>
                        String(h.id) === String(item.id) ? { ...h, ...item } : h,
                    );
                    void import('../../utils/historyPersistence')
                        .then(({ persistHistoryToStorage }) =>
                            persistHistoryToStorage(next, { force: true }),
                        )
                        .catch(() => {});
                    return next;
                });
                setCatalog((prev) =>
                    prev.map((h) => (String(h.id) === String(item.id) ? { ...h, ...item } : h)),
                );
            }
        }
        const resolvedMj = resolvedMjUrls[item.id] || [];
        const ossOnly =
            isGlobalOssUploadEnabled() ||
            item._globalOssUrlOnly ||
            historyItemSkipsLocalAssetRestore(item);
        // resolvedMjUrls 是列表封面（可能为本地 preview / thumbnails），不能拿来当灯箱原图。
        // OSS 模式严格按槽位从 mjImages / dedup 取 images/。
        const slotOriginals =
            item.mjImages?.map((u, idx) => {
                const picked = pickHistoryMjSlotOriginalUrl(item, idx);
                if (ossOnly) {
                    // 刷新后常见：mjImages 已是 images/ 但带软参；剥参后再认
                    return (
                        picked ||
                        (u && isOssPublicHttpUrl(u)
                            ? resolveGlobalOssThumbnailToOriginalUrl(u) ||
                              ( /\/thumbnails\//i.test(u) || /-list\.webp(?:$|\?)/i.test(u)
                                    ? ''
                                    : u.split('?')[0])
                            : '') ||
                        ''
                    );
                }
                return picked || u || '';
            }) || [];
        const mjUrls = ossOnly
            ? slotOriginals
            : slotOriginals.some(Boolean)
              ? slotOriginals.map((u, idx) => u || resolvedMj[idx] || '')
              : resolvedMj;

        let url = '';
        if (mjUrls && mjUrls.length > 1) {
            const idx = currentMjIndex;
            url = mjUrls[idx] ?? mjUrls.find(Boolean) ?? '';
        } else if (item.type === 'video') {
            const play = pickBatchDisplayUrl(
                item,
                resolvedMainUrls[item.id],
                item.url && !item.url.startsWith('blob:') ? item.url : undefined,
            );
            const resolved = play || (await resolveHistoryItemUrl(item));
            url = resolved ? getVideoDisplayUrl(resolved) || resolved : '';
        } else {
            url =
                pickBatchDisplayUrl(
                    item,
                    resolvedMainUrls[item.id],
                    item.url && !item.url.startsWith('blob:') ? item.url : undefined,
                ) || (await resolveHistoryItemUrl(item));
        }

        if (!url) {
            (toastError || alert)(
                ossOnly
                    ? '无法加载 OSS 原图，请检查对应原图 URL 是否仍然有效'
                    : '无法加载原图，请确认本地缓存有效',
            );
            return;
        }

        const ossRemote =
            (mjUrls && mjUrls.length > 1
                ? mjUrls[currentMjIndex] || mjUrls.find(Boolean)
                : undefined) ||
            item._ossRemoteUrl ||
            item.originalUrl ||
            pickHistoryOssOriginalUrl(item) ||
            undefined;

        // 只测量本次可见缩略图；网格、列表、MJ 分图和详情共用灯箱过渡。
        const source = document.querySelector(`[data-batch-preview-id="${CSS.escape(item.id)}"]`)
            || document.querySelector(`[data-batch-asset-id="${CSS.escape(item.id)}"]`);
        const media = source?.querySelector<HTMLImageElement>(`[data-mj-index="${currentMjIndex}"] img, img[data-mj-index="${currentMjIndex}"]`)
            || source?.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
        const src = media instanceof HTMLImageElement ? media.currentSrc || media.src
            : media instanceof HTMLVideoElement ? media.poster : '';
        const box = media?.getBoundingClientRect();
        let rect = box && { left: box.left, top: box.top, width: box.width, height: box.height };
        if (rect && media instanceof HTMLImageElement && media.naturalWidth > 0
            && source?.hasAttribute('data-batch-preview-id')) {
            const scale = Math.min(rect.width / media.naturalWidth, rect.height / media.naturalHeight);
            const width = media.naturalWidth * scale;
            const height = media.naturalHeight * scale;
            rect = { left: rect.left + (rect.width - width) / 2, top: rect.top + (rect.height - height) / 2, width, height };
        }
        stashUploadLightboxMotion(item.id, src && rect && rect.width > 2 && rect.height > 2
            && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? {
                nodeId: `batch-${item.id}`, src, backdropBlur: false,
                rect,
            } : null);

        onSetLightboxItem({
            ...item,
            url,
            originalUrl: url,
            _ossRemoteUrl: ossRemote || item._ossRemoteUrl,
            _globalOssUrlOnly: ossOnly ? true : item._globalOssUrlOnly,
            ossUploaded: item.ossUploaded,
            _assetId: ossOnly ? undefined : item._assetId || item.id,
            preferDisplayUrls: ossOnly ? true : undefined,
            mjImages: mjUrls && mjUrls.length > 1 ? mjUrls : item.mjImages,
            selectedMjImageIndex:
                currentMjIndex,
        });
        onSetLightboxOpen(true);
    }, [
        resolvedMjUrls,
        resolvedMainUrls,
        nodes,
        onSetHistory,
        onSetLightboxItem,
        onSetLightboxOpen,
        toastError,
    ]);
    const openInLightboxRef = useRef(openInLightbox);
    openInLightboxRef.current = openInLightbox;

    // 传给网格/卡片的稳定回调：任意条目解析完成不会导致 100+ 卡片全量失效重渲染
    const handleOpenInLightboxStable = useCallback((item: HistoryItem, mjIndex?: number) => {
        void openInLightboxRef.current(item, mjIndex);
    }, []);

    const handleThumbnailDoubleClick = useCallback((item: HistoryItem) => {
        void openInLightboxRef.current(item);
    }, []);

    // 悬停素材框时按空格打开灯箱（无需点击）；否则回退到当前选中项（与 Eagle 一致）
    useEffect(() => {
        if (!isOpen || !bodyReady) return;
        const onPointerMove = (e: PointerEvent) => {
            pointerPosRef.current = { x: e.clientX, y: e.clientY };
        };
        const resolveHoverTarget = (): { id: string | null; mjIndex?: number } => {
            const { x, y } = pointerPosRef.current;
            const hit = document.elementFromPoint(x, y) as HTMLElement | null;
            const host = hit?.closest?.('[data-batch-asset-id]') as HTMLElement | null;
            const id = host?.getAttribute('data-batch-asset-id') || null;
            const quadrant = hit?.closest?.('[data-mj-index]') as HTMLElement | null;
            const rawIdx = quadrant?.getAttribute('data-mj-index');
            const mjIndex =
                rawIdx != null && rawIdx !== '' && Number.isFinite(Number(rawIdx))
                    ? Number(rawIdx)
                    : undefined;
            return { id, mjIndex };
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                if (document.querySelector('.sketch-lightbox-overlay, .sketch-material-detail-overlay')) return;
                const target = e.target as HTMLElement | null;
                if (
                    target &&
                    (target.tagName === 'INPUT' ||
                        target.tagName === 'TEXTAREA' ||
                        target.tagName === 'SELECT' ||
                        target.isContentEditable)
                ) {
                    return;
                }
                e.preventDefault();
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
                return;
            }
            if (e.code !== 'Space' && e.key !== ' ') return;
            if (e.repeat || e.defaultPrevented || document.querySelector('.sketch-lightbox-overlay, .sketch-material-detail-overlay')) return;
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === 'INPUT' ||
                    target.tagName === 'BUTTON' ||
                    target.tagName === 'SELECT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.isContentEditable)
            ) {
                return;
            }
            const hover = resolveHoverTarget();
            const focusId =
                hover.id ||
                actionTargetId ||
                (batchSelectedIds.size === 1 ? [...batchSelectedIds][0] : null);
            if (!focusId) return;
            e.preventDefault();
            const item =
                filteredHistory.find((h) => String(h.id) === String(focusId)) ||
                catalog.find((h) => String(h.id) === String(focusId));
            if (item) void openInLightboxRef.current(item, hover.mjIndex);
        };
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [
        isOpen,
        bodyReady,
        actionTargetId,
        batchSelectedIds,
        filteredHistory,
        catalog,
    ]);

    const detailIndex = useMemo(
        () => (detailItem ? filteredHistory.findIndex((h) => String(h.id) === String(detailItem.id)) : -1),
        [detailItem, filteredHistory],
    );
    const hasPrevDetail = detailIndex > 0;
    const hasNextDetail = detailIndex >= 0 && detailIndex < filteredHistory.length - 1;
    const goDetailByOffset = useCallback((offset: number) => {
        if (detailIndex < 0) return;
        const next = filteredHistory[detailIndex + offset];
        if (next) setDetailItem(next);
    }, [detailIndex, filteredHistory]);

    useEffect(() => {
        if (!isOpen || !detailItem) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (document.querySelector('.sketch-lightbox-overlay')) return;
            if (e.key === 'Escape') {
                e.stopPropagation();
                setDetailItem(null);
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goDetailByOffset(-1);
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                goDetailByOffset(1);
            } else if ((e.code === 'Space' || e.key === ' ') && !e.repeat) {
                const target = e.target as HTMLElement | null;
                if (
                    target &&
                    (target.tagName === 'INPUT' ||
                        target.tagName === 'TEXTAREA' ||
                        target.tagName === 'SELECT' ||
                        target.tagName === 'BUTTON' ||
                        target.tagName === 'VIDEO' ||
                        target.tagName === 'AUDIO' ||
                        target.isContentEditable)
                ) {
                    return;
                }
                e.preventDefault();
                void openInLightboxRef.current(detailItem);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, detailItem, goDetailByOffset]);

    if (!isOpen) return null;

    const densityMetrics = MATERIAL_DENSITY_METRICS[density];
    const activeFilterCount = Number(!!modelFilter) + Number(!!timeFilter) + Number(!!ratioFilter);
    const hasActiveBanner =
        sidebarNav !== 'all' ||
        catalogError ||
        activeFilterCount > 0 ||
        !!librarySearch.trim();
    const visibleModels = modelsExpanded ? sidebarCounts.models : sidebarCounts.models.slice(0, 6);
    const hasMoreModels = sidebarCounts.models.length > 6;

    const handleClearAllFilters = () => {
        setSidebarNav('all');
        setModelFilter('');
        setTimeFilter(0);
        setRatioFilter('');
        setLibrarySearch('');
    };

    const handleDeleteSelected = async () => {
        if (catalogIncomplete || batchSelectedIds.size === 0) return;
        const toDelete = catalog.filter((h) => batchSelectedIds.has(h.id));
        const ids = new Set(toDelete.map((h) => String(h.id)));
        const { addDeletedHistoryIds, addDeletedHistoryUrls, persistHistoryToStorage } =
            await import('../../utils/historyPersistence');
        addDeletedHistoryIds(ids);
        addDeletedHistoryUrls(toDelete);
        void import('../../utils/historyOssBackup').then(({ removeHistoryItemsFromOssManifest }) =>
            removeHistoryItemsFromOssManifest([...ids])
        );
        setCatalog((prev) => prev.filter((h) => !ids.has(String(h.id))));
        onSetHistory((prev) => {
            const next = prev.filter((h) => !ids.has(String(h.id)));
            void persistHistoryToStorage(next);
            return next;
        });
        onSetBatchSelectedIds(new Set());
        setActionTargetId(null);
        void deleteCachesForHistoryItems(toDelete).catch((err) => {
            console.warn('[BatchManageModal] 批量删除缓存失败:', err);
        });
    };

    const renderMoreMenu = (upwards = false) => (
        <div className="sketch-assets-more-wrap" ref={moreMenuRef}>
            <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="sketch-assets-btn sketch-assets-btn-icon"
                title={tUi("更多操作")}
                aria-label={tUi("更多操作")}
                aria-expanded={moreMenuOpen}
            >
                <MoreHorizontal size={15} />
            </button>
            {moreMenuOpen && (
                <div className={`sketch-assets-more-menu${upwards ? ' is-upwards' : ''}`}>
                    <button
                        type="button"
                        disabled={catalogIncomplete}
                        className="sketch-assets-more-item"
                        onClick={() => {
                            const allFilteredIds = filteredHistory.map((h) => h.id);
                            const allSelected =
                                allFilteredIds.length > 0 &&
                                allFilteredIds.every((id) => batchSelectedIds.has(id));
                            if (allSelected) {
                                onSetBatchSelectedIds(new Set());
                                setActionTargetId(null);
                            } else {
                                onSetBatchSelectedIds(new Set(allFilteredIds));
                            }
                            setMoreMenuOpen(false);
                        }}
                    >
                        {filteredHistory.length > 0 &&
                        filteredHistory.every((h) => batchSelectedIds.has(h.id))
                            ? tUi("取消全选")
                            : tUi("全选")}
                    </button>
                    {batchSelectedIds.size === 0 && <>
                        <button type="button" className="sketch-assets-more-item" disabled={catalogIncomplete || canvasSending || !onSendHistoryItemsToCanvas || filteredHistory.length === 0} onClick={() => { setMoreMenuOpen(false); handleSendCurrentToCanvas(); }}>{tUi('将当前筛选内容发送到画布')}</button>
                        <button type="button" className="sketch-assets-more-item" disabled={catalogIncomplete || eagleImportProgress.visible} onClick={() => { setMoreMenuOpen(false); void handleEagleBulkImport(); }}>{tUi('导入到 Eagle')}</button>
                    </>}
                    <button
                        type="button"
                        disabled={catalogIncomplete}
                        className="sketch-assets-more-item sketch-assets-more-item-danger"
                        onClick={async () => {
                            setMoreMenuOpen(false);
                            const itemsToClear = [...sortedHistory];
                            const {
                                clearHistoryStorageMode,
                                addDeletedHistoryUrls,
                                persistHistoryToStorage,
                            } = await import('../../utils/historyPersistence');
                            const clearedIds = await clearHistoryStorageMode();
                            const idSet = new Set([
                                ...clearedIds.map(String),
                                ...itemsToClear.map((h) => String(h.id)),
                            ]);
                            if (idSet.size === 0) return;
                            if (itemsToClear.length > 0) {
                                addDeletedHistoryUrls(itemsToClear);
                            }
                            setCatalog([]);
                            onSetHistory((prev) => {
                                const next = prev.filter((h) => !idSet.has(String(h.id)));
                                void persistHistoryToStorage(next);
                                return next;
                            });
                            onSetBatchSelectedIds(new Set());
                            setActionTargetId(null);
                            setBrokenImageIds(new Set());
                            setResolvedMainUrls({});
                            setResolvedPosterUrls({});
                            setResolvedMjUrls({});
                            setResolvedAudioUrls({});
                            setLocalCachedItemIds(new Set());
                            toastSuccess?.('已清空画布历史记录，本地缓存和 OSS 素材已保留');
                        }}
                    >
                        {tUi("清空全部")}</button>
                    <button
                        type="button"
                        disabled={catalogIncomplete}
                        className="sketch-assets-more-item sketch-assets-more-item-danger"
                        onClick={() => {
                            setMoreMenuOpen(false);
                            void (async () => {
                                const {
                                    deleteFailedHistoryByStorageMode,
                                    addDeletedHistoryIds,
                                    addDeletedHistoryUrls,
                                    persistHistoryToStorage,
                                } = await import('../../utils/historyPersistence');
                                const sqlFailedIds = await deleteFailedHistoryByStorageMode();
                                const localFailed = catalog.filter(
                                    (h) =>
                                        h.status === 'failed' ||
                                        brokenImageIds.has(h.id) ||
                                        !!(h.errorMsg && String(h.errorMsg).trim()),
                                );
                                const failedIdSet = new Set([
                                    ...sqlFailedIds.map(String),
                                    ...localFailed.map((h) => String(h.id)),
                                ]);
                                if (failedIdSet.size === 0) return;
                                const failedItems = catalog.filter((h) =>
                                    failedIdSet.has(String(h.id)),
                                );
                                addDeletedHistoryIds(failedIdSet);
                                if (failedItems.length > 0) {
                                    addDeletedHistoryUrls(failedItems);
                                }
                                void import('../../utils/historyOssBackup').then(
                                    ({ removeHistoryItemsFromOssManifest }) =>
                                        removeHistoryItemsFromOssManifest([...failedIdSet]),
                                );
                                setCatalog((prev) =>
                                    prev.filter((h) => !failedIdSet.has(String(h.id))),
                                );
                                onSetHistory((prev) => {
                                    const next = prev.filter(
                                        (h) => !failedIdSet.has(String(h.id)),
                                    );
                                    void persistHistoryToStorage(next);
                                    return next;
                                });
                                if (failedItems.length > 0) {
                                    void deleteCachesForHistoryItems(failedItems).catch((err) => {
                                        console.warn(
                                            '[BatchManageModal] 删除失败项缓存失败:',
                                            err,
                                        );
                                    });
                                }
                                onSetBatchSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    for (const id of failedIdSet) next.delete(id);
                                    return next;
                                });
                                setBrokenImageIds(new Set());
                            })();
                        }}
                    >
                        {tUi("删除失败")}</button>
                </div>
            )}
        </div>
    );

    return (
        <>
        <ArtisticProgress
            visible={eagleImportProgress.visible}
            progress={eagleImportProgress.progress}
            status={eagleImportProgress.status}
            type="import"
            isDark={isDark}
        />
        <ArtisticProgress
            visible={downloadProgress.visible}
            progress={downloadProgress.progress}
            status={downloadProgress.status}
            type="export"
            isDark={isDark}
            onCancel={() => {
                downloadCancelRef.current = true;
                setDownloadProgress((prev) => ({ ...prev, status: '正在取消…' }));
            }}
        />
        <div
            className="studio-materials-page"
        >
            <div
                className={`sketch-assets-modal sketch-assets-lib studio-materials-library${isDark ? ' sketch-assets-modal-dark' : ''}${batchSelectedIds.size > 0 ? ' has-selection' : ''}`}
                style={{
                    '--materials-card-min': `${densityMetrics.gridMin}px`,
                    '--materials-card-gap': `${densityMetrics.gap}px`,
                    '--materials-card-radius': `${densityMetrics.radius}px`,
                } as React.CSSProperties}
            >
                <header className="studio-materials-heading">
                    {workspaceTabs}
                    <div className="sketch-assets-lib-search sketch-assets-lib-search-top">
                        <Search size={13} className="studio-materials-search-icon" />
                        <input
                            ref={searchInputRef}
                            value={librarySearch}
                            onChange={(e) => setLibrarySearch(e.target.value)}
                            placeholder={visualSearch.enabled ? tUi('描述你要找的画面…') : tUi("搜索提示词、模型或文件名…")}
                            title={visualSearch.enabled ? tUi('例如：蓝色飞龙展开翅膀') : tUi("搜索素材、提示词或模型（按 / 聚焦）")}
                            aria-label={tUi("搜索素材")}
                        />
                        {librarySearch ? (
                            <button
                                type="button"
                                className="studio-materials-search-clear"
                                aria-label={tUi("清空搜索")}
                                onClick={() => { setLibrarySearch(''); searchInputRef.current?.focus(); }}
                            >
                                <X size={12} />
                            </button>
                        ) : (
                            <kbd className="studio-materials-search-kbd" aria-hidden>/</kbd>
                        )}
                        <span className="studio-materials-search-divider" aria-hidden />
                        <MaterialSearchMode search={visualSearch} isDark={isDark} />
                    </div>

                    <div className="studio-materials-header-actions">
                        <button
                            type="button"
                            onClick={() => {
                                if (!isGlobalOssUploadEnabled()) {
                                    setThumbnailsRefreshTrigger((v) => v + 1);
                                }
                            }}
                            className="sketch-assets-btn sketch-assets-btn-icon studio-materials-refresh"
                            title={tUi("刷新缩略图")}
                            aria-label={tUi("刷新缩略图")}
                        >
                            <RefreshCw size={14} />
                        </button>
                        {batchSelectedIds.size === 0 && renderMoreMenu(false)}
                    </div>
                </header>

                <div className="sketch-assets-lib-shell">
                    <aside className="sketch-assets-lib-sidebar">
                        <div className="sketch-assets-lib-section">
                            <div className="sketch-assets-lib-section-head">{tUi("资产库")}</div>
                            <div className="sketch-assets-lib-nav">
                                <button
                                    type="button"
                                    className={`sketch-assets-lib-nav-item${sidebarNav === 'all' ? ' active' : ''}`}
                                    onClick={() => setSidebarNav('all')}
                                >
                                    <Layers size={14} strokeWidth={1.75} />
                                    <span className="lib-nav-label">{tUi("全部素材")}</span>
                                    <span className="lib-nav-count">{sidebarCounts.all}</span>
                                </button>
                                <button
                                    type="button"
                                    className={`sketch-assets-lib-nav-item${sidebarNav === 'favorites' ? ' active' : ''}`}
                                    onClick={() => setSidebarNav('favorites')}
                                >
                                    <Star size={14} strokeWidth={1.75} />
                                    <span className="lib-nav-label">{tUi("收藏")}</span>
                                    <span className="lib-nav-count">{sidebarCounts.favorites}</span>
                                </button>
                                <button
                                    type="button"
                                    className={`sketch-assets-lib-nav-item${sidebarNav === 'recent7' ? ' active' : ''}`}
                                    onClick={() => setSidebarNav('recent7')}
                                >
                                    <Clock size={14} strokeWidth={1.75} />
                                    <span className="lib-nav-label">{tUi("最近 7 天")}</span>
                                    <span className="lib-nav-count">{sidebarCounts.recent7}</span>
                                </button>
                                <button
                                    type="button"
                                    className={`sketch-assets-lib-nav-item${sidebarNav === 'failed' ? ' active' : ''}`}
                                    onClick={() => setSidebarNav('failed')}
                                >
                                    <AlertCircle size={14} strokeWidth={1.75} />
                                    <span className="lib-nav-label">{tUi("生成失败")}</span>
                                    <span className={`lib-nav-count${sidebarCounts.failed > 0 ? ' is-alert' : ''}`}>{sidebarCounts.failed}</span>
                                </button>
                            </div>
                        </div>

                        {sidebarCounts.models.length > 0 && (
                            <div className={`sketch-assets-lib-section sketch-assets-lib-models${modelsExpanded ? ' is-expanded' : ''}`}>
                                <div className="sketch-assets-lib-section-head">
                                    <span>{tUi("模型")}</span>
                                    {modelFilter && (
                                        <button
                                            type="button"
                                            className="studio-materials-section-clear"
                                            onClick={() => setModelFilter('')}
                                        >
                                            {tUi("重置")}
                                        </button>
                                    )}
                                </div>
                                <div className="sketch-assets-lib-nav minimal-scrollbar">
                                    {visibleModels.map((m) => {
                                        const active = modelFilter === m.name;
                                        return (
                                            <button
                                                key={m.name}
                                                type="button"
                                                className={`sketch-assets-lib-nav-item${active ? ' active' : ''}`}
                                                title={m.name}
                                                onClick={() => setModelFilter(active ? '' : m.name)}
                                            >
                                                <span className="lib-nav-label">{m.name}</span>
                                                <span className="lib-nav-count">{m.count}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                                {hasMoreModels && (
                                    <button
                                        type="button"
                                        className="studio-materials-model-toggle"
                                        aria-expanded={modelsExpanded}
                                        onClick={() => setModelsExpanded((v) => !v)}
                                    >
                                        <span>{modelsExpanded ? tUi('收起') : tUi('展开全部 {0} 个', sidebarCounts.models.length)}</span>
                                        <ChevronDown size={13} />
                                    </button>
                                )}
                            </div>
                        )}

                        <div className="studio-materials-sidebar-hints" aria-hidden>
                            <span><kbd>Space</kbd> {tUi("预览")}</span>
                            <span><kbd>Shift</kbd> {tUi("连选")}</span>
                            <span><kbd>/</kbd> {tUi("搜索")}</span>
                        </div>
                    </aside>

                    <div className="sketch-assets-lib-main">
                    <MaterialSearchControls search={visualSearch} />
                <div className="sketch-assets-lib-topbar">
                    <div className="sketch-assets-lib-type-counts" role="tablist" aria-label={tUi("素材类型")}>
                        <button
                            type="button"
                            role="tab"
                            className={`sketch-assets-lib-count-chip${mediaTypeFilter === 'all' ? ' active' : ''}`}
                            aria-selected={mediaTypeFilter === 'all'}
                            onClick={() => setMediaTypeFilter('all')}
                        >
                            {tUi("全部")} <span>{mediaCounts.all}</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            className={`sketch-assets-lib-count-chip${mediaTypeFilter === 'image' ? ' active' : ''}`}
                            aria-selected={mediaTypeFilter === 'image'}
                            onClick={() => setMediaTypeFilter('image')}
                            title={tUi("图片")}
                        >
                            <ImageIcon size={13} strokeWidth={1.75} />
                            {tUi("图片")} <span>{mediaCounts.image}</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            className={`sketch-assets-lib-count-chip${mediaTypeFilter === 'video' ? ' active' : ''}`}
                            aria-selected={mediaTypeFilter === 'video'}
                            onClick={() => setMediaTypeFilter('video')}
                            title={tUi("视频")}
                        >
                            <Video size={13} strokeWidth={1.75} />
                            {tUi("视频")} <span>{mediaCounts.video}</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            className={`sketch-assets-lib-count-chip${mediaTypeFilter === 'audio' ? ' active' : ''}`}
                            aria-selected={mediaTypeFilter === 'audio'}
                            onClick={() => setMediaTypeFilter('audio')}
                            title={tUi("音频")}
                        >
                            <Music size={13} strokeWidth={1.75} />
                            {tUi("音频")} <span>{mediaCounts.audio}</span>
                        </button>
                    </div>

                    <div className="sketch-assets-lib-topbar-mid">
                        <span className={`studio-materials-live-status${catalogLoading ? ' is-loading' : ''}`} role="status">
                            {catalogLoading && <i className="studio-materials-live-dot" aria-hidden />}
                            {catalogLoading
                                ? tUi('加载中 {0}', catalog.length)
                                : catalogError
                                ? tUi('目录未完成')
                                : tUi('{0} 项', filteredHistory.length)}
                            {librarySearch !== deferredSearch && ` · ${tUi('搜索中')}`}
                        </span>
                        <div className="studio-materials-filter-wrap" ref={filtersRef}>
                            <button type="button" className={`sketch-assets-btn studio-materials-filter-button${activeFilterCount ? ' active' : ''}`} aria-expanded={filtersOpen} aria-label={tUi('筛选素材')} onClick={() => setFiltersOpen(v => !v)}>
                                <SlidersHorizontal size={13} strokeWidth={1.75} />
                                <span>{tUi('筛选')}</span>
                                {!!activeFilterCount && <em className="studio-materials-filter-count">{activeFilterCount}</em>}
                            </button>
                            {filtersOpen && <div className="studio-materials-filters" role="dialog" aria-label={tUi('素材筛选')}>
                                <div className="studio-materials-filter-heading"><span>{tUi('筛选')}</span><button type="button" aria-label={tUi('关闭筛选')} onClick={() => setFiltersOpen(false)}><X size={14} /></button></div>
                                <label>{tUi('模型')}<RoundedSelect isDark={isDark} aria-label={tUi('筛选模型')} value={modelFilter} onValueChange={selectedValue => setModelFilter(selectedValue)}>
                                    <option value="">{tUi('全部模型')}</option>
                                    {modelFilter && !sidebarCounts.models.some(m => m.name === modelFilter) && <option value={modelFilter}>{modelFilter}</option>}
                                    {sidebarCounts.models.map(m => <option key={m.name} value={m.name}>{m.name} · {m.count}</option>)}
                                </RoundedSelect></label>
                                <label>{tUi('时间')}<RoundedSelect isDark={isDark} aria-label={tUi('筛选时间')} value={timeFilter} onValueChange={selectedValue => setTimeFilter(Number(selectedValue))}>
                                    <option value={0}>{tUi('全部时间')}</option>
                                    {[7, 30, 90].map(days => <option key={days} value={days}>{tUi('最近 {0} 天', days)}</option>)}
                                </RoundedSelect></label>
                                <label>{tUi('比例')}<RoundedSelect isDark={isDark} aria-label={tUi('筛选比例')} value={ratioFilter} onValueChange={selectedValue => setRatioFilter(selectedValue)}>
                                    <option value="">{tUi('全部比例')}</option>
                                    {['21:9', '16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16'].map(ratio => <option key={ratio}>{ratio}</option>)}
                                </RoundedSelect></label>
                                <button type="button" className="studio-materials-filter-reset" onClick={() => { setModelFilter(''); setTimeFilter(0); setRatioFilter(''); }}>{tUi('清除筛选')}</button>
                            </div>}
                        </div>
                        <button
                            type="button"
                            className="sketch-assets-lib-chip"
                            title={dateSortDir === 'desc' ? tUi("最新在前，点击切换为最早在前") : tUi("最早在前，点击切换为最新在前")}
                            aria-label={tUi("切换日期排序")}
                            onClick={() => setDateSortDir((v) => v === 'desc' ? 'asc' : 'desc')}
                        >
                            {dateSortDir === 'desc' ? <ArrowDownWideNarrow size={14} strokeWidth={1.75} /> : <ArrowUpNarrowWide size={14} strokeWidth={1.75} />}
                        </button>
                        <button
                            type="button"
                            className={`sketch-assets-lib-chip${dateLayering ? ' active' : ''}`}
                            onClick={() => setDateLayering((v) => !v)}
                            title={tUi("按日期分组展示")}
                            aria-label={tUi("按日期分组")}
                            aria-pressed={dateLayering}
                        >
                            <CalendarDays size={13} strokeWidth={1.75} />
                        </button>
                        {assetsViewMode !== 'list' && (
                            <div className="sketch-assets-view-toggle studio-materials-density-toggle" role="group" aria-label={tUi("卡片密度")}>
                                <button
                                    type="button"
                                    className={`sketch-assets-view-btn${density === 'compact' ? ' active' : ''}`}
                                    title={tUi("紧凑视图")}
                                    aria-label={tUi("紧凑视图")}
                                    aria-pressed={density === 'compact'}
                                    onClick={() => setDensity('compact')}
                                >
                                    <Grid3x3 size={13} strokeWidth={1.75} />
                                </button>
                                <button
                                    type="button"
                                    className={`sketch-assets-view-btn${density === 'normal' ? ' active' : ''}`}
                                    title={tUi("标准视图")}
                                    aria-label={tUi("标准视图")}
                                    aria-pressed={density === 'normal'}
                                    onClick={() => setDensity('normal')}
                                >
                                    <Grid2x2 size={13} strokeWidth={1.75} />
                                </button>
                                <button
                                    type="button"
                                    className={`sketch-assets-view-btn${density === 'large' ? ' active' : ''}`}
                                    title={tUi("舒展视图")}
                                    aria-label={tUi("舒展视图")}
                                    aria-pressed={density === 'large'}
                                    onClick={() => setDensity('large')}
                                >
                                    <Square size={12} strokeWidth={1.75} />
                                </button>
                            </div>
                        )}
                        <div className="sketch-assets-view-toggle" role="group" aria-label={tUi("视图模式")}>
                            <button
                                type="button"
                                className={`sketch-assets-view-btn${assetsViewMode === 'waterfall' ? ' active' : ''}`}
                                title={tUi("瀑布流视图")}
                                aria-label={tUi("瀑布流视图")}
                                aria-pressed={assetsViewMode === 'waterfall'}
                                onClick={() => setAssetsViewMode('waterfall')}
                            >
                                <Columns3 size={13} strokeWidth={1.75} />
                            </button>
                            <button
                                type="button"
                                className={`sketch-assets-view-btn${assetsViewMode === 'grid' ? ' active' : ''}`}
                                title={tUi("网格视图")}
                                aria-label={tUi("网格视图")}
                                aria-pressed={assetsViewMode === 'grid'}
                                onClick={() => setAssetsViewMode('grid')}
                            >
                                <LayoutGrid size={13} strokeWidth={1.75} />
                            </button>
                            <button
                                type="button"
                                className={`sketch-assets-view-btn${assetsViewMode === 'list' ? ' active' : ''}`}
                                title={tUi("列表视图")}
                                aria-label={tUi("列表视图")}
                                aria-pressed={assetsViewMode === 'list'}
                                onClick={() => setAssetsViewMode('list')}
                            >
                                <List size={13} strokeWidth={1.75} />
                            </button>
                        </div>
                        <span className="studio-materials-toolbar-divider" aria-hidden />
                        <label className="sketch-assets-lib-select-mode" title={tUi("开启后显示勾选框，可批量多选；Shift 连续选中")}>
                            <span>{tUi("多选")}</span>
                            <button
                                type="button"
                                role="switch"
                                aria-label={tUi("多选素材")}
                                aria-checked={selectionMode}
                                className={`sketch-assets-lib-switch${selectionMode ? ' on' : ''}`}
                                onClick={() => setSelectionMode((v) => !v)}
                            >
                                <span className="sketch-assets-lib-switch-knob" />
                            </button>
                        </label>
                    </div>

                </div>
                {!bodyReady ? (
                    <div className="sketch-assets-lib-body-skeleton flex-1 min-h-[280px]" aria-hidden>
                        <div className="sketch-assets-lib-skel-grid">
                            {Array.from({ length: 12 }, (_, i) => (
                                <div key={i} className="sketch-assets-lib-skel-card" />
                            ))}
                        </div>
                    </div>
                ) : (
                <>
                {hasActiveBanner && (
                    <div className="sketch-assets-lib-status">
                        <div className="sketch-assets-lib-status-line">
                            {sidebarNav !== 'all' && (
                                <button type="button" className="studio-materials-filter-tag is-view" onClick={() => setSidebarNav('all')}>
                                    {sidebarLabel}<X size={11} />
                                </button>
                            )}
                            {catalogError && <button type="button" className="studio-materials-filter-tag is-error" onClick={() => void hydrateCatalog()}>{tUi('目录加载未完成 · 重试')}</button>}
                            {librarySearch.trim() && (
                                <button type="button" className="studio-materials-filter-tag" onClick={() => setLibrarySearch('')} title={librarySearch}>
                                    “{librarySearch.trim()}”<X size={11} />
                                </button>
                            )}
                            {modelFilter && <button type="button" className="studio-materials-filter-tag" onClick={() => setModelFilter('')} title={modelFilter}>{modelFilter}<X size={11} /></button>}
                            {!!timeFilter && <button type="button" className="studio-materials-filter-tag" onClick={() => setTimeFilter(0)}>{tUi('最近 {0} 天', timeFilter)}<X size={11} /></button>}
                            {ratioFilter && <button type="button" className="studio-materials-filter-tag" onClick={() => setRatioFilter('')}>{ratioFilter}<X size={11} /></button>}
                            {(activeFilterCount + Number(sidebarNav !== 'all') + Number(!!librarySearch.trim())) >= 2 && (
                                <button type="button" className="studio-materials-clear-all" onClick={handleClearAllFilters}>
                                    {tUi('清除全部')}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                <div
                    ref={gridWrapRef}
                    aria-busy={catalogLoading || librarySearch !== deferredSearch}
                    className={`sketch-assets-grid-wrap${assetsViewMode === 'list' ? ' is-list' : ''}`}
                >
                    {filteredHistory.length === 0 ? (
                        <div className="sketch-assets-empty">
                            <p>{catalogLoading ? tUi('正在加载素材…') : catalogError ? tUi('素材目录加载未完成，请重试') : visualSearch.active && visualSearch.waiting
                                ? tUi('正在寻找相似画面…')
                                : catalog.length === 0 ? tUi("暂无生成历史") : tUi("当前筛选下暂无素材")}</p>
                            {!catalogLoading && !catalogError && hasActiveBanner && catalog.length > 0 && (
                                <button type="button" className="studio-materials-empty-reset" onClick={handleClearAllFilters}>
                                    {tUi('重置筛选条件')}
                                </button>
                            )}
                        </div>
                    ) : assetsViewMode === 'list' ? (
                        <BatchManageVirtualList
                            items={filteredHistory}
                            isDark={isDark}
                            mediaLoadEnabled={isOpen}
                            density={density}
                            onScrollTopChange={handleGridScrollTop}
                            resolvedMainUrls={resolvedMainUrls}
                            resolvedPosterUrls={resolvedPosterUrls}
                            resolvedMjUrls={resolvedMjUrls}
                            batchSelectedIds={batchSelectedIds}
                            selectionMode={selectionMode}
                            onRequestResolve={requestResolveItem}
                            onSelectItem={handleSelectItem}
                            onThumbnailDoubleClick={handleThumbnailDoubleClick}
                            onOpenInLightbox={handleOpenInLightboxStable}
                            onSetDetailItem={setDetailItem}
                            onImageError={handleImageError}
                            resolveEpoch={resolveEpoch}
                            favoriteIds={favoriteIds}
                            onToggleFavorite={toggleFavorite}
                            onSendItemToCanvas={handleSendItemToCanvas}
                            onSendItemsToCanvas={catalogIncomplete ? undefined : handleSendItemsToCanvas}
                        />
                    ) : browseByDate && assetsViewMode === 'grid' ? (
                        <BatchManageDateGroupedGrid
                            items={filteredHistory}
                            isDark={isDark}
                            mediaLoadEnabled={isOpen}
                            density={density}
                            onScrollTopChange={handleGridScrollTop}
                            resolvedMainUrls={resolvedMainUrls}
                            resolvedPosterUrls={resolvedPosterUrls}
                            resolvedMjUrls={resolvedMjUrls}
                            batchSelectedIds={batchSelectedIds}
                            selectionMode={selectionMode}
                            onRequestResolve={requestResolveItem}
                            onSelectItem={handleSelectItem}
                            onThumbnailDoubleClick={handleThumbnailDoubleClick}
                            onOpenInLightbox={handleOpenInLightboxStable}
                            onSetDetailItem={setDetailItem}
                            onImageError={handleImageError}
                            resolveEpoch={resolveEpoch}
                            favoriteIds={favoriteIds}
                            onToggleFavorite={toggleFavorite}
                            onSendItemToCanvas={handleSendItemToCanvas}
                            onSendItemsToCanvas={catalogIncomplete ? undefined : handleSendItemsToCanvas}
                        />
                    ) : (
                        <BatchManageVirtualGrid
                            key={assetsViewMode}
                            waterfall={assetsViewMode === 'waterfall'}
                            dateLayering={browseByDate}
                            items={filteredHistory}
                            isDark={isDark}
                            mediaLoadEnabled={isOpen}
                            density={density}
                            onScrollTopChange={handleGridScrollTop}
                            resolvedMainUrls={resolvedMainUrls}
                            resolvedPosterUrls={resolvedPosterUrls}
                            resolvedMjUrls={resolvedMjUrls}
                            batchSelectedIds={batchSelectedIds}
                            selectionMode={selectionMode}
                            onRequestResolve={requestResolveItem}
                            onSelectItem={handleSelectItem}
                            onThumbnailDoubleClick={handleThumbnailDoubleClick}
                            onOpenInLightbox={handleOpenInLightboxStable}
                            onSetDetailItem={setDetailItem}
                            onImageError={handleImageError}
                            resolveEpoch={resolveEpoch}
                            favoriteIds={favoriteIds}
                            onToggleFavorite={toggleFavorite}
                            onSendItemToCanvas={handleSendItemToCanvas}
                            onSendItemsToCanvas={catalogIncomplete ? undefined : handleSendItemsToCanvas}
                        />
                    )}
                    {showBackToTop && (
                        <button
                            type="button"
                            className="studio-materials-backtop"
                            aria-label={tUi("回到顶部")}
                            title={tUi("回到顶部")}
                            onClick={() => gridWrapRef.current?.querySelector<HTMLElement>('[aria-label="素材列表"]')?.scrollTo({ top: 0, behavior: 'smooth' })}
                        >
                            <ArrowUp size={15} strokeWidth={1.9} />
                        </button>
                    )}
                </div>
                </>
                )}

                {batchSelectedIds.size > 0 && (
                    <div className="studio-materials-selection-dock" role="region" aria-label={tUi("批量操作")}>
                        <span className="studio-materials-selection-count" role="status">{tUi('已选 {0} 项', batchSelectedIds.size)}</span>
                        <span className="studio-materials-dock-divider" aria-hidden />
                        <button type="button" className="sketch-assets-btn" onClick={() => setFavoriteIds(prev => { const next = new Set(prev); batchSelectedIds.forEach(id => next.add(id)); writeFavoriteIds(next); return next; })}>
                            <Star size={13} />
                            <span>{tUi('收藏')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleDownloadSelected()}
                            disabled={catalogIncomplete || batchDownloading}
                            title={tUi("下载已选 {0} 项", batchSelectedIds.size)}
                            className="sketch-assets-btn"
                        >
                            <Download size={13} />
                            <span>{batchDownloading ? tUi("下载中…") : tUi("下载")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleSendCurrentToCanvas()}
                            disabled={catalogIncomplete || canvasSending || !onSendHistoryItemsToCanvas}
                            title={tUi("将已选 {0} 项发送到画布", batchSelectedIds.size)}
                            className="sketch-assets-btn studio-materials-dock-primary"
                        >
                            <Send size={13} />
                            <span>{canvasSending ? tUi("发送中…") : tUi("画布")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleEagleBulkImport()}
                            disabled={catalogIncomplete || eagleImportProgress.visible}
                            title={tUi("将已选 {0} 项导入 Eagle（支持图片和视频）", batchSelectedIds.size)}
                            className="sketch-assets-btn"
                        >
                            <ImagePlus size={13} />
                            <span>{eagleImportProgress.visible ? tUi("导入中…") : 'Eagle'}</span>
                        </button>
                        {renderMoreMenu(true)}
                        <button
                            type="button"
                            disabled={catalogIncomplete}
                            onClick={() => void handleDeleteSelected()}
                            className="sketch-assets-btn sketch-assets-btn-danger"
                            title={tUi('删除选中素材')}
                            aria-label={tUi('删除选中素材')}
                        >
                            <Trash2 size={13} />
                        </button>
                        <span className="studio-materials-dock-divider" aria-hidden />
                        <button
                            type="button"
                            className="sketch-assets-btn sketch-assets-btn-icon"
                            title={tUi('取消选择')}
                            aria-label={tUi('取消选择')}
                            onClick={() => { onSetBatchSelectedIds(new Set()); setActionTargetId(null); }}
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}
                    </div>
                </div>
            </div>

            {/* 素材详情弹窗 */}
            {bodyReady && detailItem && (() => {
                const detailTypeLabel =
                    detailItem.type === 'video' ? '视频' : detailItem.type === 'audio' ? '音频' : '图片';
                const formatLabel = guessMediaFormatLabel(detailItem);
                const sizeLabel =
                    detailItem.width && detailItem.height
                        ? `${detailItem.width} × ${detailItem.height}`
                        : detailItem.ratio || null;
                const showLocalStatus = shouldShowHistoryLocalCacheBadge(detailItem, {
                    isCachedLocally: localCachedItemIds.has(detailItem.id),
                    localResolvedUrl:
                        detailItem.type === 'video' ? resolvedMainUrls[detailItem.id] : undefined,
                    localResolvedThumbnail: resolvedPosterUrls[detailItem.id],
                });
                const showCloudStatus = shouldShowHistoryCloudBackupBadge(detailItem);
                const canDownload =
                    detailItem.type === 'image' ||
                    detailItem.type === 'video' ||
                    detailItem.type === 'audio' ||
                    (detailItem.mjImages?.length ?? 0) > 0;
                const detailPreferOss = isHistoryGlobalOssDisplay(detailItem);
                const mjPreviewUrls =
                    resolvedMjUrls[detailItem.id]?.length
                        ? resolvedMjUrls[detailItem.id]
                        : (detailItem.mjImages
                              ?.map((u) =>
                                  detailPreferOss ? (u && !u.startsWith('blob:') ? u : undefined) : pickLegacyBatchUrl(u),
                              )
                              .filter(Boolean) as string[]) ?? [];
                const detailPreviewUrl = ossDisplayUrl(
                    pickBatchDisplayUrl(
                        detailItem,
                        resolvedPosterUrls[detailItem.id],
                        resolvedMainUrls[detailItem.id],
                        detailPreferOss ? detailItem.thumbnailUrl : pickLegacyBatchUrl(detailItem.thumbnailUrl),
                        detailPreferOss
                            ? detailItem.url && !detailItem.url.startsWith('blob:')
                                ? detailItem.url
                                : undefined
                            : pickLegacyBatchUrl(detailItem.url),
                    )
                );
                const detailVideoPlayUrl = (() => {
                    const play = pickBatchDisplayUrl(
                        detailItem,
                        resolvedMainUrls[detailItem.id],
                        detailPreferOss
                            ? detailItem.url && !detailItem.url.startsWith('blob:')
                                ? detailItem.url
                                : undefined
                            : pickLegacyBatchUrl(detailItem.url),
                    );
                    return play ? getVideoDisplayUrl(play) || play : undefined;
                })();
                const detailVideoPoster = pickBatchDisplayUrl(
                    detailItem,
                    isLikelyImageDisplayUrl(resolvedPosterUrls[detailItem.id])
                        ? resolvedPosterUrls[detailItem.id]
                        : undefined,
                    detailPreferOss ? detailItem.thumbnailUrl : pickLegacyBatchUrl(detailItem.thumbnailUrl),
                    detailPreferOss ? detailItem.videoPosterUrl : pickLegacyBatchUrl(detailItem.videoPosterUrl),
                );

                const isDetailFav = favoriteIds.has(detailItem.id);
                const detailDownloadLabel =
                    detailItem.type === 'video'
                        ? tUi('下载视频')
                        : detailItem.type === 'audio'
                        ? tUi('下载音频')
                        : tUi('下载原图');
                const detailSummaryText = [detailTypeLabel, sizeLabel, formatLabel].filter(Boolean).join(' · ');
                const detailErrorText = detailItem.errorMsg && String(detailItem.errorMsg).trim();

                return createPortal(
                    <div
                        className="sketch-material-detail-overlay"
                        onClick={() => setDetailItem(null)}
                    >
                        <div
                            className={`sketch-material-detail-modal${
                                isDark ? ' sketch-material-detail-modal-dark' : ''
                            }`}
                            role="dialog"
                            aria-modal="true"
                            aria-label={tUi("素材详情")}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="sketch-material-detail-body">
                                <div className="sketch-material-detail-left">
                                    {detailIndex >= 0 && (
                                        <span className="sketch-material-stage-index" aria-live="polite">
                                            {detailIndex + 1} / {filteredHistory.length}
                                        </span>
                                    )}
                                    {hasPrevDetail && (
                                        <button
                                            type="button"
                                            className="sketch-material-detail-nav is-prev"
                                            onClick={() => goDetailByOffset(-1)}
                                            title={tUi("上一项 (←)")}
                                            aria-label={tUi("上一项")}
                                        >
                                            <ChevronLeft size={18} strokeWidth={1.75} />
                                        </button>
                                    )}
                                    {hasNextDetail && (
                                        <button
                                            type="button"
                                            className="sketch-material-detail-nav is-next"
                                            onClick={() => goDetailByOffset(1)}
                                            title={tUi("下一项 (→)")}
                                            aria-label={tUi("下一项")}
                                        >
                                            <ChevronRight size={18} strokeWidth={1.75} />
                                        </button>
                                    )}
                                    <div className="sketch-material-preview" data-batch-preview-id={detailItem.id}>
                                        <div
                                            className="sketch-material-preview-inner"
                                            onDoubleClick={() => {
                                                if (detailItem.type !== 'audio') void openInLightbox(detailItem);
                                            }}
                                        >
                                            {detailItem.type === 'video' ? (
                                                <video
                                                    src={detailVideoPlayUrl}
                                                    poster={detailVideoPoster}
                                                    className="sketch-material-preview-media"
                                                    controls
                                                />
                                            ) : detailItem.type === 'audio' ? (
                                                <div className="sketch-material-audio-stage">
                                                    <div className="sketch-material-audio-disc" aria-hidden>
                                                        <Music size={34} strokeWidth={1.5} />
                                                    </div>
                                                    <div className="sketch-material-audio-player">
                                                        <AudioPlayer
                                                            audioUrl={
                                                                resolvedAudioUrls[detailItem.id] ||
                                                                detailItem.audioUrl ||
                                                                detailItem.url
                                                            }
                                                            isDark={isDark}
                                                            title={detailItem.prompt || tUi("音频")}
                                                            initialDuration={detailItem.duration}
                                                        />
                                                    </div>
                                                </div>
                                            ) : mjPreviewUrls.length > 1 ? (
                                                <div className="sketch-material-mj-grid">
                                                    {mjPreviewUrls.slice(0, 4).map((imgUrl, idx) => (
                                                        <img
                                                            key={idx}
                                                            src={ossDisplayUrl(imgUrl)}
                                                            data-mj-index={idx}
                                                            className="sketch-material-mj-item"
                                                            alt=""
                                                            loading="lazy"
                                                            decoding="async"
                                                            onError={() => handleImageError(detailItem.id)}
                                                        />
                                                    ))}
                                                </div>
                                            ) : (
                                                <img
                                                    src={detailPreviewUrl}
                                                    className="sketch-material-preview-media"
                                                    alt=""
                                                    loading="lazy"
                                                    decoding="async"
                                                    onError={() => handleImageError(detailItem.id)}
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="sketch-material-stage-footer">
                                        <span className="sketch-material-stage-hints" aria-hidden>
                                            {(hasPrevDetail || hasNextDetail) && <span><kbd>←</kbd><kbd>→</kbd> {tUi("切换")}</span>}
                                            <span><kbd>Space</kbd> {tUi("灯箱")}</span>
                                            <span><kbd>Esc</kbd> {tUi("关闭")}</span>
                                        </span>
                                        {detailItem.type !== 'audio' && (
                                            <button
                                                type="button"
                                                className="sketch-material-stage-expand"
                                                onClick={() => void openInLightbox(detailItem)}
                                                title={tUi("全屏查看 (Space)")}
                                                aria-label={tUi("全屏查看")}
                                            >
                                                <Maximize2 size={14} strokeWidth={1.75} />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <aside className="sketch-material-detail-right">
                                    <div className="sketch-material-inspector-top">
                                        <span className="sketch-material-inspector-eyebrow">
                                            {detailSummaryText}
                                        </span>
                                        <div className="sketch-material-inspector-tools">
                                            <button
                                                type="button"
                                                className={`sketch-material-icon-btn${isDetailFav ? ' is-fav' : ''}`}
                                                onClick={() => toggleFavorite(detailItem)}
                                                title={isDetailFav ? tUi("取消收藏") : tUi("收藏")}
                                                aria-label={isDetailFav ? tUi("取消收藏") : tUi("收藏")}
                                                aria-pressed={isDetailFav}
                                            >
                                                <Star size={14} fill={isDetailFav ? 'currentColor' : 'none'} strokeWidth={1.85} />
                                            </button>
                                            <button
                                                type="button"
                                                className="sketch-material-icon-btn"
                                                onClick={() => setDetailItem(null)}
                                                title={tUi("关闭 (Esc)")}
                                                aria-label={tUi("关闭详情")}
                                            >
                                                <X size={15} strokeWidth={1.85} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="sketch-material-meta-block">
                                        <h4 id="material-detail-title" className="sketch-material-model-title">
                                            {detailItem.modelName || tUi("未知模型")}
                                        </h4>
                                        <dl className="sketch-material-spec-grid">
                                            <div className="sketch-material-spec-item">
                                                <dt>{tUi("时间")}</dt>
                                                <dd>{detailItem.time || '—'}</dd>
                                            </div>
                                            {detailItem.type === 'audio' && detailItem.duration ? (
                                                <div className="sketch-material-spec-item">
                                                    <dt>{tUi("时长")}</dt>
                                                    <dd>{Math.floor(detailItem.duration)}{tUi(" 秒")}</dd>
                                                </div>
                                            ) : sizeLabel ? (
                                                <div className="sketch-material-spec-item">
                                                    <dt>{tUi("尺寸")}</dt>
                                                    <dd>{sizeLabel}</dd>
                                                </div>
                                            ) : null}
                                            {(showLocalStatus || showCloudStatus) && (
                                                <div className="sketch-material-spec-item is-wide">
                                                    <dt>{tUi("存储")}</dt>
                                                    <dd className="sketch-material-spec-tags">
                                                        {showLocalStatus && (
                                                            <span className="sketch-material-status-tag local">
                                                                <HardDrive size={10} />
                                                                {tUi("本地缓存")}
                                                            </span>
                                                        )}
                                                        {showCloudStatus && (
                                                            <span className="sketch-material-status-tag">
                                                                <Cloud size={10} />
                                                                {detailItem._globalOssUrlOnly
                                                                    ? tUi("云端")
                                                                    : tUi("云端备份")}
                                                            </span>
                                                        )}
                                                    </dd>
                                                </div>
                                            )}
                                        </dl>
                                    </div>

                                    {detailErrorText && (
                                        <div className="sketch-material-error-note" role="alert">
                                            {detailErrorText}
                                        </div>
                                    )}

                                    <div className="sketch-material-prompt-card">
                                        <div className="sketch-material-prompt-head">
                                            <span className="sketch-material-section-label">
                                                {tUi("提示词")}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyPrompt(detailItem.prompt || '')}
                                                className={`sketch-material-prompt-btn${
                                                    copiedPrompt ? ' copied' : ''
                                                }`}
                                                disabled={copiedPrompt || !detailItem.prompt}
                                            >
                                                {copiedPrompt ? (
                                                    <>
                                                        <CheckCheck size={12} />
                                                        {tUi("已复制")}
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy size={12} />
                                                        {tUi("复制")}
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                        <div className={`sketch-material-prompt-body minimal-scrollbar${!detailItem.prompt ? ' is-empty' : ''}`}>
                                            {detailItem.prompt || tUi("无提示词")}
                                        </div>
                                    </div>

                                    <div className="sketch-material-action-card">
                                        <button
                                            type="button"
                                            className="sketch-material-action-row is-primary"
                                            disabled={canvasSending || !onSendHistoryItemsToCanvas}
                                            onClick={() => handleSendItemToCanvas(detailItem)}
                                        >
                                            <Send size={14} strokeWidth={1.85} />
                                            <span>{canvasSending ? tUi("发送中…") : tUi("发送到画布")}</span>
                                        </button>
                                        <div className="sketch-material-action-sub">
                                            <button
                                                type="button"
                                                className="sketch-material-action-row"
                                                onClick={() => void openInLightbox(detailItem)}
                                            >
                                                <Eye size={13} strokeWidth={1.75} />
                                                <span>{tUi("查看大图")}</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="sketch-material-action-row"
                                                disabled={!canDownload}
                                                onClick={() => void handleDownloadItem(detailItem)}
                                            >
                                                <Download size={13} strokeWidth={1.75} />
                                                <span>{detailDownloadLabel}</span>
                                            </button>
                                        </div>
                                    </div>
                                </aside>
                            </div>
                        </div>
                    </div>,
                    document.body,
                );
            })()}
        </div>
        </>
    );
};

export default BatchManageModal;
