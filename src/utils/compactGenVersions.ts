import type { CanvasNode, HistoryItem } from '../types';
import {
    getGenNodeOssOriginalUrl,
    getGenNodeOssVideoPlaybackUrl,
    isHostedMediaOriginalImageUrl,
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isLocalVideoOriginalUrl,
    isOssPublicHttpUrl,
    pickOssVideoImagePosterUrl,
    normalizeOssPublicHttpUrl,
    ossImagesPathFromUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
    waitForPendingGlobalOssOriginalByDisplayUrl,
} from './globalOssMaterial';
import { lookupGlobalOssRemoteByDisplayUrl } from './globalOssUploadDedup';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_UPLOADING_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    PREVIEW_MJ_OSS_REMOTE_URLS_KEY,
} from './ossNodeSettingsKeys';
import { isGlobalOssUploadEnabled } from './mediaHostingOss';
import {
    isCanvasLocalCacheMode,
    isTauriAssetProtocolUrl,
    isTauriLocalOriginalImageUrl,
    isTauriLocalPreviewDisplayUrl,
} from './canvasStorageMode';
import { pickCompactMultiThumbList, mergeCompactGenMediaFitIntoCompletePatch, parsePreviewSizeLabel } from '../components/nodes/genImageVideo/utils/compactPreviewUtils';
import {
    applyCompactGenResultRecipeToSettings,
    captureCompactGenResultRecipe,
    mergeCompactGenResultRecipe,
    normalizeCompactGenResultRecipe,
    type CompactGenResultRecipe,
} from './compactGenResultRecipe';
import { createNode } from './nodeFactory';
import { compactResultApplyPlacement, compactResultDisplaySize } from '../components/nodes/genImageVideo/compactResultExpandLayout';

let lastCompactLightboxHandledAt = 0;

type CompactLightboxCloseListener = () => void;
const compactLightboxCloseListeners = new Set<CompactLightboxCloseListener>();

/** 预览区已处理灯箱时标记，防止 handleNodeDoubleClick 兜底覆盖 */
export function markCompactLightboxHandled(_source?: string): void {
    lastCompactLightboxHandledAt = Date.now();
}

export function wasCompactLightboxJustHandled(withinMs = 450): boolean {
    return Date.now() - lastCompactLightboxHandledAt < withinMs;
}

/** 紧凑节点订阅全局灯箱关闭：退出大图浏览时收起悬浮提示词面板 */
export function subscribeCompactLightboxClose(listener: CompactLightboxCloseListener): () => void {
    compactLightboxCloseListeners.add(listener);
    return () => {
        compactLightboxCloseListeners.delete(listener);
    };
}

export function notifyCompactLightboxClosed(): void {
    compactLightboxCloseListeners.forEach((listener) => listener());
}

/** 从候选 URL 中挑 OSS 原图（排除 thumbnails/；优先已存 images/ 与 dedup 映射） */
export function pickCompactOssOriginalUrl(
    ...candidates: Array<string | undefined | null>
): string {
    for (const raw of candidates) {
        const u = compactResultString(raw);
        if (!u || !isOssPublicHttpUrl(u)) continue;
        const resolved = resolveGlobalOssThumbnailToOriginalUrl(u);
        if (resolved) return resolved;
        if (!/\/thumbnails\//i.test(u)) {
            return normalizeOssPublicHttpUrl(u) || u;
        }
    }
    return '';
}

/**
 * 从候选 URL 中挑可播的 OSS 视频原片（videos/ / mp4 等）。
 * 禁止把封面 thumbnails→images 或纯 /images/ 海报当成播放地址。
 */
export function pickCompactOssVideoPlaybackUrl(
    ...candidates: Array<string | undefined | null>
): string {
    for (const raw of candidates) {
        const u = compactResultString(raw);
        if (!u || !isOssPublicHttpUrl(u)) continue;
        if (/\/thumbnails\//i.test(u) || isLikelyImageDisplayUrl(u)) continue;
        if (isLikelyVideoDisplayUrl(u) || /\/videos\//i.test(u)) {
            return normalizeOssPublicHttpUrl(u) || u;
        }
    }
    for (const raw of candidates) {
        const u = compactResultString(raw);
        if (!u || !isOssPublicHttpUrl(u)) continue;
        const fromDedup = lookupGlobalOssRemoteByDisplayUrl(u);
        if (
            fromDedup &&
            (isLikelyVideoDisplayUrl(fromDedup) || /\/videos\//i.test(fromDedup)) &&
            !/\/thumbnails\//i.test(fromDedup) &&
            !isLikelyImageDisplayUrl(fromDedup)
        ) {
            return normalizeOssPublicHttpUrl(fromDedup) || fromDedup;
        }
    }
    return '';
}

/** 紧凑内嵌预览布局（gen-image / gen-video + compactImageWidget !== false） */
export function isCompactGenerationWidgetNode(node: CanvasNode): boolean {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
    return (node.settings as Record<string, unknown> | undefined)?.compactImageWidget !== false;
}

/** 本地缓存灯箱占位 URL：由 Lightbox 按 _assetId 读原图 */
export const LOCAL_ASSET_LIGHTBOX_PREFIX = 'local-asset://';

export function isLocalAssetLightboxUrl(url: string | undefined | null): boolean {
    return typeof url === 'string' && url.startsWith(LOCAL_ASSET_LIGHTBOX_PREFIX);
}

/** 残缺百分号编码：浏览器请求会在 Vite decodeURI 处抛 URI malformed */
const MALFORMED_PERCENT_ENCODING = /%(?![0-9A-Fa-f]{2})/;

/**
 * 可否直接作为 img / video 的 src。
 * 生成失败文案、JSON、盘符路径、local-asset 占位若当 src，会打到 Vite 静态中间件并弹出 URI malformed。
 */
export function isSafeMediaElementSrc(url: string | undefined | null): boolean {
    const u = typeof url === 'string' ? url.trim() : '';
    if (!u) return false;
    if (MALFORMED_PERCENT_ENCODING.test(u)) return false;
    if (
        u.startsWith('content_ref:') ||
        u.startsWith(LOCAL_ASSET_LIGHTBOX_PREFIX) ||
        u.startsWith('pending-oss://')
    ) {
        return false;
    }
    if (u.startsWith('blob:') || u.startsWith('data:image') || u.startsWith('data:video')) return true;
    if (isTauriAssetProtocolUrl(u)) return true;
    if (/^https?:\/\//i.test(u)) {
        try {
            const parsed = new URL(u);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }
    return false;
}

function compactResultEntryHasDisplayableMedia(entry: CompactGenResultEntry): boolean {
    const urls = [
        entry.content,
        entry.originalUrl,
        entry.thumbnailUrl,
        entry.ossRemoteUrl,
        entry.ossThumbnailUrl,
        entry.videoPosterUrl,
    ];
    if (urls.some((candidate) => isSafeMediaElementSrc(candidate))) return true;
    // 有 URL 但都不是可展示媒体（错误文案 / JSON / 残缺编码）→ 丢掉，避免灯箱 <img src> 打到 Vite
    if (urls.some((candidate) => compactResultString(candidate).length > 0)) return false;
    return Boolean(compactResultString(entry.assetId) || compactResultString(entry.previewAssetId));
}

export function makeLocalAssetLightboxUrl(assetId: string): string {
    return `${LOCAL_ASSET_LIGHTBOX_PREFIX}${encodeURIComponent(assetId.trim())}`;
}

export type CompactGenResultEntry = {
    id: string;
    createdAt: number;
    mediaType: 'image' | 'video';
    content: string;
    originalUrl: string;
    thumbnailUrl: string;
    assetId?: string;
    previewAssetId?: string;
    generatedImages: Array<Record<string, unknown>>;
    ossRemoteUrl?: string;
    ossThumbnailUrl?: string;
    videoPosterUrl?: string;
    previewSize?: string;
    previewActualSize?: string;
    globalOssUrlOnly?: boolean;
    /** 生成当时的提示词 / 模型参数；切主图时一并还原 */
    recipe?: CompactGenResultRecipe;
};

const COMPACT_GEN_RESULT_HISTORY_LIMIT = 200;

function compactResultString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function compactResultList(value: unknown): string[] {
    return Array.isArray(value)
        ? value.map(compactResultString).filter((item) => item.length > 0)
        : [];
}

function compactResultSlotSizeLabel(
    item: Record<string, unknown>,
    settings: Record<string, unknown>,
    useNodeSize: boolean,
): { previewSize?: string; previewActualSize?: string } {
    const itemActual = compactResultString(item.previewActualSize);
    const itemPreview = compactResultString(item.previewSize) || compactResultString(item.imageSize);
    const w = Number(item.width);
    const h = Number(item.height);
    const itemPixels =
        Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
            ? `${Math.round(w)}×${Math.round(h)}`
            : '';
    const nodeActual = useNodeSize ? compactResultString(settings.previewActualSize) : '';
    const nodePreview = useNodeSize ? compactResultString(settings.previewSize) : '';
    const previewActualSize = itemActual || itemPixels || nodeActual;
    const previewSize = itemPreview || previewActualSize || nodePreview;
    return {
        ...(previewSize ? { previewSize } : {}),
        ...(previewActualSize ? { previewActualSize } : {}),
    };
}

function compactResultStableId(value: string): string {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

function buildCompactGenResultEntriesFromNode(node: CanvasNode): CompactGenResultEntry[] {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const generated = Array.isArray(settings.generatedImages)
        ? (settings.generatedImages as Array<Record<string, unknown>>).filter(
              (item) => item && typeof item === 'object',
          )
        : [];
    const mjImages = compactResultList(settings.mjImages);
    const previewMjImages = compactResultList(settings.previewMjImages);
    const batchImages = compactResultList(settings.batchImages);
    const mjAssetIds = compactResultList(settings._mjAssetIds);
    const previewAssetIds = compactResultList(settings._mjPreviewAssetIds);
    const mjOssRemotes = compactResultList(settings[PREVIEW_MJ_OSS_REMOTE_URLS_KEY]);
    const nodeContent = compactResultString(node.content);
    const nodeAssetId =
        compactResultString(settings._contentAssetId) ||
        compactResultString(settings._localCacheAssetId) ||
        compactResultString(settings._assetId) ||
        compactResultString(node._contentAssetId);
    const ossRemote = compactResultString(settings._ossRemoteUrl);
    const ossThumb = compactResultString(settings._ossThumbnailUrl);
    const nodeVideoPoster =
        compactResultString(node.videoPosterUrl) || compactResultString(settings.videoPosterUrl);
    const isVideo = isVideoNode(node, settings);
    const globalOss =
        settings._globalOssUrlOnly === true || settings._ossUrlOnlyMode === true;
    const recipe = captureCompactGenResultRecipe(node);
    const count = Math.max(
        generated.length,
        mjImages.length,
        previewMjImages.length,
        batchImages.length,
        mjOssRemotes.length,
        nodeContent || ossRemote ? 1 : 0,
    );

    const entries: CompactGenResultEntry[] = [];
    for (let index = 0; index < count; index += 1) {
        const item = generated[index] || {};
        const itemThumb = compactResultString(item.thumbUrl);
        const itemFull = compactResultString(item.fullUrl) || compactResultString(item.url);
        const itemOssRemote =
            compactResultString(item.ossRemoteUrl) ||
            compactResultString(item._ossRemoteUrl);
        const alignedDisplay =
            previewMjImages[index] || batchImages[index] || mjImages[index] || '';
        const scalarDisplay = ossThumb || nodeContent;
        // `_ossRemoteUrl/_ossThumbnailUrl` 是「当前主图」标量，不代表第 0 槽。
        // 批量生成常以最后一张为主图；旧逻辑把标量无条件塞给 index 0，
        // 会造成「第 1 张缩略图 → 最后一张原图」，并继续污染灯箱/发送到画布。
        const scalarMatchesThisSlot =
            count === 1 ||
            (!!scalarDisplay &&
                [itemThumb, alignedDisplay, itemFull].some(
                    (candidate) => !!candidate && candidate === scalarDisplay,
                ));
        const pairedItemFull =
            itemFull &&
            isOssPublicHttpUrl(itemFull) &&
            !/\/thumbnails\//i.test(itemFull)
                ? itemFull
                : '';
        const slotOssRemote =
            mjOssRemotes[index] ||
            itemOssRemote ||
            pairedItemFull ||
            (scalarMatchesThisSlot ? ossRemote : '');
        // OSS 回写后 fullUrl 常仍是 thumbnails/；必须优先 _ossRemoteUrl / images/，不能被缩略图抢占
        const ossOriginal = pickCompactOssOriginalUrl(slotOssRemote, itemOssRemote, itemFull, itemThumb);
        const nonThumbFull =
            itemFull && (!isOssPublicHttpUrl(itemFull) || !/\/thumbnails\//i.test(itemFull))
                ? itemFull
                : '';
        const originalUrl =
            ossOriginal ||
            nonThumbFull ||
            slotOssRemote ||
            mjImages[index] ||
            (index === 0 ? nodeContent : '') ||
            alignedDisplay ||
            itemFull;
        const imagePoster = isVideo
            ? pickOssVideoImagePosterUrl(
                  itemThumb,
                  index === 0 ? ossThumb : '',
                  index === 0 ? nodeVideoPoster : '',
                  alignedDisplay,
              )
            : '';
        const thumbnailUrl = isVideo
            ? imagePoster
            : itemThumb ||
              (index === 0 ? ossThumb : '') ||
              alignedDisplay ||
              (originalUrl && isOssPublicHttpUrl(originalUrl) && /\/thumbnails\//i.test(originalUrl)
                  ? originalUrl
                  : '') ||
              (index === 0 ? originalUrl : '');
        const content = isVideo
            ? originalUrl || (index === 0 ? nodeContent : '')
            : thumbnailUrl || (index === 0 ? originalUrl || nodeContent : '');
        const assetId =
            mjAssetIds[index] ||
            compactResultString(item.assetId) ||
            (index === 0 ? nodeAssetId : '') ||
            compactResultString(item.id);
        const previewAssetId = previewAssetIds[index] || '';
        const hasSafeMedia = [content, originalUrl, thumbnailUrl].some((candidate) =>
            isSafeMediaElementSrc(candidate),
        );
        const hasAnyUrl = [content, originalUrl, thumbnailUrl].some(
            (candidate) => compactResultString(candidate).length > 0,
        );
        if (!hasSafeMedia && (hasAnyUrl || (!assetId && !previewAssetId))) continue;
        const rawId =
            compactResultString(item.id) ||
            assetId ||
            originalUrl ||
            content ||
            node.id + '_' + index;
        const storedOriginal = ossOriginal || originalUrl || content;
        const normalizedGenerated = {
            ...item,
            id: compactResultString(item.id) || rawId,
            thumbUrl: thumbnailUrl,
            fullUrl: storedOriginal,
            createdAt:
                typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
                    ? item.createdAt
                    : Date.now(),
            ...(assetId ? { assetId } : {}),
        };
        const entryOssRemote =
            ossOriginal ||
            pickCompactOssOriginalUrl(slotOssRemote, originalUrl) ||
            (slotOssRemote && isOssPublicHttpUrl(slotOssRemote) && !/\/thumbnails\//i.test(slotOssRemote)
                ? normalizeOssPublicHttpUrl(slotOssRemote) || slotOssRemote
                : '') ||
            // 兼容测试与上游直链：非 thumbnails 的 http(s) 仍记为原图地址
            (storedOriginal &&
            /^https?:\/\//i.test(storedOriginal) &&
            !/\/thumbnails\//i.test(storedOriginal)
                ? storedOriginal
                : '');
        const entryOssThumb = isVideo
            ? pickOssVideoImagePosterUrl(
                  thumbnailUrl,
                  scalarMatchesThisSlot ? ossThumb : '',
              )
            : (thumbnailUrl && isOssPublicHttpUrl(thumbnailUrl) ? thumbnailUrl : '') ||
              (thumbnailUrl && /^https?:\/\//i.test(thumbnailUrl) ? thumbnailUrl : '') ||
              (scalarMatchesThisSlot ? ossThumb : '');
        entries.push({
            id: node.id + '_' + compactResultStableId(rawId),
            createdAt: normalizedGenerated.createdAt as number,
            mediaType: isVideo ? 'video' : 'image',
            content,
            originalUrl: storedOriginal,
            thumbnailUrl,
            ...(assetId ? { assetId } : {}),
            ...(previewAssetId ? { previewAssetId } : {}),
            generatedImages: [normalizedGenerated],
            ...(entryOssRemote ? { ossRemoteUrl: entryOssRemote } : {}),
            ...(entryOssThumb ? { ossThumbnailUrl: entryOssThumb } : {}),
            ...(isVideo && imagePoster ? { videoPosterUrl: imagePoster } : {}),
            ...(compactResultSlotSizeLabel(item, settings, scalarMatchesThisSlot)),
            ...(globalOss ? { globalOssUrlOnly: true } : {}),
            ...(recipe ? { recipe } : {}),
        });
    }
    return entries;
}

function normalizeCompactGenResultHistory(raw: unknown, videoOnly = false): CompactGenResultEntry[] {
    if (!Array.isArray(raw)) return [];
    const entries: CompactGenResultEntry[] = [];
    for (const value of raw) {
        if (!value || typeof value !== 'object') continue;
        const item = value as Record<string, unknown>;
        const mediaType = videoOnly || item.mediaType === 'video' ? 'video' : 'image';
        const generatedImages = Array.isArray(item.generatedImages)
            ? (item.generatedImages as Array<Record<string, unknown>>).filter(
                  (generated) => generated && typeof generated === 'object',
              )
            : [];
        const generated = generatedImages[0] || {};
        const rawOssRemote =
            compactResultString(item.ossRemoteUrl) ||
            compactResultString(generated.ossRemoteUrl) ||
            compactResultString(generated._ossRemoteUrl);
        const rawOriginal =
            compactResultString(item.originalUrl) ||
            compactResultString(generated.fullUrl) ||
            compactResultString(generated.url) ||
            compactResultString(item.content);
        const ossOriginal = pickCompactOssOriginalUrl(rawOssRemote, rawOriginal);
        const originalUrl = ossOriginal || rawOriginal;
        const imagePoster =
            mediaType === 'video'
                ? pickOssVideoImagePosterUrl(
                      compactResultString(item.videoPosterUrl),
                      compactResultString(item.thumbnailUrl),
                      compactResultString(generated.thumbUrl),
                      compactResultString(item.ossThumbnailUrl),
                  )
                : '';
        const thumbnailUrl =
            mediaType === 'video'
                ? imagePoster
                : compactResultString(item.thumbnailUrl) ||
                  compactResultString(generated.thumbUrl) ||
                  compactResultString(item.ossThumbnailUrl) ||
                  compactResultString(item.videoPosterUrl) ||
                  compactResultString(item.content) ||
                  originalUrl;
        const content = compactResultString(item.content) ||
            (mediaType === 'video' ? originalUrl : thumbnailUrl || originalUrl);
        const id =
            compactResultString(item.id) ||
            'compact_result_' + compactResultStableId(originalUrl || thumbnailUrl || content);
        const assetId =
            compactResultString(item.assetId) || compactResultString(generated.assetId);
        const previewAssetId = compactResultString(item.previewAssetId);
        const hasSafeMedia = [content, originalUrl, thumbnailUrl].some((candidate) =>
            isSafeMediaElementSrc(candidate),
        );
        const hasAnyUrl = [content, originalUrl, thumbnailUrl].some(
            (candidate) => compactResultString(candidate).length > 0,
        );
        if (!hasSafeMedia && (hasAnyUrl || (!assetId && !previewAssetId))) continue;
        const recipe = normalizeCompactGenResultRecipe(item.recipe);
        const repairedGenerated =
            generatedImages.length > 0
                ? generatedImages.map((img, index) => {
                      if (index !== 0 || !img || typeof img !== 'object') return img;
                      return {
                          ...img,
                          thumbUrl:
                              compactResultString(img.thumbUrl) || thumbnailUrl,
                          fullUrl: originalUrl || compactResultString(img.fullUrl) || content,
                      };
                  })
                : [{ id, thumbUrl: thumbnailUrl, fullUrl: originalUrl || content, createdAt: Date.now() }];
        const entryOssThumb =
            mediaType === 'video'
                ? pickOssVideoImagePosterUrl(compactResultString(item.ossThumbnailUrl), thumbnailUrl)
                : compactResultString(item.ossThumbnailUrl) ||
                  (thumbnailUrl && isOssPublicHttpUrl(thumbnailUrl) ? thumbnailUrl : '');
        entries.push({
            id,
            createdAt:
                typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
                    ? item.createdAt
                    : Date.now(),
            mediaType,
            content,
            originalUrl: originalUrl || content,
            thumbnailUrl: mediaType === 'video' ? imagePoster : thumbnailUrl || content,
            ...(assetId ? { assetId } : {}),
            ...(compactResultString(item.previewAssetId)
                ? { previewAssetId: compactResultString(item.previewAssetId) }
                : {}),
            generatedImages: repairedGenerated,
            ...(ossOriginal || (rawOssRemote && !/\/thumbnails\//i.test(rawOssRemote))
                ? {
                      ossRemoteUrl:
                          ossOriginal ||
                          normalizeOssPublicHttpUrl(rawOssRemote) ||
                          rawOssRemote,
                  }
                : {}),
            ...(entryOssThumb ? { ossThumbnailUrl: entryOssThumb } : {}),
            ...(mediaType === 'video'
                ? imagePoster
                    ? { videoPosterUrl: imagePoster }
                    : {}
                : compactResultString(item.videoPosterUrl)
                  ? { videoPosterUrl: compactResultString(item.videoPosterUrl) }
                  : {}),
            ...(compactResultString(item.previewSize)
                ? { previewSize: compactResultString(item.previewSize) }
                : {}),
            ...(compactResultString(item.previewActualSize)
                ? { previewActualSize: compactResultString(item.previewActualSize) }
                : {}),
            ...(item.globalOssUrlOnly === true ? { globalOssUrlOnly: true } : {}),
            ...(recipe ? { recipe } : {}),
        });
    }
    return entries;
}

/** 文档展开状态决定虚化归属，不依赖画廊/轻壳是否挂载。 */
export function isExpandedCompactResultNode(node: CanvasNode): boolean {
    return isCompactGenerationWidgetNode(node) &&
        node.settings?.compactResultsExpanded === true &&
        getCompactGenResultEntries(node).length > 1;
}

export function getCompactGenResultEntries(node: CanvasNode): CompactGenResultEntry[] {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const history = normalizeCompactGenResultHistory(settings.generationVersions, node.type === 'motion-control');
    const entries = history.length > 0 ? history : buildCompactGenResultEntriesFromNode(node);
    // 读时去重：修复「一次 API / blob→OSS 回写」曾错误追加的重复槽位
    return dedupeCompactGenResultHistory(entries).filter(compactResultEntryHasDisplayableMedia);
}

function compactResultEntryKey(entry: CompactGenResultEntry): string {
    // 本地缓存多图必须用 assetId 区分槽位；全局 OSS 常无 assetId，仍用原图/缩略图
    if (entry.assetId) return `asset:${entry.assetId}`;
    return (
        entry.ossRemoteUrl ||
        entry.originalUrl ||
        entry.ossThumbnailUrl ||
        entry.thumbnailUrl ||
        entry.generatedImages[0]?.id?.toString() ||
        entry.content
    );
}

/** 从 URL 取可对比的文件 stem（去掉 thumb/list 后缀与扩展名） */
function compactResultUrlStem(url: string): string {
    const raw = compactResultString(url).split('?')[0];
    if (!raw) return '';
    let decoded = raw;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        /* keep */
    }
    // Windows convertFileSrc 常把路径编码成 %5C，不能只按 `/` 取末段，否则多槽会撞成同一 stem
    const file = decoded.replace(/\\/g, '/').split('/').pop() || '';
    return file
        .replace(/-list$/i, '')
        .replace(/\.(webp|png|jpe?g|gif|mp4|webm)$/i, '')
        .replace(/[-_](thumb|preview|list)$/i, '')
        .trim()
        .toLowerCase();
}

function compactResultEntryStems(entry: CompactGenResultEntry): string[] {
    return [
        entry.ossRemoteUrl,
        entry.originalUrl,
        entry.ossThumbnailUrl,
        entry.thumbnailUrl,
        entry.content,
        compactResultString(entry.generatedImages[0]?.fullUrl),
        compactResultString(entry.generatedImages[0]?.thumbUrl),
    ]
        .map((u) => compactResultUrlStem(u || ''))
        .filter((stem) => stem.length >= 8);
}

function compactResultEntriesLookSame(
    a: CompactGenResultEntry,
    b: CompactGenResultEntry,
): boolean {
    if (a.id && b.id && a.id === b.id) return true;
    if (a.assetId && b.assetId && a.assetId === b.assetId) return true;
    // 本地缓存多图：assetId 已能区分槽位。不要再用共享 preview URL / Windows 路径 stem 把它们合成一张。
    if (a.assetId && b.assetId && a.assetId !== b.assetId) return false;
    if (compactResultEntryKey(a) && compactResultEntryKey(a) === compactResultEntryKey(b)) {
        return true;
    }
    const aUrls = [
        a.ossRemoteUrl,
        a.originalUrl,
        a.ossThumbnailUrl,
        a.thumbnailUrl,
        a.content,
    ]
        .map(compactResultString)
        .filter(Boolean);
    const bUrls = [
        b.ossRemoteUrl,
        b.originalUrl,
        b.ossThumbnailUrl,
        b.thumbnailUrl,
        b.content,
    ]
        .map(compactResultString)
        .filter(Boolean);
    if (aUrls.some((u) => bUrls.includes(u))) return true;
    const aStems = compactResultEntryStems(a);
    const bStems = new Set(compactResultEntryStems(b));
    return aStems.some((stem) => bStems.has(stem));
}

function findCompactResultMatchIndex(
    history: CompactGenResultEntry[],
    entry: CompactGenResultEntry,
): number {
    const key = compactResultEntryKey(entry);
    if (key) {
        const exact = history.findIndex((old) => {
            if (old.assetId && entry.assetId && old.assetId !== entry.assetId) return false;
            return compactResultEntryKey(old) === key;
        });
        if (exact >= 0) return exact;
    }
    return history.findIndex((old) => compactResultEntriesLookSame(old, entry));
}

function mergeCompactResultEntryPreserveRemote(
    prev: CompactGenResultEntry,
    entry: CompactGenResultEntry,
): CompactGenResultEntry {
    const prevRemote =
        (prev.ossRemoteUrl &&
        isOssPublicHttpUrl(prev.ossRemoteUrl) &&
        !/\/thumbnails\//i.test(prev.ossRemoteUrl)
            ? prev.ossRemoteUrl
            : '') ||
        (prev.originalUrl &&
        /^https?:\/\//i.test(prev.originalUrl) &&
        !/\/thumbnails\//i.test(prev.originalUrl)
            ? prev.originalUrl
            : '');
    const nextRemote =
        (entry.ossRemoteUrl &&
        isOssPublicHttpUrl(entry.ossRemoteUrl) &&
        !/\/thumbnails\//i.test(entry.ossRemoteUrl)
            ? entry.ossRemoteUrl
            : '') ||
        (entry.originalUrl &&
        /^https?:\/\//i.test(entry.originalUrl) &&
        !/\/thumbnails\//i.test(entry.originalUrl)
            ? entry.originalUrl
            : '');
    const keepIfEmpty = (next: string, previous: string) => next || previous;
    const nextGenerated =
        entry.generatedImages.length > 0 ? entry.generatedImages : prev.generatedImages;
    const prevGenerated = prev.generatedImages[0] || {};
    const firstGenerated = nextGenerated[0] || {};
    const mergedGenerated =
        nextGenerated.length > 0
            ? [
                  {
                      ...prevGenerated,
                      ...firstGenerated,
                      thumbUrl: keepIfEmpty(
                          compactResultString(firstGenerated.thumbUrl),
                          compactResultString(prevGenerated.thumbUrl),
                      ),
                      fullUrl: keepIfEmpty(
                          compactResultString(firstGenerated.fullUrl),
                          compactResultString(prevGenerated.fullUrl),
                      ),
                      assetId:
                          compactResultString(firstGenerated.assetId) ||
                          compactResultString(prevGenerated.assetId) ||
                          compactResultString(entry.assetId) ||
                          compactResultString(prev.assetId),
                  },
                  ...nextGenerated.slice(1),
              ]
            : prev.generatedImages;
    return {
        ...prev,
        ...entry,
        content: keepIfEmpty(compactResultString(entry.content), compactResultString(prev.content)),
        originalUrl: keepIfEmpty(
            compactResultString(entry.originalUrl),
            compactResultString(prev.originalUrl),
        ),
        thumbnailUrl: keepIfEmpty(
            compactResultString(entry.thumbnailUrl),
            compactResultString(prev.thumbnailUrl),
        ),
        assetId: compactResultString(entry.assetId) || compactResultString(prev.assetId) || undefined,
        previewAssetId:
            compactResultString(entry.previewAssetId) ||
            compactResultString(prev.previewAssetId) ||
            undefined,
        generatedImages: mergedGenerated,
        recipe: mergeCompactGenResultRecipe(prev.recipe, entry.recipe),
        previewSize: compactResultString(entry.previewSize) || prev.previewSize,
        previewActualSize: compactResultString(entry.previewActualSize) || prev.previewActualSize,
        ...(prevRemote && !nextRemote
            ? {
                  ossRemoteUrl: prevRemote,
                  originalUrl: prev.originalUrl || prevRemote,
              }
            : {}),
    };
}

/** 去掉同一次任务 blob→OSS / 重复回写造成的重复槽位，保留信息更完整的一条 */
function dedupeCompactGenResultHistory(
    entries: CompactGenResultEntry[],
): CompactGenResultEntry[] {
    const out: CompactGenResultEntry[] = [];
    for (const entry of entries) {
        const matchIndex = findCompactResultMatchIndex(out, entry);
        if (matchIndex < 0) {
            out.push(entry);
            continue;
        }
        out[matchIndex] = mergeCompactResultEntryPreserveRemote(out[matchIndex], entry);
    }
    return out;
}

export function mergeCompactGenResultHistory(
    currentNode: CanvasNode,
    completedNode: CanvasNode,
): CanvasNode {
    if (!isCompactGenerationWidgetNode(completedNode)) return completedNode;
    const currentSettings = (currentNode.settings || {}) as Record<string, unknown>;
    const completedSettings = (completedNode.settings || {}) as Record<string, unknown>;
    const existing = normalizeCompactGenResultHistory(currentSettings.generationVersions);
    const fresh = buildCompactGenResultEntriesFromNode(completedNode);
    const pendingNewRun = currentSettings._preGenerateSnapshot === true;
    if (fresh.length === 0) {
        return completedNode;
    }

    const nextHistory = existing.slice();
    const appendFresh = pendingNewRun || existing.length === 0;
    // 同一次多图回传（批量槽位累加 / API 一次返回多 URL）：fresh>1 时未命中槽位仍需追加，
    // 否则首张完成已清掉 _preGenerateSnapshot 后，第 2+ 张会被丢掉，右上角张数角标不出现。
    const appendMultiSibling = !appendFresh && fresh.length > 1;
    for (const entry of fresh) {
        const matchIndex = findCompactResultMatchIndex(nextHistory, entry);
        if (matchIndex >= 0) {
            nextHistory[matchIndex] = mergeCompactResultEntryPreserveRemote(
                nextHistory[matchIndex],
                entry,
            );
        } else if (appendFresh || appendMultiSibling) {
            // 新一轮生成 / 空历史 / 同批多图：追加；禁止把单张 blob→OSS 回写当成新结果
            nextHistory.push(entry);
        } else if (fresh.length === 1 && nextHistory.length > 0) {
            // 无 snapshot 的二次完成态（常见于 OSS 回填）：升级当前主图条目，不新增
            const activeIdx = Math.max(
                0,
                Math.min(
                    Number(
                        currentSettings.activeGenerationVersionIndex ??
                            nextHistory.length - 1,
                    ),
                    nextHistory.length - 1,
                ),
            );
            nextHistory[activeIdx] = mergeCompactResultEntryPreserveRemote(
                nextHistory[activeIdx],
                entry,
            );
        }
    }
    const trimmed = dedupeCompactGenResultHistory(nextHistory).slice(
        -COMPACT_GEN_RESULT_HISTORY_LIMIT,
    );
    const completedContent = compactResultString(completedNode.content);
    const primaryFresh =
        fresh.find(
            (entry) =>
                completedContent.length > 0 &&
                (entry.content === completedContent ||
                    entry.thumbnailUrl === completedContent ||
                    entry.originalUrl === completedContent),
        ) || fresh[0];
    const activeKey = compactResultEntryKey(primaryFresh);
    const activeIndex = Math.max(
        0,
        trimmed.findIndex((entry) => compactResultEntryKey(entry) === activeKey),
    );
    const nextSettings = {
        ...completedSettings,
        generationVersions: trimmed,
        activeGenerationVersionIndex: activeIndex,
    } as Record<string, unknown>;
    delete nextSettings._preGenerateSnapshot;
    return { ...completedNode, settings: nextSettings };
}

/**
 * 从当前节点画廊移除某一张的显示（只改 generationVersions / 主图展示）。
 * 不删历史面板记录、不删本地/OSS 资产。
 * 至少保留 1 张，避免节点被掏空。
 */
export function buildCompactGenResultRemovalPatch(
    node: CanvasNode,
    resultIndex: number,
): Partial<CanvasNode> | null {
    const entries = getCompactGenResultEntries(node);
    if (entries.length <= 1) return null;
    if (!Number.isFinite(resultIndex) || resultIndex < 0 || resultIndex >= entries.length) {
        return null;
    }
    const remaining = entries.filter((_, index) => index !== resultIndex);
    if (remaining.length === 0) return null;
    const settings = (node.settings || {}) as Record<string, unknown>;
    const prevActive = Math.min(
        Math.max(0, Number(settings.activeGenerationVersionIndex ?? 0)),
        entries.length - 1,
    );
    let nextActive: number;
    if (resultIndex < prevActive) {
        nextActive = prevActive - 1;
    } else if (resultIndex === prevActive) {
        // 删当前主图：尽量停在同位置（原下一张），否则落到末张
        nextActive = Math.min(resultIndex, remaining.length - 1);
    } else {
        nextActive = prevActive;
    }
    const nodeWithRemaining: CanvasNode = {
        ...node,
        settings: {
            ...(node.settings || {}),
            generationVersions: remaining,
            activeGenerationVersionIndex: nextActive,
        },
    };
    return buildCompactGenResultSelectionPatch(nodeWithRemaining, nextActive);
}

export function buildCompactGenResultSelectionPatch(
    node: CanvasNode,
    resultIndex: number,
): Partial<CanvasNode> | null {
    const entries = getCompactGenResultEntries(node);
    const safeIndex = Math.min(Math.max(0, resultIndex), entries.length - 1);
    const entry = entries[safeIndex];
    if (!entry) return null;
    const settings = { ...(node.settings || {}) } as Record<string, unknown>;
    const generated = entry.generatedImages[0] || {};
    // 画布节点展示优先缩略图（OSS 尤其省流量）；原图保留在 _ossRemoteUrl / fullUrl
    // 禁止把 images/ 原图误当成 thumbDisplay（否则 content 挂原图、标题却测到 512×…）
    const pickThumbCandidate = (...cands: Array<string | undefined | null>): string => {
        for (const raw of cands) {
            const u = String(raw || '').trim();
            if (!u) continue;
            if (/\/thumbnails\//i.test(u) || isTauriLocalPreviewDisplayUrl(u)) return u;
            // Windows convertFileSrc 常用 %5Cimages%5C，不能只靠 /images/
            if (isTauriLocalOriginalImageUrl(u)) continue;
            if (isOssPublicHttpUrl(u) && /\/images\//i.test(u) && !/\/thumbnails\//i.test(u)) {
                continue;
            }
            if (isOssPublicHttpUrl(u) || u.startsWith('blob:') || u.startsWith('data:')) return u;
            // 本地缓存 preview / asset.localhost（非原图）可直接上屏
            if (isSafeMediaElementSrc(u) && isTauriAssetProtocolUrl(u)) return u;
        }
        return '';
    };
    const thumbDisplay = pickThumbCandidate(
        entry.ossThumbnailUrl,
        entry.thumbnailUrl,
        compactResultString(generated.thumbUrl),
        entry.content,
    );
    const originalUrl =
        pickCompactOssOriginalUrl(
            entry.ossRemoteUrl,
            entry.originalUrl,
            compactResultString(generated.fullUrl),
        ) ||
        entry.originalUrl ||
        compactResultString(generated.fullUrl) ||
        '';
    const ossCanvasMode =
        entry.globalOssUrlOnly ||
        !!(thumbDisplay && isOssPublicHttpUrl(thumbDisplay)) ||
        !!(entry.ossRemoteUrl && isOssPublicHttpUrl(entry.ossRemoteUrl)) ||
        !!(entry.ossThumbnailUrl && isOssPublicHttpUrl(entry.ossThumbnailUrl)) ||
        !!(originalUrl && isOssPublicHttpUrl(originalUrl));
    // OSS：content 只挂 thumbnails/；缺缩略图时宁可空，也不要挂 images/ 原图上屏
    // 本地缓存：优先 preview；禁止把 images/ 原图或 local-asset 占位当成画布 src（否则会粘住最新一张）
    const localDisplay =
        thumbDisplay ||
        pickThumbCandidate(entry.content, entry.thumbnailUrl) ||
        (isSafeMediaElementSrc(entry.content) &&
        !isTauriLocalOriginalImageUrl(entry.content)
            ? entry.content
            : '');
    const displayUrl = ossCanvasMode
        ? thumbDisplay ||
          pickThumbCandidate(entry.content) ||
          ''
        : localDisplay || entry.content || originalUrl;
    const assetId = entry.assetId || compactResultString(generated.assetId);
    const previewAssetId = entry.previewAssetId || '';

    settings.generationVersions = entries;
    settings.activeGenerationVersionIndex = safeIndex;
    const canvasThumb =
        thumbDisplay ||
        localDisplay ||
        (isSafeMediaElementSrc(displayUrl) &&
        !isLocalAssetLightboxUrl(displayUrl) &&
        !isTauriLocalOriginalImageUrl(displayUrl)
            ? displayUrl
            : '');
    settings.generatedImages = [{
        ...generated,
        thumbUrl: canvasThumb || displayUrl,
        fullUrl: originalUrl,
        ...(assetId ? { assetId } : {}),
    }];
    settings.generatedImageUrl = canvasThumb || displayUrl;
    settings.selectedMjImageIndex = 0;
    settings.mjImages = [canvasThumb || displayUrl];
    settings.previewMjImages = [canvasThumb || displayUrl];
    settings.batchImages = [canvasThumb || displayUrl];
    settings._mjAssetIds = assetId ? [assetId] : [];
    settings._mjPreviewAssetIds = previewAssetId ? [previewAssetId] : [];
    // 本地轻壳粘滞字段：必须与当前主图同步，否则拖动画布/点击会回退到旧 thumbnailUrl
    const shellThumb = canvasThumb;
    if (shellThumb) {
        settings._canvasDisplayPreviewUrl = shellThumb;
    } else {
        delete settings._canvasDisplayPreviewUrl;
    }
    if (assetId) {
        settings._contentAssetId = assetId;
        settings._assetId = assetId;
        settings._localCacheAssetId = assetId;
    } else {
        delete settings._contentAssetId;
        delete settings._assetId;
        delete settings._localCacheAssetId;
    }
    const syncedOssRemote =
        pickCompactOssOriginalUrl(entry.ossRemoteUrl, originalUrl) ||
        entry.ossRemoteUrl ||
        (originalUrl &&
        /^https?:\/\//i.test(originalUrl) &&
        !/\/thumbnails\//i.test(originalUrl)
            ? originalUrl
            : '');
    if (syncedOssRemote) settings._ossRemoteUrl = syncedOssRemote;
    else delete settings._ossRemoteUrl;
    const syncedOssThumb =
        entry.ossThumbnailUrl ||
        (thumbDisplay && isOssPublicHttpUrl(thumbDisplay) ? thumbDisplay : '') ||
        (entry.thumbnailUrl && isOssPublicHttpUrl(entry.thumbnailUrl) ? entry.thumbnailUrl : '');
    if (syncedOssThumb) settings._ossThumbnailUrl = syncedOssThumb;
    else delete settings._ossThumbnailUrl;
    if (entry.globalOssUrlOnly) {
        settings._globalOssUrlOnly = true;
        settings._ossUrlOnlyMode = true;
    } else {
        delete settings._globalOssUrlOnly;
        delete settings._ossUrlOnlyMode;
    }
    // 切换主图时带上该结果自身尺寸；没有则清掉旧尺寸，避免包边/测尺寸沿用上一张
    if (entry.previewSize) settings.previewSize = entry.previewSize;
    else delete settings.previewSize;
    if (entry.previewActualSize) settings.previewActualSize = entry.previewActualSize;
    else delete settings.previewActualSize;

    const recipe = normalizeCompactGenResultRecipe(entry.recipe);
    const nextSettings = applyCompactGenResultRecipeToSettings(settings, recipe);
    const pixels =
        parsePreviewSizeLabel(entry.previewActualSize) || parsePreviewSizeLabel(entry.previewSize);

    return mergeCompactGenMediaFitIntoCompletePatch(
        node,
        {
            content: displayUrl,
            thumbnailUrl: shellThumb || '',
            ...(recipe?.prompt != null ? { prompt: recipe.prompt } : {}),
            ...(assetId ? { _contentAssetId: assetId } : { _contentAssetId: undefined }),
            ...(entry.mediaType === 'video'
                ? { videoPosterUrl: entry.videoPosterUrl || entry.thumbnailUrl || undefined }
                : {}),
            settings: nextSettings,
        },
        pixels,
    );
}

/** 把画廊某一张另存成独立素材节点（对齐 qiaodomayi zW.handleApply） */
export function buildCompactGenResultApplyNode(params: {
    source: CanvasNode;
    entry: CompactGenResultEntry;
    id: string;
    existingNodes: CanvasNode[];
}): CanvasNode {
    const { source, entry, id, existingNodes } = params;
    const recipe = normalizeCompactGenResultRecipe(entry.recipe);
    const isVideo = entry.mediaType === 'video' || source.type === 'gen-video';
    const displayUrl =
        (isVideo
            ? entry.originalUrl || entry.content || entry.ossRemoteUrl || ''
            : entry.thumbnailUrl || entry.content || entry.ossThumbnailUrl || entry.originalUrl || '') ||
        '';
    const resultCount = Math.max(1, getCompactGenResultEntries(source).length);
    const size = compactResultDisplaySize(entry, {
        width: source.width || 250,
        height: source.height || 250,
    });
    const place = compactResultApplyPlacement(source, resultCount, existingNodes, undefined, size);
    const child = createNode(
        id,
        'input-image',
        place.x,
        place.y,
        isVideo ? '视频素材' : '图片素材',
        {
            mediaType: isVideo ? 'video' : 'image',
            ...(recipe?.settings || {}),
        },
        existingNodes,
    );
    child.width = size.width;
    child.height = size.height;
    child.content = displayUrl;
    if (recipe?.prompt != null) child.prompt = recipe.prompt;
    else if (source.prompt) child.prompt = source.prompt;
    if (entry.assetId) child._contentAssetId = entry.assetId;
    const ossRemote = pickCompactOssOriginalUrl(entry.ossRemoteUrl, entry.originalUrl);
    const ossThumb =
        entry.ossThumbnailUrl ||
        (entry.thumbnailUrl && isOssPublicHttpUrl(entry.thumbnailUrl) ? entry.thumbnailUrl : '');
    child.settings = {
        ...(child.settings || {}),
        mediaType: isVideo ? 'video' : 'image',
        ...(ossRemote ? { [OSS_REMOTE_URL_SETTING_KEY]: ossRemote } : {}),
        ...(ossThumb ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: ossThumb } : {}),
        ...(entry.globalOssUrlOnly || ossRemote
            ? { [OSS_URL_ONLY_MODE_KEY]: true, _globalOssUrlOnly: true }
            : {}),
        ...(entry.assetId ? { _contentAssetId: entry.assetId, _localCacheAssetId: entry.assetId } : {}),
        ...(entry.previewActualSize ? { previewActualSize: entry.previewActualSize } : {}),
        ...(entry.previewSize ? { previewSize: entry.previewSize } : {}),
        ...(isVideo
            ? { videoPosterUrl: entry.videoPosterUrl || entry.thumbnailUrl || undefined }
            : {}),
    };
    if (isVideo && (entry.videoPosterUrl || entry.thumbnailUrl)) {
        child.videoPosterUrl = entry.videoPosterUrl || entry.thumbnailUrl;
    }
    return child;
}

/** 移除已废弃的多版本历史字段，并仅保留首张成片 */
export function trimGenNodeSettingsToSinglePreview<T extends Record<string, unknown>>(
    settings: T
): T {
    const next = { ...settings } as Record<string, unknown>;
    delete next.generationVersions;
    delete next.activeGenerationVersionIndex;
    delete next._preGenerateSnapshot;

    const gen = next.generatedImages;
    if (Array.isArray(gen) && gen.length > 1) {
        next.generatedImages = [gen[0]];
    }
    for (const key of ['mjImages', 'previewMjImages', 'batchImages'] as const) {
        const arr = next[key];
        if (Array.isArray(arr) && arr.length > 1) {
            next[key] = [arr[0]];
        }
    }
    const mjIds = next._mjPreviewAssetIds;
    if (Array.isArray(mjIds) && mjIds.length > 1) {
        next._mjPreviewAssetIds = [mjIds[0]];
    }
    next.selectedMjImageIndex = 0;
    return next as T;
}

/** 紧凑绘画/视频节点是否已有可展示的成片（用于再次生成时判断是否需要清空预览） */
export function compactGenNodeHasDisplayContent(node: CanvasNode): boolean {
    if (!isCompactGenerationWidgetNode(node)) return false;
    const s = (node.settings || {}) as Record<string, unknown>;
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content.length > 0) return true;
    const rootPoster =
        typeof (node as { videoPosterUrl?: string }).videoPosterUrl === 'string'
            ? String((node as { videoPosterUrl?: string }).videoPosterUrl).trim()
            : '';
    if (rootPoster) return true;
    if (typeof s.videoPosterUrl === 'string' && s.videoPosterUrl.trim()) return true;
    if (typeof s._localVideoPlaybackUrl === 'string' && s._localVideoPlaybackUrl.trim()) return true;
    const gen = s.generatedImages;
    if (Array.isArray(gen) && gen.length > 0) {
        for (const it of gen) {
            if (!it || typeof it !== 'object') continue;
            const o = it as Record<string, unknown>;
            if (typeof o.thumbUrl === 'string' && o.thumbUrl.trim()) return true;
            if (typeof o.fullUrl === 'string' && o.fullUrl.trim()) return true;
            if (typeof o.url === 'string' && o.url.trim()) return true;
        }
    }
    if (typeof s.generatedImageUrl === 'string' && s.generatedImageUrl.trim()) return true;
    if (typeof s._ossRemoteUrl === 'string' && s._ossRemoteUrl.trim()) return true;
    if (typeof s._ossThumbnailUrl === 'string' && s._ossThumbnailUrl.trim()) return true;
    for (const key of ['mjImages', 'previewMjImages', 'batchImages'] as const) {
        const arr = s[key];
        if (Array.isArray(arr) && arr.some((u) => typeof u === 'string' && u.trim())) return true;
    }
    return false;
}

const COMPACT_GEN_OUTPUT_MEDIA_SETTING_KEYS = [
    'generatedImages',
    'generatedImageUrl',
    'mjImages',
    'previewMjImages',
    'batchImages',
    '_mjAssetIds',
    '_mjPreviewAssetIds',
    '_contentAssetId',
    '_assetId',
    '_compactOriginalRelPath',
    '_globalOssUrlOnly',
    'previewActualSize',
    'previewSize',
    'imageSize',
    'previewSourceModel',
    'selectedPreviewImage',
    'selectedMjImageIndex',
    /** 视频节点再次生成：同步清封面 / 本地播放链，避免轻度动画下旧成片仍挂在预览区 */
    'videoPosterUrl',
    '_localVideoPlaybackUrl',
    '_canvasDisplayPreviewUrl',
    '_localCacheAssetId',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
    '_batchOutputInputImageIds',
    'previewOssRemoteUrl',
    '_sourceRemoteResultUrl',
] as const;

/**
 * 再次生成开跑时清掉节点预览媒体与历史缓存；不修改 width/height 等布局尺寸。
 * 生成参数（模型、比例、参考图等）保留在 settings 中。
 */
export function buildCompactGenNodeRegenerateClearPatch(node: CanvasNode): Partial<CanvasNode> {
    const archivedResults = getCompactGenResultEntries(node);
    const nextSettings = {
        ...(node.settings || {}),
        ...(archivedResults.length > 0
            ? {
                  generationVersions: archivedResults,
                  activeGenerationVersionIndex: Math.min(
                      Math.max(
                          0,
                          Number(
                              (node.settings as Record<string, unknown> | undefined)
                                  ?.activeGenerationVersionIndex ?? 0,
                          ),
                      ),
                      archivedResults.length - 1,
                  ),
                  _preGenerateSnapshot: true,
              }
            : {}),
    } as Record<string, unknown>;
    for (const key of COMPACT_GEN_OUTPUT_MEDIA_SETTING_KEYS) {
        // 须显式 undefined：updateNode 合并 settings 时 delete 掉的键不会覆盖旧值
        nextSettings[key] = undefined;
    }
    return {
        content: '',
        _contentAssetId: undefined,
        videoPosterUrl: undefined,
        errorMsg: undefined,
        settings: nextSettings,
    };
}

const MUSIC_GEN_OUTPUT_MEDIA_SETTING_KEYS = [
    'audioUrl',
    'musicTitle',
    'duration',
    '_audioAssetId',
    'remoteWaveformUrl',
    'musicAudioCropMode',
    'remoteTaskId',
    '_globalOssUrlOnly',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
] as const;

/** 音乐节点是否已有可播放成片 */
export function musicGenNodeHasDisplayContent(node: CanvasNode): boolean {
    if (node.type !== 'gen-music') return false;
    const s = (node.settings || {}) as Record<string, unknown>;
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content.length > 0) return true;
    if (typeof s.audioUrl === 'string' && s.audioUrl.trim()) return true;
    if (typeof s._ossRemoteUrl === 'string' && s._ossRemoteUrl.trim()) return true;
    return false;
}

/** 再次生成音乐：清预览媒体，续写模式保留 clipId / continueClipId */
export function buildMusicGenNodeRegenerateClearPatch(node: CanvasNode): Partial<CanvasNode> {
    const nextSettings = { ...(node.settings || {}) } as Record<string, unknown>;
    const mode = (nextSettings.mode as string) || 'inspiration';
    for (const key of MUSIC_GEN_OUTPUT_MEDIA_SETTING_KEYS) {
        delete nextSettings[key];
    }
    if (mode !== 'extend') {
        delete nextSettings.clipId;
    }
    nextSettings.musicAudioCropMode = false;
    return {
        content: '',
        errorMsg: undefined,
        settings: nextSettings,
    };
}

const SPEECH_GEN_OUTPUT_MEDIA_SETTING_KEYS = [
    'audioUrl',
    'speechAudioStrip',
    'speechAudioCropMode',
    '_audioAssetId',
    '_globalOssUrlOnly',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
] as const;

/** 语音节点是否已有可播放成片 */
export function speechGenNodeHasDisplayContent(node: CanvasNode): boolean {
    if (node.type !== 'gen-speech') return false;
    const s = (node.settings || {}) as Record<string, unknown>;
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content.length > 0) return true;
    if (typeof s.audioUrl === 'string' && s.audioUrl.trim()) return true;
    return false;
}

/** 再次合成语音：清预览媒体，保留音色/克隆等生成参数 */
export function buildSpeechGenNodeRegenerateClearPatch(node: CanvasNode): Partial<CanvasNode> {
    const nextSettings = { ...(node.settings || {}) } as Record<string, unknown>;
    for (const key of SPEECH_GEN_OUTPUT_MEDIA_SETTING_KEYS) {
        delete nextSettings[key];
    }
    nextSettings.speechAudioCropMode = false;
    return {
        content: '',
        previewType: undefined,
        errorMsg: undefined,
        settings: nextSettings,
    };
}

const PREVIEW_NODE_OUTPUT_MEDIA_SETTING_KEYS = [
    'generatedImages',
    'previewMjImages',
    'previewMjVideos',
    PREVIEW_MJ_OSS_REMOTE_URLS_KEY,
    'previewActualSize',
    'previewSize',
    '_contentAssetId',
    '_thumbnailAssetId',
    '_isStoryboardMosaic',
    '_stitchedFullUrl',
    '_stitchedPreviewUrl',
    'selectedPreviewImageIndex',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
] as const;

/**
 * 预览节点是否存有本节点回写的成片（不含仅由上游连线展示的 input-image 等）
 */
export function previewNodeHasStoredDisplayContent(node: CanvasNode): boolean {
    if (node.type !== 'preview') return false;
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content.length > 0) return true;
    const mj = node.previewMjImages as string[] | undefined;
    if (Array.isArray(mj) && mj.some((u) => typeof u === 'string' && u.trim())) return true;
    const mjv = node.previewMjVideos as string[] | undefined;
    if (Array.isArray(mjv) && mjv.some((u) => typeof u === 'string' && u.trim())) return true;
    if (typeof node.selectedPreviewImage === 'string' && node.selectedPreviewImage.trim()) return true;
    if (typeof node.selectedPreviewVideo === 'string' && node.selectedPreviewVideo.trim()) return true;
    const s = (node.settings || {}) as Record<string, unknown>;
    if (s._isStoryboardMosaic && typeof s._stitchedFullUrl === 'string' && s._stitchedFullUrl.trim()) {
        return true;
    }
    const gen = s.generatedImages;
    if (Array.isArray(gen) && gen.length > 0) {
        for (const it of gen) {
            if (!it || typeof it !== 'object') continue;
            const o = it as Record<string, unknown>;
            if (typeof o.thumbUrl === 'string' && o.thumbUrl.trim()) return true;
            if (typeof o.fullUrl === 'string' && o.fullUrl.trim()) return true;
            if (typeof o.url === 'string' && o.url.trim()) return true;
        }
    }
    for (const key of ['previewMjImages', 'previewMjVideos'] as const) {
        const arr = s[key];
        if (Array.isArray(arr) && arr.some((u) => typeof u === 'string' && u.trim())) return true;
    }
    if (typeof s._ossRemoteUrl === 'string' && s._ossRemoteUrl.trim()) return true;
    return false;
}

/** 再次生成时清预览节点本节点缓存的成片 */
export function buildPreviewNodeRegenerateClearPatch(node: CanvasNode): Partial<CanvasNode> {
    const nextSettings = { ...(node.settings || {}) } as Record<string, unknown>;
    for (const key of PREVIEW_NODE_OUTPUT_MEDIA_SETTING_KEYS) {
        delete nextSettings[key];
    }
    return {
        content: '',
        previewType: undefined,
        selectedPreviewImage: undefined,
        selectedPreviewVideo: undefined,
        previewMjImages: undefined,
        previewMjVideos: undefined,
        _contentAssetId: undefined,
        _previewMjAssetIds: undefined,
        errorMsg: undefined,
        settings: nextSettings,
    };
}

/** 统一判断：再次生成前是否需清空节点预览 */
export function genNodeHasDisplayContent(node: CanvasNode): boolean {
    switch (node.type) {
        case 'gen-music':
            return musicGenNodeHasDisplayContent(node);
        case 'gen-speech':
            return speechGenNodeHasDisplayContent(node);
        case 'preview':
            return previewNodeHasStoredDisplayContent(node);
        case 'gen-image':
        case 'gen-video':
            return compactGenNodeHasDisplayContent(node);
        default:
            return false;
    }
}

/** 按节点类型构建再次生成清空 patch */
export function buildGenNodeRegenerateClearPatch(node: CanvasNode): Partial<CanvasNode> {
    switch (node.type) {
        case 'gen-music':
            return buildMusicGenNodeRegenerateClearPatch(node);
        case 'gen-speech':
            return buildSpeechGenNodeRegenerateClearPatch(node);
        case 'preview':
            return buildPreviewNodeRegenerateClearPatch(node);
        case 'gen-image':
        case 'gen-video':
            if (isCompactGenerationWidgetNode(node)) {
                return buildCompactGenNodeRegenerateClearPatch(node);
            }
            return {};
        default:
            return {};
    }
}

/** 解析与源生成节点关联的预览节点（连线 + selectedPreviewId / _autoCreatedPreviewId） */
export function getPreviewNodesLinkedToSource(
    sourceNode: CanvasNode,
    connections: Array<{ from: string; to: string }>,
    nodes: CanvasNode[]
): CanvasNode[] {
    const out: CanvasNode[] = [];
    const seen = new Set<string>();
    for (const c of connections) {
        if (c.from !== sourceNode.id) continue;
        const target = nodes.find((n) => n.id === c.to);
        if (target?.type === 'preview' && !seen.has(target.id)) {
            seen.add(target.id);
            out.push(target);
        }
    }
    const s = (sourceNode.settings || {}) as Record<string, unknown>;
    for (const key of ['selectedPreviewId', '_autoCreatedPreviewId'] as const) {
        const pid = s[key] as string | undefined;
        if (!pid || seen.has(pid)) continue;
        const preview = nodes.find((n) => n.id === pid);
        if (preview?.type === 'preview') {
            seen.add(pid);
            out.push(preview);
        }
    }
    return out;
}

type GeneratedImageItem = {
    id: string;
    thumbUrl: string;
    fullUrl: string;
    createdAt: number;
    assetId?: string;
    dataUrl?: string;
};

function cloneGeneratedImages(raw: unknown): GeneratedImageItem[] | undefined {
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    const out: GeneratedImageItem[] = [];
    for (const it of raw) {
        if (!it || typeof it !== 'object') continue;
        const o = it as Record<string, unknown>;
        const thumbUrl = typeof o.thumbUrl === 'string' ? o.thumbUrl : '';
        const fullUrl = typeof o.fullUrl === 'string' ? o.fullUrl : '';
        const url = typeof o.url === 'string' ? o.url : '';
        const resolved = thumbUrl || fullUrl || url;
        if (!resolved) continue;
        out.push({
            id: typeof o.id === 'string' ? o.id : `gi_${Date.now()}_${out.length}`,
            thumbUrl: thumbUrl || resolved,
            fullUrl: fullUrl || resolved,
            createdAt: typeof o.createdAt === 'number' ? o.createdAt : Date.now(),
            ...(typeof o.assetId === 'string' ? { assetId: o.assetId } : {}),
            ...(typeof o.dataUrl === 'string' ? { dataUrl: o.dataUrl } : {}),
        });
    }
    return out.length > 0 ? out : undefined;
}

function isVideoNode(node: CanvasNode, settings: Record<string, unknown>): boolean {
    return node.type === 'gen-video' || node.type === 'motion-control' || settings.mediaType === 'video';
}

function pickDisplayThumb(
    node: CanvasNode,
    settings: Record<string, unknown>,
    generatedImages?: GeneratedImageItem[]
): string {
    const gi = generatedImages?.[0];
    const ossThumb =
        typeof settings._ossThumbnailUrl === 'string' ? settings._ossThumbnailUrl.trim() : '';
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    for (const u of [gi?.thumbUrl, ossThumb, content]) {
        if (u && isLikelyImageDisplayUrl(u)) return u;
    }
    return content;
}

function pickPlaybackOrFullUrl(
    node: CanvasNode,
    settings: Record<string, unknown>,
    generatedImages?: GeneratedImageItem[]
): string {
    const gi = generatedImages?.[0];
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    // 本地模式：content 上的 asset.localhost / blob 视频优先，勿被残留 _ossRemoteUrl 抢走
    if (isCanvasLocalCacheMode()) {
        if (content && (isTauriAssetProtocolUrl(content) || isLocalVideoOriginalUrl(content))) {
            return content;
        }
        if (gi?.fullUrl && (isTauriAssetProtocolUrl(gi.fullUrl) || isLocalVideoOriginalUrl(gi.fullUrl))) {
            return gi.fullUrl;
        }
    }
    const ossRemote =
        typeof settings._ossRemoteUrl === 'string' ? settings._ossRemoteUrl.trim() : '';
    if (ossRemote && !isCanvasLocalCacheMode()) return ossRemote;
    if (gi?.fullUrl) return gi.fullUrl;
    if (gi?.thumbUrl) return gi.thumbUrl;
    return content;
}

/**
 * 灯箱必须打开「当前主图」对应结果：优先用画布正在显示的缩略图匹配条目，
 * 再回退 activeGenerationVersionIndex（避免 OSS 下 _ossRemoteUrl 残留指向其它结果）。
 * @param preferredDisplayUrl 节点预览实际 src（可与 settings 不同步，如粘滞预览）
 */
export function pickActiveCompactGenResultEntry(
    node: CanvasNode,
    preferredDisplayUrl?: string | null,
): CompactGenResultEntry | null {
    const entries = getCompactGenResultEntries(node);
    if (entries.length === 0) return null;
    const settings = (node.settings || {}) as Record<string, unknown>;
    const activeIndex = Math.min(
        Math.max(0, Number(settings.activeGenerationVersionIndex ?? 0)),
        entries.length - 1,
    );
    const mainThumb =
        compactResultString(preferredDisplayUrl) ||
        compactResultString(settings._ossThumbnailUrl) ||
        compactResultString(settings._canvasDisplayPreviewUrl) ||
        compactResultString(node.thumbnailUrl) ||
        compactResultString(node.content) ||
        compactResultString(
            (settings.generatedImages as Array<{ thumbUrl?: string }> | undefined)?.[0]?.thumbUrl,
        );
    if (mainThumb) {
        const matched = entries.find((entry) => {
            const candidates = [
                entry.ossThumbnailUrl,
                entry.thumbnailUrl,
                entry.content,
                entry.ossRemoteUrl,
                entry.originalUrl,
            ];
            return candidates.some((u) => {
                const candidate = compactResultString(u);
                if (!candidate) return false;
                if (candidate === mainThumb) return true;
                if (isOssPublicHttpUrl(candidate) && isOssPublicHttpUrl(mainThumb)) {
                    return (
                        (normalizeOssPublicHttpUrl(candidate) || candidate) ===
                        (normalizeOssPublicHttpUrl(mainThumb) || mainThumb)
                    );
                }
                return false;
            });
        });
        if (matched) return matched;
        // 主图是 thumbnails/ 时，用 dedup 反查原图再匹配条目
        const fromThumbOriginal = pickCompactOssOriginalUrl(mainThumb);
        if (fromThumbOriginal) {
            const byOriginal = entries.find((entry) => {
                const originals = [
                    entry.ossRemoteUrl,
                    entry.originalUrl,
                    pickCompactOssOriginalUrl(entry.ossRemoteUrl, entry.originalUrl, entry.thumbnailUrl),
                ];
                return originals.some((u) => compactResultString(u) === fromThumbOriginal);
            });
            if (byOriginal) return byOriginal;
        }
    }
    return entries[activeIndex] || entries[0] || null;
}

/**
 * OSS 双击灯箱：以「当前预览 src」为准解析对应 images/ 原图。
 * 禁止回落未对齐主图的残留 _ossRemoteUrl（否则会打开其它结果）。
 */
export function resolveCompactGenMainDisplayOriginalUrl(
    node: CanvasNode,
    liveDisplayUrl?: string | null,
): { originalUrl: string; displayUrl: string; entry: CompactGenResultEntry | null } {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const live = compactResultString(liveDisplayUrl);
    const liveIsBlobOrLocal =
        !!live &&
        (live.startsWith('blob:') ||
            live.startsWith('data:') ||
            live.startsWith('asset:') ||
            live.startsWith('local-asset://') ||
            live.startsWith('content_ref:'));
    // 预览 src 优先；若是 blob/本地壳，再回退节点当前主图缩略图字段（勿把其它历史条目混进来）
    const displayCandidates =
        live && !liveIsBlobOrLocal
            ? [live]
            : [
                  compactResultString(settings._ossThumbnailUrl),
                  compactResultString(node.content),
                  compactResultString(
                      (settings.generatedImages as Array<{ thumbUrl?: string }> | undefined)?.[0]
                          ?.thumbUrl,
                  ),
                  compactResultString(settings._canvasDisplayPreviewUrl),
                  compactResultString(node.thumbnailUrl),
                  liveIsBlobOrLocal ? live : '',
              ].filter((url, index, all) => !!url && all.indexOf(url) === index);
    const entries = getCompactGenResultEntries(node);
    const multiResult = entries.length > 1;

    // 1) OSS 上传时记录的 displayUrl→remoteUrl 精确索引是当前缩略图的权威配对。
    // 它与生产历史使用同一上传结果，可修复旧节点 generationVersions 已被标量 remote 污染的情况。
    for (const display of displayCandidates) {
        if (!isOssPublicHttpUrl(display) || !/\/thumbnails\//i.test(display)) continue;
        const exactMapped = lookupGlobalOssRemoteByDisplayUrl(display);
        if (
            exactMapped &&
            isOssPublicHttpUrl(exactMapped) &&
            !/\/thumbnails\//i.test(exactMapped)
        ) {
            const normalized = normalizeOssPublicHttpUrl(exactMapped) || exactMapped;
            const mappedEntry =
                entries.find((candidateEntry) =>
                    [
                        candidateEntry.ossThumbnailUrl,
                        candidateEntry.thumbnailUrl,
                        candidateEntry.content,
                    ].some((raw) => {
                        const candidate = compactResultString(raw);
                        if (!candidate) return false;
                        return (
                            (normalizeOssPublicHttpUrl(candidate) || candidate) ===
                            (normalizeOssPublicHttpUrl(display) || display)
                        );
                    }),
                ) || null;
            return { originalUrl: normalized, displayUrl: display, entry: mappedEntry };
        }
    }

    // 2) 当前展示 URL 与历史条目缩略图精确配对时，条目自带 images/ 原图是次级权威值。
    for (const display of displayCandidates) {
        const normalizedDisplay =
            isOssPublicHttpUrl(display) ? normalizeOssPublicHttpUrl(display) || display : display;
        const exactEntry = entries.find((candidateEntry) =>
            [
                candidateEntry.ossThumbnailUrl,
                candidateEntry.thumbnailUrl,
                candidateEntry.content,
                candidateEntry.ossRemoteUrl,
                candidateEntry.originalUrl,
            ].some((raw) => {
                const candidate = compactResultString(raw);
                if (!candidate) return false;
                const normalizedCandidate =
                    isOssPublicHttpUrl(candidate)
                        ? normalizeOssPublicHttpUrl(candidate) || candidate
                        : candidate;
                return normalizedCandidate === normalizedDisplay;
            }),
        );
        if (!exactEntry) continue;
        // 多结果：只信任条目上非 thumbnails 的成对原图，禁止用 dedup 把 A 的 thumb 映射成 B
        const pairedRemote =
            (exactEntry.ossRemoteUrl &&
            isOssPublicHttpUrl(exactEntry.ossRemoteUrl) &&
            !/\/thumbnails\//i.test(exactEntry.ossRemoteUrl)
                ? normalizeOssPublicHttpUrl(exactEntry.ossRemoteUrl) || exactEntry.ossRemoteUrl
                : '') ||
            (exactEntry.originalUrl &&
            /^https?:\/\//i.test(exactEntry.originalUrl) &&
            !/\/thumbnails\//i.test(exactEntry.originalUrl)
                ? exactEntry.originalUrl
                : '') ||
            (() => {
                const full = compactResultString(exactEntry.generatedImages[0]?.fullUrl);
                return full &&
                    isOssPublicHttpUrl(full) &&
                    !/\/thumbnails\//i.test(full)
                    ? normalizeOssPublicHttpUrl(full) || full
                    : '';
            })();
        if (pairedRemote) {
            return { originalUrl: pairedRemote, displayUrl: display, entry: exactEntry };
        }
        if (!multiResult) {
            const exactOriginal = pickCompactOssOriginalUrl(
                exactEntry.ossRemoteUrl,
                exactEntry.originalUrl,
                compactResultString(exactEntry.generatedImages[0]?.fullUrl),
                display,
            );
            if (exactOriginal) {
                return { originalUrl: exactOriginal, displayUrl: display, entry: exactEntry };
            }
        }
    }

    const displayUrl = displayCandidates[0] || '';

    // 3) 单结果才允许 thumbnails/ 走包含模糊 stem 的完整 dedup；多结果禁止，避免串图
    if (!multiResult) {
        for (const display of displayCandidates) {
            const fromDisplay = pickCompactOssOriginalUrl(display);
            if (!fromDisplay) continue;
            const byOriginal = entries.find(
                (candidateEntry) =>
                    pickCompactOssOriginalUrl(
                        candidateEntry.ossRemoteUrl,
                        candidateEntry.originalUrl,
                    ) === fromDisplay,
            );
            return {
                originalUrl: fromDisplay,
                displayUrl: display,
                entry: byOriginal || entries[0] || null,
            };
        }
    }

    const entry = pickActiveCompactGenResultEntry(node, displayUrl || live);

    // 4) 节点 settings 原图：必须与当前预览 thumb 可对上
    // 多结果禁止「无 displayUrl 就回落标量 _ossRemoteUrl」（常为最新一张，会串图）
    const settingsRemote =
        compactResultString(settings._ossRemoteUrl) ||
        (!multiResult ? getGenNodeOssOriginalUrl(node) || '' : '') ||
        '';
    const settingsThumb = compactResultString(settings._ossThumbnailUrl);
    if (settingsRemote && !/\/thumbnails\//i.test(settingsRemote)) {
        const remoteNorm = pickCompactOssOriginalUrl(settingsRemote) || settingsRemote;
        const alignedWithDisplay =
            !!displayUrl &&
            (settingsThumb === displayUrl ||
                displayUrl === remoteNorm ||
                (!multiResult && pickCompactOssOriginalUrl(displayUrl) === remoteNorm));
        if (alignedWithDisplay || (!multiResult && !displayUrl)) {
            return { originalUrl: remoteNorm, displayUrl, entry };
        }
    }

    // 5) 多结果且 settings 主图字段已对齐当前 active 条目
    if (entry) {
        const entryThumb = compactResultString(entry.ossThumbnailUrl || entry.thumbnailUrl || entry.content);
        const entryRemote =
            (entry.ossRemoteUrl && !/\/thumbnails\//i.test(entry.ossRemoteUrl)
                ? entry.ossRemoteUrl
                : '') ||
            (entry.originalUrl && !/\/thumbnails\//i.test(entry.originalUrl) ? entry.originalUrl : '');
        const displayAligned =
            !!displayUrl &&
            (entryThumb === displayUrl ||
                (normalizeOssPublicHttpUrl(entryThumb) || entryThumb) ===
                    (normalizeOssPublicHttpUrl(displayUrl) || displayUrl));
        // 多结果：必须与当前预览 display 对齐；禁止仅用 settingsThumb===entryThumb 放行（active 条目可能是最新一轮）
        if (
            entryRemote &&
            (displayAligned || (!multiResult && !displayUrl))
        ) {
            return {
                originalUrl: normalizeOssPublicHttpUrl(entryRemote) || entryRemote,
                displayUrl: displayUrl || entryThumb,
                entry,
            };
        }
    }

    // 当前展示 URL 未与任何原图完成配对；不要把 active/旧条目伪装成匹配结果。
    return { originalUrl: '', displayUrl, entry: null };
}

/** 从紧凑绘画/视频节点构建灯箱 HistoryItem */
export async function buildCompactGenNodeLightboxPayload(
    node: CanvasNode,
    options?: {
        modelName?: string;
        isVideoNode?: boolean;
        displayFallbackUrl?: string;
    }
): Promise<HistoryItem> {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const isVideo = options?.isVideoNode ?? isVideoNode(node, settings);
    const nodeGlobalOss = settings._globalOssUrlOnly === true;
    const generatedImages = cloneGeneratedImages(settings.generatedImages);
    const gi = generatedImages?.[0];

    const activeLocalEntry = isCanvasLocalCacheMode() && !nodeGlobalOss
        ? pickActiveCompactGenResultEntry(node, options?.displayFallbackUrl)
        : null;
    const assetId =
        nodeGlobalOss
            ? ''
            : (
                  activeLocalEntry?.assetId?.trim() ||
                  gi?.assetId?.trim() ||
                  (typeof settings._localCacheAssetId === 'string' ? settings._localCacheAssetId.trim() : '') ||
                  (typeof settings._contentAssetId === 'string' ? settings._contentAssetId.trim() : '') ||
                  (typeof settings._assetId === 'string' ? settings._assetId.trim() : '') ||
                  (typeof node._contentAssetId === 'string' ? node._contentAssetId.trim() : '')
              );

    const baseMeta = {
        id: `${node.id}_lightbox`,
        prompt: (node.prompt || '').trim(),
        modelName: options?.modelName || '',
        time: '',
        status: 'completed' as const,
        progress: 100,
    };

    const displayFallback = (() => {
        const u = options?.displayFallbackUrl?.trim();
        if (!u || u.startsWith('local-asset://') || u.startsWith('content_ref:')) return '';
        return u;
    })();

    const ossRemote =
        (typeof settings._ossRemoteUrl === 'string' ? settings._ossRemoteUrl.trim() : '') || '';
    const genFullForOss = gi?.fullUrl?.trim() || '';
    const ossThumb =
        (typeof settings._ossThumbnailUrl === 'string' ? settings._ossThumbnailUrl.trim() : '') ||
        gi?.thumbUrl?.trim() ||
        '';
    const displayFallbackOss =
        displayFallback && isOssPublicHttpUrl(displayFallback) ? displayFallback : '';
    const contentOss =
        typeof node.content === 'string' && isOssPublicHttpUrl(node.content.trim())
            ? node.content.trim()
            : '';
    // 主图缩略图：仅用于反查原图，绝不能直接作为灯箱 url
    const mainThumbForOss =
        (displayFallbackOss && /\/thumbnails\//i.test(displayFallbackOss) ? displayFallbackOss : '') ||
        (ossThumb && /\/thumbnails\//i.test(ossThumb) ? ossThumb : '') ||
        (contentOss && /\/thumbnails\//i.test(contentOss) ? contentOss : '') ||
        displayFallbackOss ||
        ossThumb ||
        contentOss;

    const allowOssPayload = !isCanvasLocalCacheMode() || nodeGlobalOss;
    const multiResultEntries = allowOssPayload ? getCompactGenResultEntries(node) : [];
    const multiResult = multiResultEntries.length > 1;
    const normalizedDisplayFallback =
        displayFallbackOss && isOssPublicHttpUrl(displayFallbackOss)
            ? normalizeOssPublicHttpUrl(displayFallbackOss) || displayFallbackOss
            : displayFallbackOss;
    const displayFallbackMatchesStored =
        !displayFallbackOss ||
        [ossThumb, contentOss].some((stored) => {
            if (!stored) return false;
            const normalizedStored =
                isOssPublicHttpUrl(stored) ? normalizeOssPublicHttpUrl(stored) || stored : stored;
            return normalizedStored === normalizedDisplayFallback;
        });
    const allowSingleScalarFallback = !multiResult && displayFallbackMatchesStored;
    // 权威：按当前主图缩略图配对 images/（禁止先读标量 _ossRemoteUrl，多结果常为最新一张）
    const displayPaired =
        allowOssPayload && !isVideo
            ? resolveCompactGenMainDisplayOriginalUrl(
                  node,
                  displayFallback || mainThumbForOss || null,
              )
            : { originalUrl: '', displayUrl: '', entry: null as CompactGenResultEntry | null };
    const pairedOriginal =
        displayPaired.originalUrl && !/\/thumbnails\//i.test(displayPaired.originalUrl)
            ? displayPaired.originalUrl
            : '';
    const entryPairedOriginal =
        (displayPaired.entry?.ossRemoteUrl &&
        isOssPublicHttpUrl(displayPaired.entry.ossRemoteUrl) &&
        !/\/thumbnails\//i.test(displayPaired.entry.ossRemoteUrl)
            ? normalizeOssPublicHttpUrl(displayPaired.entry.ossRemoteUrl) ||
              displayPaired.entry.ossRemoteUrl
            : '') ||
        (displayPaired.entry?.originalUrl &&
        /^https?:\/\//i.test(displayPaired.entry.originalUrl) &&
        !/\/thumbnails\//i.test(displayPaired.entry.originalUrl)
            ? displayPaired.entry.originalUrl
            : '');
    // 视频：必须先拿 videos/ 播放链；封面 /images/ 或 thumb→images 绝不能当灯箱 src
    const ossVideoPlaybackCandidate = !allowOssPayload || !isVideo
        ? ''
        : pickCompactOssVideoPlaybackUrl(
              getGenNodeOssVideoPlaybackUrl(node),
              allowSingleScalarFallback ? ossRemote : '',
              allowSingleScalarFallback ? genFullForOss : '',
              allowSingleScalarFallback ? getGenNodeOssOriginalUrl(node) || undefined : undefined,
              displayFallbackOss,
              displayFallbackMatchesStored ? contentOss : '',
          );
    // 多结果：只允许 thumb→original / 条目配对；单结果才允许标量 remote 兜底
    const ossOriginalCandidate = !allowOssPayload
        ? ''
        : isVideo
          ? ossVideoPlaybackCandidate
          : pairedOriginal ||
            entryPairedOriginal ||
            pickCompactOssOriginalUrl(
                mainThumbForOss,
                displayFallbackOss,
                displayFallbackMatchesStored ? contentOss : '',
                allowSingleScalarFallback ? ossRemote : '',
                allowSingleScalarFallback ? genFullForOss : '',
                allowSingleScalarFallback ? getGenNodeOssOriginalUrl(node) || undefined : undefined,
            ) ||
            (allowSingleScalarFallback &&
            ossRemote &&
            isOssPublicHttpUrl(ossRemote) &&
            !/\/thumbnails\//i.test(ossRemote)
                ? normalizeOssPublicHttpUrl(ossRemote) || ossRemote
                : '') ||
            (allowSingleScalarFallback &&
            genFullForOss &&
            isOssPublicHttpUrl(genFullForOss) &&
            !/\/thumbnails\//i.test(genFullForOss)
                ? normalizeOssPublicHttpUrl(genFullForOss) || genFullForOss
                : '') ||
            (allowSingleScalarFallback &&
            ossRemote &&
            isOssPublicHttpUrl(ossRemote) &&
            /\/thumbnails\//i.test(ossRemote)
                ? ossImagesPathFromUrl(ossRemote)
                : '') ||
            (allowSingleScalarFallback && ossRemote && isHostedMediaOriginalImageUrl(ossRemote)
                ? ossRemote
                : '') ||
            (allowSingleScalarFallback && genFullForOss && isHostedMediaOriginalImageUrl(genFullForOss)
                ? genFullForOss
                : '') ||
            (allowSingleScalarFallback &&
            genFullForOss &&
            isOssPublicHttpUrl(genFullForOss) &&
            /\/images\//i.test(genFullForOss)
                ? genFullForOss
                : '');
    // 禁止把 thumbnails/ 当成「原图候选」
    const ossOriginalSafe =
        ossOriginalCandidate && !/\/thumbnails\//i.test(ossOriginalCandidate)
            ? ossOriginalCandidate
            : '';
    const ossHttps = !!ossOriginalSafe;
    const globalOssPreferred =
        allowOssPayload &&
        (nodeGlobalOss ||
            (isGlobalOssUploadEnabled() &&
                (ossHttps ||
                    !!(ossRemote && !/\/thumbnails\//i.test(ossRemote)) ||
                    !!(genFullForOss && !/\/thumbnails\//i.test(genFullForOss)) ||
                    !!mainThumbForOss)));

    if (assetId && !isVideo && !ossHttps && !globalOssPreferred) {
        try {
            const { readLocalCacheManifestAssetAsUrl } = await import('./historyLocalAssetResolve');
            const directLocalUrl = await readLocalCacheManifestAssetAsUrl(assetId);
            if (directLocalUrl) {
                return {
                    ...baseMeta,
                    type: 'image',
                    url: directLocalUrl,
                    originalUrl: directLocalUrl,
                    _assetId: assetId,
                    preferDisplayUrls: true,
                };
            }
        } catch {
            /* 回退 local-asset 占位 */
        }

        let originalFallbackUrl = gi?.fullUrl || '';
        if (!originalFallbackUrl || originalFallbackUrl.startsWith('blob:')) {
            const dataUrl = gi?.dataUrl;
            if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
                try {
                    const comma = dataUrl.indexOf(',');
                    if (comma > 0) {
                        const meta = dataUrl.slice(5, comma);
                        const mime = meta.split(';')[0] || 'application/octet-stream';
                        const isBase64 = meta.includes(';base64');
                        const payload = dataUrl.slice(comma + 1);
                        let bytes: Uint8Array;
                        if (isBase64) {
                            const bin = atob(payload);
                            bytes = new Uint8Array(bin.length);
                            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                        } else {
                            bytes = new TextEncoder().encode(decodeURIComponent(payload));
                        }
                        originalFallbackUrl = URL.createObjectURL(
                            new Blob([bytes as unknown as BlobPart], { type: mime })
                        );
                    }
                } catch {
                    /* keep */
                }
            }
        }
        if (!originalFallbackUrl || originalFallbackUrl.startsWith('local-asset://')) {
            if (displayFallback) originalFallbackUrl = displayFallback;
        }
        return {
            ...baseMeta,
            type: 'image',
            url: makeLocalAssetLightboxUrl(assetId),
            originalUrl: originalFallbackUrl,
            _assetId: assetId,
        };
    }

    // 本地视频：优先 convertFileSrc / content 直链，禁止灯箱再走 getAssetBlob 整段进堆
    if (assetId && isVideo && !ossHttps && !globalOssPreferred) {
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
            if (convertSrc) {
                return {
                    ...baseMeta,
                    type: 'video',
                    url: convertSrc,
                    originalUrl: convertSrc,
                    _assetId: assetId,
                    preferDisplayUrls: true,
                    videoPosterUrl: pickDisplayThumb(node, settings, generatedImages) || undefined,
                };
            }
            const { readLocalCacheManifestAssetAsUrl } = await import('./historyLocalAssetResolve');
            const directLocalUrl = await readLocalCacheManifestAssetAsUrl(assetId);
            if (directLocalUrl && isLocalVideoOriginalUrl(directLocalUrl)) {
                return {
                    ...baseMeta,
                    type: 'video',
                    url: directLocalUrl,
                    originalUrl: directLocalUrl,
                    _assetId: assetId,
                    preferDisplayUrls: true,
                    videoPosterUrl: pickDisplayThumb(node, settings, generatedImages) || undefined,
                };
            }
        } catch {
            /* fall through */
        }
        const contentPlay =
            (typeof node.content === 'string' && node.content.trim()) ||
            displayFallback ||
            '';
        if (contentPlay && isLocalVideoOriginalUrl(contentPlay)) {
            return {
                ...baseMeta,
                type: 'video',
                url: contentPlay,
                originalUrl: contentPlay,
                _assetId: assetId,
                preferDisplayUrls: true,
                videoPosterUrl: pickDisplayThumb(node, settings, generatedImages) || undefined,
            };
        }
        return {
            ...baseMeta,
            type: 'video',
            url: makeLocalAssetLightboxUrl(assetId),
            originalUrl: contentPlay || undefined,
            _assetId: assetId,
            preferDisplayUrls: true,
            videoPosterUrl: pickDisplayThumb(node, settings, generatedImages) || undefined,
        };
    }

    if (ossHttps || globalOssPreferred) {
        let remoteOriginal = isVideo
            ? ossOriginalSafe ||
              pickCompactOssVideoPlaybackUrl(
                  allowSingleScalarFallback ? genFullForOss : '',
                  allowSingleScalarFallback ? ossRemote : '',
                  getGenNodeOssVideoPlaybackUrl(node),
                  displayFallbackOss,
                  displayFallbackMatchesStored ? contentOss : '',
              )
            : ossOriginalSafe ||
              (allowSingleScalarFallback &&
              genFullForOss &&
              isOssPublicHttpUrl(genFullForOss) &&
              !/\/thumbnails\//i.test(genFullForOss)
                  ? genFullForOss
                  : '') ||
              (allowSingleScalarFallback &&
              ossRemote &&
              isOssPublicHttpUrl(ossRemote) &&
              !/\/thumbnails\//i.test(ossRemote)
                  ? ossRemote
                  : '') ||
              pickCompactOssOriginalUrl(
                  mainThumbForOss,
                  displayFallbackOss,
                  displayFallbackMatchesStored ? ossThumb : '',
                  displayFallbackMatchesStored ? contentOss : '',
              );
        if (
            !remoteOriginal &&
            !isVideo &&
            mainThumbForOss &&
            /\/thumbnails\//i.test(mainThumbForOss)
        ) {
            remoteOriginal =
                (await waitForPendingGlobalOssOriginalByDisplayUrl(mainThumbForOss)) || '';
        }
        // 视频禁止把 /images/ 封面开进灯箱；图片仍禁止 thumbnails/
        const remoteIsPlayableVideo =
            !!remoteOriginal &&
            (isLikelyVideoDisplayUrl(remoteOriginal) || /\/videos\//i.test(remoteOriginal)) &&
            !isLikelyImageDisplayUrl(remoteOriginal);
        if (
            remoteOriginal &&
            !/\/thumbnails\//i.test(remoteOriginal) &&
            (!isVideo || remoteIsPlayableVideo)
        ) {
            return {
                ...baseMeta,
                type: isVideo ? 'video' : 'image',
                url: remoteOriginal,
                originalUrl: remoteOriginal,
                _ossRemoteUrl: remoteOriginal,
                _globalOssUrlOnly: true,
                ossUploaded: true,
                // 禁止 App heal 用节点标量最新 remote 覆盖；灯箱直连 HTTPS
                preferDisplayUrls: true,
                ...(isVideo
                    ? {
                          videoPosterUrl:
                              pickDisplayThumb(node, settings, generatedImages) || undefined,
                      }
                    : {}),
            };
        }
        // 当前只有提前上屏的缩略图且 images/ 尚不可用：不要再走通用路径把小图开进灯箱。
        if (!isVideo && mainThumbForOss && /\/thumbnails\//i.test(mainThumbForOss)) {
            return {
                ...baseMeta,
                type: 'image',
                url: '',
                originalUrl: '',
                _globalOssUrlOnly: true,
                preferDisplayUrls: true,
            };
        }
    }

    let targetUrl = isVideo
        ? pickPlaybackOrFullUrl(node, settings, generatedImages)
        : pickDisplayThumb(node, settings, generatedImages) ||
          pickPlaybackOrFullUrl(node, settings, generatedImages);

    const compactRelPath =
        typeof settings._compactOriginalRelPath === 'string'
            ? settings._compactOriginalRelPath
            : null;

    if (targetUrl.startsWith('blob:')) {
        try {
            const { getFullBlobForDisplayUrl } = await import('./helpers');
            const fb = await getFullBlobForDisplayUrl(targetUrl, assetId ?? null, compactRelPath);
            if (fb) targetUrl = URL.createObjectURL(fb);
        } catch {
            /* keep */
        }
    }

    if (targetUrl.startsWith('blob:') && gi?.dataUrl?.startsWith('data:')) {
        try {
            const dataUrl = gi.dataUrl;
            const comma = dataUrl.indexOf(',');
            if (comma > 0) {
                const meta = dataUrl.slice(5, comma);
                const mime = meta.split(';')[0] || 'application/octet-stream';
                const isBase64 = meta.includes(';base64');
                const payload = dataUrl.slice(comma + 1);
                let bytes: Uint8Array;
                if (isBase64) {
                    const bin = atob(payload);
                    bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                } else {
                    bytes = new TextEncoder().encode(decodeURIComponent(payload));
                }
                targetUrl = URL.createObjectURL(
                    new Blob([bytes as unknown as BlobPart], { type: mime })
                );
            }
        } catch {
            /* keep */
        }
    }

    const ossFromNode = isVideo
        ? getGenNodeOssVideoPlaybackUrl(node) || getGenNodeOssOriginalUrl(node)
        : getGenNodeOssOriginalUrl(node);
    const ossFull = isVideo
        ? pickCompactOssVideoPlaybackUrl(ossFromNode, gi?.fullUrl, targetUrl, ossRemote) ||
          (ossFromNode && isLikelyVideoDisplayUrl(ossFromNode) ? ossFromNode : '') ||
          (gi?.fullUrl && isLikelyVideoDisplayUrl(gi.fullUrl) ? gi.fullUrl : '') ||
          targetUrl
        : (ossFromNode || '') ||
          gi?.fullUrl ||
          resolveGlobalOssThumbnailToOriginalUrl(targetUrl) ||
          targetUrl;

    const payload = {
        ...baseMeta,
        type: (isVideo ? 'video' : 'image') as 'image' | 'video',
        url: targetUrl,
        originalUrl: ossFull,
        ...(assetId ? { _assetId: assetId } : {}),
        ...(isVideo
            ? {
                  videoPosterUrl: pickDisplayThumb(node, settings, generatedImages) || undefined,
              }
            : {}),
    };

    if (isGlobalOssUploadEnabled() && (isOssPublicHttpUrl(targetUrl) || isOssPublicHttpUrl(ossFull) || ossFromNode)) {
        const remote = isVideo
            ? pickCompactOssVideoPlaybackUrl(ossFromNode, ossFull, targetUrl, ossRemote) ||
              (ossFromNode &&
              isOssPublicHttpUrl(ossFromNode) &&
              isLikelyVideoDisplayUrl(ossFromNode) &&
              !/\/thumbnails\//i.test(ossFromNode)
                  ? ossFromNode
                  : '')
            : pickCompactOssOriginalUrl(ossFromNode, ossFull, targetUrl, ossRemote, mainThumbForOss) ||
              (ossFromNode && isOssPublicHttpUrl(ossFromNode) && !/\/thumbnails\//i.test(ossFromNode)
                  ? ossFromNode
                  : '') ||
              (isOssPublicHttpUrl(ossFull) && !/\/thumbnails\//i.test(ossFull) ? ossFull : '') ||
              (isOssPublicHttpUrl(targetUrl) && !/\/thumbnails\//i.test(targetUrl) ? targetUrl : '');
        // 禁止把 thumbnails/ 写进灯箱 url（OSS URL 模式必须原图）；视频禁止 /images/ 封面
        if (
            remote &&
            !/\/thumbnails\//i.test(remote) &&
            (!isVideo || isLikelyVideoDisplayUrl(remote) || /\/videos\//i.test(remote))
        ) {
            return {
                ...payload,
                url: remote,
                originalUrl: remote,
                _ossRemoteUrl: remote,
                _globalOssUrlOnly: true,
                ossUploaded: true,
                preferDisplayUrls: true,
            };
        }
    }

    if (!isVideo && targetUrl.startsWith('blob:') && ossFromNode) {
        const ossPayload = {
            ...payload,
            url: ossFromNode,
            originalUrl: ossFromNode,
            _ossRemoteUrl: ossFromNode,
            _globalOssUrlOnly: true,
            ossUploaded: true,
            preferDisplayUrls: true,
        };
        return ossPayload;
    }

    if (!isVideo && targetUrl && isLikelyVideoDisplayUrl(targetUrl)) {
        return { ...payload, type: 'video' as const };
    }

    const mjThumbs = pickCompactMultiThumbList(settings);
    if (!isVideo && mjThumbs.length > 1) {
        const generated = cloneGeneratedImages(settings.generatedImages);
        const mjOriginals = mjThumbs.map((thumb, i) => {
            const gi = generated?.[i];
            const full = gi?.fullUrl?.trim() || thumb;
            return full;
        });
        const selectedIndex = Math.min(
            Math.max(0, Number(settings.selectedMjImageIndex ?? 0)),
            mjOriginals.length - 1,
        );
        const selectedUrl = mjOriginals[selectedIndex] || payload.url;
        return {
            ...payload,
            url: selectedUrl,
            originalUrl: selectedUrl,
            mjImages: mjOriginals,
            selectedMjImageIndex: selectedIndex,
        };
    }

    return payload;
}

/**
 * 将多结果条目投影为「当前主图」节点视图，复用单图灯箱 buildCompactGenNodeLightboxPayload 原图链路。
 * 不改动 OSS URL 解析规则，仅切换 settings / content 字段到该条目。
 */
export function buildCompactGenResultEntryLightboxSource(
    node: CanvasNode,
    entry: CompactGenResultEntry,
): CanvasNode {
    const settings = { ...(node.settings || {}) } as Record<string, unknown>;
    const generated = entry.generatedImages[0] || {};
    const displayUrl = entry.content || entry.thumbnailUrl || entry.originalUrl;
    // 原图仅认 images/ / 已存 ossRemote；禁止把 thumbnails/ 写进 fullUrl
    const originalUrl =
        pickCompactOssOriginalUrl(
            entry.ossRemoteUrl,
            entry.originalUrl,
            compactResultString(generated.fullUrl),
        ) ||
        (entry.ossRemoteUrl &&
        isOssPublicHttpUrl(entry.ossRemoteUrl) &&
        !/\/thumbnails\//i.test(entry.ossRemoteUrl)
            ? entry.ossRemoteUrl
            : '') ||
        (entry.originalUrl &&
        /^https?:\/\//i.test(entry.originalUrl) &&
        !/\/thumbnails\//i.test(entry.originalUrl)
            ? entry.originalUrl
            : '') ||
        (() => {
            const full = compactResultString(generated.fullUrl);
            return full && /^https?:\/\//i.test(full) && !/\/thumbnails\//i.test(full) ? full : '';
        })();
    const assetId = entry.assetId || compactResultString(generated.assetId);

    settings.generatedImages = [
        {
            ...generated,
            thumbUrl: entry.thumbnailUrl || entry.ossThumbnailUrl || displayUrl,
            // 没有原图时留空，避免下游把缩略图当成 fullUrl
            ...(originalUrl ? { fullUrl: originalUrl } : { fullUrl: undefined }),
            ...(assetId ? { assetId } : {}),
        },
    ];
    settings.generatedImageUrl = displayUrl;
    settings.selectedMjImageIndex = 0;
    settings.mjImages = [displayUrl];
    settings.previewMjImages = [displayUrl];
    settings.batchImages = [displayUrl];
    settings._mjAssetIds = assetId ? [assetId] : [];
    settings._mjPreviewAssetIds = entry.previewAssetId ? [entry.previewAssetId] : [];

    if (assetId) {
        settings._contentAssetId = assetId;
        settings._assetId = assetId;
        settings._localCacheAssetId = assetId;
    } else {
        delete settings._contentAssetId;
        delete settings._assetId;
        delete settings._localCacheAssetId;
    }

    const syncedOssRemote =
        pickCompactOssOriginalUrl(entry.ossRemoteUrl, originalUrl) ||
        (entry.ossRemoteUrl &&
        isOssPublicHttpUrl(entry.ossRemoteUrl) &&
        !/\/thumbnails\//i.test(entry.ossRemoteUrl)
            ? entry.ossRemoteUrl
            : '') ||
        (originalUrl &&
        /^https?:\/\//i.test(originalUrl) &&
        !/\/thumbnails\//i.test(originalUrl)
            ? originalUrl
            : '');
    if (syncedOssRemote) settings._ossRemoteUrl = syncedOssRemote;
    else delete settings._ossRemoteUrl;

    if (entry.ossThumbnailUrl) settings._ossThumbnailUrl = entry.ossThumbnailUrl;
    else if (entry.thumbnailUrl && isOssPublicHttpUrl(entry.thumbnailUrl)) {
        settings._ossThumbnailUrl = entry.thumbnailUrl;
    } else {
        delete settings._ossThumbnailUrl;
    }

    if (entry.globalOssUrlOnly) {
        settings._globalOssUrlOnly = true;
        settings._ossUrlOnlyMode = true;
    }

    return {
        ...node,
        content: displayUrl,
        ...(assetId ? { _contentAssetId: assetId } : { _contentAssetId: undefined }),
        ...(entry.mediaType === 'video'
            ? { videoPosterUrl: entry.videoPosterUrl || entry.thumbnailUrl || undefined }
            : {}),
        settings,
    };
}

/** 点击时先用节点缩略图，灯箱按各自的 assetId 读原图。 */
export function compactLocalImageLightboxItem(
    node: CanvasNode, assetId: string, modelName: string | undefined,
    media: Pick<CompactGenResultEntry, 'originalUrl' | 'thumbnailUrl' | 'generatedImages'>,
): HistoryItem {
    const savedImage = media.generatedImages[0]?.dataUrl;
    const originalUrl = typeof savedImage === 'string' && savedImage.startsWith('data:image/') &&
        (!media.originalUrl || media.originalUrl.startsWith('blob:') || isLocalAssetLightboxUrl(media.originalUrl))
        ? savedImage : media.originalUrl;
    return {
        id: `${node.id}_lightbox`, type: 'image', status: 'completed', progress: 100, time: '',
        prompt: node.prompt?.trim() || '', modelName: modelName || '', _assetId: assetId,
        url: makeLocalAssetLightboxUrl(assetId), originalUrl, thumbnailUrl: media.thumbnailUrl,
    };
}

/** 节点全屏保留整组图片，从画布当前选中的结果开始播放。 */
export async function buildCompactGenGalleryLightboxPayload(
    node: CanvasNode,
    modelName?: string,
): Promise<HistoryItem | null> {
    const entries = getCompactGenResultEntries(node);
    if (entries.length <= 1 || entries.some(entry => entry.mediaType !== 'image')) return null;
    const local = isCanvasLocalCacheMode() && !node.settings?._globalOssUrlOnly && !node.settings?._ossUrlOnlyMode;
    const slots = await Promise.all(entries.map(entry => local && entry.assetId && !entry.globalOssUrlOnly
        ? compactLocalImageLightboxItem(node, entry.assetId, modelName, entry)
        : buildCompactGenNodeLightboxPayload(buildCompactGenResultEntryLightboxSource(node, entry), {
            modelName, isVideoNode: false, displayFallbackUrl: entry.content || entry.thumbnailUrl || entry.originalUrl,
        })));
    const index = Math.min(
        Math.max(0, Number(node.settings?.activeGenerationVersionIndex ?? 0)),
        slots.length - 1,
    );
    return {
        ...slots[index],
        mjImages: slots.map(slot => isLocalAssetLightboxUrl(slot.url) ? slot.originalUrl || '' : slot.url || slot.originalUrl || ''),
        mjThumbnails: entries.map(entry => entry.thumbnailUrl || entry.ossThumbnailUrl || entry.content),
        _mjAssetIds: slots.map(slot => slot._assetId || ''),
        selectedMjImageIndex: index,
        preferDisplayUrls: slots.every(slot => slot.preferDisplayUrls === true),
    };
}

/** 多图画廊大图：与双击单图灯箱同一套原图 URL 解析 */
export async function resolveCompactGenResultEntryLightboxUrl(
    node: CanvasNode,
    entry: CompactGenResultEntry,
    options?: { modelName?: string },
): Promise<string> {
    const source = buildCompactGenResultEntryLightboxSource(node, entry);
    const payload = await buildCompactGenNodeLightboxPayload(source, {
        modelName: options?.modelName,
        isVideoNode: entry.mediaType === 'video',
        displayFallbackUrl: entry.content || entry.thumbnailUrl || entry.originalUrl,
    });
    const url = String(payload.url || '').trim();
    const original = String(payload.originalUrl || '').trim();
    // 与 Lightbox 一致：OSS 公网原图优先；local-asset 占位交给 Lightbox，画廊直接用 originalUrl / 解析结果
    if (url && !isLocalAssetLightboxUrl(url) && !url.startsWith('blob:')) {
        return (
            pickCompactOssOriginalUrl(payload._ossRemoteUrl, url, original) ||
            url
        );
    }
    if (original && !isLocalAssetLightboxUrl(original)) {
        return (
            pickCompactOssOriginalUrl(payload._ossRemoteUrl, original) ||
            original
        );
    }
    return (
        pickCompactOssOriginalUrl(payload._ossRemoteUrl, entry.ossRemoteUrl, entry.originalUrl) ||
        original ||
        url ||
        entry.originalUrl ||
        entry.content ||
        ''
    );
}
