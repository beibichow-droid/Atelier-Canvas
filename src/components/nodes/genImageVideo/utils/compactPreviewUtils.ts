import type { CanvasNode } from '../../../../types';
import { localCacheManager } from '../../../../hooks/useCacheDirectory';
import { thumbnailStore } from '../../../../utils/thumbnailStore';
import { contentStore } from '../../../../utils/contentStore';
import { calcInputImageNodeDisplaySize, isCanvasMediaDisplayFrameSettled } from '../../../../utils/imageOptimizer';
import { getAssetIdForDisplayBlobUrl } from '../../../../utils/helpers';
import {
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    isGenNodeCanvasThumbDisplayUrl,
    isLikelyOssThumbnailPixelSize,
    isOssPublicHttpUrl,
} from '../../../../utils/globalOssMaterial';

/** Vidu 等 S3 直链：与 PreviewNodeInline 一致，便于画布内联播放 */
export function isViduStyleVideoUrl(url: string | null): boolean {
    if (!url || typeof url !== 'string') return false;
    const u = url.toLowerCase();
    return (u.includes('prod-ss-vidu') || (u.includes('s3') && u.includes('amazonaws'))) && (u.includes('.mp4') || u.includes('/video'));
}

/** 解析标题栏「712×1292」「5504 × 3072」等为像素尺寸 */
export function parsePreviewSizeLabel(label: unknown): { w: number; h: number } | null {
    if (typeof label !== 'string') return null;
    const m = label.trim().match(/(\d+)\s*[×x]\s*(\d+)/i);
    if (!m) return null;
    const w = parseInt(m[1], 10);
    const h = parseInt(m[2], 10);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

/**
 * Parse a generation viewport ratio/size without coupling the canvas geometry
 * to any provider-specific resolution tier.
 */
export function parseCompactGenViewportRatio(
    value: unknown,
): { w: number; h: number } | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!raw || raw.toLowerCase() === 'auto' || raw === '自适应') return null;

    const ratio = raw.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
    const pixels = raw.match(/^(\d+(?:\.\d+)?)\s*[xX\u00d7]\s*(\d+(?:\.\d+)?)$/);
    const match = ratio || pixels;
    if (!match) return null;

    const w = Number(match[1]);
    const h = Number(match[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

/**
 * Extreme generation ratios still go to the provider unchanged. The canvas
 * viewport is intentionally less extreme so 1:8 / 8:1 nodes remain usable.
 * 2.6 is slightly longer than 21:9 (2.33) without becoming a screen-tall strip.
 */
export const COMPACT_GEN_VIEWPORT_MAX_DISPLAY_ASPECT = 2.6;

export function calcCompactGenViewportDisplaySize(
    sourceWidth: number,
    sourceHeight: number,
): { width: number; height: number } {
    if (
        !Number.isFinite(sourceWidth) ||
        !Number.isFinite(sourceHeight) ||
        sourceWidth <= 0 ||
        sourceHeight <= 0
    ) {
        return calcInputImageNodeDisplaySize(1, 1);
    }
    const sourceAspect = sourceWidth / sourceHeight;
    const displayAspect = Math.min(
        COMPACT_GEN_VIEWPORT_MAX_DISPLAY_ASPECT,
        Math.max(1 / COMPACT_GEN_VIEWPORT_MAX_DISPLAY_ASPECT, sourceAspect),
    );
    return calcInputImageNodeDisplaySize(displayAspect, 1);
}

/** 绘画/视频空态与回传包边：优先用用户选中（或记忆）的比例，而非固定 1:1 / 16:9 默认框 */
export function getCompactGenPreferredViewportRatio(
    node: Pick<CanvasNode, 'type' | 'settings'>,
): { w: number; h: number } | null {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return null;
    const settings = (node.settings || {}) as Record<string, unknown>;
    if (node.type === 'gen-image') {
        return (
            parseCompactGenViewportRatio(settings.gptImage2CustomSize) ||
            parseCompactGenViewportRatio(settings.ratio) ||
            parseCompactGenViewportRatio(settings.gptImage2AspectRatio)
        );
    }
    return parseCompactGenViewportRatio(settings.ratio);
}

/** resize: preserve the node's horizontal center and bottom edge. */
export function getCompactGenViewportResizePatch(
    node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
    ratioOrSize: unknown,
): Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'> | null {
    const ratio = parseCompactGenViewportRatio(ratioOrSize);
    if (!ratio) return null;
    const { width, height } = calcCompactGenViewportDisplaySize(ratio.w, ratio.h);
    return {
        x: node.x + (node.width - width) / 2,
        y: node.y + node.height - height,
        width,
        height,
    };
}

type CompactGenImageEntry = {
    id?: string;
    fullUrl?: string;
    thumbUrl?: string;
    url?: string;
    dataUrl?: string;
    assetId?: string;
};

type CompactGenMultiSlotLocalThumbContext = {
    node: CanvasNode;
    index: number;
    item?: CompactGenImageEntry | null;
    remoteHint?: string;
    rawSlot?: string;
};

function compactDataUrlToBlobUrl(dataUrl: unknown): string | null {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
    try {
        const comma = dataUrl.indexOf(',');
        if (comma <= 0) return null;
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
        return URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mime }));
    } catch {
        return null;
    }
}

function reviveCompactDeadBlobUrl(
    url: string,
    item?: CompactGenImageEntry,
): string {
    if (typeof url !== 'string' || !url.startsWith('blob:')) return url;
    const built = compactDataUrlToBlobUrl(item?.dataUrl);
    if (built) return built;
    const builtFromFull = compactDataUrlToBlobUrl(item?.fullUrl);
    if (builtFromFull) return builtFromFull;
    return url;
}

/** 多图宫格单槽：优先 OSS thumbnails / 本地 WebP preview，避免窗口加载 images/ 原图 */
function pickCompactGenMultiSlotDisplayUrl(
    node: CanvasNode,
    index: number,
    item?: CompactGenImageEntry | null,
    extraLists?: { mjImages?: string[]; previewMjImages?: string[] },
): string {
    const fullUrlHint =
        String(item?.fullUrl || item?.url || '').trim() ||
        getGenNodeOssOriginalUrl(node, index) ||
        '';
    const candidates = [
        item?.thumbUrl,
        extraLists?.mjImages?.[index],
        extraLists?.previewMjImages?.[index],
        getGenNodeOssDisplayUrl(node, index),
    ]
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.trim());
    for (const u of candidates) {
        if (canCompactGenMultiSlotDirectDisplayUrl(u)) return u;
        if (isGenNodeCanvasThumbDisplayUrl(u, { fullUrlHint })) return u;
    }
    return '';
}

/** 多图槽位是否可直接挂 <img>（OSS thumbnails / blob·data 预览 / content_ref）；禁止 https 原图直链 */
function canCompactGenMultiSlotDirectDisplayUrl(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (contentStore.isContentRef(u)) return true;
    if (u.startsWith('data:image/webp')) return true;
    // blob/data 在多图里经常是本地缓存原图；只有已经绑定到原图 assetId 的显示 blob 才当作缩略图。
    if (u.startsWith('blob:')) return !!getAssetIdForDisplayBlobUrl(u);
    if (u.startsWith('data:')) return false;
    if (/^https?:\/\//i.test(u) || u.startsWith('asset:')) {
        if (/\/thumbnails\//i.test(u) || /(?:[/\\]|%5[cC])thumbnails(?:[/\\]|%5[cC])/i.test(u)) return true;
        // Tauri convertFileSrc preview：可直挂；images/ 原图禁止
        try {
            // 延迟判断避免循环依赖过重；与 isGenNodeCanvasThumbDisplayUrl 对齐
            if (/asset\.(localhost|tauri\.localhost)/i.test(u) || u.startsWith('asset:')) {
                if (/preview_[^/\\%?]+\.webp/i.test(u)) return true;
                if (/(?:[/\\]|%5[cC])images(?:[/\\]|%5[cC])/i.test(u)) return false;
            }
        } catch {
            /* ignore */
        }
        // 全局 OSS 跳过本地缓存时，七牛等提供商可能只保留 images/ 原图链。
        // 多版本切换必须仍可直接展示，否则宫格会回退到上一版稳定缓存。
        if (isOssPublicHttpUrl(u)) return true;
        return false;
    }
    return false;
}

function addCompactMultiSlotAssetIdCandidate(out: string[], id: unknown): void {
    const v = String(id || '').trim();
    if (v && !out.includes(v)) out.push(v);
}

function getCompactMultiSlotNodeRootAssetIds(node: CanvasNode): string[] {
    const st = (node.settings || {}) as Record<string, unknown>;
    const out: string[] = [];
    addCompactMultiSlotAssetIdCandidate(out, (node as unknown as { _contentAssetId?: string })._contentAssetId);
    addCompactMultiSlotAssetIdCandidate(out, st._contentAssetId);
    addCompactMultiSlotAssetIdCandidate(out, st._assetId);
    addCompactMultiSlotAssetIdCandidate(out, getAssetIdForDisplayBlobUrl(String(node.content || '').trim()));
    return out;
}

function compactLikelyTaskRootsFromAssetId(id: string): string[] {
    const raw = String(id || '').trim();
    if (!raw) return [];
    const roots = new Set<string>();
    const withoutPreview = raw.replace(/^(?:preview_|thumb_)/i, '');
    [raw, withoutPreview].forEach((v) => {
        if (!v) return;
        roots.add(v);
        roots.add(v.replace(/_mj_\d+$/i, ''));
        roots.add(v.replace(/_batch_\d+$/i, ''));
        roots.add(v.replace(/_\d+$/i, ''));
    });
    roots.delete('');
    return [...roots];
}

function buildCompactMultiSlotAssetIdCandidates(
    node: CanvasNode,
    index: number,
): string[] {
    const st = (node.settings || {}) as Record<string, unknown>;
    const previewRaw = (st._mjPreviewAssetIds as unknown) || (node as { _previewMjAssetIds?: unknown })._previewMjAssetIds || [];
    const fromPreview = Array.isArray(previewRaw)
        ? String(previewRaw[index] || '').trim()
        : '';
    const mjRaw = (st._mjAssetIds as unknown) || [];
    const fromMj = Array.isArray(mjRaw) ? String(mjRaw[index] || '').trim() : '';
    const genItems = (st.generatedImages as CompactGenImageEntry[] | undefined) || [];
    const genItem = genItems[index];
    const fromGenerated = typeof genItem?.assetId === 'string' ? genItem.assetId.trim() : '';
    const fromGeneratedId = typeof genItem?.id === 'string' ? genItem.id.trim() : '';
    const taskBase = fromGeneratedId.replace(/_(batch_)?\d+$/, '') || fromGenerated.replace(/_\d+$/, '');
    const out: string[] = [];
    const push = (id: unknown) => addCompactMultiSlotAssetIdCandidate(out, id);
    push(fromPreview);
    if (taskBase) push(`${taskBase}_mj_${index}`);
    if (taskBase) push(`${taskBase}_batch_${index}`);
    if (taskBase) push(index === 0 ? taskBase : `${taskBase}_${index}`);
    push(fromGenerated);
    if (fromGenerated && !fromGenerated.includes('_mj_')) push(`${fromGenerated}_mj_${index}`);
    if (fromGenerated && !fromGenerated.includes('_batch_')) push(`${fromGenerated}_batch_${index}`);
    if (fromGenerated && /_\d+$/.test(fromGenerated)) {
        push(fromGenerated.replace(/_(\d+)$/, `_mj_${index}`));
        push(fromGenerated.replace(/_(\d+)$/, `_batch_${index}`));
    }
    push(fromMj);
    if (fromMj && !fromMj.includes('_mj_')) push(`${fromMj}_mj_${index}`);
    if (fromMj && !fromMj.includes('_batch_')) push(`${fromMj}_batch_${index}`);
    push(fromGeneratedId);
    for (const root of getCompactMultiSlotNodeRootAssetIds(node)) {
        push(index === 0 ? root : `${root}_${index}`);
        push(`${root}_mj_${index}`);
        push(`${root}_batch_${index}`);
    }
    return out;
}

async function readCompactGenMultiSlotLocalPreviewById(id: string): Promise<string | null> {
    const v = String(id || '').trim();
    if (!v) return null;
    const contentIds = [v];
    if (/^preview_/i.test(v)) contentIds.push(v.replace(/^preview_/i, ''));
    if (/^thumb_/i.test(v)) contentIds.push(v.replace(/^thumb_/i, ''));
    try {
        for (const contentId of contentIds) {
            const fromThumbStore = await thumbnailStore.getPreview(contentId);
            if (fromThumbStore) return fromThumbStore;
        }
    } catch {}
    try {
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable()) {
            for (const contentId of contentIds) {
                if (localCacheManager.hasThumbnail(contentId, 'preview')) {
                    const fromLocal = await localCacheManager.readThumbnail(contentId, 'preview');
                    if (fromLocal) return fromLocal;
                }
            }
            const directAssetIds = Array.from(
                new Set([
                    v,
                    ...contentIds.map((contentId) => `preview_${contentId}`),
                ]),
            );
            for (const assetId of directAssetIds) {
                const meta = localCacheManager.getAssetManifestMeta(assetId);
                const isPreviewAsset =
                    /^preview_/i.test(assetId) ||
                    /\/thumbnails\//i.test(meta?.fileName || '') ||
                    /(?:^|[\\/])thumbnails[\\/]/i.test(meta?.fileName || '') ||
                    /\.webp$/i.test(meta?.fileName || '');
                if (!isPreviewAsset || !localCacheManager.hasAsset(assetId)) continue;
                // 优先 convertFileSrc，避免 readAsDataURL 把多格缩略图塞进 JS 堆
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
                if (convertSrc) return convertSrc;
                const row = await localCacheManager.readAsset(assetId);
                if (!row?.blob) continue;
                const dataUrl = await new Promise<string | null>((resolve) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null);
                    fr.onerror = () => resolve(null);
                    fr.readAsDataURL(row.blob);
                });
                if (dataUrl) return dataUrl;
            }
        }
    } catch {}
    try {
        const { readLocalPreviewThumbnailAsUrl } = await import('../../../../utils/historyLocalAssetResolve');
        for (const contentId of contentIds) {
            const fromHybrid = await readLocalPreviewThumbnailAsUrl(contentId);
            if (fromHybrid) return fromHybrid;
        }
    } catch {}
    return null;
}

async function resolveCompactGenMultiSlotLocalPreview(
    ctx: CompactGenMultiSlotLocalThumbContext,
): Promise<string | null> {
    const candidates = buildCompactMultiSlotAssetIdCandidates(ctx.node, ctx.index);
    const rawSlot = String(ctx.rawSlot || '').trim();
    if (rawSlot.startsWith('blob:')) {
        addCompactMultiSlotAssetIdCandidate(candidates, getAssetIdForDisplayBlobUrl(rawSlot));
    }

    for (const id of candidates) {
        const preview = await readCompactGenMultiSlotLocalPreviewById(id);
        if (preview) return preview;
    }

    try {
        await localCacheManager.ensureRestored();
        if (!localCacheManager.isAvailable()) return null;
        const manifest = localCacheManager.getManifest();
        const assets = manifest?.assets || {};
        const relatedIds = new Set<string>();
        const remoteHint = String(ctx.remoteHint || ctx.item?.fullUrl || ctx.item?.url || '').trim();
        if (remoteHint) {
            for (const [assetId, meta] of Object.entries(assets)) {
                if (meta.remoteUrl === remoteHint) relatedIds.add(assetId);
            }
        }
        const rootTokens = new Set<string>();
        for (const id of candidates) {
            for (const root of compactLikelyTaskRootsFromAssetId(id)) rootTokens.add(root);
        }
        for (const [assetId, meta] of Object.entries(assets)) {
            const fileName = String(meta.fileName || '');
            const isThumb =
                /^preview_/i.test(assetId) ||
                /^thumb_/i.test(assetId) ||
                /(^|\/)thumbnails\//i.test(fileName);
            if (!isThumb) continue;
            const haystack = `${assetId} ${fileName}`;
            let matchedRoot = '';
            for (const root of rootTokens) {
                if (root && haystack.includes(root)) {
                    matchedRoot = root;
                    break;
                }
            }
            if (!matchedRoot) continue;
            const indexPatterns = [
                new RegExp(`(?:_mj_|_batch_|_)${ctx.index}(?:\\D|$)`, 'i'),
                new RegExp(`(?:_mj_|_batch_|_)${ctx.index + 1}(?:\\D|$)`, 'i'),
            ];
            if (indexPatterns.some((re) => re.test(haystack))) {
                relatedIds.add(assetId);
            }
        }
        for (const id of candidates) {
            const meta = assets[id];
            if (meta?.contentHash) {
                for (const [assetId, row] of Object.entries(assets)) {
                    if (assetId.startsWith('preview_')) continue;
                    if (row.contentHash && row.contentHash === meta.contentHash) relatedIds.add(assetId);
                }
            }
        }
        for (const id of relatedIds) {
            const preview = await readCompactGenMultiSlotLocalPreviewById(id);
            if (preview) return preview;
        }
    } catch {}
    return null;
}

/** 多图列表：取最长的一份，避免 mjImages + previewMjImages + batchImages 拼接导致索引错位 */
export function pickCompactMultiThumbList(
    st: Record<string, unknown>,
    nodePreviewMj?: string[],
): string[] {
    const trimList = (arr: unknown) =>
        (Array.isArray(arr) ? arr : [])
            .map((u) => String(u || '').trim())
            .filter((u) => u.length > 0);
    const candidates = [
        trimList(st.previewMjImages),
        trimList(nodePreviewMj),
        trimList(st.mjImages),
        trimList(st.batchImages),
        trimList(
            (st.generatedImages as CompactGenImageEntry[] | undefined)?.map(
                (g) => g.thumbUrl || g.fullUrl || g.url || '',
            ),
        ),
    ];
    let best: string[] = [];
    for (const list of candidates) {
        if (list.length > best.length) best = list;
    }
    return best;
}

/**
 * 绘画/视频紧凑节点是否已有可展示的图/视频结果。
 * 有媒体时改比例只写 settings，外框等 API 回传后再随图变尺。
 */
export function hasCompactGenDisplayedMedia(
    node: Pick<CanvasNode, 'type' | 'content' | 'settings'>,
): boolean {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content) return true;

    const settings = (node.settings || {}) as Record<string, unknown>;
    const generatedUrl =
        typeof settings.generatedImageUrl === 'string' ? settings.generatedImageUrl.trim() : '';
    if (generatedUrl) return true;

    if (pickCompactMultiThumbList(settings).length > 0) return true;

    const generated = settings.generatedImages as CompactGenImageEntry[] | undefined;
    if (
        Array.isArray(generated) &&
        generated.some((g) => {
            const u = String(g?.thumbUrl || g?.fullUrl || g?.url || g?.dataUrl || '').trim();
            return u.length > 0;
        })
    ) {
        return true;
    }

    const ossThumb =
        typeof settings._ossThumbnailUrl === 'string' ? settings._ossThumbnailUrl.trim() : '';
    if (ossThumb) return true;
    const ossRemote =
        typeof settings._ossRemoteUrl === 'string' ? settings._ossRemoteUrl.trim() : '';
    if (ossRemote) return true;

    return false;
}

/** 紧凑模式节点顶栏：与图片输入节点一致将「1344×768」显示为「1344 × 768」 */
export function formatCompactHeaderSizeLabel(raw: string): string {
    const s = String(raw).trim();
    const m = s.match(/^(\d+)\s*[×xX]\s*(\d+)$/);
    return m ? `${m[1]} × ${m[2]}` : s;
}

/** 将智适应包边（width/height + 分辨率文案）合并进节点 patch，供任务回写时同步收紧外框 */
export function mergeCompactGenMediaFitIntoCompletePatch(
    snap: CanvasNode,
    completePatch: Partial<CanvasNode>,
    mediaPixels?: { w: number; h: number } | null,
): Partial<CanvasNode> {
    if (!mediaPixels || mediaPixels.w <= 0 || mediaPixels.h <= 0) return completePatch;
    const mergedNode: CanvasNode = {
        ...snap,
        ...completePatch,
        settings: {
            ...((snap.settings || {}) as Record<string, unknown>),
            ...((completePatch.settings || {}) as Record<string, unknown>),
        },
    };
    const [fitted] = applyCompactGenMediaFitToNodesList(
        [mergedNode],
        snap.id,
        mediaPixels.w,
        mediaPixels.h,
    );
    if (fitted === mergedNode) return completePatch;
    return {
        ...completePatch,
        x: fitted.x,
        y: fitted.y,
        width: fitted.width,
        height: fitted.height,
        settings: fitted.settings as Record<string, unknown>,
    };
}

/**
 * 内嵌紧凑：回传图片/视频后按素材比例收紧节点外框（包边），并同步分辨率文案。
 * 展示尺寸与图片输入 / 轻壳共用 calcInputImageNodeDisplaySize，保持真实宽高比（不裁切）。
 * 空态选比例的软限制仍由 getCompactGenViewportResizePatch / calcCompactGenViewportDisplaySize 负责。
 */
export function applyCompactGenMediaFitToNodesList(
    prev: CanvasNode[],
    nodeId: string,
    mw: number,
    mh: number,
    options?: { actualSizeLabel?: { w: number; h: number } }
): CanvasNode[] {
    if (!Number.isFinite(mw) || !Number.isFinite(mh) || mw <= 0 || mh <= 0) return prev;
    const labelW = options?.actualSizeLabel?.w ?? mw;
    const labelH = options?.actualSizeLabel?.h ?? mh;
    if (!Number.isFinite(labelW) || !Number.isFinite(labelH) || labelW <= 0 || labelH <= 0) {
        return prev;
    }
    let changed = false;
    const next = prev.map((n) => {
        if (n.id !== nodeId) return n;
        const settings = { ...((n.settings || {}) as Record<string, unknown>) };
        const hasCustom = settings.hasCustomSize === true;
        const sizeStr = `${labelW}×${labelH}`;
        const existingActual = parsePreviewSizeLabel(settings.previewActualSize);
        const incomingAspect = mw / mh;
        const existingAspect =
            existingActual && existingActual.h > 0 ? existingActual.w / existingActual.h : 0;
        const aspectClose =
            existingAspect > 0 &&
            Math.abs(existingAspect - incomingAspect) / Math.max(existingAspect, incomingAspect) < 0.03;
        const dimClose =
            existingActual &&
            Math.abs(existingActual.w - mw) / Math.max(existingActual.w, mw) < 0.08 &&
            Math.abs(existingActual.h - mh) / Math.max(existingActual.h, mh) < 0.08;
        const keepExistingActual =
            existingActual &&
            existingActual.w > 0 &&
            existingActual.h > 0 &&
            !isLikelyOssThumbnailPixelSize(existingActual.w, existingActual.h) &&
            aspectClose &&
            dimClose;
        const incomingLooksLikeThumb = isLikelyOssThumbnailPixelSize(mw, mh);
        const actualStr = keepExistingActual
            ? `${existingActual!.w}×${existingActual!.h}`
            : incomingLooksLikeThumb
              ? aspectClose && typeof settings.previewActualSize === 'string'
                  ? settings.previewActualSize.trim()
                  : ''
              : sizeStr;

        // 回传素材：按真实像素智适应包边（与轻壳 applyCanvasNodeCompactMediaFitLive /
        // calcInputImageNodeDisplaySize 一致）。空态选比例仍走 getCompactGenViewportResizePatch。
        const { width: newWidth, height: newHeight } = hasCustom
            ? { width: n.width, height: n.height }
            : calcInputImageNodeDisplaySize(mw, mh);

        const sizeLabelChanged =
            settings.previewSize !== sizeStr ||
            (settings.previewActualSize || '') !== actualStr;
        const dimChanged =
            !hasCustom &&
            !isCanvasMediaDisplayFrameSettled(n.width, n.height, newWidth, newHeight, mw, mh);

        if (!sizeLabelChanged && !dimChanged) return n;

        changed = true;
        const nextSettings: Record<string, unknown> = { ...settings };
        if (actualStr) {
            nextSettings.previewActualSize = actualStr;
            nextSettings.previewSize = actualStr;
        } else {
            nextSettings.previewActualSize = undefined;
            nextSettings.previewSize = sizeStr;
        }
        if (dimChanged) {
            nextSettings.hasCustomSize = undefined;
            nextSettings.savedNodeWidth = undefined;
            nextSettings.savedNodeHeight = undefined;
        }
        return {
            ...n,
            ...(dimChanged
                ? {
                      x: n.x + (n.width - newWidth) / 2,
                      y: n.y + n.height - newHeight,
                      width: newWidth,
                      height: newHeight,
                  }
                : {}),
            settings: { ...(n.settings || {}), ...nextSettings },
        };
    });
    // 无变更时复用 prev：否则 map 新数组会让 React setState 无法 bailout，松手/轻壳 effect 反复整树重渲染
    return changed ? next : prev;
}

import { sanitizeGenerationApiErrorMessage } from '../../../../utils/apiGenerationErrorMessage';

/** 从节点状态汇总生成失败文案（与紧凑预览 / 轻量壳共用） */
export function getGenNodeErrorDisplay(
    node: Pick<CanvasNode, 'errorMsg' | 'settings'>,
    latestFailedHistoryError?: string,
): string {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const parts: string[] = [];
    if (node.errorMsg?.trim()) parts.push(sanitizeGenerationApiErrorMessage(node.errorMsg.trim()));
    const settingsError = settings.error;
    if (settingsError != null && settingsError !== '') {
        const errText = typeof settingsError === 'string' ? settingsError : JSON.stringify(settingsError);
        parts.push(sanitizeGenerationApiErrorMessage(errText));
    }
    const settingsErrorMsg = settings.errorMsg;
    if (typeof settingsErrorMsg === 'string' && settingsErrorMsg.trim()) {
        parts.push(sanitizeGenerationApiErrorMessage(settingsErrorMsg.trim()));
    }
    if (latestFailedHistoryError?.trim()) {
        parts.push(sanitizeGenerationApiErrorMessage(latestFailedHistoryError.trim()));
    }
    return [...new Set(parts)].join('\n');
}

export function isGenNodeBusyForErrorDisplay(
    node: Pick<CanvasNode, 'id' | 'isGenerating' | 'settings'>,
    generationTimers?: Record<string, number>,
): boolean {
    const settings = (node.settings || {}) as Record<string, unknown>;
    return !!(
        node.isGenerating ||
        settings.isGenerating ||
        (typeof generationTimers?.[node.id] === 'number' && (generationTimers[node.id] as number) > 0)
    );
}

/** 该节点最新一条生产历史已成功或仍在生成时，忽略节点上残留的失败文案 */
export function shouldSuppressGenNodeErrorForLatestHistory(
    latestHistoryStatus?: string | null,
): boolean {
    return latestHistoryStatus === 'completed' || latestHistoryStatus === 'generating';
}

export function shouldShowGenNodeFailureBanner(
    node: Pick<CanvasNode, 'id' | 'errorMsg' | 'isGenerating' | 'settings'>,
    opts?: {
        latestFailedHistoryError?: string;
        generationTimers?: Record<string, number>;
        latestHistoryStatus?: string | null;
    },
): { show: boolean; message: string } {
    if (shouldSuppressGenNodeErrorForLatestHistory(opts?.latestHistoryStatus)) {
        return { show: false, message: '' };
    }
    const message = getGenNodeErrorDisplay(node, opts?.latestFailedHistoryError);
    const show = !!message && !isGenNodeBusyForErrorDisplay(node, opts?.generationTimers);
    return { show, message };
}
