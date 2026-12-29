import type { Dispatch, MouseEventHandler, MutableRefObject, SetStateAction } from 'react';
import type { DoodleSubTool } from '../../components/Canvas/DoodleFloatingToolbars';
import type { CanvasStageVisualState } from '../../components/Canvas/CanvasStage';
import { isCanvasBoxSelectMultiChrome } from '../useCanvasSelectionDocument';
import {
    isCanvasStageConnectingWireClass,
    type CanvasStageDropMenu,
} from './canvasStageLeavePolicy';

export type CanvasStageBindingEvents = {
    handleCanvasMouseDown: MouseEventHandler<HTMLDivElement>;
    handleCanvasMouseMove: MouseEventHandler<HTMLDivElement>;
    handleCanvasMouseUp: () => void;
    handleCanvasMouseUpEvent: MouseEventHandler<HTMLDivElement>;
    handleCanvasDoubleClick: MouseEventHandler<HTMLDivElement>;
    handleBackgroundClick: MouseEventHandler<HTMLDivElement>;
    handleCanvasContextMenu: MouseEventHandler<HTMLDivElement>;
};

export type CanvasStageBindingAnnotation = {
    activeTool: string;
    doodleSubTool: DoodleSubTool;
    lastPenPointerDownAtRef: MutableRefObject<number>;
    finishEditingProjectName: () => void;
    skipCanvasTextClearOnClickRef: MutableRefObject<boolean>;
    editingCanvasTextId: string | null;
    setEditingCanvasTextId: Dispatch<SetStateAction<string | null>>;
    setSelectedCanvasTextId: Dispatch<SetStateAction<string | null>>;
    setDoodleEraserHudPos: (position: { x: number; y: number } | null) => void;
    setEmptyStateDismissed: Dispatch<SetStateAction<boolean>>;
};

export type CanvasStageBindingSession = {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    contextMenu: CanvasStageDropMenu;
    cancelConnectingWireState: () => void;
    dragNodeId: string | null;
    dragNodeIdRef: MutableRefObject<string | null>;
    isPanning: boolean;
    isPanningRef: MutableRefObject<boolean>;
    setIsPanning: Dispatch<SetStateAction<boolean>>;
    setIsDragging: Dispatch<SetStateAction<boolean>>;
    setDragNodeId: Dispatch<SetStateAction<string | null>>;
    setResizingNodeId: Dispatch<SetStateAction<string | null>>;
    setConnectingSource: Dispatch<SetStateAction<string | null>>;
    setConnectingTarget: Dispatch<SetStateAction<string | null>>;
    setConnectingInputType: Dispatch<SetStateAction<'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null>>;
    setMultiConnectingSourceIds: Dispatch<SetStateAction<string[] | null>>;
    setMultiConnectingTargetIds: Dispatch<SetStateAction<string[] | null>>;
    multiNodeDragStartPos: { current: unknown };
};

export type CanvasStageBindingVisual = {
    compactReferencePick: boolean;
    focusEditPick: boolean;
    referencePickActive: boolean;
    viewportTransforming: boolean;
    deferredCanvasPanning: boolean;
    localCacheMode: boolean;
    canvasTextDragging: boolean;
    denseMediaOverview: boolean;
    denseMediaMicro: boolean;
    boxSelectMulti: boolean;
    zoomClassName: string;
};

export type UseCanvasStageBindingsOptions =
    CanvasStageBindingEvents &
    CanvasStageBindingAnnotation &
    CanvasStageBindingSession &
    CanvasStageBindingVisual;

/**
 * Pointer surface adapters. Down/move/up-event are the text-tool wrappers;
 * leave-canvas node-drag end keeps the raw handleCanvasMouseUp.
 */
export function toCanvasStageBindingEvents(params: {
    handleCanvasMouseDownWithTextTool: CanvasStageBindingEvents['handleCanvasMouseDown'];
    handleCanvasMouseMoveWithTextTool: CanvasStageBindingEvents['handleCanvasMouseMove'];
    handleCanvasMouseUp: CanvasStageBindingEvents['handleCanvasMouseUp'];
    handleCanvasMouseUpWithTextTool: CanvasStageBindingEvents['handleCanvasMouseUpEvent'];
    handleCanvasDoubleClick: CanvasStageBindingEvents['handleCanvasDoubleClick'];
    handleBackgroundClick: CanvasStageBindingEvents['handleBackgroundClick'];
    handleCanvasContextMenu: CanvasStageBindingEvents['handleCanvasContextMenu'];
}): CanvasStageBindingEvents {
    return {
        handleCanvasMouseDown: params.handleCanvasMouseDownWithTextTool,
        handleCanvasMouseMove: params.handleCanvasMouseMoveWithTextTool,
        handleCanvasMouseUp: params.handleCanvasMouseUp,
        handleCanvasMouseUpEvent: params.handleCanvasMouseUpWithTextTool,
        handleCanvasDoubleClick: params.handleCanvasDoubleClick,
        handleBackgroundClick: params.handleBackgroundClick,
        handleCanvasContextMenu: params.handleCanvasContextMenu,
    };
}

export function toCanvasStageBindingAnnotation(
    params: CanvasStageBindingAnnotation,
): CanvasStageBindingAnnotation {
    return params;
}

/** Pointer session. isPanning is React isPanning, not isCanvasPanningActive. */
export function toCanvasStageBindingSession(
    params: CanvasStageBindingSession,
): CanvasStageBindingSession {
    return params;
}

/**
 * Stage CSS flags. Compact-ref class is storyboard + compact-ref pick only;
 * focus edit uses its own cursor class.
 */
export function toCanvasStageBindingVisual(params: {
    compactRefCanvasPickTargetGenNodeId: string | null | undefined;
    storyboardShotCanvasPick: unknown;
    focusEditTargetGenNodeId: string | null | undefined;
    isViewportTransforming: boolean;
    deferredCanvasPanning: boolean;
    localCacheMode: boolean;
    isCanvasTextDragging: boolean;
    denseMediaOverviewActive: boolean;
    denseMediaMicroActive: boolean;
    showBoxSelectBounds: boolean;
    selectedNodeIdsSize: number;
    zoomClassName: string;
}): CanvasStageBindingVisual {
    return {
        compactReferencePick: Boolean(
            params.compactRefCanvasPickTargetGenNodeId || params.storyboardShotCanvasPick,
        ),
        focusEditPick: Boolean(params.focusEditTargetGenNodeId),
        referencePickActive: Boolean(params.compactRefCanvasPickTargetGenNodeId),
        viewportTransforming: params.isViewportTransforming,
        deferredCanvasPanning: params.deferredCanvasPanning,
        localCacheMode: params.localCacheMode,
        canvasTextDragging: params.isCanvasTextDragging,
        denseMediaOverview: params.denseMediaOverviewActive,
        denseMediaMicro: params.denseMediaMicroActive,
        boxSelectMulti: isCanvasBoxSelectMultiChrome(
            params.showBoxSelectBounds,
            params.selectedNodeIdsSize,
        ),
        zoomClassName: params.zoomClassName,
    };
}

/** Visual nodeDragging is React dragNodeId only; leave-canvas uses the live ref too. */
export function resolveCanvasStageVisualState(
    visual: CanvasStageBindingVisual,
    session: Pick<
        CanvasStageBindingSession,
        | 'connectingSource'
        | 'connectingTarget'
        | 'multiConnectingSourceIds'
        | 'multiConnectingTargetIds'
        | 'dragNodeId'
    >,
    annotation: Pick<CanvasStageBindingAnnotation, 'activeTool' | 'doodleSubTool'>,
): CanvasStageVisualState {
    return {
        ...visual,
        connectingWire: isCanvasStageConnectingWireClass(session),
        nodeDragging: Boolean(session.dragNodeId),
        textCreateCursor: annotation.activeTool === 'text-create',
        doodleBrushCursor: annotation.activeTool === 'doodle' && annotation.doodleSubTool === 'brush',
    };
}
