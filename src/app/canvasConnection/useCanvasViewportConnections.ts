import { useMemo } from 'react';
import type { Connection, NodeGroup } from '../../types';
import { shouldMountConnectionForViewport, type ConnectionViewportMountContext } from '../../utils/connectionViewportFilter';
import { shouldCullCanvasOffscreen } from '../canvasNodes/canvasVisibilityHysteresis';
import { isCanvasLocalCacheMode, isCanvasOssDisplayMode } from '../../utils/canvasStorageMode';
import { usePileUnstackWaitingNodeIds } from '../../utils/pileUnstackEdgeStore';
import { filterCanvasDisplayConnections, indexCollapsedGroupMembership, type ConnectionDisplayPolicy } from './connectionDisplayPolicy';

interface Options {
    connections: Connection[];
    groups: NodeGroup[];
    display: Omit<ConnectionDisplayPolicy, 'collapsedMembership'>;
    viewport: ConnectionViewportMountContext;
    layoutSignature: string;
}

/** Document display policy and view culling have separate invalidation boundaries.
 * Pan/zoom/selection never rescan group membership or repeat output merging.
 */
export function useCanvasViewportConnections({ connections, groups, display, viewport, layoutSignature }: Options) {
    const collapsedMembership = useMemo(() => indexCollapsedGroupMembership(groups), [groups]);
    const waitingNodeIds = usePileUnstackWaitingNodeIds();
    const { collectedNodeIds, collectionEndpoints, previewCollapsedOrCompactNodeIds, groupOutputNodeToGroupId } = display;
    const displayConnections = useMemo(() => {
        const visible = filterCanvasDisplayConnections(connections, {
            collectedNodeIds, collectionEndpoints, previewCollapsedOrCompactNodeIds, groupOutputNodeToGroupId, collapsedMembership,
        });
        if (waitingNodeIds.size === 0) return visible;
        return visible.filter((conn) => !waitingNodeIds.has(conn.from) && !waitingNodeIds.has(conn.to));
    }, [connections, collectedNodeIds, collectionEndpoints, previewCollapsedOrCompactNodeIds, groupOutputNodeToGroupId, collapsedMembership, waitingNodeIds]);
    const { view, viewportWidth, viewportHeight, nodesMap, collectionEndpoints: virtualEndpoints, intraGroupConnectionIds,
        selectedConnectionId, selectedNodeId, selectedNodeIds, connectingNodeIds, activeDragNodeIds } = viewport;
    const cullOffscreen = shouldCullCanvasOffscreen(nodesMap.size, {
        connectionCount: connections.length,
        ossMode: isCanvasOssDisplayMode(),
        localCacheMode: isCanvasLocalCacheMode(),
    });
    return useMemo(() => {
        const context = { view, viewportWidth, viewportHeight, nodesMap, collectionEndpoints: virtualEndpoints, intraGroupConnectionIds,
            selectedConnectionId, selectedNodeId, selectedNodeIds, connectingNodeIds, activeDragNodeIds,
            cullOffscreen };
        return displayConnections.filter(conn => shouldMountConnectionForViewport(conn, context));
    }, [displayConnections, view, viewportWidth, viewportHeight, nodesMap, virtualEndpoints, intraGroupConnectionIds,
        selectedConnectionId, selectedNodeId, selectedNodeIds, connectingNodeIds, activeDragNodeIds, layoutSignature, cullOffscreen]);
}
