import type { CanvasNode, NodeGroup } from '../../types';
import { getGroupFrameBounds, getNodeIdsInsideGroupFrame } from '../../utils/groupHelpers';

export type DragPoint = { x: number; y: number };
export interface GroupDragSnapshot {
    groupId: string;
    nodeIds: string[];
    positions: Map<string, DragPoint>;
    frame: { x: number; y: number; width: number; height: number };
}
export function prepareGroupDrag(groupId: string, groups: NodeGroup[], nodes: CanvasNode[]): GroupDragSnapshot | null {
    const group = groups.find(g => g.id === groupId);
    if (!group) return null;
    const frame = getGroupFrameBounds(group, nodes);
    const nodeIds = [...(group.nodeIds.length ? group.nodeIds : getNodeIdsInsideGroupFrame(group, nodes))];
    const byId = new Map(nodes.map(node => [node.id, node]));
    const positions = new Map<string, DragPoint>();
    for (const id of nodeIds) {
        const node = byId.get(id);
        if (node) positions.set(id, { x: node.x, y: node.y });
    }
    return { groupId, nodeIds, positions, frame };
}
export function groupDragDelta(origin: DragPoint, pointer: DragPoint, zoom: number): DragPoint {
    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return { x: (pointer.x - origin.x) / scale, y: (pointer.y - origin.y) / scale };
}
export function translateGroupDragFrame(snapshot: GroupDragSnapshot, delta: DragPoint) {
    return { ...snapshot.frame, x: snapshot.frame.x + delta.x, y: snapshot.frame.y + delta.y };
}
/** Patch only position fields on the latest document; keep API results and untouched node identities. */
export function applyGroupDragNodes(nodes: CanvasNode[], snapshot: GroupDragSnapshot, delta: DragPoint): CanvasNode[] {
    let changed = false;
    const next = nodes.map(node => {
        const start = snapshot.positions.get(node.id);
        if (!start) return node;
        const x = start.x + delta.x, y = start.y + delta.y;
        if (node.x === x && node.y === y) return node;
        changed = true; return { ...node, x, y };
    });
    return changed ? next : nodes;
}
export function applyGroupDragGroups(groups: NodeGroup[], snapshot: GroupDragSnapshot, delta: DragPoint, now: number) {
    const frame = translateGroupDragFrame(snapshot, delta);
    return groups.map(group => group.id === snapshot.groupId ? {
        ...group, frameX: frame.x, frameY: frame.y, frameWidth: frame.width, frameHeight: frame.height, updatedAt: now,
    } : group);
}
