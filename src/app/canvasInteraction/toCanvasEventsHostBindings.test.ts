import { expect, it, vi } from 'vitest';
import {
    toCanvasEventsDocument,
    toCanvasEventsGroupGestures,
    toCanvasEventsHost,
    toCanvasEventsPointerSession,
    toCanvasEventsViewport,
} from './toCanvasEventsHostBindings';
import type { CanvasEventSelectionBindings } from '../useCanvasEventSelectionBindings';

const view = { x: 8, y: 16, zoom: 1.25 };
const effectiveView = { x: 0, y: 0, zoom: 1 };

it('maps viewport camera to view, not effectiveView', () => {
    const viewport = toCanvasEventsViewport({
        view,
        viewRef: { current: view },
        canvasRef: { current: null },
        mousePosRef: { current: { x: 0, y: 0 } },
        selectionBoxDivRef: { current: null },
        setView: vi.fn(),
        setMousePos: vi.fn(),
        isZoomLocked: true,
        handleNodeDoubleClick: vi.fn(),
    });
    expect(viewport.view).toBe(view);
    expect(viewport.view).not.toBe(effectiveView);
    expect(viewport.isZoomLocked).toBe(true);
    expect('effectiveView' in viewport).toBe(false);
    expect('canvasWorldRef' in viewport).toBe(false);
    expect('isCanvasPanningActive' in viewport).toBe(false);
    expect('nodes' in viewport).toBe(false);
});

it('keeps full connections and visible connections as two lists', () => {
    const connectionsRef = { current: [{ id: 'all' }] as never };
    const visibleConnectionsRef = { current: [{ id: 'vis' }] as never };
    const document = toCanvasEventsDocument({
        nodes: [],
        selectedNodeId: 'n1',
        selectedNodeIds: new Set(['n1']),
        selectedNodeIdsRef: { current: new Set(['n1']) },
        selectedNodeIdRef: { current: 'n1' },
        nodesRef: { current: [] },
        connectingLineRef: { current: null },
        connectingLineReverseRef: { current: null },
        updateConnectingLineDOM: vi.fn(),
        svgContainerRef: { current: null },
        connectionsRef,
        visibleConnectionsRef,
        freezeAllVideos: vi.fn(),
        unfreezeVideos: vi.fn(),
        collectionEndpointsRef: { current: undefined },
        intraGroupConnectionIdsRef: { current: new Set() },
        groupsRef: { current: [] },
        setNodes: vi.fn(),
        setConnections: vi.fn(),
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
        generateId: () => 'id',
    });
    expect(document.connectionsRef).toBe(connectionsRef);
    expect(document.visibleConnectionsRef).toBe(visibleConnectionsRef);
    expect(document.connectionsRef).not.toBe(document.visibleConnectionsRef);
    expect('generate' in document).toBe(false);
    expect('isPanning' in document).toBe(false);
    expect('view' in document).toBe(false);
});

it('uses React isPanning and keeps isSelectingRef as its own live flag', () => {
    const isSelectingRef = { current: true };
    const session = toCanvasEventsPointerSession({
        isSelectingRef,
        multiNodeDragStartPos: { current: null },
        isPanning: true,
        isSelecting: false,
        selectionBox: null,
        dragNodeId: null,
        resizingNodeId: null,
        resizeDirection: null,
        connectingSource: null,
        connectingTarget: null,
        connectingInputType: null,
        multiConnectingSourceIds: null,
        multiConnectingTargetIds: null,
        frameContextMenu: { visible: false, x: 0, y: 0, nodeId: null, frame: null },
        historyContextMenu: { visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null },
        isDraggingGroupRef: { current: false },
        isResizingGroupFrameRef: { current: false },
        isDraggingSelectionBoundsRef: { current: false },
        setIsPanning: vi.fn(),
        setIsDragging: vi.fn(),
        setDragNodeId: vi.fn(),
        setResizingNodeId: vi.fn(),
        setResizeDirection: vi.fn(),
        setIsSelecting: vi.fn(),
        setSelectionBox: vi.fn(),
        setConnectingSource: vi.fn(),
        setConnectingTarget: vi.fn(),
        setConnectingInputType: vi.fn(),
        setMultiConnectingSourceIds: vi.fn(),
        setMultiConnectingTargetIds: vi.fn(),
        setContextMenu: vi.fn(),
        setSelectionContextMenu: vi.fn(),
        setFrameContextMenu: vi.fn(),
        setHistoryContextMenu: vi.fn(),
    });
    expect(session.isPanning).toBe(true);
    expect(session.isSelecting).toBe(false);
    expect(session.isSelectingRef).toBe(isSelectingRef);
    expect(session.isSelectingRef.current).not.toBe(session.isSelecting);
    expect('isCanvasPanningActive' in session).toBe(false);
    expect('canvasViewPanning' in session).toBe(false);
    expect('nodes' in session).toBe(false);
});

it('keeps group-empty drag off the viewport bag', () => {
    const findGroupAtEmptyPoint = vi.fn(() => 'g1');
    const onGroupEmptyAreaPointerDown = vi.fn();
    const gestures = toCanvasEventsGroupGestures({
        findGroupAtEmptyPoint,
        onGroupEmptyAreaPointerDown,
    });
    expect(gestures.findGroupAtEmptyPoint).toBe(findGroupAtEmptyPoint);
    expect(gestures.onGroupEmptyAreaPointerDown).toBe(onGroupEmptyAreaPointerDown);
    expect('view' in gestures).toBe(false);
    expect('isPanning' in gestures).toBe(false);
    expect('onDropNodeOntoGroup' in gestures).toBe(false);
});

const selectionBindings: CanvasEventSelectionBindings = {
    onBoxSelectComplete: vi.fn(),
    onSelectionCleared: vi.fn(),
    onClearGroupSelection: vi.fn(),
    isPointInsideBoxSelection: () => false,
    onBoxSelectionDragStart: vi.fn(),
    onCancelBoxSelectGroupDrag: vi.fn(),
    onForceEndInteraction: vi.fn(),
};

it('assembles one events host: view camera, dual connection lists, live marquee ref, world-ref alias', () => {
    const canvasWorldRef = { current: null };
    const connectionsRef = { current: [{ id: 'all' }] as never };
    const visibleConnectionsRef = { current: [{ id: 'vis' }] as never };
    const isSelectingRef = { current: true };
    const findGroupAtEmptyPoint = vi.fn(() => 'g1');
    const host = toCanvasEventsHost({
        view,
        viewRef: { current: view },
        canvasRef: { current: null },
        mousePosRef: { current: { x: 0, y: 0 } },
        selectionBoxDivRef: { current: null },
        setView: vi.fn(),
        setMousePos: vi.fn(),
        isZoomLocked: true,
        handleNodeDoubleClick: vi.fn(),
        nodes: [],
        selectedNodeId: 'n1',
        selectedNodeIds: new Set(['n1']),
        selectedNodeIdsRef: { current: new Set(['n1']) },
        selectedNodeIdRef: { current: 'n1' },
        nodesRef: { current: [] },
        connectingLineRef: { current: null },
        connectingLineReverseRef: { current: null },
        updateConnectingLineDOM: vi.fn(),
        svgContainerRef: { current: null },
        connectionsRef,
        visibleConnectionsRef,
        freezeAllVideos: vi.fn(),
        unfreezeVideos: vi.fn(),
        collectionEndpointsRef: { current: undefined },
        intraGroupConnectionIdsRef: { current: new Set() },
        groupsRef: { current: [] },
        setNodes: vi.fn(),
        setConnections: vi.fn(),
        setSelectedNodeId: vi.fn(),
        setSelectedNodeIds: vi.fn(),
        setSelectedConnectionId: vi.fn(),
        generateId: () => 'id',
        isSelectingRef,
        multiNodeDragStartPos: { current: null },
        isPanning: true,
        isSelecting: false,
        selectionBox: null,
        dragNodeId: null,
        resizingNodeId: null,
        resizeDirection: null,
        connectingSource: null,
        connectingTarget: null,
        connectingInputType: null,
        multiConnectingSourceIds: null,
        multiConnectingTargetIds: null,
        frameContextMenu: { visible: false, x: 0, y: 0, nodeId: null, frame: null },
        historyContextMenu: { visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null },
        isDraggingGroupRef: { current: false },
        isResizingGroupFrameRef: { current: false },
        isDraggingSelectionBoundsRef: { current: false },
        setIsPanning: vi.fn(),
        setIsDragging: vi.fn(),
        setDragNodeId: vi.fn(),
        setResizingNodeId: vi.fn(),
        setResizeDirection: vi.fn(),
        setIsSelecting: vi.fn(),
        setSelectionBox: vi.fn(),
        setConnectingSource: vi.fn(),
        setConnectingTarget: vi.fn(),
        setConnectingInputType: vi.fn(),
        setMultiConnectingSourceIds: vi.fn(),
        setMultiConnectingTargetIds: vi.fn(),
        setContextMenu: vi.fn(),
        setSelectionContextMenu: vi.fn(),
        setFrameContextMenu: vi.fn(),
        setHistoryContextMenu: vi.fn(),
        findGroupAtEmptyPoint,
        onGroupEmptyAreaPointerDown: vi.fn(),
        canvasWorldRef,
        showCanvasSnap: true,
        effectiveCanvasGridSpacing: 32,
        followDownstreamOnDrag: true,
        setAlignmentGuides: vi.fn(),
        handleDropNodeOntoGroup: vi.fn(),
        dismissCompactRefCanvasPick: vi.fn(),
        compactRefCanvasPickTargetGenNodeId: 'gen-1',
        canvasEventSelectionBindings: selectionBindings,
    });

    expect(host.view).toBe(view);
    expect(host.connectionsRef).toBe(connectionsRef);
    expect(host.visibleConnectionsRef).toBe(visibleConnectionsRef);
    expect(host.connectionsRef).not.toBe(host.visibleConnectionsRef);
    expect(host.isPanning).toBe(true);
    expect(host.isSelectingRef).toBe(isSelectingRef);
    expect(host.isSelectingRef.current).not.toBe(host.isSelecting);
    expect(host.findGroupAtEmptyPoint).toBe(findGroupAtEmptyPoint);
    expect(host.canvasContentRef).toBe(canvasWorldRef);
    expect(host.snapToGrid).toBe(true);
    expect(host.canvasGridSpacing).toBe(32);
    expect(host.compactRefCanvasPickActive).toBe(true);
    expect(host.onClearGroupSelection).toBe(selectionBindings.onClearGroupSelection);
    expect('canvasWorldRef' in host).toBe(false);
    expect('showCanvasSnap' in host).toBe(false);
    expect('effectiveView' in host).toBe(false);
    expect('isCanvasPanningActive' in host).toBe(false);
    expect('generate' in host).toBe(false);
    expect('handleGroupSelect' in host).toBe(false);
    expect('onGroupSelect' in host).toBe(false);
    expect('isChatOpen' in host).toBe(false);
});
