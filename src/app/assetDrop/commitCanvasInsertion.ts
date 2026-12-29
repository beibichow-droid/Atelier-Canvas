import type { CanvasNode } from '../../types';
import { getCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import { mergeLiveCanvasNode, sameCanvasMediaIdentity } from '../mergeLiveCanvasNode';
import type { AssetDropBindings, AssetInsertion } from './assetDropTypes';

type Ports = Pick<AssetDropBindings, 'setNodes' | 'setSelectedNodeId' | 'setSelectedNodeIds'>;
/** Shared document commit boundary for drops and preview batches. No IO/IDs/selection side effects in the node updater. */
export function commitCanvasInsertion(
    ports: Ports, current: () => boolean, ids: string[],
    build: (previous: CanvasNode[]) => CanvasNode[], selection: AssetInsertion['selection'],
) {
    if (!ids.length || !current()) return false;
    ports.setNodes(previous => current() ? [...previous, ...build(previous)] : previous);
    if (selection !== 'unchanged') ports.setSelectedNodeId(previous => current() ? ids[0] : previous);
    if (selection === 'replace') ports.setSelectedNodeIds(previous => current() ? new Set(ids) : previous);
    return current();
}

/** Keep the live frame; only untouched media fields come from the async resolve. */
export function mergeResolvedDropNode(existing: CanvasNode, built: CanvasNode, original?: CanvasNode): CanvasNode {
    const drag = getCanvasNodeDragLivePosition(existing.id);
    const live = drag ? { ...existing, x: drag.x, y: drag.y } : existing;
    if (!original) {
        return { ...built, x: live.x, y: live.y, ...(drag ? { width: existing.width, height: existing.height } : {}) };
    }
    if (live.type !== built.type || !sameCanvasMediaIdentity(live, original)) return live;
    const merged = mergeLiveCanvasNode(original, built, live);
    const width = drag || !Object.is(live.width, original.width) ? live.width : built.width;
    const height = drag || !Object.is(live.height, original.height) ? live.height : built.height;
    return merged.width === width && merged.height === height ? merged : { ...merged, width, height };
}

/** Patch an optimistic node in place; append if the updater replays against a document that never saw it. */
export function commitCanvasNodeReplace(
    ports: Pick<AssetDropBindings, 'setNodes'>, current: () => boolean, id: string,
    build: (previous: CanvasNode[]) => CanvasNode, original?: CanvasNode,
) {
    if (!current()) return false;
    ports.setNodes(previous => {
        if (!current()) return previous;
        const next = build(previous);
        const index = previous.findIndex(node => node.id === id);
        if (index < 0) return [...previous, next];
        const merged = mergeResolvedDropNode(previous[index], next, original);
        if (merged === previous[index]) return previous;
        const result = previous.slice();
        result[index] = merged;
        return result;
    });
    return current();
}
