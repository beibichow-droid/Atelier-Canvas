import type { CanvasNode } from '../../types';
import { isProgressOnlyNodeChange, isPromptOnlyNodeChange } from '../../utils/nodesStructuralVersion';

/** Committed document snapshots only. Selection/connection updates reuse the live-node index. */
export function createNodeDirtyTracker() {
    let previousNodes: readonly CanvasNode[] | undefined;
    const byId = new Map<string, CanvasNode>();
    let liveIds = new Set<string>();
    return (nodes: readonly CanvasNode[], dirty: Set<string>, downstream: Set<string>): ReadonlySet<string> => {
        if (previousNodes === nodes) return liveIds;
        if (!previousNodes) {
            for (const node of nodes) byId.set(node.id, node);
            liveIds = new Set(byId.keys());
            previousNodes = nodes;
            return liveIds;
        }
        const currentIds = new Set<string>();
        for (const node of nodes) {
            currentIds.add(node.id);
            const previous = byId.get(node.id);
            if (previous === node) continue;
            byId.set(node.id, node);
            if (previous && isProgressOnlyNodeChange(previous, node)) continue;
            dirty.add(node.id);
            if (!previous || !isPromptOnlyNodeChange(previous, node)) downstream.add(node.id);
        }
        for (const id of byId.keys()) {
            if (!currentIds.has(id)) {
                dirty.add(id);
                downstream.add(id);
                byId.delete(id);
            }
        }
        previousNodes = nodes;
        liveIds = currentIds;
        return liveIds;
    };
}
