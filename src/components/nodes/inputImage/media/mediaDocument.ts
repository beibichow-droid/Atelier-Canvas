import type { CanvasNode, Connection } from '../../../../types';
import { collectInputImageOrderAliases, remapDownstreamRefOrder } from '../../../../utils/upstreamInputImageMedia';
import { resolveInputImageUrlForDownstream } from '../../../../utils/globalOssMaterial';

export function mergeMediaPatch(node: CanvasNode, patch: Partial<CanvasNode>): CanvasNode {
    const settings = { ...node.settings, ...patch.settings };
    for (const [key, value] of Object.entries(patch.settings || {})) if (value === undefined) delete settings[key];
    return { ...node, ...patch, settings };
}
/** Source media and downstream reference slots commit together against the latest document. */
export function applyMediaDocumentPatch(
    previous: CanvasNode[], id: string, connections: Connection[],
    project: (node: CanvasNode) => Partial<CanvasNode>,
    additionalAliases: string[] = [], remap = true,
) {
    const index = previous.findIndex(node => node.id === id);
    if (index < 0) return previous;
    const source = previous[index], nextNode = mergeMediaPatch(source, project(source));
    const next = previous.slice(); next[index] = nextNode;
    if (!remap) return next;
    return remapDownstreamRefOrder(id, [...additionalAliases, ...collectInputImageOrderAliases(source)],
        resolveInputImageUrlForDownstream(nextNode), connections, next);
}
export function mediaIdentity(node: CanvasNode) {
    const s = node.settings || {};
    return JSON.stringify([node.id, node.content, node._contentAssetId, s._localCacheAssetId, s._assetId,
        s._ossRemoteUrl, s.mediaRevision, s.mediaType]);
}
