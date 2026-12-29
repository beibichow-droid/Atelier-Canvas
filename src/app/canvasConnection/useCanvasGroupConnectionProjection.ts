import { useEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import {
    buildExpandedGroupNodeToGroupIdMap,
    buildGroupFrameConnectionEndpoints,
    buildGroupOutputNodeToGroupIdMap,
    compactExpandedGroupOutputConnections,
    getCollapsedGroupCardHalfExtents,
    getGroupOutputConnectAnchor,
    resolveGroupIdForMultiConnect,
    syncExpandedGroupOutputConnectionSources,
} from '../../utils/groupHelpers';
import { buildIntraExpandedGroupConnectionIdSet } from '../../utils/groupIntraConnectionDisplay';

export function buildCollectionConnectionEndpoints(
    groups: NodeGroup[],
    nodes: CanvasNode[],
): CollectionEndpoints {
    const endpoints: CollectionEndpoints = new Map();
    for (const group of groups) {
        if (!group.collapsed || group.collapsedX == null || group.collapsedY == null) continue;
        const { halfWidth } = getCollapsedGroupCardHalfExtents(group, nodes);
        const output = getGroupOutputConnectAnchor(group, nodes);
        const input = { x: group.collapsedX - halfWidth, y: group.collapsedY };
        for (const nodeId of group.nodeIds) endpoints.set(nodeId, { output, input });
    }
    return endpoints;
}

interface Options {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    connections: Connection[];
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    multiConnectingSourceIds: string[] | null;
}

/** 统一派生分组端点与组内连线集合，根组件只消费稳定的画布呈现模型。 */
export function useCanvasGroupConnectionProjection({
    groups,
    nodes,
    connections,
    setConnections,
    multiConnectingSourceIds,
}: Options) {
    const collectionEndpoints = useMemo(
        () => buildCollectionConnectionEndpoints(groups, nodes),
        [groups, nodes],
    );
    const groupFrameEndpoints = useMemo(
        () => buildGroupFrameConnectionEndpoints(groups, nodes),
        [groups, nodes],
    );
    const groupOutputNodeToGroupId = useMemo(
        () => buildGroupOutputNodeToGroupIdMap(groups, nodes),
        [groups, nodes],
    );
    const expandedGroupNodeToGroupId = useMemo(
        () => buildExpandedGroupNodeToGroupIdMap(groups, nodes),
        [groups, nodes],
    );

    useEffect(() => {
        setConnections((previous) => {
            // 只压缩展开打组的出边。折叠叠卡走展示层合并，不得改写/合并原边，否则展开会丢线。
            const compacted = expandedGroupNodeToGroupId.size > 0
                ? compactExpandedGroupOutputConnections(previous, expandedGroupNodeToGroupId)
                : previous;
            const synced = syncExpandedGroupOutputConnectionSources(compacted, groups, nodes);
            return synced === previous ? previous : synced;
        });
    }, [expandedGroupNodeToGroupId, groups, nodes, setConnections]);

    const mergedConnectionEndpoints = useMemo(() => {
        const endpoints = new Map(collectionEndpoints);
        groupFrameEndpoints.forEach((endpoint, nodeId) => {
            if (!endpoints.has(nodeId)) endpoints.set(nodeId, endpoint);
        });
        return endpoints;
    }, [collectionEndpoints, groupFrameEndpoints]);
    const collectionEndpointsRef = useRef<CollectionEndpoints>(mergedConnectionEndpoints);
    collectionEndpointsRef.current = mergedConnectionEndpoints;

    const intraGroupConnectionIds = useMemo(
        () => buildIntraExpandedGroupConnectionIdSet(connections, groups, nodes),
        [connections, groups, nodes],
    );
    const intraGroupConnectionIdsRef = useRef<ReadonlySet<string>>(intraGroupConnectionIds);
    intraGroupConnectionIdsRef.current = intraGroupConnectionIds;

    const connectingGroupOutputId = useMemo(
        () => resolveGroupIdForMultiConnect(multiConnectingSourceIds, groups, nodes),
        [multiConnectingSourceIds, groups, nodes],
    );

    return {
        collectionEndpoints,
        groupOutputNodeToGroupId,
        expandedGroupNodeToGroupId,
        mergedConnectionEndpoints,
        collectionEndpointsRef,
        intraGroupConnectionIds,
        intraGroupConnectionIdsRef,
        connectingGroupOutputId,
    };
}
