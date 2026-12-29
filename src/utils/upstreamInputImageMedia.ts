import type { CanvasNode, Connection } from '../types';
import { contentStore } from './contentStore';
import {
    LOCAL_ASSET_REF_PREFIX,
    REF_IMG_ASSET_PREFIX,
} from './connectedReferenceStripUtils';
import { resolveInputImageAssetIdForDownstream } from './editImageHistoryLocalCache';
import {
    getInputImageDisplayUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    resolveInputImageUrlForDownstream,
} from './globalOssMaterial';

const GEN_TYPES_WITH_REF_ORDER = new Set([
    'gen-image',
    'gen-video',
    'generate-character-image',
    'generate-scene-image',
    'generate-character-video',
    'generate-scene-video',
    'storyboard-chart-node',
]);

const DOWNSTREAM_ORDER_ARRAY_KEYS = [
    'inputImageOrder',
    'inputItemOrder',
    'editImageInputImageOrder',
] as const;

const DOWNSTREAM_URL_ARRAY_KEYS = [
    'referenceImages',
    'editImageReferenceImages',
] as const;

/** 收集图片输入节点在下游 order / 参考条里可能出现的全部 URL 别名 */
export function collectInputImageOrderAliases(node: CanvasNode): string[] {
    const st = (node.settings || {}) as Record<string, unknown>;
    const out: string[] = [];
    const push = (raw: unknown) => {
        const u = String(raw || '').trim();
        if (!u || u === 'undefined' || u === 'null') return;
        out.push(u);
    };
    push(node.content);
    try {
        push(resolveInputImageUrlForDownstream(node));
    } catch {
        /* ignore */
    }
    try {
        push(getInputImageDisplayUrl(node));
    } catch {
        /* ignore */
    }
    push(st._blobUrl);
    push(st._localOriginalUrlHint);
    push(st._canvasDisplayPreviewUrl);
    push(st.imageUrl);
    push(st[OSS_REMOTE_URL_SETTING_KEY]);
    push(st[OSS_THUMBNAIL_URL_SETTING_KEY]);
    const assetId = resolveInputImageAssetIdForDownstream(node);
    if (assetId) {
        push(assetId);
        push(`${REF_IMG_ASSET_PREFIX}${assetId}`);
        push(`${LOCAL_ASSET_REF_PREFIX}${assetId}`);
    }
    return [...new Set(out)];
}

function remapUrlList(list: string[] | undefined, aliasSet: Set<string>, newUrl: string): string[] | null {
    if (!Array.isArray(list) || list.length === 0) return null;
    let changed = false;
    const next = list.map((item) => {
        const key = String(item || '').trim();
        if (key && aliasSet.has(key)) {
            changed = true;
            return newUrl;
        }
        return item;
    });
    return changed ? next : null;
}

/**
 * 上游图片输入更换素材后：把下游节点 order / 参考图数组里的旧 URL 原地替换为新 URL，
 * 保留用户拖拽后的槽位，避免清空 order 后回退连线序导致 1↔2。
 */
export function remapDownstreamRefOrder(
    sourceNodeId: string,
    oldAliases: string[],
    newUrl: string,
    connections: Connection[],
    prev: CanvasNode[],
): CanvasNode[] {
    const nextUrl = String(newUrl || '').trim();
    if (!nextUrl) return prev;

    const aliasSet = new Set(
        (oldAliases || []).map((u) => String(u || '').trim()).filter((u) => u && u !== nextUrl),
    );
    if (aliasSet.size === 0) return prev;

    const downstreamTargets = connections
        .filter((c) => c.from === sourceNodeId && (!c.inputType || c.inputType === 'default'))
        .map((c) => c.to);
    if (downstreamTargets.length === 0) return prev;

    const targetSet = new Set(downstreamTargets);

    const next = prev.map((n) => {
            if (!targetSet.has(n.id)) return n;
            const acceptsOrder =
                GEN_TYPES_WITH_REF_ORDER.has(n.type) ||
                n.type === 'text-node' ||
                n.type === 'custom-agent' ||
                n.type === 'input-image';
            if (!acceptsOrder) return n;

            const st = { ...((n.settings || {}) as Record<string, unknown>) };
            let changed = false;

            for (const key of DOWNSTREAM_ORDER_ARRAY_KEYS) {
                const remapped = remapUrlList(st[key] as string[] | undefined, aliasSet, nextUrl);
                if (remapped) {
                    st[key] = remapped;
                    changed = true;
                }
            }

            for (const key of DOWNSTREAM_URL_ARRAY_KEYS) {
                const remapped = remapUrlList(st[key] as string[] | undefined, aliasSet, nextUrl);
                if (remapped) {
                    st[key] = remapped;
                    changed = true;
                }
            }

            const mats = st.seedanceMaterials as Array<{ url?: string; [k: string]: unknown }> | undefined;
            if (Array.isArray(mats) && mats.length > 0) {
                let matsChanged = false;
                const nextMats = mats.map((m) => {
                    const u = String(m?.url || '').trim();
                    if (u && aliasSet.has(u)) {
                        matsChanged = true;
                        return { ...m, url: nextUrl };
                    }
                    return m;
                });
                if (matsChanged) {
                    st.seedanceMaterials = nextMats;
                    changed = true;
                }
            }

            return changed ? { ...n, settings: st } : n;
        });
    return next.some((node, i) => node !== prev[i]) ? next : prev;
}

export function remapDownstreamRefOrderOnUpstreamMediaChange(
    sourceNodeId: string, oldAliases: string[], newUrl: string, connections: Connection[],
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>,
): void {
    setNodes(prev => remapDownstreamRefOrder(sourceNodeId, oldAliases, newUrl, connections, prev));
}

/**
 * @deprecated 换图时不应再清空顺序；保留导出以兼容旧调用，内部改为 no-op。
 * 请使用 remapDownstreamRefOrderOnUpstreamMediaChange。
 */
export function clearDownstreamGenInputImageOrder(
    _sourceNodeId: string,
    _connections: Connection[],
    _setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>,
): void {
    /* no-op: clearing order caused prompt ref strip 1↔2 swaps after replace image */
}

/** 从 content_ref 解析 id，供调用方在 useLazyContent 中失效缓存 */
export function extractContentRefId(content: string | undefined): string | undefined {
    if (!content || !contentStore.isContentRef(content)) return undefined;
    return contentStore.extractId(content);
}
