import { useMemo, useRef } from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import { getVisibleConnectionsLayoutSignature } from '../../components/Canvas/ConnectionsLayerDirect';
import { applyDenseConnectionMountPlan, type ConnectionRenderTier } from '../../utils/connectionDensitySimplify';
import { collectHighlightConnectionIds, collectStaticConnectionIds } from '../../utils/staticConnectionClassify';

export type CanvasConnectionRenderPlan = {
    visibleConnections: Connection[];
    canvasVisualConnections: Connection[];
    boxSelectStraightConnectionIds: Set<string>;
    highlightConnectionIds: Set<string>;
    forceStraightConnectionIds: Set<string>;
    staticConnectionIds: Set<string>;
    staticConnections: Connection[];
    connectionRenderTierById: Map<string, ConnectionRenderTier>;
    visibleConnectionLayoutSignature: string;
    flowConnectionIds: ReadonlySet<string>;
};

interface Options {
    viewportConnections: Connection[];
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    connectingNodeIds: Set<string>;
    activeDragNodeIds?: ReadonlySet<string>;
    denseOverview: boolean;
    intraGroupConnectionIds: ReadonlySet<string>;
    taskActiveConnectionIds: ReadonlySet<string>;
    retainedFlowConnectionIds: ReadonlySet<string>;
    hideConnections: boolean;
    showAllConnections: boolean;
    showBoxSelectBounds: boolean;
    staticCanvasEnabled: boolean;
    nodesGeometryMap: Map<string, CanvasNode>;
    collectionEndpoints: CollectionEndpoints;
}

/** Viewport culling precedes this projection. SVG mounting and Canvas visuals keep separate budgets. */
export function useCanvasConnectionRenderPlan({
    viewportConnections, selectedNodeId, selectedNodeIds, selectedConnectionId, connectingNodeIds,
    activeDragNodeIds, denseOverview, intraGroupConnectionIds, taskActiveConnectionIds,
    retainedFlowConnectionIds, hideConnections, showAllConnections,
    showBoxSelectBounds, staticCanvasEnabled, nodesGeometryMap, collectionEndpoints,
}: Options): CanvasConnectionRenderPlan {
    const frozenMountIdsRef = useRef<ReadonlySet<string>>(new Set());
    const hasIdleMountSnapshotRef = useRef(false);
    const isDragging = (activeDragNodeIds?.size ?? 0) > 0;
    const mountPlan = useMemo(() => {
        if (hideConnections) {
            const focusIds = new Set([...selectedNodeIds, ...connectingNodeIds, ...(activeDragNodeIds ?? [])]);
            if (selectedNodeId) focusIds.add(selectedNodeId);
            return viewportConnections.filter(connection => focusIds.has(connection.from) || focusIds.has(connection.to))
                .map(connection => ({ connection, tier: 'detail' as const }));
        }
        // 单选节点时不再收缩为该节点的入/出线：其余连线始终显示，选中端点线由高亮区分。
        return applyDenseConnectionMountPlan(viewportConnections, {
            selectedNodeId, selectedNodeIds, selectedConnectionId, connectingNodeIds, activeDragNodeIds,
            denseOverview, intraGroupConnectionIds, taskActiveConnectionIds: retainedFlowConnectionIds,
            freezeMountedIds: isDragging && hasIdleMountSnapshotRef.current
                ? frozenMountIdsRef.current
                : undefined,
        });
    }, [viewportConnections, selectedNodeId, selectedNodeIds, selectedConnectionId, connectingNodeIds,
        activeDragNodeIds, isDragging, denseOverview, intraGroupConnectionIds, retainedFlowConnectionIds,
        hideConnections]);
    if (!isDragging) {
        frozenMountIdsRef.current = new Set(mountPlan.map((item) => item.connection.id));
        hasIdleMountSnapshotRef.current = true;
    }

    const visibleConnections = useMemo(() => mountPlan.map(item => item.connection), [mountPlan]);
    const canvasVisualConnections = !showAllConnections
        ? visibleConnections
        : viewportConnections;
    const boxSelectStraightConnectionIds = useMemo(() => {
        if (!showBoxSelectBounds || selectedNodeIds.size < 2) return new Set<string>();
        return new Set(visibleConnections.filter(connection => selectedNodeIds.has(connection.from) && selectedNodeIds.has(connection.to))
            .map(connection => connection.id));
    }, [showBoxSelectBounds, selectedNodeIds, visibleConnections]);
    // 框选停住后保持贝塞尔，和 OSS 一样。直线只在多节点拖动时临时使用。
    const selectionDragging = (activeDragNodeIds?.size ?? 0) > 1;
    const forceStraightConnectionIds = useMemo(
        () => (showAllConnections || !selectionDragging) ? new Set<string>() : boxSelectStraightConnectionIds,
        [showAllConnections, selectionDragging, boxSelectStraightConnectionIds],
    );
    const staticConnectionIds = useMemo(() => hideConnections ? new Set<string>() : collectStaticConnectionIds(canvasVisualConnections, {
        selectedConnectionId, selectedNodeId, selectedNodeIds, boxSelectStraightConnectionIds,
        draggedNodeIds: activeDragNodeIds, taskActiveConnectionIds,
        intraGroupConnectionIds: showAllConnections ? undefined : intraGroupConnectionIds,
    }, staticCanvasEnabled), [hideConnections, canvasVisualConnections, selectedConnectionId, selectedNodeId, selectedNodeIds,
        boxSelectStraightConnectionIds, activeDragNodeIds, taskActiveConnectionIds, showAllConnections, intraGroupConnectionIds, staticCanvasEnabled]);
    const staticConnections = useMemo(() => canvasVisualConnections.filter(connection => staticConnectionIds.has(connection.id)),
        [canvasVisualConnections, staticConnectionIds]);
    const highlightConnectionIds = useMemo(() => collectHighlightConnectionIds(staticConnections, {
        selectedNodeId, selectedNodeIds, boxSelectStraightConnectionIds,
    }), [staticConnections, selectedNodeId, selectedNodeIds, boxSelectStraightConnectionIds]);
    const connectionRenderTierById = useMemo(() => new Map<string, ConnectionRenderTier>(mountPlan.map(item => [item.connection.id, item.tier])),
        [mountPlan]);
    const visibleConnectionLayoutSignature = useMemo(() => getVisibleConnectionsLayoutSignature(
        visibleConnections, nodesGeometryMap, collectionEndpoints, intraGroupConnectionIds),
    [visibleConnections, nodesGeometryMap, collectionEndpoints, intraGroupConnectionIds]);

    return {
        visibleConnections,
        canvasVisualConnections,
        boxSelectStraightConnectionIds,
        highlightConnectionIds,
        forceStraightConnectionIds,
        staticConnectionIds,
        staticConnections,
        connectionRenderTierById,
        visibleConnectionLayoutSignature,
        flowConnectionIds: retainedFlowConnectionIds,
    };
}
