import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import { commitWorkflowAppend } from '../projectLifecycle/commitWorkflowAppend';

export const PROJECT_INSERT_GAP = 80;

export type PreparedProjectInsert = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
};

export type ProjectInsertCommitPorts = {
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
};

/** Place to the right of the live canvas. Empty canvas keeps the original 80,80 gap; do not use workflow +20. */
export function projectInsertOffset(live: CanvasNode[]) {
    if (!live.length) return { x: PROJECT_INSERT_GAP, y: PROJECT_INSERT_GAP };
    const right = Math.max(...live.map((node) => node.x + (node.width ?? 200)));
    return { x: right + PROJECT_INSERT_GAP, y: 0 };
}

/** Remap IDs against the source graph. Offset uses the current document, not the snapshot taken before IO. */
export function prepareProjectInsertPlacement(
    source: PreparedProjectInsert,
    generateId: () => string,
    live: CanvasNode[],
): PreparedProjectInsert {
    const offset = projectInsertOffset(live);
    const idMap = new Map<string, string>();
    source.nodes.forEach((node) => idMap.set(node.id, generateId()));
    const now = Date.now();
    const nodes = source.nodes.map((node) => ({
        ...node,
        id: idMap.get(node.id) ?? node.id,
        x: node.x + offset.x,
        y: node.y + offset.y,
        _nodeUpdateTime: now,
    }));
    const connections = source.connections
        .filter((conn) => idMap.has(conn.from) && idMap.has(conn.to))
        .map((conn) => ({
            ...conn,
            id: generateId(),
            from: idMap.get(conn.from) ?? conn.from,
            to: idMap.get(conn.to) ?? conn.to,
        }));
    const groups = source.groups.map((group) => {
        const nodeIds = (group.nodeIds || []).filter((id) => idMap.has(id)).map((id) => idMap.get(id) ?? id);
        const next: NodeGroup = { ...group, id: generateId(), nodeIds };
        if (group.collapsedX != null) next.collapsedX = group.collapsedX + offset.x;
        if (group.collapsedY != null) next.collapsedY = group.collapsedY + offset.y;
        return next;
    }).filter((group) => group.nodeIds.length > 0);
    return { nodes, connections, groups };
}

/** Same-document append. Never replace, clear, rewrite the clean baseline, or touch view/history/project identity. */
export function commitProjectInsert(
    data: PreparedProjectInsert,
    ports: ProjectInsertCommitPorts,
    isCurrent: () => boolean,
) {
    if (!data.nodes.length || !isCurrent()) return false;
    commitWorkflowAppend(data, ports, isCurrent);
    return isCurrent();
}
