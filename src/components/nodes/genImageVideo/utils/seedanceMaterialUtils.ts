import type { CanvasNode, Connection } from '../../../../types';
import { resolveInputImageConnectedAttachment } from '../../../../utils/connectedReferenceStripUtils';
import {
    getGenNodeOssDisplayUrl,
    getGenNodeOssVideoPlaybackUrl,
    getInputImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isOssPublicHttpUrl,
    resolveInputImageUrlForDownstream,
} from '../../../../utils/globalOssMaterial';
import { getCanvasGenNodeThumbSyncUrl } from '../../../../utils/canvasNodeThumbUrl';
import { getGenImageVideoOutputUrlAndAssetId } from '../../../../utils/genNodeOutputUrl';
import { isVideoUrl } from '../../../../utils/image';
import type { SeedanceMaterialItem } from '../types/genImageVideoNodeTypes';

function isPlayableVideoReferenceUrl(url: string | undefined): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    return (
        u.startsWith('blob:') ||
        u.startsWith('data:video/') ||
        isLikelyVideoDisplayUrl(u) ||
        /\/videos\//i.test(u) ||
        isVideoUrl(u)
    );
}

/** 连线视频素材：解析可上传/可播放的原视频 URL（勿用 thumbnails/ 封面或画布缩略图 blob） */
export function resolveSeedanceUpstreamVideoUrl(source: CanvasNode): string {
    if (source.type === 'gen-video') {
        const play = getGenNodeOssVideoPlaybackUrl(source);
        if (play) return play;
        const out = getGenImageVideoOutputUrlAndAssetId(source);
        if (out?.url && isPlayableVideoReferenceUrl(out.url)) return out.url;
        const content = typeof source.content === 'string' ? source.content.trim() : '';
        if (isPlayableVideoReferenceUrl(content)) return content;
        return '';
    }

    if (source.type === 'video-input') {
        const vidAsset = String(
            (source.settings as { seedanceVideoAssetUrl?: string } | undefined)?.seedanceVideoAssetUrl || '',
        ).trim();
        if (isPlayableVideoReferenceUrl(vidAsset)) return vidAsset;
        const content = typeof source.content === 'string' ? source.content.trim() : '';
        if (isPlayableVideoReferenceUrl(content)) return content;
        return '';
    }

    if (source.type === 'preview' && source.previewType === 'video') {
        const candidates = [
            source.selectedPreviewImage,
            ...(Array.isArray(source.previewMjImages) ? source.previewMjImages : []),
            source.content,
        ];
        for (const raw of candidates) {
            const u = String(raw || '').trim();
            if (isPlayableVideoReferenceUrl(u)) return u;
        }
        return '';
    }

    if (source.type === 'rh-app') {
        const gen = source.settings?.generatedImages as Array<{ fullUrl?: string }> | undefined;
        const fromGen = gen?.[0]?.fullUrl;
        if (isPlayableVideoReferenceUrl(fromGen)) return String(fromGen).trim();
        const content = typeof source.content === 'string' ? source.content.trim() : '';
        if (isPlayableVideoReferenceUrl(content)) return content;
        return '';
    }

    if (source.type === 'input-image') {
        const attachment = resolveInputImageConnectedAttachment(source);
        if (attachment?.type === 'video' && attachment.url) return attachment.url;
    }

    return '';
}

/** seedance-conn-{fromId}-{idx}：idx 为当时连线列表下标，删除其它连线后会漂移 */
export function parseSeedanceConnMaterialId(
    materialId: string,
): { fromId: string; idx: number } | null {
    if (!materialId.startsWith('seedance-conn-')) return null;
    const rest = materialId.slice('seedance-conn-'.length);
    const lastDash = rest.lastIndexOf('-');
    if (lastDash <= 0) return null;
    const fromId = rest.slice(0, lastDash);
    const idx = parseInt(rest.slice(lastDash + 1), 10);
    if (!fromId || Number.isNaN(idx)) return null;
    return { fromId, idx };
}

/**
 * 将已有 seedanceMaterials 与当前连线素材对齐：
 * - 保留用户拖拽顺序（含手动上传与连线交错）
 * - 删除连线导致 idx 漂移时，按 fromId 回匹配并采用新 id，避免整段被 append 到末尾
 * - 同一 fromId 只保留一格（重复连线不产生多张缩略图）
 */
export function mergeSeedanceMaterialsWithConnections(
    existing: SeedanceMaterialItem[],
    connected: SeedanceMaterialItem[],
    dismissedIds?: Iterable<string>,
): SeedanceMaterialItem[] {
    const dismissed = new Set(
        [...(dismissedIds || [])].filter((id) => String(id || '').startsWith('seedance-conn-')),
    );
    const dismissedFromIds = new Set(
        [...dismissed]
            .map((id) => parseSeedanceConnMaterialId(id)?.fromId)
            .filter(Boolean) as string[],
    );
    const isDismissed = (m: SeedanceMaterialItem): boolean => {
        if (dismissed.has(m.id)) return true;
        const fromId = parseSeedanceConnMaterialId(m.id)?.fromId;
        return Boolean(fromId && dismissedFromIds.has(fromId));
    };
    // 连线侧先按 fromId 去重，保留首次出现顺序
    const liveConnected: SeedanceMaterialItem[] = [];
    const connectedFromSeen = new Set<string>();
    for (const m of connected) {
        if (isDismissed(m)) continue;
        const fromId = parseSeedanceConnMaterialId(m.id)?.fromId;
        if (fromId) {
            if (connectedFromSeen.has(fromId)) continue;
            connectedFromSeen.add(fromId);
        }
        liveConnected.push(m);
    }
    const connectedById = new Map(liveConnected.map((m) => [m.id, m]));
    const usedIds = new Set<string>();
    const usedFromIds = new Set<string>();
    const next: SeedanceMaterialItem[] = [];

    const takeFresh = (fresh: SeedanceMaterialItem, prev?: SeedanceMaterialItem): void => {
        if (usedIds.has(fresh.id)) return;
        const fromId = parseSeedanceConnMaterialId(fresh.id)?.fromId;
        if (fromId && usedFromIds.has(fromId)) return;
        usedIds.add(fresh.id);
        if (fromId) usedFromIds.add(fromId);
        next.push(
            prev
                ? { ...fresh, type: prev.url === fresh.url ? prev.type : fresh.type }
                : fresh,
        );
    };

    for (const m of existing) {
        if (!m.id.startsWith('seedance-conn-')) {
            next.push(m);
            continue;
        }
        if (isDismissed(m)) continue;

        const meta = parseSeedanceConnMaterialId(m.id);
        if (meta?.fromId && usedFromIds.has(meta.fromId)) continue;

        const exact = connectedById.get(m.id);
        if (exact) {
            takeFresh(exact, m);
            continue;
        }

        // idx 漂移：按 fromId 找回仍在线的素材，保持拖拽后的相对位置
        if (!meta) continue;
        const byFrom = liveConnected.find((c) => {
            if (usedIds.has(c.id)) return false;
            const cm = parseSeedanceConnMaterialId(c.id);
            return cm?.fromId === meta.fromId;
        });
        if (byFrom) takeFresh(byFrom, m);
    }

    for (const m of liveConnected) {
        if (!usedIds.has(m.id)) takeFresh(m);
    }

    return next;
}

/** 从 seedance-conn-{fromId}-{idx} 解析连线来源节点（项目管理重开后 id 可能需回退到 connections 下标） */
export function resolveSeedanceConnSourceNode(
    materialId: string,
    targetNodeId: string,
    connections: Connection[] | undefined,
    nodes: CanvasNode[] | undefined
): CanvasNode | null {
    if (!materialId.startsWith('seedance-conn-') || !nodes?.length) return null;
    const meta = parseSeedanceConnMaterialId(materialId);
    if (!meta) return null;
    const byId = nodes.find((n) => n.id === meta.fromId);
    if (byId) return byId;
    if (!connections?.length) return null;
    const incoming = connections.filter(
        (c) => c.to === targetNodeId && (!c.inputType || c.inputType === 'default')
    );
    const fromConn = incoming[meta.idx]?.from;
    return fromConn ? nodes.find((n) => n.id === fromConn) ?? null : null;
}

/**
 * @ 素材条缩略图展示 URL（与 API 提交分离：仅用于 img/video 预览，避免误用不存在的 OSS images/ 原图链导致裂开）
 */
export function resolveSeedanceMaterialStripDisplayUrl(
    material: SeedanceMaterialItem,
    targetNodeId: string,
    connections: Connection[] | undefined,
    nodes: CanvasNode[] | undefined
): string {
    const raw = String(material.url || '').trim();
    const source = resolveSeedanceConnSourceNode(material.id, targetNodeId, connections, nodes);
    if (material.type === 'video' || source?.type === 'gen-video' || source?.type === 'video-input') {
        if (source) {
            const upstreamVideo = resolveSeedanceUpstreamVideoUrl(source);
            if (upstreamVideo) return upstreamVideo;
        }
        if (isPlayableVideoReferenceUrl(raw)) return raw;
    }
    if (source?.type === 'gen-image') {
        const syncThumb = getCanvasGenNodeThumbSyncUrl(source);
        if (syncThumb) return syncThumb;
        const ossDisplay = getGenNodeOssDisplayUrl(source);
        if (ossDisplay) return ossDisplay;
        const out = getGenImageVideoOutputUrlAndAssetId(source);
        if (out?.url && !out.url.startsWith('local-asset://')) return out.url;
    }
    if (source?.type === 'gen-video') {
        return raw;
    }
    if (source?.type === 'input-image') {
        return getInputImageDisplayUrl(source) || resolveInputImageUrlForDownstream(source) || raw;
    }
    if (raw && isOssPublicHttpUrl(raw) && /\/images\//i.test(raw) && source) {
        const fallback = getGenNodeOssDisplayUrl(source);
        if (fallback) return fallback;
    }
    return raw;
}

/** 从画布上游节点解析原图 assetId（项目管理打开后优先 pm_ 作用域 id，避免误用 gen-video 节点自身 _contentAssetId） */
export function resolveCanvasSourceAssetIdForSeedance(source: CanvasNode): string | undefined {
    const st = (source.settings || {}) as Record<string, unknown>;
    if (source.type === 'gen-image' || source.type === 'gen-video') {
        const out = getGenImageVideoOutputUrlAndAssetId(source);
        if (out?.assetId) return out.assetId;
        if (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) {
            return st._contentAssetId.trim();
        }
        return undefined;
    }
    if (source.type === 'input-image') {
        const top = (source as { _contentAssetId?: string })._contentAssetId;
        const fromSt =
            (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
            (typeof st._assetId === 'string' && st._assetId.trim()) ||
            (typeof top === 'string' && top.trim() ? top : '');
        return fromSt || undefined;
    }
    if (source.type === 'preview') {
        const idx = Math.max(0, Number(st.selectedMjImageIndex ?? 0));
        const previewIds = st._previewMjAssetIds as (string | undefined)[] | undefined;
        const picked = previewIds?.[idx];
        if (typeof picked === 'string' && picked.trim()) return picked.trim();
        const selected = (source as { _selectedImageAssetId?: string })._selectedImageAssetId;
        if (typeof selected === 'string' && selected.trim()) return selected.trim();
        if (typeof (source as { _contentAssetId?: string })._contentAssetId === 'string') {
            return (source as { _contentAssetId?: string })._contentAssetId!.trim();
        }
        return undefined;
    }
    if (source.type === 'rh-app') {
        const gen = st.generatedImages as Array<{ assetId?: string }> | undefined;
        const aid = gen?.[0]?.assetId;
        if (typeof aid === 'string' && aid.trim()) return aid.trim();
    }
    const generic =
        (typeof st._assetId === 'string' && st._assetId.trim()) ||
        (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
        '';
    return generic || undefined;
}
