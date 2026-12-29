/**
 * 展开组内连线展示逻辑（与组外合并单线逻辑分离）
 *
 * - 组内互连：始终逐条走节点真实端口（贝塞尔），不做蜘蛛网合并
 * - 组外连线：由 filterConnectionsForGroupDisplay 合并为单线 + 组框虚拟端点
 */
import type { CanvasNode, Connection, NodeGroup } from '../types';
import type { CollectionEndpoints } from '../hooks/useEdgeSystem';
import { buildExpandedGroupNodeToGroupIdMap } from './groupHelpers';

/** 单组内互连数量阈值（密集图框选减半仍用；组内展示已不合并） */
export const INTRA_GROUP_CONNECTION_SPIDER_WEB_THRESHOLD = 12;

type EndpointPair = {
    output: { x: number; y: number };
    input: { x: number; y: number };
};

/** 是否为展开组内节点互连（两端同属一组且未折叠收纳） */
export function isIntraExpandedGroupConnection(
    conn: Connection,
    expandedGroupNodeToGroupId: Map<string, string>,
): boolean {
    const toGroupId = expandedGroupNodeToGroupId.get(conn.to);
    if (!toGroupId) return false;
    const fromGroupId = conn.fromGroupId || expandedGroupNodeToGroupId.get(conn.from);
    return !!fromGroupId && fromGroupId === toGroupId;
}

/**
 * 展开组连线展示过滤：
 * - 组内互连：一律逐条保留（打组后组内连线必须可见，不做蜘蛛网合并）
 * - 组外连线：同组多成员连同一目标时合并为单线 + 组框虚拟端点
 */
export function filterConnectionsForGroupDisplay(
    connections: Connection[],
    expandedGroupNodeToGroupId: Map<string, string>,
): Connection[] {
    const outgoingMergeSeen = new Set<string>();
    const incomingMergeSeen = new Set<string>();

    return connections.filter((conn) => {
        const fromGroupId = conn.fromGroupId || expandedGroupNodeToGroupId.get(conn.from);
        const toGroupId = expandedGroupNodeToGroupId.get(conn.to);

        // 组内互连：两端同属一组，一律逐条展示，不做合并/减挂载
        if (fromGroupId && fromGroupId === toGroupId) return true;

        const inputType = conn.inputType || 'default';
        if (fromGroupId) {
            const mergeKey = `out|${fromGroupId}|${conn.to}|${inputType}`;
            if (outgoingMergeSeen.has(mergeKey)) return false;
            outgoingMergeSeen.add(mergeKey);
        }
        if (toGroupId) {
            const mergeKey = `in|${conn.from}|${toGroupId}|${inputType}`;
            if (incomingMergeSeen.has(mergeKey)) return false;
            incomingMergeSeen.add(mergeKey);
        }
        return true;
    });
}

/**
 * 预计算组内互连 id：凡展开组内互连一律走节点真实端口，
 * 并保证组内连线不被密集稀疏/静态下沉隐藏。
 */
export function buildIntraExpandedGroupConnectionIdSet(
    connections: Connection[],
    groups: NodeGroup[],
    nodes: CanvasNode[],
): Set<string> {
    const expandedGroupNodeToGroupId = buildExpandedGroupNodeToGroupIdMap(groups, nodes);
    const ids = new Set<string>();
    for (const conn of connections) {
        if (isIntraExpandedGroupConnection(conn, expandedGroupNodeToGroupId)) {
            ids.add(conn.id);
        }
    }
    return ids;
}

/** 两端是否共享同一组框/收纳虚拟端点对（同组内节点） */
export function shareSameVirtualEndpointPair(
    fromEp: EndpointPair | undefined,
    toEp: EndpointPair | undefined,
): boolean {
    if (!fromEp || !toEp) return false;
    return (
        fromEp.output.x === toEp.output.x &&
        fromEp.output.y === toEp.output.y &&
        fromEp.input.x === toEp.input.x &&
        fromEp.input.y === toEp.input.y
    );
}

/**
 * 是否允许对该连线使用组框/收纳虚拟端点。
 * - 组内互连（id 集合 / 同端点对）：禁止，避免左右中点连成横穿组框的假直线
 * - 组对外 / 组↔组：允许
 */
export function shouldUseGroupFrameEndpointForConnection(
    conn: Connection,
    intraGroupConnectionIds: ReadonlySet<string> | undefined,
    endpoints?: CollectionEndpoints,
): boolean {
    if (intraGroupConnectionIds?.has(conn.id)) return false;
    // 安全网：两端落在同一虚拟端点对上 = 同组互连，即使未进 id 集合也不走虚拟端点
    if (endpoints && shareSameVirtualEndpointPair(endpoints.get(conn.from), endpoints.get(conn.to))) {
        return false;
    }
    return true;
}

export function getConnectionVirtualEndpoint(
    conn: Connection,
    nodeId: string,
    endpoints: CollectionEndpoints | undefined,
    intraGroupConnectionIds: ReadonlySet<string> | undefined,
    side: 'output' | 'input',
): { x: number; y: number } | undefined {
    if (!shouldUseGroupFrameEndpointForConnection(conn, intraGroupConnectionIds, endpoints)) {
        return undefined;
    }
    const ep = endpoints?.get(nodeId);
    return side === 'output' ? ep?.output : ep?.input;
}
