import { useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type { CanvasViewportSize } from '../useCanvasInteractionController';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { getActiveNodeDragIds } from '../../utils/canvasDragState';
import { ENABLE_STATIC_CONNECTIONS_CANVAS } from '../../config/canvasConnectionFeatures';
import { shouldDisableQiaodoumayiEdgeGradient } from '../../components/Canvas/ConnectionsLayerDirect';
import { useTaskActiveConnectionIds } from '../../hooks/useTaskActiveConnectionIds';
import { useCanvasViewportConnections } from './useCanvasViewportConnections';
import { useCanvasConnectionGeometryRefresh } from './useCanvasConnectionGeometryRefresh';
import { useConnectionFlowRetention } from './useConnectionFlowRetention';
import { useCanvasConnectionRenderPlan } from './useCanvasConnectionRenderPlan';

export function resolveActiveDragNodeIds(
    liveNodeIds: ReadonlySet<string>,
    dragNodeId: string | null,
    selectedNodeIds: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
    // Prefer the live ref set as-is so React dragNodeId catching up does not allocate
    // a new Set and invalidate connection mount memos on the arm frame.
    if (liveNodeIds.size > 0) return liveNodeIds;
    if (!dragNodeId) return undefined;
    if (selectedNodeIds.size > 1 && selectedNodeIds.has(dragNodeId)) return selectedNodeIds;
    return new Set([dragNodeId]);
}

export function sameActiveDragNodeIds(
    previous: ReadonlySet<string> | undefined,
    next: ReadonlySet<string> | undefined,
): boolean {
    if (previous === next) return true;
    if (!previous || !next || previous.size !== next.size) return false;
    for (const id of next) {
        if (!previous.has(id)) return false;
    }
    return true;
}

interface Options {
    connections: Connection[];
    groups: NodeGroup[];
    collectedNodeIds: ReadonlySet<string>;
    collectionEndpoints: CollectionEndpoints;
    groupOutputNodeToGroupId: Map<string, string>;
    previewCollapsedOrCompactNodeIds: ReadonlySet<string>;
    nodesVisibilityView: ViewState;
    canvasInnerViewport: CanvasViewportSize;
    nodesGeometryMap: Map<string, CanvasNode>;
    mergedConnectionEndpoints: CollectionEndpoints;
    intraGroupConnectionIds: ReadonlySet<string>;
    selectedConnectionId: string | null;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    connectingNodeIds: Set<string>;
    dragNodeId: string | null;
    nodesLayoutSignature: string;
    nodesMap: Map<string, CanvasNode>;
    enableGenerationConnectionFlow: boolean;
    generationDocument: GenerationDocumentSession;
    denseMediaOverviewActive: boolean;
    hideConnections: boolean;
    showAllCanvasConnections: boolean;
    showBoxSelectBounds: boolean;
    visibleConnectionsRef: MutableRefObject<Connection[]>;
    svgContainerRef: MutableRefObject<SVGSVGElement | null>;
    viewRef: MutableRefObject<ViewState>;
    collectionEndpointsRef: MutableRefObject<CollectionEndpoints>;
    connectionsRef: MutableRefObject<Connection[]>;
    intraGroupConnectionIdsRef: MutableRefObject<ReadonlySet<string>>;
}

/** 视口裁剪、挂载预算和直接 DOM 几何刷新共用同一份连线呈现计划。 */
export function useCanvasConnectionPresentation({
    connections,
    groups,
    collectedNodeIds,
    collectionEndpoints,
    groupOutputNodeToGroupId,
    previewCollapsedOrCompactNodeIds,
    nodesVisibilityView,
    canvasInnerViewport,
    nodesGeometryMap,
    mergedConnectionEndpoints,
    intraGroupConnectionIds,
    selectedConnectionId,
    selectedNodeId,
    selectedNodeIds,
    connectingNodeIds,
    dragNodeId,
    nodesLayoutSignature,
    nodesMap,
    enableGenerationConnectionFlow,
    generationDocument,
    denseMediaOverviewActive,
    hideConnections,
    showAllCanvasConnections,
    showBoxSelectBounds,
    visibleConnectionsRef,
    svgContainerRef,
    viewRef,
    collectionEndpointsRef,
    connectionsRef,
    intraGroupConnectionIdsRef,
}: Options) {
    const [dragMountVersion, setDragMountVersion] = useState(0);
    const activeDragNodeIdsRef = useRef<ReadonlySet<string> | undefined>(undefined);
    const activeDragNodeIds = useMemo(() => {
        const next = resolveActiveDragNodeIds(getActiveNodeDragIds(), dragNodeId, selectedNodeIds);
        if (sameActiveDragNodeIds(activeDragNodeIdsRef.current, next)) {
            return activeDragNodeIdsRef.current;
        }
        activeDragNodeIdsRef.current = next;
        return next;
    }, [dragNodeId, selectedNodeIds, dragMountVersion]);
    const canvasDependencyConnections = useMemo(
        () => connections.filter((connection) => connection.inputType !== 'agent_sequence'),
        [connections],
    );
    const viewportConnections = useCanvasViewportConnections({
        connections: canvasDependencyConnections,
        groups,
        display: {
            collectedNodeIds,
            collectionEndpoints,
            groupOutputNodeToGroupId,
            previewCollapsedOrCompactNodeIds,
        },
        viewport: {
            view: nodesVisibilityView,
            viewportWidth: canvasInnerViewport.width,
            viewportHeight: canvasInnerViewport.height,
            nodesMap: nodesGeometryMap,
            collectionEndpoints: mergedConnectionEndpoints,
            intraGroupConnectionIds,
            selectedConnectionId,
            selectedNodeId,
            selectedNodeIds,
            connectingNodeIds,
            activeDragNodeIds,
        },
        layoutSignature: nodesLayoutSignature,
    });
    const flowEnabled = ENABLE_STATIC_CONNECTIONS_CANVAS
        && enableGenerationConnectionFlow
        && !shouldDisableQiaodoumayiEdgeGradient(nodesMap.size, nodesVisibilityView.zoom);
    const taskActiveConnectionIds = useTaskActiveConnectionIds(viewportConnections, nodesMap, flowEnabled);
    const retainedFlowConnectionIds = useConnectionFlowRetention({
        document: generationDocument,
        connections: canvasDependencyConnections,
        activeIds: taskActiveConnectionIds,
        enabled: flowEnabled,
    });
    const connectionRenderPlan = useCanvasConnectionRenderPlan({
        viewportConnections,
        selectedNodeId,
        selectedNodeIds,
        selectedConnectionId,
        connectingNodeIds,
        activeDragNodeIds,
        denseOverview: denseMediaOverviewActive,
        intraGroupConnectionIds,
        taskActiveConnectionIds,
        retainedFlowConnectionIds,
        hideConnections,
        showAllConnections: showAllCanvasConnections,
        showBoxSelectBounds,
        staticCanvasEnabled: ENABLE_STATIC_CONNECTIONS_CANVAS,
        nodesGeometryMap,
        collectionEndpoints: mergedConnectionEndpoints,
    });
    visibleConnectionsRef.current = connectionRenderPlan.visibleConnections;

    useCanvasConnectionGeometryRefresh({
        connections,
        nodesGeometryMap,
        visibleConnectionLayoutSignature: connectionRenderPlan.visibleConnectionLayoutSignature,
        mergedConnectionEndpoints,
        intraGroupConnectionIds,
        forceStraightConnectionIds: connectionRenderPlan.forceStraightConnectionIds,
        showAllCanvasConnections,
        visibleConnectionsRef,
        svgContainerRef,
        viewRef,
        collectionEndpointsRef,
        connectionsRef,
        intraGroupConnectionIdsRef,
    });

    return {
        connectionRenderPlan,
        canvasDependencyConnections,
        setDragMountVersion,
    };
}
