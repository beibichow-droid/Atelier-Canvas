import type { CanvasNode } from '../../types';
import { collectReferenceUrlsFromSourceNode, isValidReferenceUrl, resolveNodeReferenceAssetId } from '../../utils/resolveNodeReferenceUrl';

export function resolveCanvasBridgeVisionAssets(nodeIds: string[], nodes: CanvasNode[]) {
    const requested = [...new Set(nodeIds.map((id) => String(id).trim()).filter(Boolean))].slice(0, 4);
    const assets: Array<{ nodeId: string; nodeName?: string; url: string; assetId?: string }> = [];
    const unavailableNodeIds: string[] = [];
    for (const nodeId of requested) {
        const node = nodes.find((item) => item.id === nodeId);
        const url = node && ['input-image', 'preview', 'gen-image'].includes(node.type)
            ? collectReferenceUrlsFromSourceNode(node).find(isValidReferenceUrl) : undefined;
        if (!node || !url) { unavailableNodeIds.push(nodeId); continue; }
        assets.push({ nodeId, nodeName: typeof node.nodeName === 'string' ? node.nodeName : undefined,
            url, assetId: resolveNodeReferenceAssetId(node) });
    }
    return { assets, unavailableNodeIds };
}
