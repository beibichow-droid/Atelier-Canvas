import type { CanvasNode } from '../../types';
import type { AssetDropPayload, Point } from './assetDropTypes';

export function delegatesHistoryToStoryboard(
    payload: AssetDropPayload, targetNodeId: string | null, world: Point, nodes: CanvasNode[],
    position: (id: string, fallback: Point) => Point = (_id, fallback) => fallback,
) {
    if (payload.type !== 'history-item') return false;
    return nodes.some(node => {
        if (node.type !== 'storyboard-node') return false;
        if (node.id === targetNodeId) return true;
        const origin = position(node.id, node);
        return world.x >= origin.x && world.x <= origin.x + node.width && world.y >= origin.y && world.y <= origin.y + node.height;
    });
}
