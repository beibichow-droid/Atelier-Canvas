import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type {
    CanvasNode,
    Connection,
    HistoryItem,
    NodeGroup,
    ViewState,
    ContextMenuState,
} from '../../types';
import type { CanvasConnectingInputType } from '../canvasConnection/useCanvasConnectionSession';
import { toCanvasEventsHostAliases } from './toCanvasEventsHostAliases';

type SelectionBox = { startX: number; startY: number; endX: number; endY: number };
type ResizeDirection = {
    horizontal: 'left' | 'right' | 'none';
    vertical: 'top' | 'bottom' | 'none';
};
type FrameContextMenuState = {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
    frame: { url: string; time: number } | null;
};
type HistoryContextMenuState = {
    visible: boolean;
    x: number;
    y: number;
    worldX: number;
    worldY: number;
    item: HistoryItem | null;
};
type SelectionContextMenuState = { visible: boolean; x: number; y: number };
type MultiNodeDragStart = {
    nodes: Map<string, { x: number; y: number }>;
};

export type CanvasEventsViewport = {
    view: ViewState;
    viewRef: MutableRefObject<ViewState>;
    canvasRef: MutableRefObject<HTMLDivElement | null>;
    mousePosRef: MutableRefObject<{ x: number; y: number }>;
    selectionBoxDivRef: MutableRefObject<HTMLDivElement | null>;
    setView: Dispatch<SetStateAction<ViewState>>;
    setMousePos: Dispatch<SetStateAction<{ x: number; y: number }>>;
    isZoomLocked: boolean;
    handleNodeDoubleClick: (nodePosition: {
        id: string;
        type: string;
        content?: string;
        settings?: Record<string, unknown>;
    }) => void;
};

export type CanvasEventsDocument = {
    nodes: CanvasNode[];
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    selectedNodeIdRef: MutableRefObject<string | null>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    connectingLineRef: MutableRefObject<SVGGElement | null>;
    connectingLineReverseRef: MutableRefObject<SVGGElement | null>;
    updateConnectingLineDOM: (
        groupEl: SVGGElement | null,
        fromX: number,
        fromY: number,
        toX: number,
        toY: number,
    ) => void;
    svgContainerRef: MutableRefObject<SVGSVGElement | null>;
    connectionsRef: MutableRefObject<Connection[]>;
    visibleConnectionsRef: MutableRefObject<Connection[]>;
    freezeAllVideos: () => void;
    unfreezeVideos: () => void;
    collectionEndpointsRef: MutableRefObject<CollectionEndpoints | undefined>;
    intraGroupConnectionIdsRef: MutableRefObject<ReadonlySet<string>>;
    groupsRef: MutableRefObject<NodeGroup[]>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    generateId: () => string;
};

export type CanvasEventsPointerSession = {
    isSelectingRef: MutableRefObject<boolean>;
    multiNodeDragStartPos: MutableRefObject<MultiNodeDragStart | null>;
    isPanning: boolean;
    isSelecting: boolean;
    selectionBox: SelectionBox | null;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    resizeDirection: ResizeDirection | null;
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: CanvasConnectingInputType | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    frameContextMenu: FrameContextMenuState;
    historyContextMenu: HistoryContextMenuState;
    isDraggingGroupRef: MutableRefObject<boolean>;
    isResizingGroupFrameRef: MutableRefObject<boolean>;
    isDraggingSelectionBoundsRef: MutableRefObject<boolean>;
    setIsPanning: Dispatch<SetStateAction<boolean>>;
    setIsDragging: Dispatch<SetStateAction<boolean>>;
    setDragNodeId: Dispatch<SetStateAction<string | null>>;
    setResizingNodeId: Dispatch<SetStateAction<string | null>>;
    setResizeDirection: Dispatch<SetStateAction<ResizeDirection | null>>;
    setIsSelecting: Dispatch<SetStateAction<boolean>>;
    setSelectionBox: Dispatch<SetStateAction<SelectionBox | null>>;
    setConnectingSource: Dispatch<SetStateAction<string | null>>;
    setConnectingTarget: Dispatch<SetStateAction<string | null>>;
    setConnectingInputType: Dispatch<SetStateAction<CanvasConnectingInputType | null>>;
    setMultiConnectingSourceIds: Dispatch<SetStateAction<string[] | null>>;
    setMultiConnectingTargetIds: Dispatch<SetStateAction<string[] | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState>>;
    setSelectionContextMenu: Dispatch<SetStateAction<SelectionContextMenuState>>;
    setFrameContextMenu: Dispatch<SetStateAction<FrameContextMenuState>>;
    setHistoryContextMenu: Dispatch<SetStateAction<HistoryContextMenuState>>;
};

export type CanvasEventsGroupGestures = {
    findGroupAtEmptyPoint: (worldX: number, worldY: number) => string | null;
    onGroupEmptyAreaPointerDown: (groupId: string, clientX: number, clientY: number) => void;
};

/** Camera + stage shell. Uses React `view`, not effectiveView. */
export function toCanvasEventsViewport(params: CanvasEventsViewport): CanvasEventsViewport {
    return params;
}

/**
 * Graph document + live wire SVG. Visible connections stay a separate list
 * from the full document connectionsRef.
 */
export function toCanvasEventsDocument(params: CanvasEventsDocument): CanvasEventsDocument {
    return params;
}

/**
 * Pointer session owned by useCanvasEvents.
 * isPanning is React isPanning, not isCanvasPanningActive.
 * isSelectingRef is the live gesture flag; do not derive it from isSelecting here.
 */
export function toCanvasEventsPointerSession(
    params: CanvasEventsPointerSession,
): CanvasEventsPointerSession {
    return params;
}

/** Group-empty hit and drag start. Not viewport pan and not world chrome. */
export function toCanvasEventsGroupGestures(
    params: CanvasEventsGroupGestures,
): CanvasEventsGroupGestures {
    return params;
}

export type CanvasEventsHostInput = CanvasEventsViewport &
    CanvasEventsDocument &
    CanvasEventsPointerSession &
    CanvasEventsGroupGestures &
    Parameters<typeof toCanvasEventsHostAliases>[0];

/**
 * Single App host: viewport + document + pointer session + group-empty + aliases.
 * Identity bags stay typed slots; flushSync / force-end stay in useCanvasEvents.
 * Picks keys so App names (canvasWorldRef, showCanvasSnap) do not leak into the hook.
 */
export function toCanvasEventsHost(p: CanvasEventsHostInput) {
    return {
        ...toCanvasEventsViewport({
            view: p.view,
            viewRef: p.viewRef,
            canvasRef: p.canvasRef,
            mousePosRef: p.mousePosRef,
            selectionBoxDivRef: p.selectionBoxDivRef,
            setView: p.setView,
            setMousePos: p.setMousePos,
            isZoomLocked: p.isZoomLocked,
            handleNodeDoubleClick: p.handleNodeDoubleClick,
        }),
        ...toCanvasEventsDocument({
            nodes: p.nodes,
            selectedNodeId: p.selectedNodeId,
            selectedNodeIds: p.selectedNodeIds,
            selectedNodeIdsRef: p.selectedNodeIdsRef,
            selectedNodeIdRef: p.selectedNodeIdRef,
            nodesRef: p.nodesRef,
            connectingLineRef: p.connectingLineRef,
            connectingLineReverseRef: p.connectingLineReverseRef,
            updateConnectingLineDOM: p.updateConnectingLineDOM,
            svgContainerRef: p.svgContainerRef,
            connectionsRef: p.connectionsRef,
            visibleConnectionsRef: p.visibleConnectionsRef,
            freezeAllVideos: p.freezeAllVideos,
            unfreezeVideos: p.unfreezeVideos,
            collectionEndpointsRef: p.collectionEndpointsRef,
            intraGroupConnectionIdsRef: p.intraGroupConnectionIdsRef,
            groupsRef: p.groupsRef,
            setNodes: p.setNodes,
            setConnections: p.setConnections,
            setSelectedNodeId: p.setSelectedNodeId,
            setSelectedNodeIds: p.setSelectedNodeIds,
            setSelectedConnectionId: p.setSelectedConnectionId,
            generateId: p.generateId,
        }),
        ...toCanvasEventsPointerSession({
            isSelectingRef: p.isSelectingRef,
            multiNodeDragStartPos: p.multiNodeDragStartPos,
            isPanning: p.isPanning,
            isSelecting: p.isSelecting,
            selectionBox: p.selectionBox,
            dragNodeId: p.dragNodeId,
            resizingNodeId: p.resizingNodeId,
            resizeDirection: p.resizeDirection,
            connectingSource: p.connectingSource,
            connectingTarget: p.connectingTarget,
            connectingInputType: p.connectingInputType,
            multiConnectingSourceIds: p.multiConnectingSourceIds,
            multiConnectingTargetIds: p.multiConnectingTargetIds,
            frameContextMenu: p.frameContextMenu,
            historyContextMenu: p.historyContextMenu,
            isDraggingGroupRef: p.isDraggingGroupRef,
            isResizingGroupFrameRef: p.isResizingGroupFrameRef,
            isDraggingSelectionBoundsRef: p.isDraggingSelectionBoundsRef,
            setIsPanning: p.setIsPanning,
            setIsDragging: p.setIsDragging,
            setDragNodeId: p.setDragNodeId,
            setResizingNodeId: p.setResizingNodeId,
            setResizeDirection: p.setResizeDirection,
            setIsSelecting: p.setIsSelecting,
            setSelectionBox: p.setSelectionBox,
            setConnectingSource: p.setConnectingSource,
            setConnectingTarget: p.setConnectingTarget,
            setConnectingInputType: p.setConnectingInputType,
            setMultiConnectingSourceIds: p.setMultiConnectingSourceIds,
            setMultiConnectingTargetIds: p.setMultiConnectingTargetIds,
            setContextMenu: p.setContextMenu,
            setSelectionContextMenu: p.setSelectionContextMenu,
            setFrameContextMenu: p.setFrameContextMenu,
            setHistoryContextMenu: p.setHistoryContextMenu,
        }),
        ...toCanvasEventsGroupGestures({
            findGroupAtEmptyPoint: p.findGroupAtEmptyPoint,
            onGroupEmptyAreaPointerDown: p.onGroupEmptyAreaPointerDown,
        }),
        ...toCanvasEventsHostAliases({
            canvasWorldRef: p.canvasWorldRef,
            showCanvasSnap: p.showCanvasSnap,
            showAlignmentGuides: p.showAlignmentGuides,
            effectiveCanvasGridSpacing: p.effectiveCanvasGridSpacing,
            followDownstreamOnDrag: p.followDownstreamOnDrag,
            setAlignmentGuides: p.setAlignmentGuides,
            handleDropNodeOntoGroup: p.handleDropNodeOntoGroup,
            dismissCompactRefCanvasPick: p.dismissCompactRefCanvasPick,
            compactRefCanvasPickTargetGenNodeId: p.compactRefCanvasPickTargetGenNodeId,
            canvasEventSelectionBindings: p.canvasEventSelectionBindings,
        }),
    };
}
