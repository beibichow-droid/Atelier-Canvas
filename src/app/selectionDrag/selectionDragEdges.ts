import {
    beginGroupEdgeDrag, updateEdgesForGroupDrag, finalizeGroupEdgeDrag, restoreCurvedConnectionPaths,
    markDragRelatedConnectionGroups, clearDragRelatedConnectionGroups, updateNodePositionCache,
} from '../../hooks/useEdgeSystem';
import type { SelectionDragBindings } from './selectionDragTypes';
import type { DragPoint, DragPositions } from './selectionDragGeometry';

export function createSelectionDragEdges(ids: Set<string>, anchors: DragPositions, read: () => SelectionDragBindings) {
    return {
        begin() {
            const r = read(), connections = r.getConnections?.() ?? [], svg = r.svgContainerRef?.current ?? null;
            if (!connections.length) return;
            markDragRelatedConnectionGroups(ids, connections, svg);
            anchors.forEach((point, id) => updateNodePositionCache(id, point.x, point.y));
            beginGroupEdgeDrag(ids, connections, svg, r.collectionEndpointsRef?.current, r.intraGroupConnectionIdsRef?.current,
                { zoom: r.viewRef.current.zoom || 1, startPositions: anchors });
        },
        paint(delta: DragPoint) {
            const r = read(), connections = r.getConnections?.() ?? [];
            if (connections.length && r.svgContainerRef?.current) updateEdgesForGroupDrag(
                connections, r.viewRef.current, r.svgContainerRef.current, delta, r.collectionEndpointsRef?.current,
            );
        },
        finish(positions: DragPositions, restoreInternal: boolean) {
            const r = read(), connections = r.getConnections?.() ?? [], svg = r.svgContainerRef?.current ?? null;
            positions.forEach((point, id) => updateNodePositionCache(id, point.x, point.y));
            finalizeGroupEdgeDrag(connections, r.viewRef.current, svg, r.collectionEndpointsRef?.current, r.intraGroupConnectionIdsRef?.current);
            if (restoreInternal) {
                const internal = new Set(connections.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(edge => edge.id));
                restoreCurvedConnectionPaths(connections, r.viewRef.current, svg, r.collectionEndpointsRef?.current,
                    undefined, r.intraGroupConnectionIdsRef?.current, internal);
            }
        },
        clear() { clearDragRelatedConnectionGroups(read().svgContainerRef?.current ?? null); },
    };
}
