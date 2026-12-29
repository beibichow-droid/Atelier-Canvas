import type { CanvasNode, Connection, ViewState } from '../../types';
import { beginGroupEdgeDrag, finalizeGroupEdgeDrag, restoreCurvedConnectionPaths, updateEdgesForGroupDrag, updateNodePositionCache, type CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type { GroupDragSnapshot, DragPoint } from './groupDragGeometry';

export interface GroupDragEdgeView {
    view: ViewState;
    svg: SVGSVGElement | null;
    endpoints: CollectionEndpoints;
    intraGroupIds: ReadonlySet<string>;
    nodes: CanvasNode[];
    connections: Connection[];
}
export function createGroupDragEdges(snapshot: GroupDragSnapshot, connections: Connection[], read: () => GroupDragEdgeView) {
    return {
        begin() {
            if (!connections.length) return;
            for (const [id, pos] of snapshot.positions) updateNodePositionCache(id, pos.x, pos.y);
            const r = read();
            beginGroupEdgeDrag(snapshot.nodeIds, connections, r.svg, r.endpoints, r.intraGroupIds, { zoom: r.view.zoom, startPositions: snapshot.positions });
        },
        move(delta: DragPoint) {
            const r = read();
            if (connections.length && r.svg) updateEdgesForGroupDrag(connections, r.view, r.svg, delta, r.endpoints);
        },
        finish(delta: DragPoint, current: boolean) {
            const r = read();
            if (!current) {
                for (const node of r.nodes) updateNodePositionCache(node.id, node.x, node.y);
                finalizeGroupEdgeDrag(r.connections, r.view, r.svg, r.endpoints, r.intraGroupIds);
                return;
            }
            // Cancel and final unpainted movement both need the matching endpoint cache.
            for (const [id, start] of snapshot.positions) updateNodePositionCache(id, start.x + delta.x, start.y + delta.y);
            finalizeGroupEdgeDrag(connections, r.view, r.svg, r.endpoints, r.intraGroupIds);
        },
        restore(current: boolean) {
            const r = read();
            restoreCurvedConnectionPaths(current ? connections : r.connections, r.view, r.svg, r.endpoints, undefined, r.intraGroupIds);
        },
    };
}
