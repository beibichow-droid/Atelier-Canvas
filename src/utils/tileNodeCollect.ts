import type { CanvasNode, Connection } from '../types';
import { getCanvasIncomingConnections } from '../app/nodeServices/canvasConnectionIndex';
import { resolveInputImageUrlForDownstream } from './globalOssMaterial';
import { getGenImageVideoOutputUrlAndAssetId } from './genNodeOutputUrl';
import {
    clampTileSceneIndex,
    collectTileScenesFromUpstream,
    readTilePersistState,
    type TileScene,
    type TileUpstreamSnapshot,
} from './tileNodeLogic';
import { resolveGlobalOssThumbnailToOriginalUrl, resolveNodeDownloadUrl } from './globalOssMaterial';
import { parseLocalAssetIdFromUrl } from './lightboxDownload';

function incomingSourceIds(connections: Connection[], targetId: string): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const conn of getCanvasIncomingConnections(connections, targetId)) {
        if (conn.inputType && conn.inputType !== 'default') continue;
        const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
        for (const id of sourceIds) {
            if (!id || seen.has(id)) continue;
            seen.add(id);
            ids.push(id);
        }
    }
    return ids;
}

function stringImages(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((url): url is string => typeof url === 'string' && !!url.trim())
        : [];
}

/** 与 getConnectedInputImages 同源解析，再叠加 tileScenes / images[] 优先级 */
function snapshotFromNode(node: CanvasNode): TileUpstreamSnapshot {
    const label = String(node.nodeName || '贴图').trim() || '贴图';
    if (node.type === 'image-tile') {
        return {
            id: node.id,
            label,
            tileScenes: Array.isArray(node.settings?.tileScenes)
                ? (node.settings?.tileScenes as TileScene[])
                : undefined,
            imageUrl: String(node.settings?.imageUrl || node.content || ''),
            thumbnailUrl: String(node.settings?.thumbnailUrl || node.thumbnailUrl || ''),
        };
    }
    if (
        node.type === 'camera-movement' ||
        node.type === 'professional-camera' ||
        node.type === 'text-node' ||
        node.type === 'gen-music' ||
        node.type === 'gen-speech' ||
        node.type === 'video-input'
    ) {
        return { id: node.id, label };
    }

    const settingImages = stringImages(node.settings?.images);
    const previewBatch = Array.isArray(node.previewMjImages) ? node.previewMjImages.filter(Boolean) : [];

    if (node.type === 'preview') {
        return {
            id: node.id,
            label,
            images: settingImages.length ? settingImages : previewBatch.length > 1 ? previewBatch : [],
            imageUrl: String(node.selectedPreviewImage || previewBatch[0] || node.content || ''),
            thumbnailUrl: node.thumbnailUrl,
        };
    }

    if (node.type === 'rh-app') {
        const urls = (node.settings?.generatedImages || [])
            .map((img) => String(img.fullUrl || '').trim())
            .filter(Boolean);
        return {
            id: node.id,
            label,
            images: urls.length ? urls : settingImages,
            imageUrl: urls[0] || node.content || '',
        };
    }

    if (node.type === 'canvas-node') {
        return {
            id: node.id,
            label,
            imageUrl: node.content || (node.settings?.canvasData ? `canvas-node:${node.id}` : ''),
            thumbnailUrl: node.thumbnailUrl,
        };
    }

    if (node.type === 'inpaint-crop' || node.type === 'inpaint-stitch') {
        return {
            id: node.id,
            label,
            images: settingImages,
            imageUrl: String(node.content || ''),
            thumbnailUrl: node.thumbnailUrl,
        };
    }

    let imageUrl = '';
    if (node.type === 'input-image') {
        imageUrl = resolveInputImageUrlForDownstream(node) || '';
    } else if (node.type === 'gen-image') {
        imageUrl = getGenImageVideoOutputUrlAndAssetId(node)?.url || '';
    } else if (node.type === 'gen-video') {
        return { id: node.id, label };
    } else {
        imageUrl = String(node.content || '');
    }

    return {
        id: node.id,
        label,
        images: settingImages.length ? settingImages : previewBatch.length > 1 ? previewBatch : [],
        imageUrl,
        thumbnailUrl: node.thumbnailUrl,
    };
}

export function collectCanvasTileScenes(
    targetId: string,
    nodes: CanvasNode[],
    connections: Connection[],
): { scenes: TileScene[]; incomingCount: number } {
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const sourceIds = incomingSourceIds(connections, targetId);
    const sources = sourceIds
        .map((id) => nodeById.get(id))
        .filter((n): n is CanvasNode => Boolean(n))
        .map(snapshotFromNode);
    return {
        scenes: collectTileScenesFromUpstream(sources),
        incomingCount: sourceIds.length,
    };
}

function pickNodeAssetId(node?: CanvasNode | null): string | undefined {
    if (!node) return undefined;
    const st = (node.settings || {}) as Record<string, unknown>;
    const extra = node as CanvasNode & { _contentAssetId?: string; _selectedImageAssetId?: string };
    const pick = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');
    return (
        pick(st._localCacheAssetId) ||
        pick(st._assetId) ||
        pick(st._contentAssetId) ||
        pick(extra._contentAssetId) ||
        pick(extra._selectedImageAssetId) ||
        undefined
    );
}

/** 当前贴图的画布下载地址：上游节点 OSS/本地原图，禁止用预览缩略图 */
export function resolveTileNodeDownload(
    tileNode: CanvasNode,
    nodes: CanvasNode[],
): { url: string; assetIdHint?: string } | null {
    const persist = readTilePersistState(tileNode.settings, tileNode.content);
    const scene = persist.tileScenes[clampTileSceneIndex(persist.tileSceneIndex, persist.tileScenes.length)];
    const display = String(scene?.url || persist.imageUrl || tileNode.content || '').trim();
    if (!display) return null;
    const source = scene?.sourceNodeId ? nodes.find((item) => item.id === scene.sourceNodeId) : undefined;
    let resolved = resolveNodeDownloadUrl(source || tileNode, display, { mediaType: 'image' });
    let assetIdHint = pickNodeAssetId(source) || pickNodeAssetId(tileNode) || parseLocalAssetIdFromUrl(resolved) || undefined;
    if (source?.type === 'gen-image') {
        const out = getGenImageVideoOutputUrlAndAssetId(source);
        if (out?.assetId) assetIdHint = assetIdHint || out.assetId;
        if (out?.url) {
            const upgraded = resolveGlobalOssThumbnailToOriginalUrl(out.url) || out.url;
            if (!resolved || /\/thumbnails\//i.test(resolved) || resolved.startsWith('blob:')) {
                resolved = upgraded;
            }
        }
    }
    const original = resolveGlobalOssThumbnailToOriginalUrl(resolved) || resolved;
    return {
        url: original,
        assetIdHint: assetIdHint || parseLocalAssetIdFromUrl(original) || undefined,
    };
}
