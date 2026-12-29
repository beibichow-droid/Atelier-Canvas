import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { resolveUniqueHistoryItemNodeName } from '../../utils/historyNodeNaming';
import type { MediaDrop, MediaSendRequest } from './mediaSendTypes';

/** Preserve preview batch layout (320x280, 100px gutters, 2/3 columns), not drag-drop sizing. */
export function buildMediaSendNodes(request: MediaSendRequest, drops: MediaDrop[], ids: string[], previous: CanvasNode[]) {
    const count = drops.length, cols = count <= 4 ? 2 : 3, rows = Math.ceil(count / cols);
    const width = 320, height = 280, strideX = 420, strideY = 380;
    const startX = request.world.x - (count === 1 ? width : cols * strideX - 100) / 2;
    const startY = request.world.y - (count === 1 ? height : rows * strideY - 100) / 2;
    const added: CanvasNode[] = [];
    drops.forEach((drop, index) => {
        const existing = [...previous, ...added];
        const node = createNode(ids[index], 'input-image', startX + index % cols * strideX, startY + Math.floor(index / cols) * strideY, undefined, undefined, existing);
        node.content = drop.content; node.width = width; node.height = height;
        node.settings = { ...node.settings, ...drop.settings, mediaType: drop.mediaType };
        const source = drop.history ?? request.history;
        if (source) {
            node.nodeName = resolveUniqueHistoryItemNodeName(source, existing, previous);
            if (source.prompt) node.prompt = source.prompt;
        }
        const assetId = String(drop.settings._localCacheAssetId || drop.settings._assetId || '').trim();
        if (assetId) node._contentAssetId = assetId;
        if (source?.photoCraftProjectAssetId) {
            node.settings.photoCraftProjectAssetId = source.photoCraftProjectAssetId;
            if (source.photoCraftCloudProject) node.settings.photoCraftCloudProject = source.photoCraftCloudProject;
            node.settings.photoCraftPreviewAssetId = assetId;
            node.settings.photoCraftPreviewUrl = drop.content;
        }
        if (drop.videoPosterUrl) node.videoPosterUrl = drop.videoPosterUrl;
        added.push(node);
    });
    return added;
}
