import { isCanvasLocalCacheMode, isRemoteHttpUrl, isTauriAssetProtocolUrl } from './canvasStorageMode';
import { sharedEndpointId } from '../config/endpointConnections';
import { soonAccountApiOrigin } from './platformApi';
/**
 * Agent / 视觉反推：引用图解析为 Chat API 可消费的 URL 或 base64。
 * - Chat：压缩后上传至当前 Chat 网关 /v1/files（代理无法稳定拉取用户 OSS 桶）
 * - 绘画 gen：可走用户阿里云 OSS 公网 URL
 */

import { assetStore } from './assetStore';
import {
    BASE64_SEND_MAX_BYTES,
    BASE64_SEND_MAX_EDGE,
    compressImageForAPI,
    compressImageForBase64Send,
    getImageDimensions,
} from './image';
import type { CanvasNode, Connection } from '../types';
import {
    getCanvasNodePrimaryLocalAssetId,
    isOssPublicHttpUrl,
    nodeHasLocalCacheAssetMarkers,
    normalizeOssPublicHttpUrl,
    findHistoryItemForAssetOrId,
    ossImagesPathFromUrl,
    pickHistoryOssOriginalUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
    resolveLocalAssetRefForGenApi,
} from './globalOssMaterial';
import { isHistoryOssPublicUrlKnownMissing } from './historyOssBackup';
import {
    getGenImageVideoOutputUrlAndAssetId,
    resolveSourceNodeOssOriginalUrlForGenApi,
    upgradeOssUrlToOriginalForGenApi,
} from './genNodeOutputUrl';
import {
    buildReferenceImageSourceMap,
    LOCAL_ASSET_REF_PREFIX,
    parseBareReferenceAssetId,
    resolveReferenceImageSourceNodeId,
} from './connectedReferenceStripUtils';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import {
    getAssetIdForDisplayBlobUrl,
    getFullBlobForDisplayUrl,
    recoverDeadBlobUrl,
} from './helpers';
import {
    assertMediaHostingUploadReady,
    getMediaHostingProvider,
    isGlobalOssUploadEnabled,
    isMediaHostingConfigured,
    isQiniuPublicHttpUrl,
    uploadFileToGlobalMaterialImagesOss,
    uploadFileToGlobalMaterialVideosOss,
    uploadFileToGlobalMaterialMusicOss,
    uploadFileToMediaHostingOss,
    uploadGenApiVideoToMediaHosting,
} from './mediaHostingOss';
import { uploadVideoFile } from './videoUploader';
import { uploadAudioFile } from './audioUploader';
import { isLikelyAudioReferenceUrl } from './connectedReferenceStripUtils';
import { fetchWithTauriProxy } from './tauriProxy';
import { readMiniMaxH3MetasoUploadRef } from '../hooks/useGeneration/minimaxH3MetasoRequestAdapter';
import { isDeepSeekOfficialUrl } from './deepseekOfficial';
import { isMimoOfficialUrl } from './mimoOfficial';
import { isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { GOOGLE_INLINE_MEDIA_MAX_BYTES, uploadBlobToGoogleFilesApi } from './googleOfficialFilesApi';
import { isCanvasViewInteracting } from './canvasDragState';
import { yieldToMain } from './yieldToMain';

/**
 * 节点勾选 OSS、全局素材 OSS 开关、或上游已是 OSS 公网链时，Chat/视觉反推走 OSS URL。
 * （画布全局 OSS URL 模式未必打开 globalUploadEnabled，但引用图仍可能是 OSS HTTPS。）
 */
export function chatApiShouldUseOss(perNodeOss: boolean, mediaUrl?: string): boolean {
    if (perNodeOss || isGlobalOssUploadEnabled()) return true;
    return isOssPublicHttpUrl(String(mediaUrl || '').trim());
}

export type AgentImageProcessOptions = {
    useOss: boolean;
    targetSizeBytes?: number;
    maxSizePerImage?: number;
    maxDimension?: number;
    assetId?: string;
    /** 本地缓存原图解析：上游节点、assetId 候选等（Seedance 2.0 多素材） */
    genApiResolve?: GenApiImageResolveOptions;
    /** chat：Agent/视觉反推；gen：绘画参考图（可原图直传 OSS） */
    purpose?: 'chat' | 'gen';
    /** Chat 网关上传 /v1/files（purpose=chat 时优先） */
    apiKey?: string;
    baseUrl?: string;
    /** OSS URL 模式下图片改发 data URL。视频不读这个字段。 */
    imageAsBase64?: boolean;
};

/** Chat/Agent：代理端拉图易超时，须压到较小体积再传 OSS URL */
export const CHAT_API_IMAGE_COMPRESS_DEFAULTS = {
    targetSizeBytes: 1.5 * 1024 * 1024,
    maxSizePerImage: 2 * 1024 * 1024,
    maxDimension: 2048,
} as const;

/** 同 assetId 在同一网关下复用已解析的 API URL，避免历史回读重复压缩/上传 */
const CHAT_API_IMAGE_URL_CACHE_MAX = 48;
const CHAT_API_IMAGE_URL_CACHE_TTL_MS = 30 * 60 * 1000;
const chatApiImageUrlCache = new Map<string, { url: string; ts: number }>();

function chatApiImageCacheKey(baseUrl: string | undefined, assetId: string | undefined): string {
    const id = String(assetId || '').trim();
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (!id || !base) return '';
    return `${base}|${id}`;
}

function getCachedChatApiImageUrl(cacheKey: string): string | null {
    if (!cacheKey) return null;
    const hit = chatApiImageUrlCache.get(cacheKey);
    if (!hit) return null;
    if (Date.now() - hit.ts > CHAT_API_IMAGE_URL_CACHE_TTL_MS) {
        chatApiImageUrlCache.delete(cacheKey);
        return null;
    }
    // LRU：重新插入到末尾
    chatApiImageUrlCache.delete(cacheKey);
    chatApiImageUrlCache.set(cacheKey, hit);
    return hit.url;
}

function rememberChatApiImageUrl(cacheKey: string, url: string): void {
    if (!cacheKey) return;
    const trimmed = String(url || '').trim();
    if (!trimmed) return;
    // 禁止把 data: 图驻留 JS 堆。官方 DeepSeek 的前缀稳定性靠同一条 OSS 链复读，不靠堆缓存。
    if (trimmed.startsWith('data:')) return;
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.includes('/v1/files/')) {
        return;
    }
    chatApiImageUrlCache.delete(cacheKey);
    chatApiImageUrlCache.set(cacheKey, { url: trimmed, ts: Date.now() });
    while (chatApiImageUrlCache.size > CHAT_API_IMAGE_URL_CACHE_MAX) {
        const oldest = chatApiImageUrlCache.keys().next().value;
        if (oldest == null) break;
        chatApiImageUrlCache.delete(oldest);
    }
}

/** 测试 / 会话回收时可清空 Chat 图片 API URL 缓存 */
export function clearChatApiImageUrlCache(): void {
    chatApiImageUrlCache.clear();
}

function inferAgentImageBlobMime(blob: Blob, urlHint?: string): string {
    if (blob.type === 'image/jpg' || blob.type === 'image/pjpeg') return 'image/jpeg';
    if (blob.type && blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') {
        return blob.type;
    }
    const hint = String(urlHint || '').toLowerCase();
    if (hint.includes('.webp')) return 'image/webp';
    if (hint.includes('.png')) return 'image/png';
    if (hint.includes('.jpeg') || hint.includes('.jpg')) return 'image/jpeg';
    if (hint.includes('.gif')) return 'image/gif';
    if (hint.includes('/thumbnails/')) return 'image/webp';
    if (hint.includes('/images/')) return 'image/png';
    if (hint.startsWith('data:image/')) {
        const mime = hint.slice(5, hint.indexOf(';'));
        if (mime) return mime;
    }
    return 'image/png';
}

function isLikelyAgentImageBlob(blob: Blob, urlHint?: string): boolean {
    if (!blob || blob.size <= 0) return false;
    if (blob.type && blob.type.startsWith('image/')) return true;
    const hint = String(urlHint || '').toLowerCase();
    if (hint.startsWith('data:image/')) return true;
    if (hint.startsWith('blob:')) return true;
    if (hint.includes('/thumbnails/') || hint.includes('/images/')) return true;
    return /\.(jpe?g|png|webp|gif|bmp)(\?|$)/i.test(hint);
}

function normalizeAgentImageBlob(blob: Blob, urlHint?: string): Blob {
    const mime = inferAgentImageBlobMime(blob, urlHint);
    if (blob.type === mime) return blob;
    return new Blob([blob], { type: mime });
}

/** DeepSeek 只收 webp / png / jpeg / gif，并且按 data URL 的类型判断，不认 image/jpg。 */
export async function sniffAcceptedImageMime(blob: Blob): Promise<string | null> {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return 'image/gif';
    if (
        head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46
        && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
    ) return 'image/webp';
    return null;
}

function blobWithAcceptedMime(blob: Blob, mime: string): Blob {
    return blob.type === mime ? blob : blob.slice(0, blob.size, mime);
}

/** 火山 / 多数视频 API 参考图最小边长（画布 thumbnails 常为 256px） */
const MIN_GEN_API_IMAGE_EDGE = 300;

export type GenApiImageResolveOptions = {
    assetId?: string;
    assetIdHints?: string[];
    sourceNode?: CanvasNode | null;
    nodes?: CanvasNode[];
};

function normalizeGenApiResolveOptions(
    assetIdOrOpts?: string | GenApiImageResolveOptions
): GenApiImageResolveOptions {
    if (typeof assetIdOrOpts === 'string') return { assetId: assetIdOrOpts };
    return assetIdOrOpts || {};
}

function uniqueAssetIdHints(...groups: (string | undefined | null)[][]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const group of groups) {
        for (const raw of group) {
            const id = String(raw || '').trim();
            if (!id || seen.has(id)) continue;
            seen.add(id);
            out.push(id);
        }
    }
    return out;
}

/** 从 seedance-conn-{fromId}-{idx} 解析连线来源节点（项目管理重开时 id 可能需回退到下标） */
export function parseSeedanceConnSourceNode(
    materialId: string,
    targetNodeId: string,
    connections: Connection[] | undefined,
    nodes: CanvasNode[] | undefined
): CanvasNode | null {
    if (!materialId.startsWith('seedance-conn-') || !nodes?.length) return null;
    const rest = materialId.slice('seedance-conn-'.length);
    const lastDash = rest.lastIndexOf('-');
    if (lastDash <= 0) return null;
    const fromId = rest.slice(0, lastDash);
    const byId = nodes.find((n) => n.id === fromId);
    if (byId) return byId;
    const connIdx = parseInt(rest.slice(lastDash + 1), 10);
    if (Number.isNaN(connIdx) || !connections?.length) return null;
    const incoming = connections.filter(
        (c) => c.to === targetNodeId && (!c.inputType || c.inputType === 'default')
    );
    const fromConn = incoming[connIdx]?.from;
    return fromConn ? nodes.find((n) => n.id === fromConn) ?? null : null;
}

/** 从上游画布节点收集原图 assetId 候选（本地缓存 / IndexedDB / Tauri 文档目录） */
export function collectGenApiAssetIdHintsFromNode(node: CanvasNode | null | undefined): string[] {
    if (!node) return [];
    const st = (node.settings || {}) as Record<string, unknown>;
    const ids: (string | undefined)[] = [
        (node as { _contentAssetId?: string })._contentAssetId,
        typeof st._contentAssetId === 'string' ? (st._contentAssetId as string) : undefined,
        typeof st._assetId === 'string' ? (st._assetId as string) : undefined,
        typeof st._localCacheAssetId === 'string' ? (st._localCacheAssetId as string) : undefined,
        typeof st._selectedImageAssetId === 'string' ? (st._selectedImageAssetId as string) : undefined,
        typeof st._historySourceTaskId === 'string' ? (st._historySourceTaskId as string) : undefined,
    ];
    if (node.type === 'gen-image' || node.type === 'gen-video') {
        const gen = st.generatedImages as Array<{ assetId?: string }> | undefined;
        for (const g of gen || []) {
            if (typeof g?.assetId === 'string') ids.push(g.assetId);
        }
        const mjIds = st._mjAssetIds as string[] | undefined;
        for (const id of mjIds || []) ids.push(id);
        const previewIds = st._previewMjAssetIds as string[] | undefined;
        for (const id of previewIds || []) ids.push(id);
        ids.push(node.id);
    }
    if (node.type === 'input-image') {
        // 仅当节点仍登记了本地 asset 时才把 node.id 当作候选。
        // 换图后会清空 _localCacheAssetId，但磁盘上常残留以 node.id 命名的旧文件；
        // 若此时仍用 node.id 抢先读盘，会把旧图当参考（UI 新 blob、API 旧文件）。
        const hasExplicitLocalAsset = Boolean(
            (typeof (node as { _contentAssetId?: string })._contentAssetId === 'string' &&
                String((node as { _contentAssetId?: string })._contentAssetId).trim()) ||
                (typeof st._contentAssetId === 'string' && String(st._contentAssetId).trim()) ||
                (typeof st._assetId === 'string' && String(st._assetId).trim()) ||
                (typeof st._localCacheAssetId === 'string' && String(st._localCacheAssetId).trim()),
        );
        if (hasExplicitLocalAsset) ids.push(node.id);
    }
    if (typeof st._projectFullAssetKey === 'string' && String(st._projectFullAssetKey).trim()) {
        const projectId = typeof st._projectId === 'string' ? String(st._projectId).trim() : '';
        if (projectId) {
            ids.push(`pm_${projectId}_${String(st._projectFullAssetKey).trim()}`);
        }
    }
    return uniqueAssetIdHints(ids);
}

const genApiBlobAcceptanceCache = new WeakMap<Blob, Promise<boolean>>();

async function isAcceptableGenApiImageBlob(blob: Blob): Promise<boolean> {
    const cached = genApiBlobAcceptanceCache.get(blob);
    if (cached) return cached;
    const task = probeImageMaxEdge(blob).then((edge) =>
        edge == null ? blob.size > 48 * 1024 : edge >= MIN_GEN_API_IMAGE_EDGE
    );
    genApiBlobAcceptanceCache.set(blob, task);
    return task;
}

async function assertGenApiImageBlobMinEdge(blob: Blob, label?: string): Promise<void> {
    const edge = await probeImageMaxEdge(blob);
    if (edge != null && edge < MIN_GEN_API_IMAGE_EDGE) {
        throw new Error(
            `${label ? `${label}：` : ''}参考图分辨率过小（长边 ${edge}px），发图要求长边至少 ${MIN_GEN_API_IMAGE_EDGE}px。请使用原图或放大后再生成。`
        );
    }
}

async function tryDownloadOssOriginalBlobForGenApi(
    url: string,
    hintIds: string[]
): Promise<Blob | null> {
    const originalUrl =
        upgradeOssUrlToOriginalForGenApi(url) ||
        resolveGlobalOssThumbnailToOriginalUrl(url) ||
        (isOssOriginalImageHttpUrl(url) ? url : null) ||
        (/\/thumbnails\//i.test(url) && isOssPublicHttpUrl(url) ? ossImagesPathFromUrl(url) : null);
    if (!originalUrl) return null;
    try {
        const { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl } = await import('./ossUrlLocalCache');
        const ownsDisplayLease = !isCanvasLocalCacheMode();
        const display = await resolveOssPublicUrlForDisplay(originalUrl, {
            assetId: hintIds[0],
            skipPersist: true,
            forceNetwork: true,
        });
        if (display?.startsWith('blob:')) {
            try {
                const blob = await fetch(display).then((r) => r.blob());
                if (blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
                    return normalizeAgentImageBlob(blob, originalUrl);
                }
            } finally {
                if (ownsDisplayLease) releaseOssDisplayUrl(display);
            }
        }
    } catch {
        /* fall through */
    }
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(originalUrl, 120000);
        if (blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
            return normalizeAgentImageBlob(blob, originalUrl);
        }
    } catch {
        /* ignore */
    }
    return null;
}

async function tryResolveOssOriginalBlobFromHistory(
    hint: string,
    hintIds: string[],
): Promise<Blob | null> {
    const ids = [...hintIds];
    const generatedId = /Generated-([A-Za-z0-9_-]+)/i.exec(hint)?.[1];
    if (generatedId) ids.push(generatedId);
    for (const id of ids) {
        const item = findHistoryItemForAssetOrId(id);
        if (!item) continue;
        const original = pickHistoryOssOriginalUrl(item);
        if (!original) continue;
        const blob = await tryDownloadOssOriginalBlobForGenApi(original, [item.id, ...hintIds]);
        if (blob) return blob;
    }
    return null;
}

async function tryResolveOssOriginalBlobFromGenApiNodes(
    opts: GenApiImageResolveOptions
): Promise<Blob | null> {
    // A missing original must never be replaced with another canvas node's image.
    const node = opts.sourceNode;
    if (!node) return null;
    const oss = resolveSourceNodeOssOriginalUrlForGenApi(node);
    return oss ? tryDownloadOssOriginalBlobForGenApi(oss, collectGenApiAssetIdHintsFromNode(node)) : null;
}

/** 内嵌 gen-image / 预览：画布 blob 常为缩略图，原图在 assetStore 或 Tauri 文档目录 */
async function tryResolveFullResolutionFromNodes(
    imageUrl: string,
    nodesList: CanvasNode[]
): Promise<Blob | null> {
    const n = nodesList.find((sn) => {
        if (sn.type === 'gen-image' || sn.type === 'gen-video') {
            if (sn.content === imageUrl) return true;
            const s = (sn.settings || {}) as Record<string, unknown>;
            const gen = s.generatedImages as Array<{ fullUrl?: string; thumbUrl?: string }> | undefined;
            if (gen?.some((g) => g?.thumbUrl === imageUrl || g?.fullUrl === imageUrl)) return true;
        }
        if (sn.type === 'preview') {
            if (sn.selectedPreviewImage === imageUrl) return true;
            if (sn.content === imageUrl) return true;
            const m = sn.previewMjImages as string[] | undefined;
            if (m?.includes(imageUrl)) return true;
        }
        if (sn.type === 'input-image') {
            if (sn.content === imageUrl) return true;
            const blobOrig = (sn.settings as Record<string, unknown> | undefined)?._blobUrl;
            if (typeof blobOrig === 'string' && blobOrig === imageUrl) return true;
            if (imageUrl.startsWith('local-asset://')) {
                const ref = resolveLocalAssetRefForGenApi(sn);
                if (ref === imageUrl) return true;
                const rawId = imageUrl.replace(/^local-asset:\/\//, '').trim();
                let decodedId = rawId;
                try {
                    decodedId = decodeURIComponent(rawId) || rawId;
                } catch {
                    /* use rawId */
                }
                const hints = collectGenApiAssetIdHintsFromNode(sn);
                if (hints.includes(rawId) || hints.includes(decodedId)) return true;
            }
        }
        return false;
    });
    if (!n) return null;

    const hints = collectGenApiAssetIdHintsFromNode(n);
    const st = (n.settings || {}) as Record<string, unknown>;
    const relPath =
        typeof st._compactOriginalRelPath === 'string' ? String(st._compactOriginalRelPath).trim() : undefined;

    if (n.type === 'gen-image' || n.type === 'gen-video') {
        const ossOrig = resolveSourceNodeOssOriginalUrlForGenApi(n);
        if (ossOrig) {
            const fromOss = await tryDownloadOssOriginalBlobForGenApi(ossOrig, hints);
            if (fromOss) return fromOss;
        }
        const gen = st.generatedImages as Array<{ fullUrl?: string; thumbUrl?: string; assetId?: string }> | undefined;
        const matched = (gen || []).find((g) => g?.thumbUrl === imageUrl || g?.fullUrl === imageUrl);
        const matchedAssetId =
            typeof matched?.assetId === 'string' && matched.assetId.trim() ? matched.assetId.trim() : undefined;
        const assetId = matchedAssetId || hints[0];
        const fullBlob = await getFullBlobForDisplayUrl(imageUrl, assetId ?? null, relPath ?? null);
        if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) return fullBlob;
        for (const g of gen || []) {
            const fu = g?.fullUrl;
            if (typeof fu === 'string' && /^https?:\/\//i.test(fu) && fu !== imageUrl) {
                try {
                    const upgraded = upgradeOssUrlToOriginalForGenApi(fu) || fu;
                    const b = await getBlobFromUrl(upgraded, { compressForApi: false });
                    if (await isAcceptableGenApiImageBlob(b)) return b;
                } catch {
                    /* try next */
                }
            }
        }
        const out = getGenImageVideoOutputUrlAndAssetId(n);
        if (out?.url && /^https?:\/\//i.test(out.url) && out.url !== imageUrl) {
            try {
                const b = await getBlobFromUrl(out.url, { compressForApi: false });
                if (await isAcceptableGenApiImageBlob(b)) return b;
            } catch {
                /* ignore */
            }
        }
        return null;
    }

    if (n.type === 'preview' || n.type === 'input-image') {
        const ossOrig = resolveSourceNodeOssOriginalUrlForGenApi(n);
        if (ossOrig) {
            const fromOss = await tryDownloadOssOriginalBlobForGenApi(ossOrig, hints);
            if (fromOss) return fromOss;
        }
        // 活 blob：禁止用 node.id 等 hint 读盘抢先，否则换图后仍命中旧文件
        if (imageUrl.startsWith('blob:') || imageUrl.startsWith('data:')) {
            const mapped = imageUrl.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(imageUrl) : null;
            if (mapped) {
                const local = await readLocalOriginalBlobByAssetId(mapped);
                if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
                    return local;
                }
            }
            try {
                const live = await fetch(imageUrl).then((r) => r.blob());
                if (live.size > 0 && (await isAcceptableGenApiImageBlob(live))) {
                    return normalizeAgentImageBlob(live, imageUrl);
                }
            } catch {
                /* fall through to hint recovery */
            }
        }
        for (const hid of hints) {
            const fullBlob = await getFullBlobForDisplayUrl(imageUrl, hid ?? null, relPath ?? null);
            if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) {
                return fullBlob;
            }
        }
        const fullBlob = await getFullBlobForDisplayUrl(imageUrl, hints[0] ?? null, relPath ?? null);
        if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) return fullBlob;
    }

    return null;
}

async function tryRecoverGenApiBlobFromHints(
    blobUrl: string,
    hints: string[],
    sourceNode?: CanvasNode | null
): Promise<Blob | null> {
    if (!blobUrl.startsWith('blob:')) return null;
    const st = (sourceNode?.settings || {}) as Record<string, unknown>;
    const localRelPaths: string[] = [];
    if (typeof st._compactOriginalRelPath === 'string' && String(st._compactOriginalRelPath).trim()) {
        localRelPaths.push(String(st._compactOriginalRelPath).trim());
    }
    const recoveredUrl = await recoverDeadBlobUrl(
        blobUrl,
        hints.length > 0 ? hints : undefined,
        localRelPaths.length > 0 ? localRelPaths : undefined
    );
    if (!recoveredUrl) return null;
    try {
        const b = await fetch(recoveredUrl).then((r) => r.blob());
        if (b.size > 0 && (await isAcceptableGenApiImageBlob(b))) return b;
    } catch {
        /* ignore */
    }
    return null;
}

/** 图床公网原图链（images/ 或 Cloudinary image/upload），非 thumbnails/ */
function isOssOriginalImageHttpUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!isOssPublicHttpUrl(u)) return false;
    if (/\/thumbnails\//i.test(u)) return false;
    if (/\/images\//i.test(u)) return true;
    return /res\.cloudinary\.com\/[^/]+\/image\/upload\//i.test(u);
}

async function probeImageMaxEdge(blob: Blob): Promise<number | null> {
    try {
        if (typeof createImageBitmap === 'function') {
            const bmp = await createImageBitmap(blob);
            const edge = Math.max(bmp.width, bmp.height);
            bmp.close();
            return edge;
        }
    } catch {
        /* fall through */
    }
    try {
        const url = URL.createObjectURL(blob);
        const edge = await new Promise<number | null>((resolve) => {
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(Math.max(img.naturalWidth, img.naturalHeight));
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
        return edge;
    } catch {
        return null;
    }
}

const LOCAL_GEN_BLOB_CACHE_TTL_MS = 45_000;
/** Phase2：发参缓存收紧；本地缓存大图 Base64 路径下 48MB 仍易顶堆，收到 16MB */
const LOCAL_GEN_BLOB_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const localGenBlobCache = new Map<string, { blob: Blob; touchedAt: number }>();
const localGenBlobInflight = new Map<string, Promise<Blob | null>>();
let localGenBlobCacheBytes = 0;

function getCachedLocalGenBlob(assetId: string): Blob | null {
    const entry = localGenBlobCache.get(assetId);
    if (!entry) return null;
    if (Date.now() - entry.touchedAt > LOCAL_GEN_BLOB_CACHE_TTL_MS) {
        localGenBlobCache.delete(assetId);
        localGenBlobCacheBytes -= entry.blob.size;
        return null;
    }
    entry.touchedAt = Date.now();
    // Map 插入顺序作为 LRU，命中时移到末尾。
    localGenBlobCache.delete(assetId);
    localGenBlobCache.set(assetId, entry);
    return entry.blob;
}

function rememberLocalGenBlob(assetId: string, blob: Blob): void {
    const previous = localGenBlobCache.get(assetId);
    if (previous) localGenBlobCacheBytes -= previous.blob.size;
    localGenBlobCache.delete(assetId);
    localGenBlobCache.set(assetId, { blob, touchedAt: Date.now() });
    localGenBlobCacheBytes += blob.size;
    while (localGenBlobCacheBytes > LOCAL_GEN_BLOB_CACHE_MAX_BYTES && localGenBlobCache.size > 1) {
        const oldestKey = localGenBlobCache.keys().next().value as string | undefined;
        if (!oldestKey) break;
        const oldest = localGenBlobCache.get(oldestKey);
        localGenBlobCache.delete(oldestKey);
        if (oldest) localGenBlobCacheBytes -= oldest.blob.size;
    }
}

/** 任务提交完成后释放发参阶段缓存的原图 Blob，避免视频任务结束后 JS 堆仍挂着参考图 */
export function clearLocalGenApiBlobCache(): void {
    localGenBlobCache.clear();
    localGenBlobInflight.clear();
    localGenBlobCacheBytes = 0;
}

async function loadLocalOriginalBlobByAssetId(assetId: string): Promise<Blob | null> {
    // 让点击发送后的 UI/画布先获得一帧；若用户正在拖动，则不启动新的大图读盘/解码。
    await yieldToMain();
    while (isCanvasViewInteracting()) {
        await new Promise<void>((resolve) => setTimeout(resolve, 120));
    }
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
        // 生成 API：禁止 preview_/512 WebP 兜底，否则可灵等会把缩略图当原图上传
        const blob = await readLocalOriginalAssetBlob(id, undefined, { allowPreviewFallback: false, exactAssetId: true });
        if (blob && blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
            return blob;
        }
    } catch {
        /* ignore */
    }
    return null;
}

async function readLocalOriginalBlobByAssetId(assetId: string): Promise<Blob | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    const cached = getCachedLocalGenBlob(id);
    if (cached) return cached;
    const inflight = localGenBlobInflight.get(id);
    if (inflight) return inflight;
    const task = loadLocalOriginalBlobByAssetId(id)
        .then((blob) => {
            if (blob?.size) rememberLocalGenBlob(id, blob);
            return blob;
        })
        .finally(() => localGenBlobInflight.delete(id));
    localGenBlobInflight.set(id, task);
    return task;
}

/**
 * 生成 API 用原图 Blob：优先 assetStore / 磁盘 / 缩略图→原图映射，禁止 256px 画布预览直传 OSS。
 *
 * 对仍有效的 blob:/data:：先取「用户当前看到的」内容；仅当 displayUrl→assetId 映射一致时才升级磁盘原图。
 * 禁止用 sourceNode.id 等兜底 hint 抢先读盘（换图后磁盘旧文件会导致参考图与画布不一致）。
 */
export async function resolveOriginalImageBlobForGenApi(
    url: string,
    assetIdOrOpts?: string | GenApiImageResolveOptions
): Promise<Blob> {
    const opts = normalizeGenApiResolveOptions(assetIdOrOpts);
    const hint = String(url || '').trim();
    if (!hint) throw new Error('参考图为空');

    const mappedFromBlob = hint.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(hint) : null;
    const versions = opts.sourceNode?.settings?.generationVersions;
    const galleryAsset = hint.startsWith(LOCAL_ASSET_REF_PREFIX) && opts.sourceNode?.type === 'gen-image' &&
        Array.isArray(versions) && versions.length > 1;
    const hintIds = galleryAsset ? [] : uniqueAssetIdHints(opts.assetIdHints || [], [opts.assetId, mappedFromBlob]);

    if (hint.startsWith('blob:') || hint.startsWith('data:')) {
        let liveBlob: Blob | null = null;
        try {
            const res = await fetch(hint);
            if (res.ok) {
                const b = await res.blob();
                if (b.size > 0) liveBlob = b;
            }
        } catch {
            /* blob 已失效，走下方恢复 */
        }

        if (liveBlob && (await isAcceptableGenApiImageBlob(liveBlob))) {
            // 缩略图 blob 且已登记原图 assetId → 升级磁盘原图（同一张图）
            if (mappedFromBlob) {
                const local = await readLocalOriginalBlobByAssetId(mappedFromBlob);
                if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
                    return normalizeAgentImageBlob(local, hint);
                }
            }
            return normalizeAgentImageBlob(liveBlob, hint);
        }

        // 失效 blob：仅用已登记映射 / 显式 assetId 恢复，避免误读其它节点残留文件
        const recoveryIds = uniqueAssetIdHints([mappedFromBlob, opts.assetId, ...hintIds]);
        for (const id of recoveryIds) {
            const local = await readLocalOriginalBlobByAssetId(id);
            if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
                return normalizeAgentImageBlob(local, hint);
            }
        }
        const st = (opts.sourceNode?.settings || {}) as Record<string, unknown>;
        const relPath =
            typeof st._compactOriginalRelPath === 'string'
                ? String(st._compactOriginalRelPath).trim()
                : undefined;
        if (mappedFromBlob || opts.assetId) {
            const fullBlob = await getFullBlobForDisplayUrl(
                hint,
                (mappedFromBlob || opts.assetId) ?? null,
                relPath ?? null,
            );
            if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) {
                return normalizeAgentImageBlob(fullBlob, hint);
            }
        }
        const recovered = await tryRecoverGenApiBlobFromHints(hint, recoveryIds, opts.sourceNode);
        if (recovered) return recovered;
        const fromOssNodes = await tryResolveOssOriginalBlobFromGenApiNodes(opts);
        if (fromOssNodes) return fromOssNodes;
        // 可读取的小图不是失效链接，恢复原图未果时明确报告尺寸问题。
        if (liveBlob) await assertGenApiImageBlobMinEdge(liveBlob);
        throw new Error('参考图 Blob URL 已失效且无法从本地缓存恢复，请重新导入或连线素材后再生成。');
    }

    // Public URLs identify the requested image. Stale local asset hints must not
    // override the image currently shown by that URL.
    if (/^https?:\/\//i.test(hint) && !isTauriAssetProtocolUrl(hint)) {
        const originalUrl = isOssPublicHttpUrl(hint)
            ? upgradeOssUrlToOriginalForGenApi(hint) ||
              resolveGlobalOssThumbnailToOriginalUrl(hint) ||
              (isOssOriginalImageHttpUrl(hint) ? hint : null)
            : hint;
        if (originalUrl) {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const blob = await downloadWithFallback(originalUrl, 120000);
            if (!blob.size) throw new Error('参考图原图下载结果为空');
            await assertGenApiImageBlobMinEdge(blob);
            return normalizeAgentImageBlob(blob, originalUrl);
        }
        const fromSource = await tryResolveOssOriginalBlobFromGenApiNodes(opts);
        if (fromSource) return fromSource;
        if (opts.sourceNode?.type === 'gen-image') {
            const { recoverOssThumbnailOriginal } = await import('./recoverOssThumbnailOriginal');
            const recovered = await recoverOssThumbnailOriginal(hint);
            if (recovered) {
                await assertGenApiImageBlobMinEdge(recovered.blob);
                return normalizeAgentImageBlob(recovered.blob, recovered.url);
            }
        }
        throw new Error('当前缩略图没有对应的原图地址，已停止发送；请恢复该素材原图，不能用其他图片替代。');
    }

    for (const id of hintIds) {
        const local = await readLocalOriginalBlobByAssetId(id);
        if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
            return normalizeAgentImageBlob(local, hint);
        }
    }

    const { contentStore } = await import('./contentStore');
    if (contentStore.isContentRef(hint)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(hint));
        if (resolved) {
            return resolveOriginalImageBlobForGenApi(resolved, { ...opts, assetIdHints: hintIds });
        }
        throw new Error('参考图 content_ref 解析失败');
    }

    if (hint.startsWith('local-asset://')) {
        const rawId = hint.replace(/^local-asset:\/\//, '').trim();
        let decodedId = rawId;
        try {
            decodedId = decodeURIComponent(rawId) || rawId;
        } catch {
            /* use rawId */
        }
        const tryIds = uniqueAssetIdHints([decodedId, rawId, ...hintIds]);

        // 画布常态只挂 512 WebP：优先上游节点登记的原图路径 / 更大 asset，再读 local-asset id
        if (opts.sourceNode && !galleryAsset) {
            const hints = uniqueAssetIdHints(hintIds, collectGenApiAssetIdHintsFromNode(opts.sourceNode));
            const st = (opts.sourceNode.settings || {}) as Record<string, unknown>;
            const relPath =
                typeof st._compactOriginalRelPath === 'string'
                    ? String(st._compactOriginalRelPath).trim()
                    : undefined;
            if (relPath) {
                const fullBlob = await getFullBlobForDisplayUrl('', null, relPath);
                if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) {
                    return normalizeAgentImageBlob(fullBlob, hint);
                }
            }
            for (const hid of hints) {
                if (!hid || tryIds.includes(hid)) continue;
                const fullBlob = await getFullBlobForDisplayUrl(hint, hid, relPath ?? null);
                if (fullBlob && fullBlob.size > 0 && (await isAcceptableGenApiImageBlob(fullBlob))) {
                    // 跳过明显是列表 preview 的小图（允许继续试真正原图 id）
                    if (fullBlob.size <= 200 * 1024) {
                        const edge = await probeImageMaxEdge(fullBlob);
                        if (edge != null && edge <= 512) continue;
                    }
                    return normalizeAgentImageBlob(fullBlob, hint);
                }
            }
            for (const hid of hints) {
                const blob = await readLocalOriginalBlobByAssetId(hid);
                if (blob && blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
                    if (blob.size <= 200 * 1024) {
                        const edge = await probeImageMaxEdge(blob);
                        if (edge != null && edge <= 512) continue;
                    }
                    return normalizeAgentImageBlob(blob, hint);
                }
            }
        }

        let softPreview: Blob | null = null;
        for (const id of tryIds) {
            const blob = await readLocalOriginalBlobByAssetId(id);
            if (blob && blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
                if (blob.size <= 200 * 1024) {
                    const edge = await probeImageMaxEdge(blob);
                    if (edge != null && edge <= 512) {
                        softPreview = blob;
                        continue;
                    }
                }
                return normalizeAgentImageBlob(blob, hint);
            }
        }
        // 仅有 preview 级文件且无更大原图时才退回（避免可灵等模型完全失败）
        if (softPreview) {
            console.warn(
                '[resolveOriginalImageBlobForGenApi] 未找到更大原图，退回本地 preview 级素材:',
                decodedId,
                softPreview.size,
            );
            return normalizeAgentImageBlob(softPreview, hint);
        }

        throw new Error(
            '本地参考图读取失败：未找到满足最小边长 300px 的原图。请确认资源缓存目录已恢复或重新导入素材后再生成。',
        );
    }

    if (opts.nodes?.length) {
        const fromNodes = await tryResolveFullResolutionFromNodes(hint, opts.nodes);
        if (fromNodes) return fromNodes;
    }

    if (opts.sourceNode) {
        const fromSource = await tryResolveFullResolutionFromNodes(hint, [opts.sourceNode]);
        if (fromSource) return fromSource;
    }

    if (isOssPublicHttpUrl(hint)) {
        const originalUrl =
            upgradeOssUrlToOriginalForGenApi(hint) ||
            resolveGlobalOssThumbnailToOriginalUrl(hint) ||
            (isOssOriginalImageHttpUrl(hint) ? hint : null);
        if (!originalUrl) {
            for (const id of hintIds) {
                const local = await readLocalOriginalBlobByAssetId(id);
                if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
                    return normalizeAgentImageBlob(local, hint);
                }
            }
            const fromOssNodes = await tryResolveOssOriginalBlobFromGenApiNodes(opts);
            if (fromOssNodes) return fromOssNodes;
            const fromHistory = await tryResolveOssOriginalBlobFromHistory(
                hint,
                uniqueAssetIdHints(
                    hintIds,
                    collectGenApiAssetIdHintsFromNode(opts.sourceNode),
                ),
            );
            if (fromHistory) return fromHistory;
            throw new Error(
                '参考图为 OSS 缩略图且本地无原图，请确认资源缓存已恢复或重新导入素材'
            );
        }
        const fromOssDownload = await tryDownloadOssOriginalBlobForGenApi(originalUrl, hintIds);
        if (fromOssDownload) return fromOssDownload;
        for (const id of hintIds) {
            const local = await readLocalOriginalBlobByAssetId(id);
            if (local && local.size > 0 && (await isAcceptableGenApiImageBlob(local))) {
                return normalizeAgentImageBlob(local, hint);
            }
        }
        throw new Error(`参考图原图下载失败: ${originalUrl.slice(0, 96)}`);
    }

    if (/^https?:\/\//i.test(hint)) {
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const blob = await downloadWithFallback(hint, 120000);
            if (blob.size > 0 && (await isAcceptableGenApiImageBlob(blob))) {
                return normalizeAgentImageBlob(blob, hint);
            }
        } catch {
            /* fall through */
        }
    }

    const res = await fetch(hint);
    if (!res.ok) throw new Error(`参考图下载失败 (HTTP ${res.status})`);
    const blob = await res.blob();
    if (blob.size <= 0) throw new Error('参考图下载结果为空');
    await assertGenApiImageBlobMinEdge(blob);
    return normalizeAgentImageBlob(blob, hint);
}

async function urlToBlob(
    url: string,
    assetId?: string,
    urlHint?: string,
    opts?: { forGenApi?: boolean; genApiResolve?: GenApiImageResolveOptions }
): Promise<Blob> {
    if (opts?.forGenApi) {
        const merged: GenApiImageResolveOptions = {
            ...(opts.genApiResolve || {}),
            assetId: opts.genApiResolve?.assetId ?? assetId,
        };
        return resolveOriginalImageBlobForGenApi(url, merged);
    }

    const hint = urlHint || url;
    if (assetId) {
        const fromStore = await assetStore.getAssetBlob(assetId);
        if (fromStore && fromStore.size > 0) {
            return normalizeAgentImageBlob(fromStore, hint);
        }
    }

    let source = String(url || '').trim();
    if (!source) throw new Error('参考图为空');

    const { contentStore } = await import('./contentStore');
    if (contentStore.isContentRef(source)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(source));
        if (resolved) {
            return urlToBlob(resolved, assetId, hint);
        }
        throw new Error('参考图 content_ref 解析失败');
    }

    if (source.startsWith('local-asset://')) {
        const id = source.replace(/^local-asset:\/\//, '').trim();
        const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
        const blob = await readLocalOriginalAssetBlob(id);
        if (blob && blob.size > 0) {
            return normalizeAgentImageBlob(blob, hint);
        }
        throw new Error('本地参考图读取失败');
    }

    if (source.startsWith('data:')) {
        const blob = await (await fetch(source)).blob();
        if (blob.size > 0) return normalizeAgentImageBlob(blob, hint);
        throw new Error('参考图 data URL 为空');
    }

    if (source.startsWith('blob:')) {
        const blob = await fetch(source).then((r) => r.blob());
        if (blob.size > 0) return normalizeAgentImageBlob(blob, hint);
        throw new Error('参考图 blob 为空');
    }

    if (isOssPublicHttpUrl(source)) {
        try {
            const { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl } = await import('./ossUrlLocalCache');
            const ownsDisplayLease = !isCanvasLocalCacheMode();
            const display = await resolveOssPublicUrlForDisplay(source, {
                assetId,
                skipPersist: true,
                forceNetwork: false,
            });
            if (display?.startsWith('blob:')) {
                try {
                    const blob = await fetch(display).then((r) => r.blob());
                    if (blob.size > 0) return normalizeAgentImageBlob(blob, source);
                } finally {
                    if (ownsDisplayLease) releaseOssDisplayUrl(display);
                }
            }
        } catch {
            /* fall through */
        }
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const blob = await downloadWithFallback(source, 120000);
            if (blob.size > 0) return normalizeAgentImageBlob(blob, source);
        } catch (e) {
            console.warn('[urlToBlob] OSS downloadWithFallback failed:', e);
        }
    }

    const res = await fetch(source);
    if (!res.ok) throw new Error(`参考图下载失败 (HTTP ${res.status})`);
    const blob = await res.blob();
    if (blob.size > 0) return normalizeAgentImageBlob(blob, source);
    throw new Error('参考图下载结果为空');
}

/** Chat/视觉反推：OSS 展示链可能是 thumbnails/，代理端须拉 images/ 原图 */
function resolveOssImageSourceUrlForAgentApi(url: string): string {
    const normalized = normalizeOssPublicHttpUrl(url) || url;
    if (/res\.cloudinary\.com/i.test(normalized)) {
        return normalized;
    }
    const fromDedup = resolveGlobalOssThumbnailToOriginalUrl(normalized);
    if (fromDedup) return fromDedup;
    if (isOssOriginalImageHttpUrl(normalized)) return normalized;
    return normalized;
}

/** 已是当前图床公网原图，生成 API 可直接引用无需重传 */
function isGenApiHostedImageUrl(url: string): boolean {
    return isOssOriginalImageHttpUrl(url);
}

async function tryUploadGenApiImageFromLocalAssets(
    opts: AgentImageProcessOptions,
    url: string,
    uploadGenApiBlob: (blob: Blob) => Promise<string>,
): Promise<string | null> {
    const sourceNode = opts.genApiResolve?.sourceNode;
    const hintIds = [
        url.startsWith('local-asset://') ? url.replace(/^local-asset:\/\//, '').trim() : '',
        opts.assetId,
        getCanvasNodePrimaryLocalAssetId(sourceNode),
        ...(opts.genApiResolve?.assetIdHints || []),
    ]
        .map((id) => String(id || '').trim())
        .filter(Boolean);
    const uniqueIds = [...new Set(hintIds)];
    if (uniqueIds.length === 0) return null;

    for (const id of uniqueIds) {
        try {
            // Phase3-C：prepare → materialize（原图），再上传 OSS
            let localBlob: Blob | null = null;
            try {
                const { prepareAssetForModel, materializePreparedAssetBlob } = await import(
                    './modelAssetTransport'
                );
                const prepared = await prepareAssetForModel({
                    assetRef: `local-asset://${id}`,
                    modelId: 'agent-chat-vision',
                    purpose: 'image-reference',
                    requestedTransportMode: 'direct-file',
                    assetId: id,
                    assetIdHints: uniqueIds,
                    sourceNode,
                    nodes: opts.genApiResolve?.nodes,
                });
                localBlob = await materializePreparedAssetBlob(prepared);
            } catch {
                localBlob = await resolveOriginalImageBlobForGenApi(`local-asset://${id}`, {
                    assetId: id,
                    assetIdHints: uniqueIds,
                    sourceNode,
                    nodes: opts.genApiResolve?.nodes,
                });
            }
            const uploaded = await uploadGenApiBlob(localBlob);
            console.log('[resolveAgentImageUrlForApi] 本地缓存已上传 OSS 供生成 API:', {
                assetId: id,
                url: `${uploaded.slice(0, 96)}…`,
            });
            return uploaded;
        } catch {
            /* 尝试下一个 assetId */
        }
    }
    return null;
}

function blobToFile(blob: Blob, baseName: string): File {
    const mime = blob.type || 'application/octet-stream';
    let ext = 'bin';
    if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
    else if (mime.includes('png')) ext = 'png';
    else if (mime.includes('webp')) ext = 'webp';
    else if (mime.includes('gif')) ext = 'gif';
    else if (mime.includes('mp4')) ext = 'mp4';
    else if (mime.includes('quicktime')) ext = 'mov';
    else if (mime.includes('webm')) ext = 'webm';
    else if (mime.includes('wav')) ext = 'wav';
    else if (mime.includes('mpeg') || mime.includes('mp3')) ext = 'mp3';
    return new File([blob], `${baseName}.${ext}`, { type: mime });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('读取参考图失败'));
        reader.onloadend = () => resolve(reader.result as string);
        reader.readAsDataURL(blob);
    });
}

function pickGatewayUploadUrlFromResponse(baseUrl: string, raw: Record<string, unknown>): string | null {
    const data = raw.data as Record<string, unknown> | undefined;
    const direct =
        raw.url ||
        raw.file_url ||
        raw.download_url ||
        data?.url ||
        data?.file_url ||
        data?.download_url;
    if (typeof direct === 'string' && /^https?:\/\//i.test(direct.trim())) {
        return direct.trim();
    }
    const id = raw.id || data?.id || raw.file_id || data?.file_id;
    if (typeof id === 'string' && id.trim()) {
        const b = baseUrl.replace(/\/+$/, '');
        return `${b}/v1/files/${encodeURIComponent(id.trim())}/content`;
    }
    return null;
}

async function uploadChatImageFileToGateway(
    file: File,
    cfg: { apiKey: string; baseUrl: string }
): Promise<string> {
    const baseUrl = cfg.baseUrl.replace(/\/+$/, '');
    const formData = new FormData();
    formData.append('file', file);
    // OpenAI 兼容网关要求 purpose；Chat 多模态参考图用 vision
    formData.append('purpose', 'vision');
    const resp = await fetchWithTauriProxy(`${baseUrl}/v1/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        body: formData,
    });
    const text = await resp.text().catch(() => '');
    if (!resp.ok) {
        throw new Error(`网关图片上传失败 (HTTP ${resp.status}): ${text.slice(0, 200)}`);
    }
    let json: Record<string, unknown> = {};
    try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
        json = {};
    }
    const found = pickGatewayUploadUrlFromResponse(baseUrl, json);
    if (!found) {
        throw new Error(`网关上传成功但未返回可访问 URL: ${text.slice(0, 200)}`);
    }
    return found;
}

/** 秘塔 MiniMax H3：POST /v1/files/upload，返回 mm_file://{file_id}。不要打中转的 /v1/files。 */
async function uploadFileToMetasoH3(
    file: File,
    cfg: { apiKey: string; baseUrl: string; model?: string },
): Promise<string> {
    const baseUrl = cfg.baseUrl.replace(/\/+$/, '');
    const formData = new FormData();
    formData.append('purpose', 'video_generation_input');
    // 秘塔在上传阶段就校验素材时长，缺少 model 时会按 H3 的上限校验 HappyWan 参考视频。
    if (cfg.model) formData.append('model', cfg.model);
    formData.append('file', file);
    const resp = await fetchWithTauriProxy(`${baseUrl}/v1/files/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        body: formData,
    });
    const text = await resp.text().catch(() => '');
    if (!resp.ok) {
        throw new Error(`秘塔素材上传失败 (HTTP ${resp.status}): ${text.slice(0, 200)}`);
    }
    let json: Record<string, unknown> = {};
    try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
        json = {};
    }
    const base = json.base_resp as { status_code?: number; status_msg?: string } | undefined;
    if (base && typeof base.status_code === 'number' && base.status_code !== 0) {
        throw new Error(base.status_msg || `秘塔素材上传被拒绝 (${base.status_code})`);
    }
    const ref = readMiniMaxH3MetasoUploadRef(json);
    if (!ref) {
        throw new Error(`秘塔素材上传成功但没有 file_id: ${text.slice(0, 200)}`);
    }
    return ref;
}

/**
 * Chat 直发：本应用图床公网链（含七牛自定义域名）按 URL 发给模型，不再转存 /v1/files。
 * MiniMax / 火山等「本机可读 ≠ 上游可拉」的模型另有 rehost，不走此函数。
 */
export function isChatUpstreamFetchableOssImageUrl(url: string | undefined | null): boolean {
    return isOssPublicHttpUrl(String(url || '').trim());
}

/** 官方 DeepSeek / MiMo / Google：上游拉不了本应用图床，Chat 改 base64 内联 */
export function chatPrefersInlineImagesForBaseUrl(baseUrl?: string | null): boolean {
    const base = String(baseUrl || '').trim();
    return Boolean(base && (
        isDeepSeekOfficialUrl(base) || isMimoOfficialUrl(base) || isGoogleOfficialUrl(base)
    ));
}

/** 全局 OSS URL 模式：官方仍要临时 base64，但源图保持 OSS 公网链 */
export function canInlineOssPublicUrlForUnfetchableChat(
    url: string,
    opts: Pick<AgentImageProcessOptions, 'baseUrl' | 'useOss'>,
): boolean {
    const raw = String(url || '').trim();
    if (!raw || raw.startsWith('data:')) return false;
    if (!chatPrefersInlineImagesForBaseUrl(opts.baseUrl)) return false;
    if (!chatApiShouldUseOss(Boolean(opts.useOss), raw)) return false;
    return isOssPublicHttpUrl(raw);
}

/**
 * 全局 OSS / 节点 OSS / 引用已是 OSS 公网链时：Chat 直接发 URL，勿再读 Blob、压缩、网关 /v1/files。
 * 对齐 resolveAgentVideoUrlForOss 的「已是 OSS 公网 URL，跳过重复上传」。
 */
/**
 * 仍把 images/ 原图地址直接交给网关，只在查询参数里让图床按最长边 2048 出 JPEG。
 * 七牛实测 17MB PNG → 约 340KB；网关拉的是这张，不是整张原图。
 */
function appendChatDirectOssFetchUrl(
    url: string,
    edge: number = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension,
): string {
    const raw = String(url || '').trim();
    if (!raw) return raw;
    if (/\/videos\//i.test(raw) || /\.(mp4|webm|mov)(?:$|\?|#)/i.test(raw)) return raw;
    if (/(?:\?|&)(?:imageView2\/|imageMogr2\/)/i.test(raw)) return raw;
    if (/(?:\?|&)x-oss-process=image\/resize/i.test(raw)) return raw;
    if (!/\/images\//i.test(raw) && !/\.(png|jpe?g|webp|gif)(?:$|\?|#)/i.test(raw)) return raw;

    const hashIdx = raw.indexOf('#');
    const withoutHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
    const base = withoutHash.split('?')[0];
    const quality = 80;
    const qiniu = isQiniuPublicHttpUrl(base) || getMediaHostingProvider() === 'qiniu';
    if (qiniu) {
        return `${base}?imageView2/2/w/${edge}/format/jpg/q/${quality}${hash}`;
    }
    return `${base}?x-oss-process=image/resize,l_${edge}/format,jpg/quality,q_${quality}${hash}`;
}

/** 已经在 OSS 上的公网图，按最长边缩小后直接发 URL，不再下载成 base64。 */
export function chatPublicOssImageUrl(url: string): string | null {
    const raw = String(url || '').trim();
    if (!raw || raw.startsWith('data:') || !isOssPublicHttpUrl(raw)) return null;
    const resolved = resolveOssImageSourceUrlForAgentApi(raw);
    if (isHistoryOssPublicUrlKnownMissing(resolved)) return null;
    const direct = normalizeOssPublicHttpUrl(resolved) || resolved;
    if (!isChatUpstreamFetchableOssImageUrl(direct)) return null;
    const fetchUrl = appendChatDirectOssFetchUrl(direct);
    console.log('[resolveAgentImageUrlForApi] Chat OSS 公网图链，直接发送 URL:', `${fetchUrl.slice(0, 120)}…`);
    return fetchUrl;
}

function tryResolveChatImageDirectOssUrl(url: string, opts: AgentImageProcessOptions): string | null {
    const raw = String(url || '').trim();
    if (!raw) return null;
    if (chatPrefersInlineImagesForBaseUrl(opts.baseUrl)) return null;
    if (!chatApiShouldUseOss(opts.useOss, raw)) return null;
    if (!isOssPublicHttpUrl(raw)) return null;

    const resolved = resolveOssImageSourceUrlForAgentApi(raw);
    if (isHistoryOssPublicUrlKnownMissing(resolved)) {
        return null;
    }
    const direct = normalizeOssPublicHttpUrl(resolved) || resolved;
    if (!isChatUpstreamFetchableOssImageUrl(direct)) {
        console.log(
            '[resolveAgentImageUrlForApi] 自定义图床上游拉不到，改走网关/base64:',
            `${direct.slice(0, 96)}…`,
        );
        return null;
    }
    const fetchUrl = appendChatDirectOssFetchUrl(direct);
    console.log('[resolveAgentImageUrlForApi] Chat OSS 公网图链，直接发送 URL:', `${fetchUrl.slice(0, 120)}…`);
    return fetchUrl;
}

/** 不走素材库/展示缓存，避免 B64 把整张原图再拷进 JS 堆。 */
async function fetchRemoteImageBlob(url: string): Promise<Blob> {
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(url, 60000);
        if (blob.size > 0) return blob;
    } catch (error) {
        console.warn('[resolveAgentImageUrlForApi] 缩放图下载失败，改走直连', error);
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`参考图下载失败 (HTTP ${res.status})`);
    const blob = await res.blob();
    if (blob.size <= 0) throw new Error('参考图下载结果为空');
    return blob;
}

/** 上游拉不到图床时：从 OSS 原图临时转 data URL，不进 JS 缓存、能直转则跳过 Canvas */
async function inlineOssPublicImageAsDataUrl(url: string, opts: AgentImageProcessOptions): Promise<string> {
    const source = resolveOssImageSourceUrlForAgentApi(url);
    let blob: Blob | null = null;
    if (opts.imageAsBase64) {
        const resizedUrl = appendChatDirectOssFetchUrl(source, BASE64_SEND_MAX_EDGE);
        if (resizedUrl !== source) {
            try {
                const resized = await fetchRemoteImageBlob(resizedUrl);
                const mime = resized.size > 0 ? await sniffAcceptedImageMime(resized) : null;
                const typed = mime ? blobWithAcceptedMime(resized, mime) : null;
                if (typed && typed.size <= BASE64_SEND_MAX_BYTES) {
                    const edge = await probeImageMaxEdge(typed);
                    if (edge != null && edge <= BASE64_SEND_MAX_EDGE) {
                        console.log(
                            `[resolveAgentImageUrlForApi] B64 使用图床 ${BASE64_SEND_MAX_EDGE}px 副本（约${(resized.size / 1024 / 1024).toFixed(2)}MB，${mime}），不把原图解进 JS`,
                        );
                        return blobToDataUrl(typed);
                    }
                }
                if (resized.size > 0 && (typed || isLikelyAgentImageBlob(resized, resizedUrl))) {
                    blob = typed || resized;
                }
            } catch (error) {
                console.warn('[resolveAgentImageUrlForApi] B64 缩放图不可用，回退原图', error);
            }
        }
    }
    if (!blob) {
        blob = await urlToBlob(source, opts.assetId, source);
    }
    if (!isLikelyAgentImageBlob(blob, source)) {
        throw new Error(`参考图不是有效图片: ${source.slice(0, 96)}`);
    }
    blob = normalizeAgentImageBlob(blob, source);
    const targetBytes = opts.targetSizeBytes ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes;
    const maxBytes = opts.maxSizePerImage ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxSizePerImage;
    const maxDim = opts.maxDimension ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension;
    const objectUrl = URL.createObjectURL(blob);
    try {
        if (opts.imageAsBase64) {
            const accepted = await sniffAcceptedImageMime(blob);
            const packed = await compressImageForBase64Send(objectUrl, accepted ? blob.size : Number.POSITIVE_INFINITY);
            if (!packed) {
                console.log(
                    `[resolveAgentImageUrlForApi] B64 已在 1K/2MB 内（约${(blob.size / 1024 / 1024).toFixed(2)}MB），不重编码`,
                );
                return await blobToDataUrl(blobWithAcceptedMime(blob, accepted || 'image/jpeg'));
            }
            return packed;
        }
        let canSkipReencode = blob.size > 0 && blob.size <= maxBytes;
        if (canSkipReencode) {
            try {
                const dims = await getImageDimensions(objectUrl);
                canSkipReencode = dims.w <= maxDim && dims.h <= maxDim;
            } catch {
                canSkipReencode = false;
            }
        }
        if (canSkipReencode) {
            console.log(
                `[resolveAgentImageUrlForApi] OSS 原图临时 base64（约${(blob.size / 1024 / 1024).toFixed(2)}MB），不驻留 JS 缓存`,
            );
            return await blobToDataUrl(blob);
        }
        console.log('[resolveAgentImageUrlForApi] OSS 图超限，压缩后临时 base64，不驻留 JS 缓存');
        return await compressImageForAPI(objectUrl, targetBytes, maxBytes, maxDim);
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

async function resolveChatImageForApi(url: string, opts: AgentImageProcessOptions): Promise<string> {
    let source = String(url || '').trim();
    if (source.startsWith('data:image/')) return source;

    if (opts.imageAsBase64 && isOssPublicHttpUrl(source)) {
        console.log('[resolveAgentImageUrlForApi] 图片改走 Base64，视频仍走 OSS URL');
        return inlineOssPublicImageAsDataUrl(source, opts);
    }

    const directOss = opts.imageAsBase64 ? null : tryResolveChatImageDirectOssUrl(source, opts);
    if (directOss) return directOss;

    if (canInlineOssPublicUrlForUnfetchableChat(source, opts)) {
        const ossSource = resolveOssImageSourceUrlForAgentApi(source);
        if (!isHistoryOssPublicUrlKnownMissing(ossSource)) {
            return inlineOssPublicImageAsDataUrl(source, opts);
        }
    }

    const cacheKey = opts.imageAsBase64 ? '' : chatApiImageCacheKey(opts.baseUrl, opts.assetId);
    const cachedUrl = getCachedChatApiImageUrl(cacheKey);
    if (cachedUrl) {
        console.log('[resolveAgentImageUrlForApi] Chat 图片命中 API URL 缓存，跳过压缩/上传');
        return cachedUrl;
    }

    // 本地缓存：Rust 已落盘的小 JPEG 直接发。不要把 images/ 原图读进网页再 Canvas 压缩。
    if (opts.assetId && isCanvasLocalCacheMode()) {
        const { encodeLocalImageAssetAsApiDataUrl } = await import('./historyLocalAssetResolve');
        const rustUrl = await encodeLocalImageAssetAsApiDataUrl(
            opts.assetId,
            opts.maxDimension ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension,
        );
        if (rustUrl) {
            if (rustUrl.length > 10 * 1024 * 1024) {
                throw new Error('图片超过 10 MB，无法发送给模型');
            }
            const apiKey = opts.apiKey?.trim();
            const baseUrl = opts.baseUrl?.trim();
            const skipGatewayUpload = chatPrefersInlineImagesForBaseUrl(baseUrl) || isSoonStudioMediaBaseUrl(baseUrl);
            if (apiKey && baseUrl && !skipGatewayUpload && !opts.imageAsBase64) {
                try {
                    const blob = await (await fetch(rustUrl)).blob();
                    const file = blobToFile(blob, `agent-chat-${Date.now()}`);
                    const gatewayUrl = await uploadChatImageFileToGateway(file, { apiKey, baseUrl });
                    rememberChatApiImageUrl(cacheKey, gatewayUrl);
                    return gatewayUrl;
                } catch (e) {
                    console.warn('[resolveAgentImageUrlForApi] 小图网关上传失败，改用 base64', e);
                }
            }
            return rustUrl;
        }
    }

    if (isOssPublicHttpUrl(source)) {
        source = resolveOssImageSourceUrlForAgentApi(source);
    }
    let blob: Blob;
    // Phase3-C：local-asset / blob 优先 prepare 物化原图（非 OSS 直链才走）
    try {
        const { prepareAssetForModel, materializePreparedAssetBlob } = await import(
            './modelAssetTransport'
        );
        const prepared = await prepareAssetForModel({
            assetRef: source,
            modelId: 'agent-chat-vision',
            purpose: 'image-reference',
            requestedTransportMode: 'direct-file',
            assetId: opts.assetId,
            assetIdHints: opts.genApiResolve?.assetIdHints,
            sourceNode: opts.genApiResolve?.sourceNode,
            nodes: opts.genApiResolve?.nodes,
        });
        blob = await materializePreparedAssetBlob(prepared);
    } catch (phase3Err) {
        console.warn('[resolveAgentImageUrlForApi] Phase3-C Chat prepare 失败，回退 urlToBlob:', phase3Err);
        blob = await urlToBlob(source, opts.assetId, source);
    }
    if (!isLikelyAgentImageBlob(blob, source)) {
        throw new Error(`参考图不是有效图片: ${source.slice(0, 96)}`);
    }
    const imageBlob = normalizeAgentImageBlob(blob, source);
    const targetBytes = opts.targetSizeBytes ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes;
    const maxBytes = opts.maxSizePerImage ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxSizePerImage;
    const maxDim = opts.maxDimension ?? CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension;

    // Phase2：用 object URL；体积+尺寸已满足则跳过 Canvas 重编码（避免小图仍走 JPEG ladder）
    const objectUrl = URL.createObjectURL(imageBlob);
    let uploadBlob: Blob = imageBlob;
    let compressedDataUrl: string | null = null;
    try {
        if (opts.imageAsBase64) {
            compressedDataUrl = await compressImageForBase64Send(objectUrl, imageBlob.size);
            if (!compressedDataUrl) {
                console.log(
                    `[resolveAgentImageUrlForApi] B64 已在 1K/2MB 内（约${(imageBlob.size / 1024 / 1024).toFixed(2)}MB），不重编码`,
                );
            }
        } else {
            let canSkipReencode = imageBlob.size > 0 && imageBlob.size <= maxBytes;
            if (canSkipReencode) {
                try {
                    const dims = await getImageDimensions(objectUrl);
                    canSkipReencode = dims.w <= maxDim && dims.h <= maxDim;
                } catch {
                    canSkipReencode = false;
                }
            }
            if (canSkipReencode) {
                console.log(
                    `[resolveAgentImageUrlForApi] Chat 图片已满足直发（约${(imageBlob.size / 1024 / 1024).toFixed(2)}MB），跳过 Canvas 重编码`,
                );
                uploadBlob = imageBlob;
            } else {
                compressedDataUrl = await compressImageForAPI(objectUrl, targetBytes, maxBytes, maxDim);
                uploadBlob = await (await fetch(compressedDataUrl)).blob();
            }
        }
    } finally {
        URL.revokeObjectURL(objectUrl);
    }

    const apiKey = opts.apiKey?.trim();
    const baseUrl = opts.baseUrl?.trim();
    // 官方直连或 Soon 禁用 /v1/files (403 shared_files_api_disabled)；直接 base64 内联
    const skipGatewayUpload = chatPrefersInlineImagesForBaseUrl(baseUrl) || isSoonStudioMediaBaseUrl(baseUrl);
    if (apiKey && baseUrl && !skipGatewayUpload && !opts.imageAsBase64) {
        try {
            const file = blobToFile(uploadBlob, `agent-chat-${Date.now()}`);
            const gatewayUrl = await uploadChatImageFileToGateway(file, { apiKey, baseUrl });
            console.log('[resolveAgentImageUrlForApi] Chat 图片已上传至网关 /v1/files');
            rememberChatApiImageUrl(cacheKey, gatewayUrl);
            return gatewayUrl;
        } catch (e) {
            console.warn('[resolveAgentImageUrlForApi] 网关上传失败，改用 base64 内联', e);
        }
    }
    console.log('[resolveAgentImageUrlForApi] Chat 图片使用 base64 内联');
    if (compressedDataUrl) return compressedDataUrl;
    return blobToDataUrl(uploadBlob);
}

export function describeAgentImageDelivery(url: string): string {
    const u = String(url || '');
    if (u.startsWith('data:image/')) return 'base64';
    if (u.includes('/v1/files/')) return 'gateway';
    if (isOssPublicHttpUrl(u)) return 'oss';
    if (/^https?:\/\//i.test(u)) return 'http';
    return 'inline';
}

/**
 * 处理 Agent 引用图片：Chat 走网关/base64；绘画 gen 可走用户 OSS URL
 */
export async function resolveAgentImageUrlForApi(
    imageUrl: string,
    opts: AgentImageProcessOptions
): Promise<string> {
    let url = String(imageUrl || '').trim();
    if (!url) throw new Error('参考图为空');

    const purpose = opts.purpose ?? 'chat';
    if (purpose === 'chat') {
        return resolveChatImageForApi(url, opts);
    }

    const useOss = chatApiShouldUseOss(opts.useOss, url);

    if (useOss) {
        assertMediaHostingUploadReady();

        const uploadGenApiBlob = async (blob: Blob): Promise<string> => {
            await assertGenApiImageBlobMinEdge(blob);
            const compressCfg = {
                targetSizeBytes: opts.targetSizeBytes,
                maxSizePerImage: opts.maxSizePerImage,
                maxDimension: opts.maxDimension,
            };
            if (blob.type.startsWith('image/')) {
                // Phase2：小图直接 File 上传，避免 Blob→dataURL→再解码的 Base64 膨胀
                const targetBytes = compressCfg.targetSizeBytes ?? 4 * 1024 * 1024;
                if (blob.size > 0 && blob.size <= targetBytes) {
                    const file = blobToFile(blob, `agent-ref-${Date.now()}`);
                    return isGlobalOssUploadEnabled()
                        ? uploadFileToGlobalMaterialImagesOss(file)
                        : uploadFileToMediaHostingOss(file);
                }
                const objectUrl = URL.createObjectURL(blob);
                try {
                    const compressed = await compressImageForAPI(
                        objectUrl,
                        compressCfg.targetSizeBytes,
                        compressCfg.maxSizePerImage,
                        compressCfg.maxDimension,
                    );
                    const compressedBlob = await (await fetch(compressed)).blob();
                    const file = blobToFile(compressedBlob, `agent-ref-${Date.now()}`);
                    return isGlobalOssUploadEnabled()
                        ? uploadFileToGlobalMaterialImagesOss(file)
                        : uploadFileToMediaHostingOss(file);
                } finally {
                    URL.revokeObjectURL(objectUrl);
                }
            }
            const file = blobToFile(blob, `agent-ref-${Date.now()}`);
            return isGlobalOssUploadEnabled()
                ? uploadFileToGlobalMaterialImagesOss(file)
                : uploadFileToMediaHostingOss(file);
        };

        if (isOssPublicHttpUrl(url)) {
            url = resolveOssImageSourceUrlForAgentApi(url);
        }

        if (isGenApiHostedImageUrl(url)) {
            if (isHistoryOssPublicUrlKnownMissing(url)) {
                const uploaded = await tryUploadGenApiImageFromLocalAssets(opts, url, uploadGenApiBlob);
                if (uploaded) return uploaded;
                throw new Error(
                    `参考图 OSS 链接无效（404），且本地缓存未找到原图: ${url.slice(0, 96)}`,
                );
            }
            return normalizeOssPublicHttpUrl(url) || url;
        }

        // 仅当当前地址不是可直接提交的图床原图时，才按节点 assetId 尝试本地恢复。
        // 否则全局 OSS 节点即使带有旧本地标记，也会被错误拉回本地原图链并因缓存缺失失败。
        const sourceNode = opts.genApiResolve?.sourceNode;
        const shouldTryLocalFirst =
            url.startsWith('local-asset://') ||
            Boolean(opts.assetId) ||
            Boolean(sourceNode && getCanvasNodePrimaryLocalAssetId(sourceNode)) ||
            Boolean(sourceNode && nodeHasLocalCacheAssetMarkers(sourceNode));

        if (shouldTryLocalFirst) {
            const uploaded = await tryUploadGenApiImageFromLocalAssets(opts, url, uploadGenApiBlob);
            if (uploaded) return uploaded;
        }

        const blob = await urlToBlob(url, opts.assetId, url, {
            forGenApi: true,
            genApiResolve: opts.genApiResolve ?? { assetId: opts.assetId },
        });
        return await uploadGenApiBlob(blob);
    }

    // 默认画布逻辑：blob/data 压缩，http(s) 原样
    if (url.startsWith('blob:')) {
        const blob = await urlToBlob(url, opts.assetId);
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('FileReader failed'));
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(blob);
        });
        url = await compressImageForAPI(
            rawDataUrl,
            opts.targetSizeBytes,
            opts.maxSizePerImage,
            opts.maxDimension
        );
    } else if (url.startsWith('data:')) {
        url = await compressImageForAPI(url, opts.targetSizeBytes, opts.maxSizePerImage, opts.maxDimension);
    }
    if (isTauriAssetProtocolUrl(url) || url.startsWith('asset:') || url.startsWith('local-asset://') || url.startsWith('blob:') || url.startsWith('content_ref:')) {
        const blob = await urlToBlob(url, opts.assetId, url);
        const objectUrl = URL.createObjectURL(blob);
        try {
            return await compressImageForAPI(objectUrl, opts.targetSizeBytes, opts.maxSizePerImage, opts.maxDimension);
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }
    return url;
}

/**
 * 处理 Agent 引用视频：OSS 模式上传公网 URL；默认模式由调用方走 uploadVideoFile
 */
/** AI 绘画/视频：默认参考图压缩参数（与 Agent 节点一致，非 OSS 时使用） */
export const GEN_API_IMAGE_COMPRESS_DEFAULTS = {
    targetSizeBytes: 9 * 1024 * 1024,
    maxSizePerImage: 10 * 1024 * 1024,
    maxDimension: 8192,
} as const;

export type GenReferenceMediaMeta = {
    assetId?: string;
    type: 'image' | 'video' | 'audio';
};

export function isLikelyVideoRefUrl(url: string): boolean {
    const u = String(url || '').toLowerCase();
    if (u.startsWith('data:video/')) return true;
    if (/\/videos\//i.test(u)) return true;
    if (/res\.cloudinary\.com\/[^/]+\/video\/upload\//i.test(u)) return true;
    return /\.(mp4|webm|ogg|mov)(\?|$)/i.test(u) || u.includes('/v1/videos/');
}

/** OSS / Cloudinary 公网链是否已是可直引用的视频原链（非封面 thumbnails / image/upload） */
export function isOssHostedVideoUrl(url: string): boolean {
    const u = normalizeOssPublicHttpUrl(String(url || '').trim()) || String(url || '').trim();
    if (!isOssPublicHttpUrl(u)) return false;
    if (/\/thumbnails\//i.test(u)) return false;
    if (/res\.cloudinary\.com\/[^/]+\/image\/upload\//i.test(u)) return false;
    return isLikelyVideoRefUrl(u);
}

function inferVideoBlobMime(blob: Blob, urlHint?: string): string {
    // H3 的参考音频也复用此读盘链，不能把音频改成 video/mp4。
    if (blob.type.startsWith('audio/')) return blob.type;
    if (blob.type && blob.type.startsWith('video/') && blob.type !== 'application/octet-stream') {
        return blob.type;
    }
    const hint = String(urlHint || '').toLowerCase();
    if (/\.wav(?:[?#]|$)/.test(hint) || /^data:audio\/(?:x-)?wav[;,]/.test(hint)) return 'audio/wav';
    if (/\.mp3(?:[?#]|$)/.test(hint) || /^data:audio\/(?:mpeg|mp3)[;,]/.test(hint)) return 'audio/mpeg';
    if (hint.includes('.webm')) return 'video/webm';
    if (hint.includes('.mov')) return 'video/quicktime';
    if (hint.includes('.ogg')) return 'video/ogg';
    if (hint.includes('/videos/') || hint.includes('.mp4') || hint.startsWith('data:video/')) {
        return 'video/mp4';
    }
    return blob.type && blob.type.startsWith('video/') ? blob.type : 'video/mp4';
}

function normalizeVideoBlob(blob: Blob, urlHint?: string): Blob {
    const mime = inferVideoBlobMime(blob, urlHint);
    if (blob.type === mime) return blob;
    return new Blob([blob], { type: mime });
}

/**
 * 本地缓存视频上传专用读盘：禁止走默认 readAsset（会拒整段视频进堆）。
 * 优先 prepare → local-file → readFileAsBlob；再显式 allowVideoBlob。
 */
async function readLocalCachedVideoBlobForUpload(assetId: string, urlHint?: string): Promise<Blob | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    const assetRef = `local-asset://${id}`;

    try {
        const { prepareAssetForModel, materializePreparedAssetBlob } = await import('./modelAssetTransport');
        const prepared = await prepareAssetForModel({
            assetRef,
            modelId: 'video-reference-upload',
            purpose: 'video-reference',
            requestedTransportMode: 'direct-file',
            assetId: id,
            allowReadVideoBlob: true,
        });
        const blob = await materializePreparedAssetBlob(prepared, { allowReadVideoBlob: true });
        if (blob?.size > 0) return normalizeVideoBlob(blob, urlHint || assetRef);
    } catch (e) {
        console.warn('[urlToVideoBlob] prepare/materialize local video failed:', id, e);
    }

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
            const row = await localCacheManager.readAsset(id, { allowVideoBlob: true });
            if (row?.blob?.size) return normalizeVideoBlob(row.blob, urlHint || assetRef);
        }
    } catch (e) {
        console.warn('[urlToVideoBlob] readAsset(allowVideoBlob) failed:', id, e);
    }

    return null;
}

/** 参考视频专用：保留 video/* MIME，避免 urlToBlob 的 normalizeAgentImageBlob 把 mp4 当成图片上传 */
export async function urlToVideoBlob(url: string, assetId?: string): Promise<Blob> {
    let source = String(url || '').trim();
    const hintId = String(assetId || '').trim();
    if (!source && !hintId) throw new Error('参考视频为空');

    const { contentStore } = await import('./contentStore');
    if (source && contentStore.isContentRef(source)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(source));
        if (resolved) {
            return urlToVideoBlob(resolved, assetId);
        }
        throw new Error('参考视频 content_ref 解析失败');
    }

    const localId =
        hintId ||
        (source.startsWith('local-asset://')
            ? source.replace(/^local-asset:\/\//, '').trim()
            : '');

    // 本地缓存 / local-asset：上传链必须显式读盘（默认 readAsset 会拒视频进堆）
    if (localId) {
        const localBlob = await readLocalCachedVideoBlobForUpload(
            localId,
            source || `local-asset://${localId}`,
        );
        if (localBlob) return localBlob;
        if (source.startsWith('local-asset://') || !source) {
            throw new Error('本地参考视频读取失败');
        }
    }

    // 非本地句柄：再尝试 assetStore（IDB / 非视频门禁路径）
    if (hintId) {
        const fromStore = await assetStore.getAssetBlob(hintId);
        if (fromStore && fromStore.size > 0) {
            return normalizeVideoBlob(fromStore, source || hintId);
        }
    }

    if (!source) throw new Error('参考视频为空');

    if (source.startsWith('data:video/')) {
        const blob = await (await fetch(source)).blob();
        if (blob.size > 0) return normalizeVideoBlob(blob, source);
        throw new Error('参考视频 data URL 为空');
    }

    if (source.startsWith('blob:')) {
        // 活 blob 失效时，用映射/显式 assetId 从本地缓存补读
        try {
            const blob = await fetch(source).then((r) => r.blob());
            if (blob.size > 0) return normalizeVideoBlob(blob, source);
        } catch {
            /* fall through */
        }
        const mappedId = hintId || getAssetIdForDisplayBlobUrl(source) || '';
        if (mappedId) {
            const recovered = await readLocalCachedVideoBlobForUpload(mappedId, source);
            if (recovered) return recovered;
        }
        throw new Error('参考视频 blob 为空');
    }

    if (isOssPublicHttpUrl(source)) {
        if (isOssHostedVideoUrl(source)) {
            try {
                const { downloadWithFallback } = await import('./tauriDownloader');
                const blob = await downloadWithFallback(source, 120000);
                if (blob.size > 0) return normalizeVideoBlob(blob, source);
            } catch (e) {
                console.warn('[urlToVideoBlob] OSS video download failed:', e);
            }
        }
        try {
            const { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl } = await import('./ossUrlLocalCache');
            const ownsDisplayLease = !isCanvasLocalCacheMode();
            const display = await resolveOssPublicUrlForDisplay(source, {
                assetId,
                skipPersist: true,
                forceNetwork: false,
            });
            if (display?.startsWith('blob:')) {
                try {
                    const blob = await fetch(display).then((r) => r.blob());
                    if (blob.size > 0) return normalizeVideoBlob(blob, source);
                } finally {
                    if (ownsDisplayLease) releaseOssDisplayUrl(display);
                }
            }
        } catch {
            /* fall through */
        }
    }

    const res = await fetch(source);
    if (!res.ok) throw new Error(`参考视频下载失败 (HTTP ${res.status})`);
    const blob = await res.blob();
    if (blob.size > 0) return normalizeVideoBlob(blob, source);
    throw new Error('参考视频下载结果为空');
}

/**
 * AI 绘画/视频：解析 content_ref 为可发送内容（与 useGeneration 原逻辑一致）
 */
export async function resolveContentRefsForGeneration(urls: string[]): Promise<string[]> {
    const list = (urls || []).filter((url) => {
        const t = String(url || '').trim();
        return t.length > 0 && t !== 'undefined' && t !== 'null';
    });
    if (list.length === 0) return list;
    let needsStore = false;
    for (const u of list) {
        if (u.startsWith('content_ref:')) {
            needsStore = true;
            break;
        }
    }
    if (!needsStore) return list;
    const { contentStore } = await import('./contentStore');
    await contentStore.init();
    return Promise.all(
        list.map(async (url) => {
            if (!url.startsWith('content_ref:')) return url;
            const contentId = contentStore.extractId(url);
            const resolved = await contentStore.get(contentId);
            return resolved || url;
        }),
    );
}

/**
 * AI 绘画/视频：勾选 OSS 时将参考图/视频上传至用户阿里云 OSS，以公网 URL 参与生成 API
 */
export async function resolveGenReferenceUrlsForApi(
    urls: string[],
    options: {
        useOss: boolean;
        /** 与 urls 下标对齐；可由连线 url 在解析 content_ref 前建立 */
        metaByIndex?: GenReferenceMediaMeta[];
        metaByRawUrl?: Map<string, GenReferenceMediaMeta>;
        /** 本地缓存原图解析（项目管理重开、256px 预览 blob） */
        nodes?: CanvasNode[];
        targetNodeId?: string;
        connections?: Connection[];
        /** 图片改发 data URL（1K / 2MB）。视频仍按 useOss 走公网链。 */
        imageAsBase64?: boolean;
    },
): Promise<string[]> {
    if (urls.length === 0) return urls;
    if (!options.useOss && !options.imageAsBase64) {
        return Promise.all(urls.map(async (raw, index) => {
            const trimmed = String(raw || '').trim();
            if (!trimmed || isRemoteHttpUrl(trimmed) || trimmed.startsWith('data:')) return trimmed;
            const meta = options.metaByIndex?.[index] || options.metaByRawUrl?.get(raw);
            if (meta?.type === 'video' || isLikelyVideoRefUrl(trimmed)) return trimmed;
            if (meta?.type === 'audio' || isLikelyAudioReferenceUrl(trimmed)) return trimmed;
            if (!(isTauriAssetProtocolUrl(trimmed) || trimmed.startsWith('asset:') || trimmed.startsWith('local-asset://') || trimmed.startsWith('blob:') || trimmed.startsWith('content_ref:'))) {
                return trimmed;
            }
            return resolveAgentImageUrlForApi(trimmed, {
                useOss: false,
                ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
                purpose: 'gen',
            });
        }));
    }

    const { metaByIndex, metaByRawUrl } = options;
    const rawUrls = [...urls];
    const refSourceMap =
        options.targetNodeId && options.connections && options.nodes
            ? buildReferenceImageSourceMap(options.connections, options.nodes, options.targetNodeId)
            : null;

    const resolveOne = async (resolvedUrl: string, index: number): Promise<string> => {
            const rawUrl = rawUrls[index];
            const trimmed = String(resolvedUrl || '').trim();

            const meta =
                metaByIndex?.[index] ||
                (rawUrl && metaByRawUrl?.get(rawUrl)) ||
                ({ type: isLikelyVideoRefUrl(resolvedUrl) ? 'video' : 'image' } as GenReferenceMediaMeta);

            if (meta.type === 'video' || isLikelyVideoRefUrl(resolvedUrl)) {
                if (!options.useOss) return trimmed || resolvedUrl;
                return resolveAgentVideoUrlForOss(resolvedUrl, meta.assetId);
            }

            // 音频不能走原图解析：图床音频链（POS/七牛 Music/）会被误判为缺原图的缩略图。
            if (meta.type === 'audio' || isLikelyAudioReferenceUrl(trimmed)) {
                if (!options.useOss || isRemoteHttpUrl(trimmed)) {
                    return normalizeOssPublicHttpUrl(trimmed) || trimmed || resolvedUrl;
                }
                return resolveAgentAudioUrlForOss(trimmed, meta.assetId);
            }

            const sourceNodeId =
                refSourceMap && options.targetNodeId && options.connections && options.nodes
                    ? resolveReferenceImageSourceNodeId(trimmed || rawUrl || '', {
                          scopeNodeId: options.targetNodeId,
                          connections: options.connections,
                          nodes: options.nodes,
                          imageSourceMap: refSourceMap,
                          connectionIndex: index,
                      })
                    : null;
            const sourceNode = sourceNodeId
                ? options.nodes?.find((n) => n.id === sourceNodeId) ?? null
                : null;

            if (options.imageAsBase64) {
                return resolveAgentImageUrlForApi(resolvedUrl, {
                    useOss: options.useOss,
                    imageAsBase64: true,
                    purpose: 'chat',
                    assetId: meta.assetId,
                    genApiResolve: {
                        assetId: meta.assetId,
                        assetIdHints: meta.assetId ? [meta.assetId] : undefined,
                        nodes: options.nodes,
                        sourceNode,
                    },
                });
            }

            return resolveAgentImageUrlForApi(resolvedUrl, {
                useOss: true,
                ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
                assetId: meta.assetId,
                purpose: 'gen',
                genApiResolve: {
                    assetId: meta.assetId,
                    assetIdHints: meta.assetId ? [meta.assetId] : undefined,
                    nodes: options.nodes,
                    sourceNode,
                },
            });
    };

    if (!options.imageAsBase64) {
        return Promise.all(urls.map((resolvedUrl, index) => resolveOne(resolvedUrl, index)));
    }

    const out: string[] = [];
    for (let index = 0; index < urls.length; index++) {
        out.push(await resolveOne(urls[index], index));
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return out;
}

export type ChatReferenceVideoResolveOptions = {
    useOss: boolean;
    apiKey?: string;
    baseUrl?: string;
    assetId?: string;
    /** 小米官渠拉不到图床时，强制 data:video 内联 */
    forceInline?: boolean;
};

/** 本地缓存句柄 / 裸 assetId → local-asset://，供 urlToVideoBlob 读盘 */
function normalizeChatReferenceVideoSourceUrl(videoUrl: string, assetId?: string): string {
    let url = String(videoUrl || '').trim();
    if (!url) return url;
    if (url.startsWith(LOCAL_ASSET_REF_PREFIX)) return url;
    const bare = parseBareReferenceAssetId(url);
    if (bare) return `${LOCAL_ASSET_REF_PREFIX}${bare}`;
    const aid = String(assetId || '').trim();
    if (aid && !url.includes('://') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        return `${LOCAL_ASSET_REF_PREFIX}${aid}`;
    }
    return url;
}

async function chatReferenceVideoNeedsPlatformUpload(url: string): Promise<boolean> {
    const u = String(url || '').trim();
    if (!u) return false;
    if (
        u.startsWith('blob:') ||
        u.startsWith('data:video/') ||
        u.startsWith('http://') ||
        u.startsWith('https://') ||
        u.startsWith(LOCAL_ASSET_REF_PREFIX)
    ) {
        return true;
    }
    const { contentStore } = await import('./contentStore');
    return contentStore.isContentRef(u);
}

/** 小米官渠 Base64 视频上限 50MB（编码后）；原始约 37MB */
const OFFICIAL_INLINE_VIDEO_MAX_BYTES = 37 * 1024 * 1024;

export async function blobToVideoDataUrl(blob: Blob): Promise<string> {
    const typed = blob.type.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
    return blobToDataUrl(typed);
}

function pickPublicHttpVideoUrl(...candidates: string[]): string {
    for (const candidate of candidates) {
        const url = String(candidate || '').trim();
        if (isRemoteHttpUrl(url)) return url;
    }
    return '';
}

/**
 * 视觉反推 / Chat：将参考视频解析为模型可访问的 URL。
 * 小米官渠：先发公网 URL（官方 ≤300MB）；拉失败由调用方 forceInline。
 * 官方 DeepSeek：内联 data:video。其它渠道：OSS 或中转站 /v1/upload。
 */
export async function resolveChatReferenceVideoUrlForApi(
    videoUrl: string,
    opts: ChatReferenceVideoResolveOptions,
): Promise<string> {
    const rawUrl = String(videoUrl || '').trim();
    if (!rawUrl) throw new Error('参考视频为空');

    const normalizedSource = normalizeChatReferenceVideoSourceUrl(rawUrl, opts.assetId);
    if (isGoogleOfficialUrl(opts.baseUrl)) {
        if (
            /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(rawUrl) ||
            /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/files\//i.test(rawUrl)
        ) {
            return rawUrl;
        }
        const source = normalizeChatReferenceVideoSourceUrl(rawUrl, opts.assetId);
        if (source.startsWith('data:video/')) return source;
        const blob = await urlToVideoBlob(source, opts.assetId);
        if (blob.size <= GOOGLE_INLINE_MEDIA_MAX_BYTES) {
            return blobToVideoDataUrl(blob);
        }
        if (!opts.apiKey?.trim()) {
            throw new Error('Google 官方大体积视频需要配置 Google API Key 后通过 Files API 上传');
        }
        const uploaded = await uploadBlobToGoogleFilesApi({
            blob,
            mimeType: blob.type || 'video/mp4',
            displayName: `chat-video-${Date.now()}`,
            apiKey: opts.apiKey.trim(),
            baseUrl: opts.baseUrl,
        });
        return uploaded.uri;
    }
    if (isMimoOfficialUrl(opts.baseUrl) && !opts.forceInline) {
        const publicUrl = pickPublicHttpVideoUrl(rawUrl, normalizedSource);
        if (publicUrl) {
            console.log('[ChatVideo] 小米官渠先发公网视频 URL', publicUrl.slice(0, 96));
            return publicUrl;
        }
    }

    // 官方 DeepSeek，或小米拉不到图床后的内联
    if (chatPrefersInlineImagesForBaseUrl(opts.baseUrl)) {
        const source = normalizeChatReferenceVideoSourceUrl(rawUrl, opts.assetId);
        if (source.startsWith('data:video/')) return source;
        const blob = await urlToVideoBlob(source, opts.assetId);
        if (blob.size > OFFICIAL_INLINE_VIDEO_MAX_BYTES) {
            throw new Error(
                `小米/官方接口访问不了图床视频，且该视频约 ${(blob.size / 1024 / 1024).toFixed(1)}MB，超过内联上限（约 37MB）。请先裁短或压缩后再分析。`,
            );
        }
        console.log('[ChatVideo] 官方接口改走视频 base64 内联', {
            bytes: blob.size,
            source: source.slice(0, 72),
        });
        return blobToVideoDataUrl(blob);
    }

    const useOss = chatApiShouldUseOss(opts.useOss, rawUrl);
    if (useOss) {
        console.log('[ChatVideo] 使用 OSS 路径（节点勾选或全局 OSS 已开启）');
        return resolveAgentVideoUrlForOss(rawUrl, opts.assetId);
    }

    const url = normalizeChatReferenceVideoSourceUrl(rawUrl, opts.assetId);
    const needsPlatformUpload = await chatReferenceVideoNeedsPlatformUpload(url);

    if (!needsPlatformUpload) {
        return url;
    }

    if (!opts.apiKey?.trim() || !opts.baseUrl?.trim()) {
        throw new Error('视频上传需要提供 API Key 和 Base URL');
    }

    console.log('[ChatVideo] 本地缓存/非 OSS：上传至中转站 /v1/upload', {
        source: url.slice(0, 72),
    });
    const blob = await urlToVideoBlob(url, opts.assetId);
    const file = blobToFile(blob, `chat-video-${Date.now()}`);
    return uploadVideoFile(file, undefined, opts.apiKey, resolveMediaUploadBaseUrl(opts.baseUrl));
}

/**
 * Omini 视频 input_reference：OSS 模式上传公网 URL；本地模式图片走 /v1/files、视频走 /v1/upload（失败弹公网 URL 面板）
 */
export async function resolveOminiInputReferenceUrl(
    refUrl: string,
    opts: {
        perNodeOss: boolean;
        apiKey: string;
        baseUrl: string;
        assetId?: string;
        mediaType?: 'image' | 'video' | 'audio';
    },
): Promise<string> {
    const url = String(refUrl || '').trim();
    if (!url) throw new Error('参考素材为空');

    const useOss = chatApiShouldUseOss(opts.perNodeOss, url);

    const isVideo = opts.mediaType === 'video' || isLikelyVideoRefUrl(url);

    if (useOss) {
        if (isVideo) {
            return resolveAgentVideoUrlForOss(url, opts.assetId);
        }
        return resolveAgentImageUrlForApi(url, {
            useOss: true,
            ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
            assetId: opts.assetId,
            purpose: 'gen',
        });
    }

    if (isVideo) {
        return resolveChatReferenceVideoUrlForApi(url, {
            useOss: false,
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: opts.assetId,
        });
    }

    // 本地模式图片：先物化 local-asset/blob（勿直接 fetch local-asset://），再上传网关 /v1/files
    const base = opts.baseUrl.replace(/\/+$/, '');
    if (/^https?:\/\//i.test(url)) {
        const { uploadImageToPublicHttpUrl } = await import('./volcanoAsset');
        return uploadImageToPublicHttpUrl(url, {
            baseUrl: base,
            apiKey: opts.apiKey,
        });
    }

    const blob = await urlToBlob(url, opts.assetId, url);
    if (!isLikelyAgentImageBlob(blob, url)) {
        throw new Error(`参考图不是有效图片: ${url.slice(0, 96)}`);
    }
    // blobToFile 会按 MIME 自动加后缀；baseName 勿自带 .png，否则会变成 .png.jpg
    const file = blobToFile(normalizeAgentImageBlob(blob, url), `omini-ref-${Date.now()}`);
    return uploadChatImageFileToGateway(file, {
        apiKey: opts.apiKey,
        baseUrl: base,
    });
}

const SOON_INLINE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const SOON_INLINE_IMAGE_MAX_DIM = 2048;

export function isSoonStudioMediaBaseUrl(baseUrl?: string | null): boolean {
    return sharedEndpointId(String(baseUrl || '')) === 'soonstudio';
}

async function encodeInlineImageDataUrlForSoon(url: string, assetId?: string): Promise<string> {
    if (
        /^data:image\/(?:jpeg|png|webp);base64,/i.test(url) &&
        url.length <= Math.ceil((SOON_INLINE_IMAGE_MAX_BYTES * 4) / 3) + 128
    ) {
        return url;
    }
    const blob = await urlToBlob(url, assetId, url);
    if (!isLikelyAgentImageBlob(blob, url)) {
        throw new Error(`参考图不是有效图片: ${url.slice(0, 96)}`);
    }
    const normalized = normalizeAgentImageBlob(blob, url);
    const sniffed = await sniffAcceptedImageMime(normalized).catch(() => null);
    const acceptedMime =
        sniffed && sniffed !== 'image/gif'
            ? sniffed
            : normalized.type === 'image/jpeg' || normalized.type === 'image/png' || normalized.type === 'image/webp'
              ? normalized.type
              : null;
    if (acceptedMime && normalized.size > 0 && normalized.size <= SOON_INLINE_IMAGE_MAX_BYTES) {
        const typed = blobWithAcceptedMime(normalized, acceptedMime);
        if (typeof URL.createObjectURL !== 'function') {
            return blobToDataUrl(typed);
        }
        const objectUrl = URL.createObjectURL(typed);
        try {
            let withinDim = true;
            try {
                const dims = await getImageDimensions(objectUrl);
                withinDim = dims.w <= SOON_INLINE_IMAGE_MAX_DIM && dims.h <= SOON_INLINE_IMAGE_MAX_DIM;
            } catch {
                withinDim = true;
            }
            if (withinDim) return await blobToDataUrl(typed);
            return await compressImageForAPI(
                objectUrl,
                CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes,
                SOON_INLINE_IMAGE_MAX_BYTES,
                SOON_INLINE_IMAGE_MAX_DIM,
            );
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }
    if (typeof URL.createObjectURL === 'function') {
        const objectUrl = URL.createObjectURL(normalized);
        try {
            return await compressImageForAPI(
                objectUrl,
                CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes,
                SOON_INLINE_IMAGE_MAX_BYTES,
                SOON_INLINE_IMAGE_MAX_DIM,
            );
        } catch {
            /* Canvas 不可用或压缩失败时回退直接编码 */
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }
    return blobToDataUrl(blobWithAcceptedMime(normalized, acceptedMime || 'image/jpeg'));
}

/**
 * MiniMax-H3 imageUrls / videoUrls / audioUrls：
 * - 缩略图优先换成 images/ 原图
 * - Soon（soonstudio.ai / api*.soonstudio.ai）：网关禁用 /v1/files (403 shared_files_api_disabled)，
 *   公网 HTTPS 直通；本地素材若已开图床则传图床，否则允许内联的图片转 data URI，视频/音频给出明确提示
 * - 其它中转网关（Comfly 等）：用户七牛/自定义图床公网链强制下载转存到当前网关 /v1/files|/v1/upload
 * - 已是当前网关 files/upload 链：直通
 */
export async function resolveMiniMaxH3MediaUrl(
    refUrl: string,
    opts: {
        perNodeOss: boolean;
        apiKey: string;
        baseUrl: string;
        assetId?: string;
        mediaType?: 'image' | 'video' | 'audio';
        /** 秘塔 H3 用 /v1/files/upload，不要走中转 /v1/files */
        metasoFileUpload?: boolean;
        metasoUploadModel?: string;
        /** Soon MiniMax-H3 V2 等原生支持 data:image/...;base64,... 的接口，无图床时内联 Base64 */
        allowInlineImageDataUrl?: boolean;
        /** Fal 口型同步等支持音频 data URI 的接口，无图床时内联 Base64 */
        allowInlineAudioDataUrl?: boolean;
    },
): Promise<string> {
    let url = String(refUrl || '').trim();
    if (!url) throw new Error('参考素材为空');
    if (/^mm_file:\/\//i.test(url)) return url;

    const mediaType: 'image' | 'video' | 'audio' =
        opts.mediaType ||
        (isLikelyVideoRefUrl(url) ? 'video' : isLikelyAudioReferenceUrl(url) ? 'audio' : 'image');

    const base = resolveMediaUploadBaseUrl(opts.baseUrl);
    const apiKey = String(opts.apiKey || '').trim();
    const isSoonGateway = !opts.metasoFileUpload && (isSoonStudioMediaBaseUrl(opts.baseUrl) || isSoonStudioMediaBaseUrl(base));

    if (mediaType === 'image' && /^https?:\/\//i.test(url)) {
        const fromThumb = resolveGlobalOssThumbnailToOriginalUrl(url);
        if (fromThumb) url = fromThumb;
        url = normalizeOssPublicHttpUrl(url) || url;
    }

    if (isSoonGateway) {
        if (isRemoteHttpUrl(url)) {
            return url;
        }
        if ((opts.perNodeOss || isGlobalOssUploadEnabled()) && isMediaHostingConfigured()) {
            if (mediaType === 'image') {
                return resolveAgentImageUrlForApi(url, {
                    useOss: true,
                    ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
                    assetId: opts.assetId,
                    purpose: 'gen',
                });
            }
            if (mediaType === 'video') {
                return resolveAgentVideoUrlForOss(url, opts.assetId);
            }
            return resolveAgentAudioUrlForOss(url, opts.assetId);
        }
        if (mediaType === 'image' && opts.allowInlineImageDataUrl) {
            return encodeInlineImageDataUrlForSoon(url, opts.assetId);
        }
        if (mediaType === 'audio' && opts.allowInlineAudioDataUrl) {
            const blob = await urlToVideoBlob(url, opts.assetId);
            if (!blob || blob.size === 0) {
                throw new Error('参考音频读取失败');
            }
            return blobToDataUrl(blob);
        }
        if (mediaType === 'video') {
            throw new Error('Soon 暂不支持网关视频上传，本地参考视频请先在「设置 → 画布功能 → 图床」开启图床上传，或改用公网 HTTPS 链接');
        }
        if (mediaType === 'audio') {
            throw new Error('Soon 暂不支持网关音频上传，本地参考音频请先在「设置 → 画布功能 → 图床」开启图床上传，或改用公网 HTTPS 链接');
        }
        throw new Error('Soon 暂不支持网关图片上传（/v1/files 已禁用），本地图片请先在「设置 → 画布功能 → 图床」开启图床上传，或改用公网 HTTPS 链接');
    }

    // 已在当前 Comfly 网关托管：直通
    if (
        /^https?:\/\//i.test(url) &&
        base &&
        url.toLowerCase().startsWith(base.toLowerCase()) &&
        /\/v1\/(files|upload)\b/i.test(url)
    ) {
        return url;
    }

    /**
     * MiniMax 上游无法稳定拉取用户图床（尤其七牛自定义域名如 qiaodoumayijiang.online）。
     * 本机可读 ≠ 上游可拉。
     * 一律下载后上传到当前 API 网关，由代理侧持有文件。
     */
    const mustRehostToGateway =
        !isRemoteHttpUrl(url) ||
        isOssPublicHttpUrl(url) ||
        isQiniuPublicHttpUrl(url);

    if (!mustRehostToGateway) {
        // 其它公网 http（非本应用图床）直通
        return url;
    }

    if (!apiKey || !base) {
        throw new Error('MiniMax-H3 参考素材转存需要配置 API Key 与 Base URL');
    }

    console.log('[MiniMax-H3] rehost media → 网关', {
        mediaType,
        from: url.slice(0, 180),
    });

    if (opts.metasoFileUpload) {
        const blob = mediaType === 'image'
            ? await urlToBlob(url, opts.assetId, url)
            : await urlToVideoBlob(url, opts.assetId);
        if (!blob || blob.size === 0) throw new Error('参考素材下载失败，无法上传到秘塔');
        if (mediaType === 'image' && !isLikelyAgentImageBlob(blob, url)) {
            throw new Error(`参考图不是有效图片: ${url.slice(0, 96)}`);
        }
        const prefix = mediaType === 'image' ? 'metaso-h3-img' : mediaType === 'video' ? 'metaso-h3-video' : 'metaso-h3-audio';
        const source = mediaType === 'image' ? normalizeAgentImageBlob(blob, url) : blob;
        const hosted = await uploadFileToMetasoH3(blobToFile(source, `${prefix}-${Date.now()}`), {
            apiKey, baseUrl: base, model: opts.metasoUploadModel,
        });
        console.log('[秘塔H3] upload ok', { mediaType, to: hosted.slice(0, 180) });
        return hosted;
    }

    if (mediaType === 'image') {
        const blob = await urlToBlob(url, opts.assetId, url);
        if (!isLikelyAgentImageBlob(blob, url)) {
            throw new Error(`参考图不是有效图片: ${url.slice(0, 96)}`);
        }
        const file = blobToFile(normalizeAgentImageBlob(blob, url), `minimax-h3-img-${Date.now()}`);
        const hosted = await uploadChatImageFileToGateway(file, { apiKey, baseUrl: base });
        console.log('[MiniMax-H3] rehost image ok', { to: String(hosted || '').slice(0, 180) });
        return hosted;
    }

    if (mediaType === 'video') {
        const blob = await urlToVideoBlob(url, opts.assetId);
        if (!blob || blob.size === 0) {
            throw new Error('参考视频下载失败，无法转存网关');
        }
        const file = blobToFile(blob, `minimax-h3-video-${Date.now()}`);
        const hosted = await uploadVideoFile(file, undefined, apiKey, base);
        console.log('[MiniMax-H3] rehost video ok', { to: String(hosted || '').slice(0, 180) });
        return hosted;
    }

    // audio
    const blob = await urlToVideoBlob(url, opts.assetId);
    if (!blob || blob.size === 0) {
        throw new Error('参考音频下载失败，无法转存网关');
    }
    const file = blobToFile(blob, `minimax-h3-audio-${Date.now()}`);
    const hosted = await uploadAudioFile(file, undefined, apiKey, base);
    console.log('[MiniMax-H3] rehost audio ok', { to: String(hosted || '').slice(0, 180) });
    return hosted;
}

/** Soon 站点域名（soonstudio.ai/fal）没有 /v1/upload，素材上传走 api.soonstudio.ai */
function resolveMediaUploadBaseUrl(baseUrl: string): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    try {
        const host = new URL(base).hostname.toLowerCase();
        if (host === 'soonstudio.ai' || host.endsWith('.soonstudio.ai')) return soonAccountApiOrigin(base);
    } catch {
        /* 非 URL 原样返回 */
    }
    return base;
}

/**
 * 上游能直接拉公网链的渠道（Fal：Soon / Comfly /fal；Soon /v1/videos）：
 * - 公网 http(s)（含本应用 OSS / 七牛 CDN）：原样发送，不再转存网关
 * - 本地 blob/asset：全局 OSS 已开 → 传 OSS；否则才回退网关上传（Soon 走 api 域名）
 */
export async function resolveFalMediaUrl(
    refUrl: string,
    opts: {
        apiKey: string;
        baseUrl: string;
        assetId?: string;
        mediaType?: 'image' | 'video' | 'audio';
        allowInlineAudioDataUrl?: boolean;
    },
): Promise<string> {
    const raw = String(refUrl || '').trim();
    if (!raw) throw new Error('参考素材为空');
    if (isRemoteHttpUrl(raw)) {
        const fromThumb = opts.mediaType === 'image' ? resolveGlobalOssThumbnailToOriginalUrl(raw) : null;
        return normalizeOssPublicHttpUrl(fromThumb || raw) || fromThumb || raw;
    }
    if (isGlobalOssUploadEnabled()) {
        if (opts.mediaType === 'image') {
            return resolveAgentImageUrlForApi(raw, {
                useOss: true,
                ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
                assetId: opts.assetId,
                purpose: 'gen',
            });
        }
        if (opts.mediaType === 'audio') {
            return resolveAgentAudioUrlForOss(raw, opts.assetId);
        }
        return resolveAgentVideoUrlForOss(raw, opts.assetId);
    }
    return resolveMiniMaxH3MediaUrl(raw, {
        ...opts,
        perNodeOss: false,
        allowInlineAudioDataUrl: opts.allowInlineAudioDataUrl,
    });
}

export async function resolveAgentVideoUrlForOss(videoUrl: string, assetId?: string): Promise<string> {
    const url = String(videoUrl || '').trim();
    if (!url) throw new Error('参考视频为空');

    if (isOssHostedVideoUrl(url)) {
        const existing = normalizeOssPublicHttpUrl(url) || url;
        console.log('[ChatVideo] 已是 OSS 视频公网 URL，跳过重复上传');
        return existing;
    }

    assertMediaHostingUploadReady();

    const blob = await urlToVideoBlob(url, assetId);
    if (!blob.type.startsWith('video/') && blob.size > 0 && blob.size < 512 * 1024) {
        throw new Error('参考视频无效：当前连线素材可能是封面图而非视频，请确认上游为视频节点');
    }
    const file = blobToFile(blob, `agent-video-${Date.now()}`);
    if (isGlobalOssUploadEnabled()) {
        console.log('[ChatVideo] 全局 OSS：上传至 material/videos/');
        return uploadFileToGlobalMaterialVideosOss(file);
    }
    return uploadGenApiVideoToMediaHosting(file);
}

/** 本地音频（blob/asset）上传到图床 Music/，返回公网 URL。 */
export async function resolveAgentAudioUrlForOss(audioUrl: string, assetId?: string): Promise<string> {
    const url = String(audioUrl || '').trim();
    if (!url) throw new Error('参考音频为空');
    if (isOssPublicHttpUrl(url)) return normalizeOssPublicHttpUrl(url) || url;
    assertMediaHostingUploadReady();
    const blob = await urlToVideoBlob(url, assetId);
    const file = blobToFile(blob, `agent-audio-${Date.now()}`);
    if (isGlobalOssUploadEnabled()) return uploadFileToGlobalMaterialMusicOss(file);
    return uploadGenApiVideoToMediaHosting(file);
}

export type SeedanceMaterialForApi = {
    id: string;
    type: 'image' | 'video' | 'audio';
    name: string;
    url: string;
    assetUrl?: string;
    _cacheAssetId?: string;
};

export type SeedanceMaterialResolveContext = {
    nodes?: CanvasNode[];
    connections?: Connection[];
    targetNodeId?: string;
    /** 图片改 Base64。未传时视频/音频仍按原 OSS 上传。 */
    imageAsBase64?: boolean;
    /** false 时不把视频/音频再上传图床。默认 true，兼容旧调用。 */
    useOss?: boolean;
};

/**
 * Seedance 2.0 多素材（@1/@2）：勾选 OSS 时从本地缓存原图重传，避免 parameters.images 使用 256px 缩略图
 */
export async function resolveSeedanceMaterialsForApi(
    materials: SeedanceMaterialForApi[],
    ctx?: SeedanceMaterialResolveContext
): Promise<SeedanceMaterialForApi[]> {
    if (!materials.length) return materials;
    return Promise.all(
        materials.map(async (m) => {
            let raw =
                m.type === 'image'
                    ? String(m.url || m.assetUrl || '').trim()
                    : String(m.url || '').trim();
            if (!raw) return m;
            const sourceNode =
                ctx?.nodes && ctx.targetNodeId
                    ? parseSeedanceConnSourceNode(m.id, ctx.targetNodeId, ctx.connections, ctx.nodes)
                    : null;
            if (m.type === 'image' && sourceNode?.type === 'gen-image') {
                const current = getGenImageVideoOutputUrlAndAssetId(sourceNode)?.url;
                if (!current) throw new Error('连线素材的当前图片不可用，已停止发送');
                raw = current;
            }
            const assetIdHints = uniqueAssetIdHints(
                [m._cacheAssetId],
                collectGenApiAssetIdHintsFromNode(sourceNode)
            );
            const genApiResolve: GenApiImageResolveOptions = {
                assetId: m._cacheAssetId || assetIdHints[0],
                assetIdHints,
                sourceNode,
                nodes: ctx?.nodes,
            };
            if (m.type === 'image') {
                const resolved = await resolveAgentImageUrlForApi(raw, {
                    useOss: ctx?.useOss !== false,
                    ...(ctx?.imageAsBase64 ? { imageAsBase64: true as const, purpose: 'chat' as const } : {
                        ...GEN_API_IMAGE_COMPRESS_DEFAULTS,
                        purpose: 'gen' as const,
                    }),
                    assetId: genApiResolve.assetId,
                    genApiResolve,
                });
                return { ...m, url: resolved, assetUrl: undefined };
            }
            if (ctx?.useOss === false) return m;
            if (m.type === 'video') {
                const resolved = await resolveAgentVideoUrlForOss(raw, m._cacheAssetId);
                return { ...m, url: resolved };
            }
            const resolved = await resolveAgentAudioUrlForOss(raw, m._cacheAssetId);
            return { ...m, url: resolved };
        }),
    );
}

export type KlingO1MediaItem = { url: string; file: File };

/** Kling O1 上传面板：勾选图床时将 File 直传 Cloudinary / OSS */
export async function uploadKlingPanelFileToMediaHosting(
    file: File,
    kind: 'image' | 'video',
): Promise<string> {
    assertMediaHostingUploadReady();
    if (kind === 'video') {
        if (isGlobalOssUploadEnabled()) {
            return uploadFileToGlobalMaterialVideosOss(file);
        }
        return uploadGenApiVideoToMediaHosting(file);
    }
    if (isGlobalOssUploadEnabled()) {
        return uploadFileToGlobalMaterialImagesOss(file);
    }
    return uploadFileToMediaHostingOss(file);
}

/** Kling O1 生成前：将面板/节点中的参考图、参考视频统一解析为图床公网 URL */
export async function resolveKlingO1MediaForApi(options: {
    images?: KlingO1MediaItem[];
    videoUrl?: string;
    videoFile?: File;
    imageAsBase64?: boolean;
    /** false 时视频保持原链。默认 true。 */
    useOss?: boolean;
}): Promise<{ images?: KlingO1MediaItem[]; videoUrl?: string }> {
    const result: { images?: KlingO1MediaItem[]; videoUrl?: string } = {};

    if (options.images?.length) {
        result.images = await Promise.all(
            options.images.map(async (img) => {
                const raw = String(img.url || '').trim();
                if (!raw && !img.file) return img;
                let sourceUrl = raw;
                const createdBlob = !raw && !!img.file;
                if (createdBlob && img.file) {
                    sourceUrl = URL.createObjectURL(img.file);
                }
                try {
                    const [resolved] = await resolveGenReferenceUrlsForApi([sourceUrl], {
                        useOss: options.useOss !== false,
                        imageAsBase64: options.imageAsBase64,
                    });
                    return { ...img, url: resolved || raw };
                } finally {
                    if (createdBlob && sourceUrl.startsWith('blob:')) {
                        URL.revokeObjectURL(sourceUrl);
                    }
                }
            }),
        );
    }

    const videoRaw = String(options.videoUrl || '').trim();
    if (videoRaw || options.videoFile) {
        let videoSource = videoRaw;
        const createdBlob = !videoRaw && !!options.videoFile;
        if (createdBlob && options.videoFile) {
            videoSource = URL.createObjectURL(options.videoFile);
        }
        try {
            result.videoUrl = options.useOss === false
                ? (videoRaw || videoSource)
                : await resolveAgentVideoUrlForOss(videoSource);
        } finally {
            if (createdBlob && videoSource.startsWith('blob:')) {
                URL.revokeObjectURL(videoSource);
            }
        }
    }

    return result;
}
