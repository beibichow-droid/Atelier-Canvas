import type { Connection } from '../types';

/**
 * 将 dirty 集合沿连线方向传播到所有下游节点（多跳 BFS）。
 * 用于替代全局 dataVersion 广播：仅上游变更影响的子图需要刷新。
 */
export function propagateDirtyToDownstream(
    dirtyIds: Set<string>,
    connections: Connection[],
): void {
    if (dirtyIds.size === 0) return;
    propagateWithIndex(dirtyIds, buildOutgoingIndex(connections));
}

export function buildOutgoingIndex(connections: readonly Connection[]): ReadonlyMap<string, readonly string[]> {
    // 一次构建出边索引，避免 BFS 每访问一个节点都重新扫描全部 connections。
    // Agent 顺序线只表达执行次序，不属于数据依赖，继续保持原有排除语义。
    const outgoingByNodeId = new Map<string, string[]>();
    for (const conn of connections) {
        if (conn.inputType === 'agent_sequence') continue;
        const outgoing = outgoingByNodeId.get(conn.from);
        if (outgoing) outgoing.push(conn.to);
        else outgoingByNodeId.set(conn.from, [conn.to]);
    }
    return outgoingByNodeId;
}

export function propagateWithIndex(dirtyIds: Set<string>, outgoingByNodeId: ReadonlyMap<string, readonly string[]>): void {
    const queue: string[] = [...dirtyIds];
    let head = 0;
    while (head < queue.length) {
        const fromId = queue[head++];
        const outgoing = outgoingByNodeId.get(fromId);
        if (!outgoing) continue;
        for (const toId of outgoing) {
            if (!dirtyIds.has(toId)) {
                dirtyIds.add(toId);
                queue.push(toId);
            }
        }
    }
}

/**
 * One committed canvas owns one cache. Connections follow the existing immutable-array
 * contract; replacing that array invalidates the index. No module-global retention.
 */
export function createDirtyGraphPropagator() {
    let indexedConnections: readonly Connection[] | undefined;
    let outgoing: ReadonlyMap<string, readonly string[]> | undefined;
    return (dirtyIds: Set<string>, connections: readonly Connection[]): void => {
        if (indexedConnections !== connections) {
            indexedConnections = connections;
            outgoing = undefined;
        }
        if (dirtyIds.size === 0) return;
        outgoing ??= buildOutgoingIndex(connections);
        propagateWithIndex(dirtyIds, outgoing);
    };
}
