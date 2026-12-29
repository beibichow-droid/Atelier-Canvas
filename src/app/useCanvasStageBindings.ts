import {
    useCallback,
    useMemo,
    type MouseEventHandler,
    type PointerEvent,
} from 'react';
import type {
    CanvasStageEventHandlers,
    CanvasStageVisualState,
} from '../components/Canvas/CanvasStage';
import { notifyCanvasInteractionEnded, resetCanvasInteracting } from '../utils/canvasDragState';
import { setHoveredGroupId } from '../utils/hoveredGroupStore';
import {
    resolveCanvasStageVisualState,
    type UseCanvasStageBindingsOptions,
} from './canvasStage/toCanvasStageBindings';
import {
    hoverablePointer,
    shouldHonorCanvasStageMouseLeave,
} from './canvasInteraction/canvasPointerKind';
import {
    isCanvasStageConnectionDropMenuOpen,
    isCanvasStageDoodlePenDown,
    isCanvasStageLeaveNodeDragging,
    isCanvasStageLeavePanning,
    isCanvasStageLeaveWireActive,
    shouldCancelWireOnStageLeave,
    shouldEndNodeDragOnStageLeave,
    shouldIdleResetOnStageLeave,
} from './canvasStage/canvasStageLeavePolicy';
import { isAnyCanvasTouchGestureActive } from '../utils/canvasTouchTarget';

export type { UseCanvasStageBindingsOptions } from './canvasStage/toCanvasStageBindings';

export interface CanvasStageBindings {
    eventHandlers: CanvasStageEventHandlers;
    visualState: CanvasStageVisualState;
}

/** Adapts App interaction state to the stable CanvasStage surface contract. */
export function useCanvasStageBindings({
    activeTool,
    doodleSubTool,
    lastPenPointerDownAtRef,
    handleCanvasMouseDown,
    handleCanvasMouseMove,
    handleCanvasMouseUp,
    handleCanvasMouseUpEvent,
    handleCanvasDoubleClick,
    handleBackgroundClick,
    handleCanvasContextMenu,
    finishEditingProjectName,
    skipCanvasTextClearOnClickRef,
    editingCanvasTextId,
    setEditingCanvasTextId,
    setSelectedCanvasTextId,
    setDoodleEraserHudPos,
    connectingSource,
    connectingTarget,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    contextMenu,
    cancelConnectingWireState,
    dragNodeId,
    dragNodeIdRef,
    isPanning,
    isPanningRef,
    setIsPanning,
    setIsDragging,
    setDragNodeId,
    setResizingNodeId,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMultiConnectingSourceIds,
    setMultiConnectingTargetIds,
    multiNodeDragStartPos,
    setEmptyStateDismissed,
    compactReferencePick,
    focusEditPick,
    referencePickActive,
    viewportTransforming,
    deferredCanvasPanning,
    localCacheMode,
    canvasTextDragging,
    denseMediaOverview,
    denseMediaMicro,
    boxSelectMulti,
    zoomClassName,
}: UseCanvasStageBindingsOptions): CanvasStageBindings {
    const onPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
        if (!isCanvasStageDoodlePenDown(activeTool, event.pointerType)) return;
        lastPenPointerDownAtRef.current = Date.now();
        event.preventDefault();
        event.stopPropagation();
        handleCanvasMouseDown(event as unknown as Parameters<MouseEventHandler<HTMLDivElement>>[0]);
    }, [activeTool, handleCanvasMouseDown, lastPenPointerDownAtRef]);

    const onClick = useCallback<MouseEventHandler<HTMLDivElement>>((event) => {
        finishEditingProjectName();
        if (skipCanvasTextClearOnClickRef.current) {
            skipCanvasTextClearOnClickRef.current = false;
        } else {
            setSelectedCanvasTextId(null);
            if (editingCanvasTextId) setEditingCanvasTextId(null);
        }
        handleBackgroundClick(event);
    }, [
        editingCanvasTextId,
        finishEditingProjectName,
        handleBackgroundClick,
        setEditingCanvasTextId,
        setSelectedCanvasTextId,
        skipCanvasTextClearOnClickRef,
    ]);

    const onMouseLeave = useCallback<MouseEventHandler<HTMLDivElement>>((event) => {
        setDoodleEraserHudPos(null);
        setHoveredGroupId(null);
        const honorLeave = shouldHonorCanvasStageMouseLeave({
            hoverable: hoverablePointer(),
            touchGestureActive: isAnyCanvasTouchGestureActive(),
        });
        const connectionActive = isCanvasStageLeaveWireActive({
            connectingSource,
            connectingTarget,
            multiConnectingSourceIds,
            multiConnectingTargetIds,
        });
        const connectionDropMenuOpen = isCanvasStageConnectionDropMenuOpen(contextMenu);

        if (shouldCancelWireOnStageLeave(connectionActive, connectionDropMenuOpen, honorLeave)) {
            cancelConnectingWireState();
        }

        const nodeDragging = isCanvasStageLeaveNodeDragging(dragNodeId, dragNodeIdRef.current);
        const actuallyPanning = isCanvasStageLeavePanning(isPanning, isPanningRef.current);
        if (shouldEndNodeDragOnStageLeave(nodeDragging, event.buttons, honorLeave)) handleCanvasMouseUp();

        if (honorLeave && shouldIdleResetOnStageLeave({ connectionActive, nodeDragging, actuallyPanning })) {
            setIsPanning(false);
            isPanningRef.current = false;
            setIsDragging(false);
            setDragNodeId(null);
            dragNodeIdRef.current = null;
            setResizingNodeId(null);
            setConnectingSource(null);
            setConnectingTarget(null);
            setConnectingInputType(null);
            setMultiConnectingSourceIds(null);
            setMultiConnectingTargetIds(null);
            multiNodeDragStartPos.current = null;
            resetCanvasInteracting();
            document.body.classList.remove('canvas-node-dragging');
            notifyCanvasInteractionEnded();
        }
    }, [
        cancelConnectingWireState,
        connectingSource,
        connectingTarget,
        contextMenu,
        dragNodeId,
        dragNodeIdRef,
        handleCanvasMouseUp,
        isPanning,
        isPanningRef,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
        multiNodeDragStartPos,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setDoodleEraserHudPos,
        setDragNodeId,
        setIsDragging,
        setIsPanning,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        setResizingNodeId,
    ]);

    const onDoubleClick = useCallback<MouseEventHandler<HTMLDivElement>>((event) => {
        setEmptyStateDismissed(true);
        handleCanvasDoubleClick(event);
    }, [handleCanvasDoubleClick, setEmptyStateDismissed]);

    const visualState = useMemo<CanvasStageVisualState>(() => resolveCanvasStageVisualState(
        {
            compactReferencePick,
            focusEditPick,
            referencePickActive,
            viewportTransforming,
            deferredCanvasPanning,
            localCacheMode,
            canvasTextDragging,
            denseMediaOverview,
            denseMediaMicro,
            boxSelectMulti,
            zoomClassName,
        },
        {
            connectingSource,
            connectingTarget,
            multiConnectingSourceIds,
            multiConnectingTargetIds,
            dragNodeId,
        },
        { activeTool, doodleSubTool },
    ), [
        activeTool,
        boxSelectMulti,
        canvasTextDragging,
        compactReferencePick,
        focusEditPick,
        connectingSource,
        connectingTarget,
        deferredCanvasPanning,
        denseMediaMicro,
        denseMediaOverview,
        doodleSubTool,
        dragNodeId,
        localCacheMode,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
        referencePickActive,
        viewportTransforming,
        zoomClassName,
    ]);

    const eventHandlers = useMemo<CanvasStageEventHandlers>(() => ({
        onMouseDown: handleCanvasMouseDown,
        onPointerDown,
        onMouseMove: handleCanvasMouseMove,
        onMouseUp: handleCanvasMouseUpEvent,
        onClick,
        onMouseLeave,
        onDoubleClick,
        onContextMenu: handleCanvasContextMenu,
    }), [
        handleCanvasContextMenu,
        handleCanvasMouseDown,
        handleCanvasMouseMove,
        handleCanvasMouseUpEvent,
        onClick,
        onDoubleClick,
        onMouseLeave,
        onPointerDown,
    ]);

    return { eventHandlers, visualState };
}
