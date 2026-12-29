import type { Connection } from '../../types';

const indexes = new WeakMap<Connection[], Map<string, readonly Connection[]>>();
const empty: readonly Connection[] = Object.freeze([]);

/** 按原始连线顺序查询入边；数组身份变化时重新派生，不维护第二份可写图。 */
export function getCanvasIncomingConnections(connections: Connection[], nodeId: string): readonly Connection[] {
    let index = indexes.get(connections);
    if (!index) {
        const incoming = new Map<string, Connection[]>();
        for (const connection of connections) {
            const bucket = incoming.get(connection.to);
            if (bucket) bucket.push(connection);
            else incoming.set(connection.to, [connection]);
        }
        index = incoming;
        indexes.set(connections, index);
    }
    return index.get(nodeId) ?? empty;
}

/** 只比较当前节点的有序入边，避免无关连线变化穿透节点 memo。 */
export function haveSameCanvasIncomingConnections(previous: Connection[], next: Connection[], nodeId: string) {
    if (previous === next) return true;
    const a = getCanvasIncomingConnections(previous, nodeId), b = getCanvasIncomingConnections(next, nodeId);
    return a.length === b.length && a.every((edge, index) => {
        const other = b[index];
        if (edge === other) return true;
        if (edge.id !== other.id || edge.from !== other.from ||
            (edge.inputType || 'default') !== (other.inputType || 'default')) return false;
        // 分组引用的成员和顺序决定参考图来源，不能只比较主来源 ID。
        const sources = edge.fromGroupNodeIds?.length ? edge.fromGroupNodeIds : [edge.from];
        const nextSources = other.fromGroupNodeIds?.length ? other.fromGroupNodeIds : [other.from];
        return sources.length === nextSources.length && sources.every((id, i) => id === nextSources[i]);
    });
}
