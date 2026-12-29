/**
 * 密集图 1-hop 焦点节点 — 选中/拉线时保留邻居高画质
 */
import type { Connection } from '../types';

export const DENSE_GRAPH_NODE_COUNT_THRESHOLD = 48;
export const DENSE_GRAPH_CONNECTION_COUNT_THRESHOLD = 72;

export function isDenseGraphPolicy(nodeCount: number, connectionCount: number): boolean {
    return (
        nodeCount >= DENSE_GRAPH_NODE_COUNT_THRESHOLD ||
        connectionCount >= DENSE_GRAPH_CONNECTION_COUNT_THRESHOLD
    );
}

export function buildGraphFocusNodeIds(
    seedNodeIds: Set<string>,
    connections: Connection[],
): Set<string> {
    const focus = new Set(seedNodeIds);
    for (const conn of connections) {
        if (seedNodeIds.has(conn.from)) focus.add(conn.to);
        if (seedNodeIds.has(conn.to)) focus.add(conn.from);
    }
    return focus;
}
