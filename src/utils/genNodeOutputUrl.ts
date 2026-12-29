import type { CanvasNode, Connection } from '../types';
import type { CompactGenResultEntry } from './compactGenVersions';
import { contentStore } from './contentStore';
import { getAssetIdForDisplayBlobUrl, getFullBlobForDisplayUrl, getFullBlobUrlForDisplayUrl } from './helpers';
import {
    deriveInputImageOssOriginalUrl,
    findHistoryItemForGenNode,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    getInputImageOssRemoteUrl,
    isGenNodeCanvasThumbDisplayUrl,
    isGlobalOssUrlOnlyNode,
    isOssPublicHttpUrl,
    isHostedMediaOriginalImageUrl,
    nodeHasLocalCacheAssetMarkers,
    normalizeOssPublicHttpUrl,
    pickHistoryOssOriginalUrl,
    pickHistoryOssUrlForGenNode,
    pickInputImageOssOriginalUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
    resolveLocalAssetRefForGenApi,
} from './globalOssMaterial';
import { isCanvasLocalCacheMode, isLocalCanvasDisplayUrl, isRemoteHttpUrl } from './canvasStorageMode';
import { isGlobalOssUploadEnabled } from './mediaHostingOss';
import { readLocalOriginalAssetAsUrl } from './historyLocalAssetResolve';
import { collectReferenceUrlsFromSourceNode } from './resolveNodeReferenceUrl';
import { isMediaUnavailablePlaceholderUrl } from './urlConverter';
import { getCanvasGenNodeThumbSyncUrl } from './canvasNodeThumbUrl';
import { isOssThumbnailDisplayUrl } from './ossThumbnailDisplayUrl';

type GenMediaImageEntry = { id?: string; fullUrl?: string; thumbUrl?: string; url?: string; assetId?: string };
type GenOutputResult = { url: string; assetId?: string } | null;

const genImageVideoOutputCache = new WeakMap<
    CanvasNode,
    {
        settings: CanvasNode['settings'];
        content: CanvasNode['content'];
        localCacheMode: boolean;
        ossUrlOnly: boolean;
        /** 全局 OSS 上传开关独立于 settings/content 变化，其切换必须使旧结果失效 */
        ossUploadEnabled: boolean;
        result: GenOutputResult;
    }
>();

function pickDisplayableMediaUrl(...candidates: (string | undefined)[]): string {
    for (const u of candidates) {
        const t = String(u || '').trim();
        if (t && !isMediaUnavailablePlaceholderUrl(t)) return t;
    }
    return '';
}

/** 本地缓存下游生成统一使用可恢复的资产句柄，避免传递会被回收的画布 blob URL。 */
function toLocalAssetRefForGenOutput(url: string, assetId?: string): string {
    const trimmed = String(url || '').trim();
    const id = String(assetId || '').trim();
    if (!trimmed.startsWith('blob:') || !id) return trimmed;
    return `local-asset://${id}`;
}

/** 多图 URL 列表：取最长的一份，避免 mjImages + previewMjImages + batchImages 拼接导致索引错位 */
function pickExplicitMultiThumbList(
    settings: Record<string, unknown> | undefined,
    nodePreviewMj?: string[],
): string[] {
    const trimList = (arr: unknown) =>
        (Array.isArray(arr) ? arr : [])
            .map((u) => String(u || '').trim())
            .filter((u) => u.length > 0);
    const fromGenerated = Array.isArray(settings?.generatedImages)
        ? (settings!.generatedImages as GenMediaImageEntry[])
              .map((item) => item.thumbUrl || item.fullUrl || item.url || '')
              .filter((u): u is string => typeof u === 'string' && u.length > 0)
        : [];
    const candidates = [
        trimList(nodePreviewMj),
        trimList(settings?.previewMjImages),
        trimList(settings?.mjImages),
        trimList(settings?.batchImages),
        fromGenerated,
    ];
    let best: string[] = [];
    for (const list of candidates) {
        if (list.length > best.length) best = list;
    }
    return best;
}

function resolveGenNodeSlotPreviewDisplayUrl(
    genNode: CanvasNode,
    index: number,
    fallback?: string,
): string {
    const oss = getGenNodeOssDisplayUrl(genNode, index);
    if (oss) return oss;

    const st = (genNode.settings || {}) as Record<string, unknown>;
    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    if (genImages.length > 0) {
        const item = genImages[Math.min(index, genImages.length - 1)];
        const thumb = pickDisplayableMediaUrl(item?.thumbUrl, item?.fullUrl, item?.url);
        if (thumb) return thumb;
    }

    const fallbackUrl = pickDisplayableMediaUrl(fallback);
    if (fallbackUrl) return fallbackUrl;

    if (index === 0) {
        const sync = getCanvasGenNodeThumbSyncUrl(genNode);
        if (sync) return sync;
        const selected =
            typeof genNode.selectedPreviewImage === 'string' ? genNode.selectedPreviewImage.trim() : '';
        if (selected) return selected;
        const content = typeof genNode.content === 'string' ? genNode.content.trim() : '';
        if (content) return content;
    }

    return '';
}

/**
 * 预览节点连线：从单个 gen-image 收集画布展示用 URL（OSS thumbnails / 本地 preview / content_ref 优先）
 */
export function collectGenNodePreviewDisplayUrls(genNode: CanvasNode): string[] {
    if (genNode.type !== 'gen-image') return [];

    const settings = (genNode.settings || {}) as Record<string, unknown>;
    const nodeMj = Array.isArray(genNode.previewMjImages)
        ? (genNode.previewMjImages as string[])
        : undefined;
    const multiList = pickExplicitMultiThumbList(settings, nodeMj);
    if (multiList.length > 0) {
        return multiList
            .map((fallback, idx) => resolveGenNodeSlotPreviewDisplayUrl(genNode, idx, fallback))
            .filter((u) => u.length > 0);
    }

    const single = resolveGenNodeSlotPreviewDisplayUrl(genNode, 0);
    return single ? [single] : [];
}

function pickGenNodeSlotOriginalAssetId(
    genNode: CanvasNode,
    imageIndex: number,
    displayUrlHint?: string,
): string | undefined {
    const idx = Math.max(0, imageIndex);
    const st = (genNode.settings || {}) as Record<string, unknown>;
    const display = String(displayUrlHint || '').trim();
    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    const item = genImages[idx];
    const mjIds = (st._mjAssetIds as string[] | undefined) || [];
    const mjPreview = (st._mjPreviewAssetIds as string[] | undefined) || [];
    const candidates = [
        mjIds[idx],
        item?.assetId,
        idx === 0 ? st._contentAssetId : undefined,
        idx === 0 ? (genNode as { _contentAssetId?: string })._contentAssetId : undefined,
        idx === 0 ? st._assetId : undefined,
        mjPreview[idx],
        display.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(display) : undefined,
        resolveAssetIdForGenNodeDisplay(genNode, display, idx),
    ];
    for (const raw of candidates) {
        const id = String(raw || '').trim();
        if (!id || id.includes('_batch_')) continue;
        if (/_mj_\d+$/.test(id)) return id.replace(/_mj_\d+$/, '');
        return id;
    }
    return undefined;
}

/** 预览/灯箱/宫格拼接：解析 gen-image 单槽原图（OSS images/ 或本地缓存原图） */
export async function resolveGenNodeSlotOriginalUrlAsync(
    genNode: CanvasNode,
    imageIndex = 0,
    displayUrlHint?: string,
): Promise<string | null> {
    if (genNode.type !== 'gen-image') return null;
    const idx = Math.max(0, imageIndex);
    const display = String(displayUrlHint || '').trim();

    const localAssetNode =
        isCanvasLocalCacheMode() &&
        nodeHasLocalCacheAssetMarkers(genNode) &&
        !isGlobalOssUrlOnlyNode(genNode);
    if (!localAssetNode) {
        const oss = getGenNodeOssOriginalUrl(genNode, idx);
        if (oss) return oss;
    }

    const assetId = pickGenNodeSlotOriginalAssetId(genNode, idx, display);
    if (assetId) {
        const fromLocal = await readLocalOriginalAssetAsUrl(assetId);
        if (fromLocal) return fromLocal;
        const { readPreviewWindowAssetOriginalUrl } = await import('./historyLocalAssetResolve');
        const fromStore = await readPreviewWindowAssetOriginalUrl(assetId, display);
        if (fromStore) return fromStore;
    }

    const st = (genNode.settings || {}) as Record<string, unknown>;
    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    const item = genImages[idx];
    const urlCandidates = [
        item?.fullUrl,
        item?.url,
        display,
        idx === 0 && typeof genNode.content === 'string' ? genNode.content : '',
    ];
    for (const candidate of urlCandidates) {
        const u = String(candidate || '').trim();
        if (!u || isMediaUnavailablePlaceholderUrl(u)) continue;
        if (contentStore.isContentRef(u)) {
            const loaded = await contentStore.get(contentStore.extractId(u));
            if (loaded && !isMediaUnavailablePlaceholderUrl(loaded)) return loaded;
        }
        if (u.startsWith('blob:')) {
            const full = await getFullBlobUrlForDisplayUrl(u, assetId || null, null);
            if (full) return full;
        }
        if (u.startsWith('data:')) return u;
        if (isOssPublicHttpUrl(u)) {
            if (localAssetNode) continue;
            const original =
                resolveGlobalOssThumbnailToOriginalUrl(u) || normalizeOssPublicHttpUrl(u) || u;
            if (original) return original;
        }
    }

    if (idx === 0) {
        const output = getGenImageVideoOutputUrlAndAssetId(genNode);
        if (output?.url && (!localAssetNode || !isOssPublicHttpUrl(output.url))) return output.url;
    }

    return null;
}

function pickOssHttpsForDownstream(...candidates: (string | undefined)[]): string | null {
    for (const u of candidates) {
        const t = String(u || '').trim();
        if (t && isOssPublicHttpUrl(t)) return normalizeOssPublicHttpUrl(t);
    }
    return null;
}

/** 挑 OSS 公网 URL 并尽力升级为 images/ 原图（dedup 优先；升级失败保底原样 HTTPS） */
function pickOssOriginalForDownstream(...candidates: (string | undefined)[]): string | null {
    const https = pickOssHttpsForDownstream(...candidates);
    if (!https) return null;
    const upgraded = upgradeOssUrlToOriginalForGenApi(https);
    return upgraded || https;
}

/** 全局 OSS 视频原链在云端，本地缓存可能只有封面缩略图，下载时不绑定 assetId */
function shouldBindLocalAssetIdForDownloadUrl(node: CanvasNode, url: string): boolean {
    if (node.type !== 'gen-video') return true;
    const u = String(url || '').trim();
    if (!isOssPublicHttpUrl(u)) return true;
    return !/\/videos\//i.test(u);
}

/**
 * AI 绘画 / AI 视频节点：连线下游（Veo 参考图等）优先全局 OSS 原图 HTTPS，避免 blob → base64。
 */
export function getGenImageVideoOutputUrlAndAssetId(sourceNode: CanvasNode): GenOutputResult {
    if (sourceNode.type !== 'gen-image' && sourceNode.type !== 'gen-video') return null;
    const localCacheMode = isCanvasLocalCacheMode();
    const ossUrlOnly = isGlobalOssUrlOnlyNode(sourceNode);
    const ossUploadEnabled = isGlobalOssUploadEnabled();
    const cached = genImageVideoOutputCache.get(sourceNode);
    if (
        cached &&
        cached.settings === sourceNode.settings &&
        cached.content === sourceNode.content &&
        cached.localCacheMode === localCacheMode &&
        cached.ossUrlOnly === ossUrlOnly &&
        cached.ossUploadEnabled === ossUploadEnabled
    ) {
        return cached.result;
    }
    const settings = sourceNode.settings as Record<string, unknown> | undefined;
    const finish = (result: GenOutputResult): GenOutputResult => {
        const recoveredAssetId =
            result?.assetId ||
            (result?.url.startsWith('blob:')
                ? getAssetIdForDisplayBlobUrl(result.url) ||
                  resolveAssetIdForGenNodeDisplay(sourceNode, result.url)
                : undefined);
        const normalized =
            result && localCacheMode && !ossUrlOnly
                ? {
                      ...result,
                      assetId: recoveredAssetId,
                      url: toLocalAssetRefForGenOutput(result.url, recoveredAssetId),
                  }
                : result;
        genImageVideoOutputCache.set(sourceNode, {
            settings: sourceNode.settings,
            content: sourceNode.content,
            localCacheMode,
            ossUrlOnly,
            ossUploadEnabled,
            result: normalized,
        });
        return normalized;
    };

    const versions = Array.isArray(settings?.generationVersions) ? settings.generationVersions : [];
    if (sourceNode.type === 'gen-image' && versions.length > 1 && settings?.activeGenerationVersionIndex != null) {
        // 画廊主图使用版本索引；切图后 selectedMjImageIndex 是单张展示数组内的 0。
        const index = Number(settings.activeGenerationVersionIndex);
        const entry: Partial<CompactGenResultEntry> | undefined = versions[index];
        const item = entry?.generatedImages?.[0];
        const assetId = String(entry?.assetId || item?.assetId || '').trim();
        const original = pickDisplayableMediaUrl(entry?.ossRemoteUrl, entry?.originalUrl, String(item?.fullUrl || ''));
        if (assetId && (!isRemoteHttpUrl(original) || (localCacheMode && !entry?.globalOssUrlOnly))) {
            return finish({ url: `local-asset://${assetId}`, assetId });
        }
        if (original) {
            return finish({ url: upgradeOssUrlToOriginalForGenApi(original) || original, assetId: assetId || undefined });
        }
    }
    // 多结果不能用节点最新的历史记录推断选中的原图。
    const ossOriginal =
        getGenNodeOssOriginalUrl(sourceNode) ||
        (versions.length > 1 ? null : pickHistoryOssUrlForGenNode(sourceNode));
    if (ossOriginal && isGlobalOssUploadEnabled() && !localCacheMode) {
        const hist = findHistoryItemForGenNode(sourceNode);
        const bindAssetId = shouldBindLocalAssetIdForDownloadUrl(sourceNode, ossOriginal);
        return finish({
            url: ossOriginal,
            assetId: bindAssetId ? hist?._assetId || hist?.id : undefined,
        });
    }

    const localAssetRef = resolveLocalAssetRefForGenApi(sourceNode);
    if (localAssetRef) {
        const aid = localAssetRef.replace(/^local-asset:\/\//, '').trim();
        return finish({ url: localAssetRef, assetId: aid || undefined });
    }

    if (ossOriginal) {
        const hist = findHistoryItemForGenNode(sourceNode);
        const bindAssetId = shouldBindLocalAssetIdForDownloadUrl(sourceNode, ossOriginal);
        return finish({
            url: ossOriginal,
            assetId: bindAssetId ? hist?._assetId || hist?.id : undefined,
        });
    }

    const contentAssetId =
        (settings?._contentAssetId as string | undefined) ||
        (settings?._assetId as string | undefined) ||
        undefined;

    const genImages = settings?.generatedImages as GenMediaImageEntry[] | undefined;
    if (genImages && genImages.length > 0) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), genImages.length - 1));
        const item = genImages[idx];
        const fullOss = pickOssOriginalForDownstream(item?.fullUrl, item?.url);
        if (fullOss) {
            return finish({ url: fullOss, assetId: undefined });
        }
    }

    const explicitMulti = pickExplicitMultiThumbList(settings);
    if (explicitMulti.length >= 1) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), explicitMulti.length - 1));
        const ossMulti = pickOssOriginalForDownstream(explicitMulti[idx]);
        if (ossMulti) {
            return finish({ url: ossMulti, assetId: undefined });
        }
    }

    const liveContent = pickDisplayableMediaUrl(
        typeof sourceNode.content === 'string' ? sourceNode.content : undefined
    );
    const liveOss = pickOssOriginalForDownstream(liveContent);
    if (liveOss) {
        return finish({ url: liveOss, assetId: undefined });
    }

    if (
        liveContent &&
        (liveContent.startsWith('blob:') ||
            liveContent.startsWith('data:image/') ||
            liveContent.startsWith('data:video/'))
    ) {
        return finish({ url: liveContent, assetId: contentAssetId });
    }

    if (explicitMulti.length >= 2) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), explicitMulti.length - 1));
        const u = pickDisplayableMediaUrl(explicitMulti[idx]);
        if (u) {
            const mjAssetIds =
                ((settings?._mjPreviewAssetIds as string[] | undefined) ||
                    (settings?._mjAssetIds as string[] | undefined) ||
                    []);
            const aid =
                typeof mjAssetIds[idx] === 'string' && mjAssetIds[idx].trim()
                    ? mjAssetIds[idx].trim()
                    : undefined;
            return finish({ url: u, assetId: aid });
        }
    }

    if (genImages && genImages.length > 0) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), genImages.length - 1));
        const item = genImages[idx];
        const aid = typeof item?.assetId === 'string' && item.assetId.trim() ? item.assetId.trim() : undefined;
        const thumb = pickDisplayableMediaUrl(item?.thumbUrl);
        const full = pickDisplayableMediaUrl(item?.fullUrl, item?.url);
        const u = (full || thumb).trim();
        if (u) return finish({ url: u, assetId: aid });
        if (aid) return finish({ url: '', assetId: aid });
    }

    const genUrl = settings?.generatedImageUrl;
    if (typeof genUrl === 'string' && genUrl.trim()) {
        const g = genUrl.trim();
        const ossGen = pickOssHttpsForDownstream(g);
        return finish({
            url: ossGen || g,
            assetId: (settings?._assetId as string | undefined) || undefined,
        });
    }

    const c = pickDisplayableMediaUrl(
        typeof sourceNode.content === 'string' ? sourceNode.content : undefined
    );
    if (c) {
        const aid =
            (settings?._contentAssetId as string | undefined) ||
            (settings?._assetId as string | undefined) ||
            undefined;
        return finish({ url: c, assetId: aid });
    }
    return finish(null);
}

/** OSS 公网链升级为 images/ 原图（仅 dedup / 已为 images/ / 托管原图；无映射的 thumbnails 不再盲路径替换） */
export function upgradeOssUrlToOriginalForGenApi(url: string): string | null {
    const u = String(url || '').trim();
    if (!u || !isOssPublicHttpUrl(u)) return null;
    const fromDedup = resolveGlobalOssThumbnailToOriginalUrl(u);
    if (fromDedup) return normalizeOssPublicHttpUrl(fromDedup) || fromDedup;
    if (/\/images\//i.test(u)) return normalizeOssPublicHttpUrl(u) || u;
    // thumbnails/ 无 dedup 映射：禁止盲路径替换发明可能 404 的 images/ 原图；
    // 返回 null 交由调用方保留可用的 thumbnails（发送链路宁可用缩略图也不发死链）
    if (/\/thumbnails\//i.test(u)) return null;
    if (isHostedMediaOriginalImageUrl(u)) return normalizeOssPublicHttpUrl(u) || u;
    return null;
}

/** 从上游画布节点解析生成 API 可用的 OSS 原图 URL（项目管理重开、blob 预览与 content 不一致时） */
export function resolveSourceNodeOssOriginalUrlForGenApi(sourceNode: CanvasNode): string | null {
    if (!sourceNode) return null;
    if (nodeHasLocalCacheAssetMarkers(sourceNode) && !isGlobalOssUrlOnlyNode(sourceNode)) {
        return null;
    }

    if (sourceNode.type === 'input-image') {
        for (const raw of [
            pickInputImageOssOriginalUrl(sourceNode),
            deriveInputImageOssOriginalUrl(sourceNode),
            getInputImageOssRemoteUrl(sourceNode),
        ]) {
            const upgraded = raw ? upgradeOssUrlToOriginalForGenApi(raw) : null;
            if (upgraded) return upgraded;
        }
    }

    if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
        const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
        if (out?.url) {
            const upgraded = upgradeOssUrlToOriginalForGenApi(out.url);
            if (upgraded) return upgraded;
        }
        const oss = getGenNodeOssOriginalUrl(sourceNode);
        if (oss) return oss;
    }

    if (sourceNode.type === 'preview') {
        const st = (sourceNode.settings || {}) as Record<string, unknown>;
        for (const raw of [
            st.previewOssRemoteUrl,
            st._ossRemoteUrl,
            sourceNode.selectedPreviewImage,
            sourceNode.content,
        ]) {
            const upgraded = raw ? upgradeOssUrlToOriginalForGenApi(String(raw)) : null;
            if (upgraded) return upgraded;
        }
    }

    return null;
}

/**
 * 参考图列表中的 blob/本地 URL → 解析为上游 gen-image / input-image 的 OSS 原图（供 Veo Fast 等直链）
 */
export function resolveRefImagesFromUpstreamOss(
    refImages: string[],
    targetNodeId: string,
    nodes: CanvasNode[],
    connections: Connection[]
): string[] {
    const incoming = connections.filter(
        (c) => c.to === targetNodeId && (!c.inputType || c.inputType === 'default')
    );
    return refImages.map((raw) => {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return raw;

        const upgraded = upgradeOssUrlToOriginalForGenApi(trimmed);
        if (upgraded && !isOssThumbnailDisplayUrl(trimmed)) return upgraded;

        for (const conn of incoming) {
            const src = nodes.find((n) => n.id === conn.from);
            if (!src) continue;
            const content = String(src.content || '').trim();
            const matches =
                content === trimmed ||
                getGenNodeOssDisplayUrl(src) === trimmed ||
                collectReferenceUrlsFromSourceNode(src).includes(trimmed);

            if (!matches) continue;

            const oss = resolveSourceNodeOssOriginalUrlForGenApi(src);
            if (oss) return oss;
        }
        return upgraded || raw;
    });
}

/** 灯箱大图：当前画布显示图为权威来源；仅在非紧凑或无本地锚点时退回 `generatedImages`。 */
export function getGenImageVideoLightboxSource(sourceNode: CanvasNode): {
    url: string;
    mjImages?: string[];
    assetId?: string;
} | null {
    if (sourceNode.type !== 'gen-image' && sourceNode.type !== 'gen-video') return null;
    const settings = sourceNode.settings as Record<string, unknown> | undefined;
    const explicitMulti = pickExplicitMultiThumbList(settings);
    const genImages = settings?.generatedImages as GenMediaImageEntry[] | undefined;

    const pickLightboxUrl = (g: GenMediaImageEntry | undefined): string => {
        if (!g) return '';
        const full = String(g.fullUrl || g.url || '').trim();
        const thumb = String(g.thumbUrl || '').trim();
        return (full || thumb).trim();
    };

    const getContentAssetId = (): string | undefined => {
        const st = settings as Record<string, unknown> | undefined;
        if (typeof st?._contentAssetId === 'string' && st._contentAssetId.trim().startsWith('pm_')) {
            return st._contentAssetId.trim();
        }
        if (typeof st?._assetId === 'string' && st._assetId.trim()) {
            return st._assetId.trim();
        }
        return undefined;
    };

    const ossOriginal = getGenNodeOssOriginalUrl(sourceNode);
    if (ossOriginal) {
        return { url: ossOriginal, assetId: undefined };
    }

    const liveContent = pickDisplayableMediaUrl(
        typeof sourceNode.content === 'string' ? sourceNode.content : undefined
    );
    if (
        liveContent &&
        (liveContent.startsWith('blob:') ||
            liveContent.startsWith('data:image/') ||
            liveContent.startsWith('data:video/'))
    ) {
        return {
            url: liveContent,
            assetId: getContentAssetId(),
        };
    }

    if (explicitMulti.length >= 2) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), explicitMulti.length - 1));
        const u = pickDisplayableMediaUrl(explicitMulti[idx]);
        if (u) {
            const mjAssetIds =
                ((settings?._mjPreviewAssetIds as string[] | undefined) ||
                    (settings?._mjAssetIds as string[] | undefined) ||
                    []);
            const aid =
                typeof mjAssetIds[idx] === 'string' && mjAssetIds[idx].trim()
                    ? mjAssetIds[idx].trim()
                    : undefined;
            return { url: u, mjImages: explicitMulti, assetId: aid };
        }
    }

    if (genImages && genImages.length > 0) {
        const idx = Math.max(0, Math.min(Number(settings?.selectedMjImageIndex ?? 0), genImages.length - 1));
        const item = genImages[idx];
        const aid = typeof item?.assetId === 'string' && item.assetId.trim() ? item.assetId.trim() : undefined;
        const u = pickLightboxUrl(item);
        if (u) {
            const mjFromGen = genImages.map((g) => pickLightboxUrl(g)).filter(Boolean);
            return {
                url: u,
                mjImages: mjFromGen.length > 1 ? mjFromGen : undefined,
                assetId: aid,
            };
        }
        if (aid) return { url: '', assetId: aid };
    }

    const c = pickDisplayableMediaUrl(
        typeof sourceNode.content === 'string' ? sourceNode.content : undefined
    );
    if (c) {
        return { url: c, assetId: getContentAssetId() };
    }
    return null;
}

/** 与 `getConnectedInputImages` 一致：单条连线对应一张图（当前选中张） */
export function getGenImageVideoOutputUrlsForConnection(sourceNode: CanvasNode): string[] {
    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
    return out?.url ? [out.url] : [];
}

/** 批量下载：优先 OSS 原图，再退回 generatedImages / content */
export function getGenImageVideoAllDownloadUrls(
    node: CanvasNode
): Array<{ url: string; assetId?: string }> {
    const settings = node.settings as Record<string, unknown> | undefined;
    const historyItem = findHistoryItemForGenNode(node);
    const historyOss = historyItem ? pickHistoryOssOriginalUrl(historyItem) : null;
    const historyAssetId = historyItem?._assetId || historyItem?.id;

    const genImages = settings?.generatedImages as GenMediaImageEntry[] | undefined;
    if (genImages && genImages.length > 0) {
        const out: Array<{ url: string; assetId?: string }> = [];
        genImages.forEach((item, idx) => {
            const oss =
                getGenNodeOssOriginalUrl(node, idx) ||
                pickOssHttpsForDownstream(item.fullUrl, item.url) ||
                (idx === 0 ? historyOss : null);
            const url = oss || pickDisplayableMediaUrl(item.fullUrl, item.url, item.thumbUrl);
            if (!url) return;
            const bindAssetId = shouldBindLocalAssetIdForDownloadUrl(node, url);
            out.push({
                url,
                assetId: bindAssetId
                    ? typeof item.assetId === 'string' && item.assetId.trim()
                        ? item.assetId.trim()
                        : idx === 0
                          ? historyAssetId
                          : undefined
                    : undefined,
            });
        });
        if (out.length > 0) return out;
    }

    const nodeOss = getGenNodeOssOriginalUrl(node) || pickHistoryOssUrlForGenNode(node) || historyOss;
    if (nodeOss) {
        const bindAssetId = shouldBindLocalAssetIdForDownloadUrl(node, nodeOss);
        return [{ url: nodeOss, assetId: bindAssetId ? historyAssetId : undefined }];
    }

    const one = getGenImageVideoOutputUrlAndAssetId(node);
    return one?.url ? [{ url: one.url, assetId: one.assetId || historyAssetId }] : [];
}

function displayUrlsMatch(a: string, b: string): boolean {
    const x = String(a || '').trim();
    const y = String(b || '').trim();
    if (!x || !y) return false;
    if (x === y) return true;
    const nx = normalizeOssPublicHttpUrl(x) || x;
    const ny = normalizeOssPublicHttpUrl(y) || y;
    return nx === ny;
}

/** 右键/拖入时的 displayUrl 是否与节点当前 OSS / content 展示一致 */
export function genNodeDisplayUrlMatchesOss(
    displayUrl: string,
    sourceNode: CanvasNode,
    imageIndex?: number,
): boolean {
    const display = String(displayUrl || '').trim();
    if (!display) return false;

    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const idx = Math.max(0, imageIndex ?? Number(st.selectedMjImageIndex ?? 0));

    const thumbOss = getGenNodeOssDisplayUrl(sourceNode, idx);
    if (thumbOss && displayUrlsMatch(display, thumbOss)) return true;

    const remoteOss = getGenNodeOssOriginalUrl(sourceNode, idx);
    if (remoteOss && displayUrlsMatch(display, remoteOss)) return true;

    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    if (genImages.length > 0) {
        const item = genImages[Math.min(idx, genImages.length - 1)];
        const thumb = String(item?.thumbUrl || '').trim();
        const full = String(item?.fullUrl || item?.url || '').trim();
        if (thumb && displayUrlsMatch(display, thumb)) return true;
        if (full && displayUrlsMatch(display, full)) return true;
    }

    const liveContent = String(sourceNode.content || '').trim();
    if (liveContent && displayUrlsMatch(display, liveContent)) return true;

    return false;
}

/** 按当前显示 URL 解析 assetId；仅当 url 与 node.content 一致时才回退 _contentAssetId */
export function resolveAssetIdForGenNodeDisplay(
    sourceNode: CanvasNode,
    displayUrl: string,
    imageIndex?: number,
): string | undefined {
    const url = String(displayUrl || '').trim();
    if (!url) return undefined;

    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const idx = Math.max(0, imageIndex ?? Number(st.selectedMjImageIndex ?? 0));

    if (url.startsWith('blob:')) {
        const mapped = getAssetIdForDisplayBlobUrl(url);
        if (mapped) return mapped;
    }

    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    for (const item of genImages) {
        const aid = typeof item?.assetId === 'string' ? item.assetId.trim() : '';
        if (!aid) continue;
        const thumb = String(item?.thumbUrl || '').trim();
        const full = String(item?.fullUrl || item?.url || '').trim();
        if (url === thumb || url === full) return aid;
    }

    const topPreview = (sourceNode as unknown as { _previewMjAssetIds?: string[] })._previewMjAssetIds;
    const mjPreview = st._mjPreviewAssetIds as string[] | undefined;
    const mjAssetIds = st._mjAssetIds as string[] | undefined;
    if (Array.isArray(topPreview) && topPreview[idx]?.trim()) return topPreview[idx].trim();
    if (Array.isArray(mjPreview) && mjPreview[idx]?.trim()) return mjPreview[idx].trim();
    if (Array.isArray(mjAssetIds) && mjAssetIds[idx]?.trim()) return mjAssetIds[idx].trim();

    const liveContent = String(sourceNode.content || '').trim();
    if (liveContent === url) {
        const topContent = (sourceNode as unknown as { _contentAssetId?: string })._contentAssetId;
        if (typeof topContent === 'string' && topContent.trim()) return topContent.trim();
        const sid = st._contentAssetId;
        if (typeof sid === 'string' && sid.trim()) return sid.trim();
        const assetId = st._assetId;
        if (typeof assetId === 'string' && assetId.trim()) return assetId.trim();
    }

    return undefined;
}

function addUniqueGenCropAssetId(out: string[], id: unknown): void {
    const v = String(id || '').trim();
    if (!v || out.includes(v)) return;
    out.push(v);
}

/** 本地缓存裁切/扩图：按优先级收集可解析为原图的 assetId */
function buildGenNodeCropExpandAssetIdCandidates(
    sourceNode: CanvasNode,
    displayUrl: string,
    imageIndex: number,
): string[] {
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const out: string[] = [];
    const display = String(displayUrl || '').trim();

    if (display.startsWith('blob:')) {
        addUniqueGenCropAssetId(out, getAssetIdForDisplayBlobUrl(display));
    }

    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    const gen = genImages[imageIndex];
    addUniqueGenCropAssetId(out, gen?.assetId);
    if (gen?.id) {
        const id = String(gen.id).trim();
        const base = id.replace(/_(batch_)?\d+$/, '');
        addUniqueGenCropAssetId(out, id);
        if (base) {
            addUniqueGenCropAssetId(out, imageIndex === 0 ? base : `${base}_${imageIndex}`);
            addUniqueGenCropAssetId(out, `${base}_mj_${imageIndex}`);
            addUniqueGenCropAssetId(out, `${base}_batch_${imageIndex}`);
        }
    }

    const mjAssetIds = st._mjAssetIds as string[] | undefined;
    addUniqueGenCropAssetId(out, mjAssetIds?.[imageIndex]);
    addUniqueGenCropAssetId(out, resolveAssetIdForGenNodeDisplay(sourceNode, display, imageIndex));

    const topContent = (sourceNode as unknown as { _contentAssetId?: string })._contentAssetId;
    if (imageIndex === 0) {
        addUniqueGenCropAssetId(out, topContent);
        addUniqueGenCropAssetId(out, st._contentAssetId);
        addUniqueGenCropAssetId(out, st._assetId);
    }

    const mjPreview = st._mjPreviewAssetIds as string[] | undefined;
    addUniqueGenCropAssetId(out, mjPreview?.[imageIndex]);

    return out;
}

/**
 * AI 绘画/视频节点：自由裁切、智能扩图弹窗用原图 URL。
 * 本地缓存模式下画布 content 常为 256/1024px 预览 blob，需从 images/ 原图或 assetStore 解析。
 */
export async function resolveGenNodeOriginalUrlForCropExpand(
    sourceNode: CanvasNode,
    displayUrl: string,
    imageIndex?: number,
): Promise<string | null> {
    if (sourceNode.type !== 'gen-image' && sourceNode.type !== 'gen-video') return null;

    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const idx = Math.max(0, imageIndex ?? Number(st.selectedMjImageIndex ?? 0));
    const display = String(displayUrl || '').trim();
    if (!display) return null;

    const localCacheMode = isCanvasLocalCacheMode();
    const ossOrig = getGenNodeOssOriginalUrl(sourceNode, idx);
    const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
    const gen = genImages[idx];
    const genFull = String(gen?.fullUrl || gen?.url || '').trim();
    const remoteHint = genFull || ossOrig || undefined;

    const assetIdCandidates = buildGenNodeCropExpandAssetIdCandidates(sourceNode, display, idx);
    const compactPath =
        idx === 0 && typeof st._compactOriginalRelPath === 'string'
            ? String(st._compactOriginalRelPath).trim()
            : '';

    const resolveFromLocalAssets = async (): Promise<string | null> => {
        // 热路径：先试 assetStore 已缓存的 object URL，避免扫 manifest 卡死拆切弹窗
        try {
            const { assetStore } = await import('./assetStore');
            await assetStore.init();
            for (const assetId of assetIdCandidates) {
                if (/^preview_/i.test(assetId) || assetId.endsWith('_thumbnail')) continue;
                const fromStore = await assetStore.getAssetUrl(assetId);
                if (fromStore && isLocalCanvasDisplayUrl(fromStore)) return fromStore;
            }
        } catch {
            /* ignore */
        }

        for (const assetId of assetIdCandidates) {
            if (/^preview_/i.test(assetId) || assetId.endsWith('_thumbnail')) continue;
            try {
                const fromLocal = await readLocalOriginalAssetAsUrl(assetId, remoteHint);
                if (fromLocal && (!localCacheMode || isLocalCanvasDisplayUrl(fromLocal))) {
                    return fromLocal;
                }
            } catch {
                /* try next */
            }
        }

        if (display.startsWith('blob:')) {
            const blobMapped = getAssetIdForDisplayBlobUrl(display);
            const blobCandidates = [blobMapped, ...assetIdCandidates].filter(
                (id): id is string => typeof id === 'string' && id.trim().length > 0,
            );
            const seen = new Set<string>();
            for (const assetId of blobCandidates) {
                if (seen.has(assetId)) continue;
                seen.add(assetId);
                const fb = await getFullBlobForDisplayUrl(display, assetId, compactPath || null);
                if (fb) return URL.createObjectURL(fb);
            }
        }

        if (contentStore.isContentRef(display)) {
            try {
                await contentStore.init();
                const resolved = await contentStore.get(contentStore.extractId(display));
                if (resolved) {
                    return resolveGenNodeOriginalUrlForCropExpand(sourceNode, resolved, idx);
                }
            } catch {
                /* ignore */
            }
        }

        return null;
    };

    if (localCacheMode) {
        const fromLocal = await resolveFromLocalAssets();
        if (fromLocal) return fromLocal;
        if (display.startsWith('blob:') || display.startsWith('data:')) {
            const { ensureResolvableBlobUrl } = await import('./helpers');
            const live = await ensureResolvableBlobUrl(
                display,
                assetIdCandidates,
                compactPath ? [compactPath] : [],
            );
            if (live) return live;
        }
        return null;
    }

    if (ossOrig && isHostedMediaOriginalImageUrl(ossOrig)) {
        return ossOrig;
    }

    if (
        genFull &&
        /^https?:\/\//i.test(genFull) &&
        !isGenNodeCanvasThumbDisplayUrl(genFull, { fullUrlHint: genFull })
    ) {
        return genFull;
    }

    const fromLocal = await resolveFromLocalAssets();
    if (fromLocal) return fromLocal;

    if (genFull && !isGenNodeCanvasThumbDisplayUrl(genFull, { fullUrlHint: genFull })) {
        return genFull;
    }

    return null;
}
