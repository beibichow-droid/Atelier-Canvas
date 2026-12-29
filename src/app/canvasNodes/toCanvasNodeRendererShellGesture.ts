import type { CanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';
import {
    isCanvasMarqueeBlockingNodeDrag,
    type CanvasMarqueeBox,
} from '../canvasInteraction/useCanvasMarqueeSession';
import { isCanvasPointerNodeMoving } from '../canvasInteraction/useCanvasPointerSession';

export type CanvasNodeRendererShellGesture = Pick<
    CanvasNodeRendererRuntime,
    | 'showBoxSelectBounds'
    | 'disableNodeDrag'
    | 'cropSelectModeNodeId'
    | 'markerModeNodeId'
    | 'doodleDrawingNodeId'
    | 'canvasDoodleBrushOrEraserPassthrough'
    | 'isCanvasPanningActive'
    | 'localCacheAnyNodeDragging'
    | 'isSelecting'
    | 'localCacheNodeDragActive'
>;

/** Local-cache live drag: flag or drag id. Used by render stage and node shells. */
export function isCanvasLocalCacheNodeDragActive(
    localCacheMode: boolean,
    isDragging: boolean,
    dragNodeId: string | null,
): boolean {
    return localCacheMode && isCanvasPointerNodeMoving(isDragging, dragNodeId);
}

/** Local-cache React drag only — not a lone drag id. Do not merge with NodeDragActive. */
export function isCanvasLocalCacheAnyNodeDragging(
    localCacheMode: boolean,
    isDragging: boolean,
): boolean {
    return localCacheMode && isDragging;
}

/**
 * Node-shell gesture overlay: marquee lock, tool modes, camera pan, local-cache drag.
 * Not wires, focus-edit, or generation. isPanningRef stays in the events hook.
 */
export function toCanvasNodeRendererShellGesture(params: {
    marquee: {
        isSelecting: boolean;
        selectionBox: CanvasMarqueeBox | null;
        isSelectingLive: boolean;
    };
    showBoxSelectBounds: boolean;
    cropSelectModeNodeId: string | null;
    markerModeNodeId: string | null;
    doodleDrawingNodeId: string | null;
    canvasDoodleBrushOrEraserPassthrough: boolean;
    isCanvasPanningActive: boolean;
    localCacheMode: boolean;
    isDragging: boolean;
    dragNodeId: string | null;
}): CanvasNodeRendererShellGesture {
    const { marquee } = params;
    return {
        showBoxSelectBounds: params.showBoxSelectBounds,
        disableNodeDrag: isCanvasMarqueeBlockingNodeDrag(
            marquee.isSelecting,
            marquee.selectionBox,
            marquee.isSelectingLive,
        ),
        cropSelectModeNodeId: params.cropSelectModeNodeId,
        markerModeNodeId: params.markerModeNodeId,
        doodleDrawingNodeId: params.doodleDrawingNodeId,
        canvasDoodleBrushOrEraserPassthrough: params.canvasDoodleBrushOrEraserPassthrough,
        isCanvasPanningActive: params.isCanvasPanningActive,
        localCacheAnyNodeDragging: isCanvasLocalCacheAnyNodeDragging(
            params.localCacheMode,
            params.isDragging,
        ),
        isSelecting: marquee.isSelecting,
        localCacheNodeDragActive: isCanvasLocalCacheNodeDragActive(
            params.localCacheMode,
            params.isDragging,
            params.dragNodeId,
        ),
    };
}
