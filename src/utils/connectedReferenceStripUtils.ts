import { createCanvasNodeIndex } from '../app/nodeServices/canvasNodeIndex';
import { getCanvasIncomingConnections } from '../app/nodeServices/canvasConnectionIndex';
import { contentStore } from './contentStore';
import { readLocalOriginalAssetAsUrl } from './historyLocalAssetResolve';
import type { CanvasNode, Connection } from '../types';
import { collectReferenceUrlsFromSourceNode, isValidReferenceUrl } from './resolveNodeReferenceUrl';
import { resolveInputImageAssetIdForDownstream } from './editImageHistoryLocalCache';
import { getGenImageVideoOutputUrlAndAssetId } from './genNodeOutputUrl';
import {
    ensureOssCanvasThumbDisplayUrl,
    getGenNodeOssDisplayUrl,
    getGenNodeOssVideoPlaybackUrl,
    getInputImageDisplayUrl,
    getInputImageOssRemoteUrl,
    isLikelyVideoDisplayUrl,
    isOssBareOriginalImageUrl,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    pickInputImageOssOriginalUrl,
    resolveGlobalOssThumbnailToOriginalUrl,
    resolveInputImageUrlForDownstream,
} from './globalOssMaterial';
import { getVideoDisplayUrl, isTrustedSessionBlobUrl } from './helpers';
import {
    isCanvasLocalCacheMode,
    isTauriLocalPreviewDisplayUrl,
} from './canvasStorageMode';
import { acceptCanvasLightShellDisplayUrl } from './canvasDisplayLoadPolicy';
import { getCanvasGenNodeThumbSyncUrl, getCanvasNodeThumbSyncUrl } from './canvasNodeThumbUrl';
import { localCacheManager } from '../hooks/useCacheDirectory';

export const REF_IMG_CANVAS_PREFIX = 'canvas-node:';
export const REF_IMG_ASSET_PREFIX = '@asset:';
export const LOCAL_ASSET_REF_PREFIX = 'local-asset://';

export function parseLocalAssetRefUrl(rawUrl: string | undefined): string | null {
    const u = String(rawUrl || '').trim();
    if (!u.startsWith(LOCAL_ASSET_REF_PREFIX)) return null;
    return decodeURIComponent(u.slice(LOCAL_ASSET_REF_PREFIX.length).trim()) || null;
}

export function parseAssetPrefixedUrl(rawUrl: string | undefined): string | null {
    const u = String(rawUrl || '').trim();
    if (!u.startsWith(REF_IMG_ASSET_PREFIX)) return null;
    return u.slice(REF_IMG_ASSET_PREFIX.length).trim() || null;
}

/** 参考条拖拽：仅交换 fromIdx 与 toIdx 两项，不做 splice 顺位平移 */
export function swapReferenceStripOrder<T>(items: T[], fromIdx: number, toIdx: number): T[] | null {
    if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= items.length ||
        toIdx >= items.length
    ) {
        return null;
    }
    const next = [...items];
    const tmp = next[fromIdx]!;
    next[fromIdx] = next[toIdx]!;
    next[toIdx] = tmp;
    return next;
}

export function parseBareReferenceAssetId(rawUrl: string | undefined): string | null {
    const u = String(rawUrl || '').trim();
    if (!u || u.length < 6) return null;
    if (
        u.startsWith(REF_IMG_CANVAS_PREFIX) ||
        u.startsWith(REF_IMG_ASSET_PREFIX) ||
        u.startsWith(LOCAL_ASSET_REF_PREFIX) ||
        contentStore.isContentRef(u) ||
        /^(blob:|data:|https?:\/\/|file:)/i.test(u)
    ) {
        return null;
    }
    if (/\s/.test(u)) return null;
    // 已保存项目里可能只剩 assetId；这类 token 不能直接作为 <img src>，需要走本地缓存恢复。
    if (/^(pm_|asset-|seedance-mat-|local-|history-|[0-9a-f]{8,}-)/i.test(u)) return u;
    if (/^[A-Za-z0-9_-]{12,}$/.test(u)) return u;
    return null;
}

export function resolveConnectedRefAssetId(rawUrl: string, assetId: string | undefined): string | undefined {
    return (
        parseAssetPrefixedUrl(rawUrl) ||
        parseLocalAssetRefUrl(rawUrl) ||
        assetId ||
        parseBareReferenceAssetId(rawUrl) ||
        undefined
    );
}

export function shouldPreferLocalConnectedAsset(rawUrl: string | undefined, assetId: string | undefined): boolean {
    if (!rawUrl) return false;
    if (isConnectedRefOssDirectDisplayUrl(rawUrl)) return false;
    if (parseAssetPrefixedUrl(rawUrl)) return true;
    if (parseLocalAssetRefUrl(rawUrl)) return true;
    if (parseBareReferenceAssetId(rawUrl)) return true;
    if (contentStore.isContentRef(rawUrl)) return true;
    if (!assetId) return false;
    if (rawUrl.startsWith(REF_IMG_CANVAS_PREFIX)) return false;
    return true;
}

/** 本地缓存参考条：只接受轻壳可用 URL（preview / 可信 blob），禁止 images/ 原图 */
function pickLocalConnectedStripDisplayUrl(url: string | undefined | null): string | undefined {
    const safe = acceptCanvasLightShellDisplayUrl(url);
    return safe || undefined;
}

/** 连线参考条：解析 @asset: / content_ref / 本地 assetId */
export async function resolveConnectedReferenceLocalUrl(
    rawUrl: string,
    assetId: string | undefined,
): Promise<string | undefined> {
    if (contentStore.isContentRef(rawUrl)) {
        try {
            await contentStore.init();
            const resolved = await contentStore.get(contentStore.extractId(rawUrl));
            if (!resolved) return undefined;
            if (isCanvasLocalCacheMode()) {
                return pickLocalConnectedStripDisplayUrl(resolved);
            }
            return resolved;
        } catch {
            return undefined;
        }
    }
    const aid = resolveConnectedRefAssetId(rawUrl, assetId);
    if (!aid) return undefined;

    const preferLocalHandle =
        Boolean(parseLocalAssetRefUrl(rawUrl)) ||
        rawUrl.startsWith(LOCAL_ASSET_REF_PREFIX) ||
        Boolean(parseAssetPrefixedUrl(rawUrl)) ||
        Boolean(parseBareReferenceAssetId(rawUrl)) ||
        isCanvasLocalCacheMode();

    if (preferLocalHandle) {
        try {
            const { resolveLocalCachedDisplayUrls } = await import('./historyLocalAssetResolve');
            const cached = await resolveLocalCachedDisplayUrls(aid);
            const fromCache = pickLocalConnectedStripDisplayUrl(cached?.displayUrl);
            if (fromCache) return fromCache;
        } catch {
            /* ignore */
        }
    }

    // 本地缓存：缺 preview 时不再把 assetStore 原图 / images/ 塞进参考条（会触发转圈或解码大图）
    if (isCanvasLocalCacheMode() && preferLocalHandle) {
        return undefined;
    }

    const { assetStore } = await import('./assetStore');
    await assetStore.init();
    let u = await assetStore.getAssetUrl(aid, rawUrl);
    if (!u && (parseAssetPrefixedUrl(rawUrl) || parseBareReferenceAssetId(rawUrl) || parseLocalAssetRefUrl(rawUrl))) {
        const localUrl = await readLocalOriginalAssetAsUrl(aid);
        if (localUrl) u = localUrl;
    }
    if (!u && parseLocalAssetRefUrl(rawUrl)) {
        try {
            const { resolveLocalCachedDisplayUrls } = await import('./historyLocalAssetResolve');
            const cached = await resolveLocalCachedDisplayUrls(aid);
            if (cached?.displayUrl) u = cached.displayUrl;
        } catch {
            /* ignore */
        }
    }
    return u || undefined;
}

/** 全局 OSS 公网缩略图/原图：浏览器可直连 <img>，勿走 assetStore / toLocalDisplayUrlIfOss */
export function isConnectedRefOssDirectDisplayUrl(rawUrl: string | undefined): boolean {
    const u = String(rawUrl || '').trim();
    return !!u && isOssPublicHttpUrl(u);
}

/** 连线参考条可立即展示的 URL（不必等 assetStore 解析） */
export function canDisplayConnectedRefImmediately(rawUrl: string): boolean {
    const u = String(rawUrl || '').trim();
    if (!u) return false;
    // content_ref 需异步解析，不算「立刻可绑 <img>」
    if (contentStore.isContentRef(u)) return false;
    if (u.startsWith('blob:') || u.startsWith('data:image/') || u.startsWith('data:video/')) {
        // 与轻壳同闸：未信任 blob / 超大 dataURL 不能立刻绑 <img>
        return Boolean(acceptCanvasLightShellDisplayUrl(u));
    }
    // 本地缓存：盘上 preview（convertFileSrc）可直接 <img>，对齐 19-特稳秒显，勿卡在转圈
    if (isTauriLocalPreviewDisplayUrl(u)) return true;
    if (acceptCanvasLightShellDisplayUrl(u)) return true;
    // OSS 公网缩略图：仍可直连（裸 images/ 会在 coerce 里 ensure/拒）
    return isConnectedRefOssDirectDisplayUrl(u) && !isOssBareOriginalImageUrl(u);
}

/**
 * 参考条小格只挂列表封面或服务端缩放图。
 * images/ 裸原图不进 <img>，避免 36px 格子解码整张原图。
 */
export function coerceReferenceStripLightImageUrl(url: string | undefined | null): string {
    const u = String(url || '').trim();
    if (!u) return '';
    // content_ref 留给异步解析链路，不在此闸成空串
    if (contentStore.isContentRef(u)) return u;
    if (isOssBareOriginalImageUrl(u)) {
        const light = ensureOssCanvasThumbDisplayUrl(u);
        if (!light || isOssBareOriginalImageUrl(light)) return '';
        return acceptCanvasLightShellDisplayUrl(light);
    }
    // 参考条常态展示与画布轻壳同闸（拒超大 dataURL / 视频直链 / 死 blob）
    return acceptCanvasLightShellDisplayUrl(u);
}

/** OSS 参考图展示用 URL（编码路径段，与节点主图 compactGenImgIsOssHttp 一致） */
export function resolveConnectedRefOssDirectDisplayUrl(rawUrl: string | undefined): string {
    const u = String(rawUrl || '').trim();
    if (!u) return u;
    if (!isConnectedRefOssDirectDisplayUrl(u)) return u;
    return normalizeOssPublicHttpUrl(u) || u;
}

/**
 * 按 order 重排 base（支持同 URL 多份）。
 * order 里已失效的旧 URL 仍占原槽位，由尚未匹配的 base 项按出现顺序填入，
 * 避免「更换图片」后新图掉到末尾造成 1↔2 对调。
 */
export function applyReferenceStripOrder(base: string[], order?: string[] | null): string[] {
    const cleanedBase = (base || [])
        .map((u) => String(u || '').trim())
        .filter((t) => t && t !== 'undefined' && t !== 'null');
    const cleanedOrder = (order || [])
        .map((u) => String(u || '').trim())
        .filter((t) => t && t !== 'undefined' && t !== 'null');
    if (!cleanedOrder.length) return cleanedBase;

    const remaining = new Map<string, number>();
    cleanedBase.forEach((u) => remaining.set(u, (remaining.get(u) ?? 0) + 1));

    const slots: Array<string | null> = [];
    for (const u of cleanedOrder) {
        const count = remaining.get(u) ?? 0;
        if (count <= 0) {
            slots.push(null);
            continue;
        }
        slots.push(u);
        if (count === 1) remaining.delete(u);
        else remaining.set(u, count - 1);
    }

    const leftover = cleanedBase.filter((u) => {
        const count = remaining.get(u) ?? 0;
        if (count <= 0) return false;
        if (count === 1) remaining.delete(u);
        else remaining.set(u, count - 1);
        return true;
    });

    let li = 0;
    for (let i = 0; i < slots.length; i++) {
        if (slots[i] == null) {
            slots[i] = leftover[li++] ?? null;
        }
    }
    const filled = slots.filter((u): u is string => typeof u === 'string' && u.length > 0);
    if (li < leftover.length) filled.push(...leftover.slice(li));
    return filled;
}

/**
 * Stable identity used when a connected reference is mirrored into
 * settings.referenceImages. Display URLs may differ only by cache/query
 * parameters, but they still represent one logical asset.
 */
export function referenceStripIdentityKey(rawUrl: string | undefined | null): string {
    const raw = String(rawUrl || '').trim();
    if (!raw) return '';
    if (raw.startsWith(LOCAL_ASSET_REF_PREFIX)) {
        const id = raw.slice(LOCAL_ASSET_REF_PREFIX.length).trim();
        try {
            return `asset:${decodeURIComponent(id)}`;
        } catch {
            return `asset:${id}`;
        }
    }
    if (raw.startsWith(REF_IMG_ASSET_PREFIX)) {
        return `asset:${raw.slice(REF_IMG_ASSET_PREFIX.length).trim()}`;
    }
    try {
        if (/^https?:\/\//i.test(raw)) {
            const parsed = new URL(raw);
            return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '').toLowerCase();
        }
    } catch {
        /* Fall through to the non-URL normalizer. */
    }
    return raw.split('?')[0].split('#')[0].replace(/\/+$/, '');
}

/** Remove mirrored reference entries while preserving first-seen order. */
export function dedupeReferenceStripUrls(urls: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of urls || []) {
        const value = String(raw || '').trim();
        if (!value || value === 'undefined' || value === 'null') continue;
        const key = referenceStripIdentityKey(value) || value;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
    }
    return out;
}

/**
 * 以「真实连线」为准重建目标 gen 节点的参考条顺序。
 * Agent 逐个 connect 图1→图2→图3 时，若直接往旧 settings 追加，历史残留 URL 会让序号错位
 * （例如把图2角色混进 UI 成品、角色成品缺图2）。本函数按连线建立顺序收集上游参考 URL，
 * 保证 referenceImages/inputImageOrder 与 connections 一一对应、序号与 图1/图2/图3 一致。
 * 纯函数：只依赖传入的 nodes/connections，便于单测。
 */
export function buildReferenceStripFromConnections(params: {
    nodes: Array<Pick<CanvasNode, 'id' | 'type' | 'content' | 'settings'>>;
    connections: Connection[];
    targetId: string;
    /** 仅 default 输入口（不取 oref/sref 等） */
    inputType?: string;
    /** 是否允许 gen-image/gen-video 作为上游参考（默认 true） */
    includeGenImage?: boolean;
}): { referenceImages: string[]; inputImageOrder: string[] } {
    const nodeMap = new Map<string, CanvasNode>();
    for (const node of params.nodes) {
        nodeMap.set(node.id, node as CanvasNode);
    }
    const incoming = (params.connections || []).filter(
        (c) =>
            c.to === params.targetId &&
            (!c.inputType || c.inputType === 'default' || c.inputType === (params.inputType || 'default')),
    );
    const refs: string[] = [];
    const seen = new Set<string>();
    for (const conn of incoming) {
        const sourceNode = nodeMap.get(conn.from);
        if (!sourceNode) continue;
        if (params.includeGenImage === false && (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video')) {
            continue;
        }
        let urls = collectReferenceUrlsFromSourceNode(sourceNode).filter(isValidReferenceUrl);
        if (urls.length === 0) continue;
        for (const url of urls) {
            const key = referenceStripIdentityKey(url) || url;
            if (seen.has(key)) continue;
            seen.add(key);
            refs.push(url);
        }
    }
    const order = [...refs];
    return { referenceImages: refs, inputImageOrder: order };
}

/**
 * 去掉已被连线覆盖的 settings 镜像参考（避免 Agent create_image_series
 * 同时写 connection + referenceImages 后，URL 形态不一致出现 1/2 双缩略图）。
 */
export function filterSettingsRefsMirroredByConnections(params: {
    fromSettings: string[];
    fromConnections: string[];
    connectionAssetIds?: Array<string | undefined | null>;
}): string[] {
    const connectedKeys = new Set<string>();
    for (const raw of params.fromConnections || []) {
        const key = referenceStripIdentityKey(raw);
        if (key) connectedKeys.add(key);
        const localId = parseLocalAssetRefUrl(raw) || parseAssetPrefixedUrl(raw);
        if (localId) connectedKeys.add(`asset:${localId}`);
    }
    for (const aid of params.connectionAssetIds || []) {
        const id = String(aid || '').trim();
        if (id) connectedKeys.add(`asset:${id}`);
    }
    return (params.fromSettings || []).filter((raw) => {
        const value = String(raw || '').trim();
        if (!value || value === 'undefined' || value === 'null') return false;
        const key = referenceStripIdentityKey(value);
        if (key && connectedKeys.has(key)) return false;
        const localId = parseLocalAssetRefUrl(value) || parseAssetPrefixedUrl(value);
        if (localId && connectedKeys.has(`asset:${localId}`)) return false;
        return true;
    });
}

function isStaleLocalPathMirrorUrl(url: string): boolean {
    const u = String(url || '').trim().toLowerCase();
    if (!u) return false;
    if (u.startsWith(LOCAL_ASSET_REF_PREFIX) || u.startsWith(REF_IMG_ASSET_PREFIX)) return false;
    return u.includes('asset.localhost') || u.startsWith('blob:');
}

export function mergeConnectedReferenceUrls(params: {
    fromConnections: string[];
    fromSettings: string[];
    order?: string[];
    /** 连线项携带的 assetId；用于压掉 settings 里同资产的镜像 URL */
    connectionAssetIds?: Array<string | undefined | null>;
}): string[] {
    const filt = (url: string) => {
        const t = String(url).trim();
        return t && t !== 'undefined' && t !== 'null';
    };
    const fromConnections = dedupeReferenceStripUrls((params.fromConnections || []).filter(filt));
    const rawSettings = (params.fromSettings || []).filter(filt);
    const assetIds = (params.connectionAssetIds || [])
        .map((id) => String(id || '').trim())
        .filter(Boolean);

    const fromSettings = filterSettingsRefsMirroredByConnections({
        fromSettings: rawSettings,
        fromConnections,
        connectionAssetIds: params.connectionAssetIds,
    });

    // Agent 双写残留：连线已是 local-asset://，settings 仍是同数量的 asset.localhost/blob 陈旧路径
    if (
        fromConnections.length > 0 &&
        fromSettings.length > 0 &&
        fromSettings.length === fromConnections.length &&
        assetIds.length === fromConnections.length &&
        fromSettings.every(isStaleLocalPathMirrorUrl)
    ) {
        return applyReferenceStripOrder(fromConnections, params.order);
    }

    const base = dedupeReferenceStripUrls([...fromConnections, ...fromSettings]);
    return applyReferenceStripOrder(base, params.order);
}

function isSkippableReferenceSourceNode(sourceNode: CanvasNode): boolean {
    return sourceNode.type === 'camera-movement' || sourceNode.type === 'professional-camera';
}

/** 为上游节点注册全部可匹配的 URL 别名 → sourceNodeId（与 getConnectedInputImages 一致） */
export function registerReferenceSourceAliases(
    map: Map<string, string>,
    sourceNode: CanvasNode,
    sourceNodeId: string,
    urls: string[],
): void {
    for (const url of urls) {
        const t = String(url).trim();
        if (t) map.set(t, sourceNodeId);
    }
    if (sourceNode.type === 'input-image') {
        const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        if (content) map.set(content, sourceNodeId);
        const imageUrl = (sourceNode.settings as Record<string, unknown> | undefined)?.imageUrl;
        if (typeof imageUrl === 'string' && imageUrl.trim()) map.set(imageUrl.trim(), sourceNodeId);
        const assetId = resolveInputImageAssetIdForDownstream(sourceNode);
        if (assetId) {
            map.set(assetId, sourceNodeId);
            map.set(`${REF_IMG_ASSET_PREFIX}${assetId}`, sourceNodeId);
            map.set(`${LOCAL_ASSET_REF_PREFIX}${assetId}`, sourceNodeId);
        }
    } else if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
        const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
        if (out?.url) map.set(out.url, sourceNodeId);
        if (out?.assetId) {
            map.set(out.assetId, sourceNodeId);
            map.set(`${REF_IMG_ASSET_PREFIX}${out.assetId}`, sourceNodeId);
            map.set(`${LOCAL_ASSET_REF_PREFIX}${out.assetId}`, sourceNodeId);
        }
        const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        if (content) map.set(content, sourceNodeId);
    } else if (sourceNode.type === 'gen-music' || sourceNode.type === 'gen-speech') {
        const audioUrl = String(
            (sourceNode.settings as Record<string, unknown> | undefined)?.audioUrl || '',
        ).trim();
        const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        if (audioUrl) map.set(audioUrl, sourceNodeId);
        if (content) map.set(content, sourceNodeId);
        const assetId = String(
            (sourceNode.settings as Record<string, unknown> | undefined)?._audioAssetId || '',
        ).trim();
        if (assetId) {
            map.set(assetId, sourceNodeId);
            map.set(`${REF_IMG_ASSET_PREFIX}${assetId}`, sourceNodeId);
        }
    } else if (sourceNode.type === 'video-input') {
        const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
        if (content) map.set(content, sourceNodeId);
        const assetId = String(
            (sourceNode.settings as Record<string, unknown> | undefined)?._assetId || '',
        ).trim();
        if (assetId) {
            map.set(assetId, sourceNodeId);
            map.set(`${REF_IMG_ASSET_PREFIX}${assetId}`, sourceNodeId);
        }
    }
}

/** 构建参考图 URL → 上游节点 id 映射（与 useNodeQueries.getConnectedInputImages 同源） */
export function buildReferenceImageSourceMap(
    connections: Connection[],
    nodes: CanvasNode[],
    scopeNodeId: string,
): Map<string, string> {
    const map = new Map<string, string>();
    const nodeIndex = createCanvasNodeIndex(nodes);
    getCanvasIncomingConnections(connections, scopeNodeId)
        .filter((c) => !c.inputType || c.inputType === 'default')
        .forEach((conn) => {
            const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
            sourceIds.forEach((sourceId) => {
                const sourceNode = nodeIndex.firstById.get(sourceId);
                if (!sourceNode || isSkippableReferenceSourceNode(sourceNode)) return;
                registerReferenceSourceAliases(
                    map,
                    sourceNode,
                    sourceId,
                    collectReferenceUrlsFromSourceNode(sourceNode),
                );
            });
        });
    return map;
}

/** 按连线顺序第 N 路 default 上游节点（0-based；含 fromGroupNodeIds；同源多线只计一次） */
export function resolveReferenceSourceNodeIdByConnectionOrder(
    connections: Connection[],
    nodes: CanvasNode[],
    scopeNodeId: string,
    connectionOrderIndex: number,
): string | null {
    if (connectionOrderIndex < 0) return null;
    let ord = 0;
    const seenSourceIds = new Set<string>();
    for (const conn of connections) {
        if (conn.to !== scopeNodeId || (conn.inputType && conn.inputType !== 'default')) continue;
        const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
        for (const sourceId of sourceIds) {
            if (!sourceId || seenSourceIds.has(sourceId)) continue;
            const sourceNode = nodes.find((n) => n.id === sourceId);
            if (!sourceNode || isSkippableReferenceSourceNode(sourceNode)) continue;
            seenSourceIds.add(sourceId);
            if (ord === connectionOrderIndex) return sourceId;
            ord += 1;
        }
    }
    return null;
}

/** 按连线顺序第 N 张参考图（0-based）解析上游节点 id（同源多线只展开一次） */
export function resolveReferenceSourceNodeIdByConnectionIndex(
    connections: Connection[],
    nodes: CanvasNode[],
    scopeNodeId: string,
    connectionIndex: number,
): string | null {
    if (connectionIndex < 0) return null;
    let idx = 0;
    const seenSourceIds = new Set<string>();
    for (const conn of connections) {
        if (conn.to !== scopeNodeId || (conn.inputType && conn.inputType !== 'default')) continue;
        const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
        for (const sourceId of sourceIds) {
            if (!sourceId || seenSourceIds.has(sourceId)) continue;
            const sourceNode = nodes.find((n) => n.id === sourceId);
            if (!sourceNode || isSkippableReferenceSourceNode(sourceNode)) continue;
            seenSourceIds.add(sourceId);
            const urls = collectReferenceUrlsFromSourceNode(sourceNode).filter((u) => String(u).trim());
            if (urls.length === 0) continue;
            for (const _url of urls) {
                if (idx === connectionIndex) return sourceId;
                idx += 1;
            }
        }
    }
    return resolveReferenceSourceNodeIdByConnectionOrder(
        connections,
        nodes,
        scopeNodeId,
        connectionIndex,
    );
}

/** 解析参考图对应的上游节点 id（URL 别名 + 连线序号兜底） */
export function resolveReferenceImageSourceNodeId(
    imgSrc: string,
    params: {
        scopeNodeId: string;
        connections: Connection[];
        nodes: CanvasNode[];
        imageSourceMap: Map<string, string>;
        fromConnectionUrls?: string[];
        connectionIndex?: number;
    },
): string | null {
    const trimmed = String(imgSrc || '').trim();
    if (!trimmed) return null;

    const direct = params.imageSourceMap.get(trimmed);
    if (direct) return direct;

    const incoming = params.connections.filter(
        (c) => c.to === params.scopeNodeId && (!c.inputType || c.inputType === 'default'),
    );
    for (const conn of incoming) {
        const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
        for (const sourceId of sourceIds) {
            const sourceNode = params.nodes.find((n) => n.id === sourceId);
            if (!sourceNode || isSkippableReferenceSourceNode(sourceNode)) continue;
            const aliasKeys = new Set<string>();
            collectReferenceUrlsFromSourceNode(sourceNode).forEach((u) => {
                const t = String(u).trim();
                if (t) aliasKeys.add(t);
            });
            if (sourceNode.type === 'input-image') {
                const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
                if (content) aliasKeys.add(content);
                const imageUrl = (sourceNode.settings as Record<string, unknown> | undefined)?.imageUrl;
                if (typeof imageUrl === 'string' && imageUrl.trim()) aliasKeys.add(imageUrl.trim());
                const assetId = resolveInputImageAssetIdForDownstream(sourceNode);
                if (assetId) {
                    aliasKeys.add(assetId);
                    aliasKeys.add(`${REF_IMG_ASSET_PREFIX}${assetId}`);
                }
            }
            if (aliasKeys.has(trimmed)) return sourceId;
        }
    }

    if (
        typeof params.connectionIndex === 'number' &&
        Number.isInteger(params.connectionIndex) &&
        params.connectionIndex >= 0
    ) {
        return resolveReferenceSourceNodeIdByConnectionIndex(
            params.connections,
            params.nodes,
            params.scopeNodeId,
            params.connectionIndex,
        );
    }

    return null;
}

export type ReferenceStripMediaType = 'image' | 'video' | 'audio';

/** 从 URL 特征推断媒体类型；无法判断时返回 null */
export function classifyUrlMediaType(url: string): ReferenceStripMediaType | null {
    const u = String(url || '').trim();
    if (!u) return null;
    if (u.startsWith('data:image/')) return 'image';
    if (u.startsWith('data:video/')) return 'video';
    if (u.startsWith('data:audio/')) return 'audio';
    // blob: 可能是图片也可能是视频，勿在此硬判 video（否则参考条误进摄像机占位）
    if (u.startsWith('blob:')) return null;
    if (isLikelyAudioReferenceUrl(u)) return 'audio';
    if (isLikelyVideoDisplayUrl(u) || /\/videos\//i.test(u)) return 'video';
    if (/\/images\//i.test(u) || /\/thumbnails\//i.test(u)) return 'image';
    const path = u.split('?')[0].toLowerCase();
    if (/\.(jpg|jpeg|png|webp|gif|bmp|avif)(\?|#|$)/i.test(path)) return 'image';
    return null;
}

/**
 * input-image 连线/参考条：真实展示 URL 优先于 stale settings.mediaType / seedanceVideoAssetUrl
 */
export function resolveInputImageConnectedMediaType(
    node: CanvasNode,
    displayUrl: string,
): ReferenceStripMediaType {
    const url = String(displayUrl || '').trim();
    const st = (node.settings as Record<string, unknown> | undefined) ?? {};
    const mt = st.mediaType;
    const localVideoAsset =
        mt === 'video' &&
        Boolean(
            parseLocalAssetRefUrl(url) ||
                st._localCacheAssetId ||
                st._assetId ||
                st._contentAssetId ||
                (node as { _contentAssetId?: string })._contentAssetId ||
                st.seedanceLibraryVideoAssetId,
        );

    // 本地缓存下游 URL 是 local-asset://<id>，没有扩展名；不能因 URL
    // “不像视频”而把已标记的视频资产降级为图片。
    if (localVideoAsset) return 'video';
    if (!url) return mt === 'video' ? 'video' : 'image';

    const urlLooksVideo =
        url.startsWith('data:video/') || isLikelyVideoDisplayUrl(url) || /\/videos\//i.test(url);
    const urlLooksImage =
        url.startsWith('data:image/') ||
        url.startsWith('blob:') ||
        contentStore.isContentRef(url) ||
        /\/images\//i.test(url) ||
        /\/thumbnails\//i.test(url);

    // 展示 URL 已明确是图片时，优先于 settings 里残留的 mediaType=audio/video。
    // 例外：全局 OSS / 封面优先时 content 为 thumbnails/，但 mediaType 仍为 video。
    if (urlLooksImage && !urlLooksVideo) {
        const ossRemote = String(st[OSS_REMOTE_URL_SETTING_KEY] || st._ossRemoteUrl || '').trim();
        if (
            mt === 'video' &&
            (/\/thumbnails\//i.test(url) ||
                (ossRemote && (/\/videos\//i.test(ossRemote) || isLikelyVideoDisplayUrl(ossRemote))))
        ) {
            return 'video';
        }
        return 'image';
    }

    if (mt === 'audio') return 'audio';

    const fromUrl = classifyUrlMediaType(url);
    if (fromUrl) return fromUrl;

    const vidRef = String(st.seedanceVideoAssetUrl || '').trim();

    // 画布选图后 settings 可能仍残留 mediaType=video / seedanceVideoAssetUrl。
    // input-image 的参考条以当前展示图为准；只有 URL 明确是视频时才按视频处理。
    if (urlLooksImage || (mt === 'video' && !urlLooksVideo && (!vidRef || url !== vidRef))) {
        return 'image';
    }

    if (mt === 'video') return urlLooksVideo ? 'video' : 'image';
    return 'image';
}

/** input-image 作为下游素材：解析展示 URL + 纠偏后的类型 */
export function resolveInputImageConnectedAttachment(
    node: CanvasNode,
): { url: string; type: ReferenceStripMediaType } | null {
    const display = (
        resolveInputImageUrlForDownstream(node) || getInputImageDisplayUrl(node)
    ).trim();
    if (!display) return null;
    return {
        url: display,
        type: resolveInputImageConnectedMediaType(node, display),
    };
}

/** 参考图条：推断媒体类型（连线 gen-video / input-image 视频等） */
export function inferReferenceStripMediaType(
    rawUrl: string,
    declaredType?: ReferenceStripMediaType,
    sourceNode?: CanvasNode | null,
): ReferenceStripMediaType {
    const u = String(rawUrl || '').trim();

    if (declaredType === 'audio') return 'audio';
    if (declaredType === 'image') return 'image';
    if (sourceNode?.type === 'gen-music' || sourceNode?.type === 'gen-speech') return 'audio';
    if (sourceNode?.type === 'video-input') return 'video';
    if (declaredType === 'video') {
        if (isLikelyVideoDisplayUrl(u) || u.startsWith('data:video/') || /\/videos\//i.test(u)) {
            return 'video';
        }
        // video-input / gen-music / gen-speech 已在上方 return
        if (sourceNode?.type === 'gen-video' || sourceNode?.previewType === 'video') {
            return 'video';
        }
    }

    if (sourceNode?.type === 'input-image') {
        return resolveInputImageConnectedMediaType(sourceNode, rawUrl);
    }

    // 绘画节点输出默认为图片；仅 URL 特征为视频时才判 video
    if (sourceNode?.type === 'gen-image') {
        const fromUrl = classifyUrlMediaType(u);
        if (fromUrl === 'video') return 'video';
        return 'image';
    }

    const fromUrl = classifyUrlMediaType(u);
    if (fromUrl) return fromUrl;

    if (sourceNode?.type === 'gen-video') {
        if (u.startsWith('data:video/') || isLikelyVideoDisplayUrl(u) || /\/videos\//i.test(u)) return 'video';
        if (contentStore.isContentRef(u) || u.startsWith('data:image/') || u.startsWith('blob:')) return 'image';
        return 'video';
    }

    if (sourceNode?.previewType === 'video') return 'video';

    // declaredType audio / image 已在函数开头 return；此处只剩 video 回落成图（封面等）
    if (declaredType === 'video') return 'image';

    const mt = (sourceNode?.settings as Record<string, unknown> | undefined)?.mediaType;
    if (mt === 'audio') return 'audio';
    if (mt === 'video') {
        if (isLikelyVideoDisplayUrl(u) || u.startsWith('data:video/') || /\/videos\//i.test(u)) return 'video';
        return 'image';
    }

    if (u.startsWith('data:video/') || isLikelyVideoDisplayUrl(u) || /\/videos\//i.test(u)) return 'video';
    if (isLikelyAudioReferenceUrl(u)) return 'audio';
    return 'image';
}

/** 参考条缩略图：已有可信同步 URL 时，禁止异步本地解析结果覆盖 */
export function pickConnectedReferenceThumbDisplayUrl(params: {
    syncDisplay: string;
    localPreferredUrl?: string;
    resolvedThumbUrl?: string;
    rawUrl: string;
    preferLocalRef: boolean;
}): string {
    const sync = String(params.syncDisplay || '').trim();
    if (sync && isConnectedReferenceThumbDisplayUsable(sync)) return sync;

    const local = String(params.localPreferredUrl || '').trim();
    if (params.preferLocalRef && local && isConnectedReferenceThumbDisplayUsable(local)) return local;

    const resolved = String(params.resolvedThumbUrl || '').trim();
    if (resolved && isConnectedReferenceThumbDisplayUsable(resolved)) return resolved;

    const raw = String(params.rawUrl || '').trim();
    if (raw && isConnectedReferenceThumbDisplayUsable(raw)) return raw;

    return sync || local || resolved || raw;
}

function isConnectedReferenceThumbDisplayUsable(url: string): boolean {
    const u = String(url || '').trim();
    if (!u || contentStore.isContentRef(u)) return false;
    if (u.startsWith(LOCAL_ASSET_REF_PREFIX)) return false;
    if (u.startsWith('blob:') && !isTrustedSessionBlobUrl(u)) return false;
    // 本地缓存：参考条只认轻壳 URL，拒绝 images/ 原图句柄（否则下游仍转圈）
    if (isCanvasLocalCacheMode() && !acceptCanvasLightShellDisplayUrl(u) && !isConnectedRefOssDirectDisplayUrl(u)) {
        return false;
    }
    return true;
}

/** 参考条缩略图：同步解析可展示 URL（OSS / blob / content_ref 内存命中 / 上游节点壳） */
export function resolveReferenceStripSyncDisplayUrl(
    rawUrl: string,
    sourceNode?: CanvasNode | null,
): string {
    const pickInline = (u: string): string => {
        const t = String(u || '').trim();
        if (!t) return '';
        if (contentStore.isContentRef(t)) {
            const inner = contentStore.getFromCacheSync(contentStore.extractId(t));
            if (inner && !contentStore.isContentRef(inner)) {
                return pickInline(inner) || inner;
            }
            return '';
        }
        if (
            t.startsWith('blob:') ||
            t.startsWith('data:image/') ||
            t.startsWith('data:video/') ||
            /^https?:\/\//i.test(t)
        ) {
            if (t.startsWith('blob:') && !isTrustedSessionBlobUrl(t)) {
                return '';
            }
            return t;
        }
        return t;
    };

    // 上游绘画/视频：展示必须与节点主图缩略图一致（连线 raw 常为 images/ 原图）
    if (sourceNode?.type === 'gen-image' || sourceNode?.type === 'gen-video') {
        const sync = getCanvasGenNodeThumbSyncUrl(sourceNode);
        if (sync) return sync;
        const ossDisplay = getGenNodeOssDisplayUrl(sourceNode);
        if (ossDisplay) return ossDisplay;
    }

    const localAssetId = parseLocalAssetRefUrl(rawUrl);
    if (localAssetId && sourceNode) {
        if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
            const sync = getCanvasGenNodeThumbSyncUrl(sourceNode);
            if (sync) return sync;
        }
        const syncNode = getCanvasNodeThumbSyncUrl(sourceNode);
        if (syncNode) return syncNode;
    }

    const fromRaw = pickInline(rawUrl);
    // 连线 raw 常为 images/ 原图。input-image 的 content / _ossThumbnailUrl 才是列表封面，
    // 不能在这里把原图直接返回，否则七牛无法缩放时小格会被滤成空白。
    if (
        fromRaw &&
        !fromRaw.startsWith(LOCAL_ASSET_REF_PREFIX) &&
        !(sourceNode?.type === 'gen-image' || sourceNode?.type === 'gen-video') &&
        !isOssBareOriginalImageUrl(fromRaw)
    ) {
        return fromRaw;
    }
    if (
        fromRaw &&
        !fromRaw.startsWith(LOCAL_ASSET_REF_PREFIX) &&
        (sourceNode?.type === 'gen-image' || sourceNode?.type === 'gen-video') &&
        (!isOssPublicHttpUrl(fromRaw) || /\/thumbnails\//i.test(fromRaw))
    ) {
        return fromRaw;
    }

    if (sourceNode?.type === 'gen-image' || sourceNode?.type === 'gen-video') {
        const sync = getCanvasGenNodeThumbSyncUrl(sourceNode);
        if (sync) return sync;
    }
    if (sourceNode?.type === 'input-image') {
        // 本地缓存：上游节点轻壳同步 URL 优先（与画布 input-image 展示同源），避免 dead blob / local-asset:// 无法直接作 img src
        const syncThumb = getCanvasNodeThumbSyncUrl(sourceNode);
        if (syncThumb) return syncThumb;
        const display =
            getInputImageDisplayUrl(sourceNode) || resolveInputImageUrlForDownstream(sourceNode);
        const picked = pickInline(display);
        if (picked && !picked.startsWith(LOCAL_ASSET_REF_PREFIX)) return picked;
    }
    if (sourceNode?.type === 'video-input') {
        const poster = resolveReferenceStripVideoPosterUrl(rawUrl, fromRaw, sourceNode);
        if (poster) return poster;
        const play = resolveReferenceStripVideoPlayUrl(rawUrl, fromRaw, sourceNode);
        if (play) return play;
    }
    if (sourceNode?.type === 'preview' && sourceNode.previewType === 'video') {
        const poster = resolveReferenceStripVideoPosterUrl(rawUrl, fromRaw, sourceNode);
        if (poster) return poster;
    }
    // gen 节点仍无 thumb 时最后才回退 raw（可能是 images/）
    if (fromRaw && !fromRaw.startsWith(LOCAL_ASSET_REF_PREFIX)) return fromRaw;
    return pickInline(rawUrl);
}

/** 连线参考条：按 URL 解析声明类型（禁止用显示槽位下标，避免拖拽换位后类型错位） */
export function resolveConnectedReferenceDeclaredType(
    imgSrc: string,
    _index: number,
    items: Array<{ url: string; type: ReferenceStripMediaType }>,
): ReferenceStripMediaType | undefined {
    const key = String(imgSrc || '').trim();
    if (!key) return undefined;
    return items.find((i) => String(i.url || '').trim() === key)?.type;
}

function pickReferenceStripPosterCandidate(
    url: string | undefined | null,
): string {
    const u = String(url || '').trim();
    if (!u || contentStore.isContentRef(u)) return '';
    // 本地缓存：失效 blob / stale OSS 勿当封面
    if (isCanvasLocalCacheMode()) {
        if (u.startsWith('blob:') && !isTrustedSessionBlobUrl(u)) return '';
        if (isConnectedRefOssDirectDisplayUrl(u)) return '';
    }
    if (isReferenceStripPosterImage(u, 'video')) {
        return isConnectedRefOssDirectDisplayUrl(u)
            ? resolveConnectedRefOssDirectDisplayUrl(u)
            : u;
    }
    return '';
}

/** 本地缓存：已注册 object URL 时同步取可播放视频（不重走 OSS） */
function pickLocalCacheVideoPlayUrlSync(assetId: string | undefined): string {
    const id = String(assetId || '').trim();
    if (!id || !isCanvasLocalCacheMode()) return '';
    try {
        const cached = localCacheManager.getCachedAssetUrlSync(id);
        if (cached) return getVideoDisplayUrl(cached) || cached;
    } catch {
        /* ignore */
    }
    return '';
}

function pickLocalCacheVideoPlayUrlFromNode(sourceNode: CanvasNode): string {
    if (!isCanvasLocalCacheMode()) return '';
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const assetIds = [
        String(st._localCacheAssetId || '').trim(),
        String(st._assetId || '').trim(),
        String(st._contentAssetId || '').trim(),
        String((sourceNode as { _contentAssetId?: string })._contentAssetId || '').trim(),
    ];
    for (const id of assetIds) {
        const play = pickLocalCacheVideoPlayUrlSync(id);
        if (play) return play;
    }
    const blob = String(st._blobUrl || '').trim();
    if (blob.startsWith('data:video/') || (blob.startsWith('blob:') && isTrustedSessionBlobUrl(blob))) {
        return getVideoDisplayUrl(blob) || blob;
    }
    return '';
}

function pickVideoInputNodeReferencePlayUrl(sourceNode: CanvasNode): string {
    if (isCanvasLocalCacheMode()) {
        const localPlay = pickLocalCacheVideoPlayUrlFromNode(sourceNode);
        if (localPlay) return localPlay;
    }
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const remoteCandidates = [
        String(st[OSS_REMOTE_URL_SETTING_KEY] || '').trim(),
        String(st.seedanceVideoAssetUrl || '').trim(),
    ];
    for (const remote of remoteCandidates) {
        if (!remote) continue;
        if (isLikelyVideoDisplayUrl(remote) || /\/videos\//i.test(remote)) {
            return getVideoDisplayUrl(normalizeOssPublicHttpUrl(remote) || remote) || remote;
        }
        const fromThumb = resolveGlobalOssThumbnailToOriginalUrl(remote);
        if (fromThumb && (isLikelyVideoDisplayUrl(fromThumb) || /\/videos\//i.test(fromThumb))) {
            return getVideoDisplayUrl(normalizeOssPublicHttpUrl(fromThumb) || fromThumb) || fromThumb;
        }
    }
    const blob = String(st._blobUrl || '').trim();
    if (blob.startsWith('data:video/') || (blob.startsWith('blob:') && isTrustedSessionBlobUrl(blob))) {
        return getVideoDisplayUrl(blob) || blob;
    }
    const content = String(sourceNode.content || '').trim();
    if (content && (isLikelyVideoDisplayUrl(content) || /\/videos\//i.test(content))) {
        return getVideoDisplayUrl(content) || content;
    }
    if (content && /\/thumbnails\//i.test(content) && isOssPublicHttpUrl(content)) {
        const original = resolveGlobalOssThumbnailToOriginalUrl(content);
        if (original && (isLikelyVideoDisplayUrl(original) || /\/videos\//i.test(original))) {
            return getVideoDisplayUrl(normalizeOssPublicHttpUrl(original) || original) || original;
        }
    }
    return '';
}

function pickVideoInputNodeReferencePoster(sourceNode: CanvasNode): string {
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    const candidates = [
        (sourceNode as { videoPosterUrl?: string }).videoPosterUrl,
        st.videoPosterUrl,
        st[OSS_THUMBNAIL_URL_SETTING_KEY],
        sourceNode.content,
    ];
    for (const raw of candidates) {
        const poster = pickReferenceStripPosterCandidate(typeof raw === 'string' ? raw : '');
        if (poster) return poster;
    }
    return '';
}

/** 本地缓存：过滤失效 blob，避免当作 img / video src 导致裂图 */
export function pickReferenceStripEffectiveDisplayUrl(candidates: Array<string | undefined | null>): string {
    for (const raw of candidates) {
        const u = String(raw || '').trim();
        if (!u || contentStore.isContentRef(u)) continue;
        if (u.startsWith(LOCAL_ASSET_REF_PREFIX)) continue;
        if (u.startsWith('blob:') && !isTrustedSessionBlobUrl(u)) continue;
        if (isCanvasLocalCacheMode() && isConnectedRefOssDirectDisplayUrl(u)) continue;
        return u;
    }
    return '';
}

/** 从上游节点收集本地缓存 assetId（视频链接 / 视频输入等） */
export function collectReferenceStripLocalAssetIds(
    sourceNode?: CanvasNode | null,
    rawUrl?: string,
    explicitAssetIds?: string[],
): string[] {
    const ids: string[] = [];
    const push = (id: unknown) => {
        const t = String(id || '').trim();
        if (t && !ids.includes(t)) ids.push(t);
    };
    for (const id of explicitAssetIds ?? []) push(id);
    push(resolveConnectedRefAssetId(String(rawUrl || ''), undefined));
    if (sourceNode?.type === 'input-image') {
        push(resolveInputImageAssetIdForDownstream(sourceNode));
    }
    if (sourceNode) {
        const st = (sourceNode.settings || {}) as Record<string, unknown>;
        push(st._localCacheAssetId);
        push(st._assetId);
        push(st._contentAssetId);
        push((sourceNode as { _contentAssetId?: string })._contentAssetId);
        push(st.seedanceLibraryVideoAssetId);
    }
    return ids;
}

export function isReferenceStripDisplayUsableUrl(url: string | undefined | null): boolean {
    return Boolean(pickReferenceStripEffectiveDisplayUrl([url]));
}

/** 参考图条 / @ pill：视频 Web 封面（thumbnails/ WebP 等），勿把 mp3/mp4 当 img */
export function resolveReferenceStripVideoPosterUrl(
    rawUrl: string,
    displaySrc: string,
    sourceNode?: CanvasNode | null,
): string {
    if (sourceNode?.type === 'video-input') {
        const poster = pickVideoInputNodeReferencePoster(sourceNode);
        if (poster) return poster;
    }
    if (sourceNode?.type === 'input-image') {
        const mediaType = (sourceNode.settings as Record<string, unknown> | undefined)?.mediaType;
        if (mediaType === 'video') {
            const st = (sourceNode.settings || {}) as Record<string, unknown>;
            for (const raw of [
                (sourceNode as { videoPosterUrl?: string }).videoPosterUrl,
                st.videoPosterUrl,
                st[OSS_THUMBNAIL_URL_SETTING_KEY],
            ]) {
                const poster = pickReferenceStripPosterCandidate(typeof raw === 'string' ? raw : '');
                if (poster) return poster;
            }
            const syncThumb = pickReferenceStripPosterCandidate(getCanvasNodeThumbSyncUrl(sourceNode));
            if (syncThumb) return syncThumb;
        }
    }
    if (sourceNode?.type === 'gen-video') {
        const sync = getCanvasGenNodeThumbSyncUrl(sourceNode);
        const poster = pickReferenceStripPosterCandidate(sync);
        if (poster) return poster;
    }
    if (sourceNode?.type === 'preview' && sourceNode.previewType === 'video') {
        for (const raw of [
            (sourceNode as { videoPosterUrl?: string }).videoPosterUrl,
            sourceNode.selectedPreviewImage,
        ]) {
            const poster = pickReferenceStripPosterCandidate(typeof raw === 'string' ? raw : '');
            if (poster) return poster;
        }
    }
    const nodePoster = pickReferenceStripPosterCandidate(
        (sourceNode as { videoPosterUrl?: string } | null | undefined)?.videoPosterUrl ||
            ((sourceNode?.settings as Record<string, unknown> | undefined)?.videoPosterUrl as
                | string
                | undefined),
    );
    if (nodePoster) return nodePoster;
    for (const u of [displaySrc, rawUrl]) {
        const poster = pickReferenceStripPosterCandidate(u);
        if (poster) return poster;
    }
    return '';
}

export function isLikelyAudioReferenceUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (u.startsWith('data:audio/')) return true;
    const lower = u.toLowerCase();
    return (
        lower.includes('.mp3') ||
        lower.includes('.wav') ||
        lower.includes('.ogg') ||
        lower.includes('.m4a') ||
        lower.includes('.aac') ||
        lower.includes('.flac') ||
        lower.includes('.opus') ||
        /\/audio\//i.test(lower) ||
        /\/music\//i.test(lower) ||
        /\/music(?:[/?#]|$)/i.test(lower)
    );
}

/** 参考图条：音频预览用可播放 URL（勿当 <img> 加载） */
export function resolveReferenceStripAudioPlayUrl(
    rawUrl: string,
    displaySrc: string,
    sourceNode?: CanvasNode | null,
): string {
    if (sourceNode?.type === 'gen-music' || sourceNode?.type === 'gen-speech') {
        const fromSettings = String(
            (sourceNode.settings as Record<string, unknown> | undefined)?.audioUrl || '',
        ).trim();
        if (fromSettings) return fromSettings;
        const content = String(sourceNode.content || '').trim();
        if (content) return content;
    }
    if (sourceNode?.type === 'input-image') {
        const mediaType = (sourceNode.settings as Record<string, unknown> | undefined)?.mediaType;
        if (mediaType === 'audio') {
            const local = String(
                (sourceNode.settings as Record<string, unknown> | undefined)?._blobUrl || '',
            ).trim();
            if (local.startsWith('blob:') || local.startsWith('data:audio/')) return local;
            const oss = getInputImageOssRemoteUrl(sourceNode);
            if (oss && isLikelyAudioReferenceUrl(oss)) {
                return normalizeOssPublicHttpUrl(oss) || oss;
            }
        }
    }
    for (const u of [displaySrc, rawUrl]) {
        const t = String(u || '').trim();
        if (!t) continue;
        if (isLikelyAudioReferenceUrl(t) || t.startsWith('blob:')) return t;
    }
    return displaySrc || rawUrl;
}

/** 参考图条：视频预览用可播放 URL（勿用 thumbnails/ 当 <img>，易 404 裂开） */
export function resolveReferenceStripVideoPlayUrl(
    rawUrl: string,
    displaySrc: string,
    sourceNode?: CanvasNode | null,
): string {
    if (isCanvasLocalCacheMode()) {
        const rawAid = resolveConnectedRefAssetId(rawUrl, undefined);
        if (rawAid && shouldPreferLocalConnectedAsset(rawUrl, rawAid)) {
            const sync = pickLocalCacheVideoPlayUrlSync(rawAid);
            if (sync) return sync;
        }
        if (sourceNode) {
            const fromNode = pickLocalCacheVideoPlayUrlFromNode(sourceNode);
            if (fromNode) return fromNode;
        }
    }

    if (sourceNode?.type === 'gen-video') {
        const fromNode = getGenNodeOssVideoPlaybackUrl(sourceNode);
        if (fromNode) return getVideoDisplayUrl(fromNode) || fromNode;
    }
    if (sourceNode?.type === 'input-image') {
        const mediaType = (sourceNode.settings as Record<string, unknown> | undefined)?.mediaType;
        if (mediaType === 'video') {
            const oss =
                pickInputImageOssOriginalUrl(sourceNode) || getInputImageOssRemoteUrl(sourceNode) || '';
            const ossTrim = String(oss).trim();
            if (ossTrim && (isLikelyVideoDisplayUrl(ossTrim) || /\/videos\//i.test(ossTrim))) {
                return normalizeOssPublicHttpUrl(ossTrim) || ossTrim;
            }
            const local = String(
                (sourceNode.settings as Record<string, unknown> | undefined)?._blobUrl || '',
            ).trim();
            if (local.startsWith('blob:') || local.startsWith('data:video/')) return local;
        }
    }
    if (sourceNode?.type === 'video-input') {
        const play = pickVideoInputNodeReferencePlayUrl(sourceNode);
        if (play) return play;
    }
    if (sourceNode?.type === 'preview' && sourceNode.previewType === 'video') {
        const c = String(
            sourceNode.selectedPreviewImage || sourceNode.content || '',
        ).trim();
        if (c) return getVideoDisplayUrl(c) || c;
    }

    for (const u of [displaySrc, rawUrl]) {
        const t = String(u || '').trim();
        if (!t) continue;
        if (isLikelyVideoDisplayUrl(t) || /\/videos\//i.test(t) || t.startsWith('data:video/')) {
            return getVideoDisplayUrl(t) || t;
        }
        if (
            t.startsWith('blob:') &&
            sourceNode?.type === 'input-image' &&
            (sourceNode.settings as Record<string, unknown> | undefined)?.mediaType === 'video'
        ) {
            return getVideoDisplayUrl(t) || t;
        }
        if (/\/thumbnails\//i.test(t) && isOssPublicHttpUrl(t)) {
            const original = resolveGlobalOssThumbnailToOriginalUrl(t);
            if (original && (isLikelyVideoDisplayUrl(original) || /\/videos\//i.test(original))) {
                return normalizeOssPublicHttpUrl(original) || original;
            }
        }
    }
    return getVideoDisplayUrl(displaySrc) || getVideoDisplayUrl(rawUrl) || displaySrc || rawUrl;
}

export function isReferenceStripPosterImage(
    url: string,
    mediaType?: ReferenceStripMediaType,
): boolean {
    if (mediaType === 'audio') return false;
    const u = String(url || '').trim();
    if (!u) return false;
    if (isLikelyAudioReferenceUrl(u)) return false;
    if (mediaType === 'image' || mediaType === undefined) {
        if (u.startsWith('blob:') || u.startsWith('data:image/')) return true;
        if (contentStore.isContentRef(u)) return true;
        if (u.startsWith(LOCAL_ASSET_REF_PREFIX)) return true;
    }
    if (u.startsWith('data:image/')) return true;
    if (/\/images\//i.test(u) || /\/thumbnails\//i.test(u)) return true;
    if (isOssPublicHttpUrl(u) && !isLikelyVideoDisplayUrl(u) && !/\/videos\//i.test(u)) return true;
    return /\.(jpg|jpeg|png|webp|gif|bmp|avif)(\?|#|$)/i.test(u);
}

/**
 * 参考条槽位 React key：用源节点 / 资产身份，不用会变的展示 URL。
 * URL 从 blob → local-asset → OSS 升级时 key 不变，缩略图 DOM 不重建、不闪黑。
 * idx 仅用于同节点多槽消歧（Alt 复制等同图并存）。
 */
export function buildReferenceStripSlotKey(input: {
    idx: number;
    sourceNodeId?: string | null;
    assetId?: string | null;
    materialId?: string | null;
}): string {
    const materialId = String(input.materialId || '').trim();
    if (materialId) return `mat-${materialId}`;
    const sourceNodeId = String(input.sourceNodeId || '').trim();
    if (sourceNodeId) return `ref-src-${sourceNodeId}-${input.idx}`;
    const assetId = String(input.assetId || '').trim();
    if (assetId) return `ref-aid-${assetId}-${input.idx}`;
    return `ref-idx-${input.idx}`;
}
