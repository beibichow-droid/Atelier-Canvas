import type { AtMentionImageAssetItem } from '../components/nodes/genImageVideo/types/genImageVideoNodeTypes';
import type { CanvasNode } from '../types';
import { getGenImageVideoOutputUrlAndAssetId } from './genNodeOutputUrl';
import { isVideoUrl } from './image';
import { getCanvasNodeThumbSyncUrl } from './canvasNodeThumbUrl';

function readInputImageUrl(node: CanvasNode): string {
    const fromContent = typeof node.content === 'string' ? node.content.trim() : '';
    const fromSettings = (node.settings as Record<string, unknown> | undefined)?.imageUrl;
    return fromContent || (typeof fromSettings === 'string' ? fromSettings.trim() : '');
}

function readCanvasAssetId(node: CanvasNode): string | undefined {
    const fromNode = (node as unknown as { _contentAssetId?: string })._contentAssetId;
    if (typeof fromNode === 'string' && fromNode.trim()) return fromNode.trim();
    const fromSettings = (node.settings as Record<string, unknown> | undefined)?._assetId;
    if (typeof fromSettings === 'string' && fromSettings.trim()) return fromSettings.trim();
    const fromContentAsset = (node.settings as Record<string, unknown> | undefined)?._contentAssetId;
    if (typeof fromContentAsset === 'string' && fromContentAsset.trim()) return fromContentAsset.trim();
    return undefined;
}

/** 画布图片 / AI 绘画 / AI 视频 → @ 素材库「从画布上选择」 */
export function collectCanvasAtMentionItems(nodes: CanvasNode[]): AtMentionImageAssetItem[] {
    const items: AtMentionImageAssetItem[] = [];
    for (const n of nodes) {
        if (n.type === 'input-image') {
            const imageUrl = readInputImageUrl(n);
            if (!imageUrl) continue;
            const isVideo =
                (n.settings as Record<string, unknown> | undefined)?.mediaType === 'video' ||
                isVideoUrl(imageUrl);
            items.push({
                id: `canvas-${n.id}`,
                name: n.nodeName || (isVideo ? '画布视频' : '画布图片'),
                category: '从画布上选择',
                thumbnailUrl: getCanvasNodeThumbSyncUrl(n) || imageUrl,
                fromCanvas: true,
                sourceCanvasNodeId: n.id,
                canvasAssetId: readCanvasAssetId(n),
                canvasImageUrl: imageUrl,
                canvasSourceUrl: String(n.settings?._codexSourceUrl || n.settings?._ossRemoteUrl || '').trim() || undefined,
                canvasSourceNodeType: 'input-image',
                canvasMediaKind: isVideo ? 'video' : 'image',
            });
            continue;
        }
        if (n.type === 'gen-image' || n.type === 'gen-video') {
            const resolved = getGenImageVideoOutputUrlAndAssetId(n);
            if (!resolved?.url) continue;
            const asVideo = n.type === 'gen-video' || isVideoUrl(resolved.url);
            items.push({
                id: `canvas-${n.id}`,
                name:
                    n.nodeName ||
                    (n.type === 'gen-video' ? '画布 AI 视频' : '画布 AI 绘画'),
                category: '从画布上选择',
                thumbnailUrl: getCanvasNodeThumbSyncUrl(n) || resolved.url,
                fromCanvas: true,
                sourceCanvasNodeId: n.id,
                canvasAssetId: resolved.assetId || readCanvasAssetId(n),
                canvasImageUrl: resolved.url,
                canvasSourceNodeType: n.type === 'gen-image' ? 'gen-image' : 'gen-video',
                canvasMediaKind: asVideo ? 'video' : 'image',
            });
        }
    }
    return items;
}
