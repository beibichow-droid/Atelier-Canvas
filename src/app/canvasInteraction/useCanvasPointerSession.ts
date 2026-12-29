import { useState } from 'react';
import type { NodeResizeDirection } from './nodeResizeGeometry';

export type { NodeResizeDirection };

/** React drag flag or a live drag id. Empty id is not a drag. */
export function isCanvasPointerNodeMoving(
    isDragging: boolean,
    dragNodeId: string | null,
): boolean {
    return isDragging || !!dragNodeId;
}

/** Node shell is being moved or resized. */
export function isCanvasPointerNodeBusy(
    isDragging: boolean,
    dragNodeId: string | null,
    resizingNodeId: string | null,
): boolean {
    return isCanvasPointerNodeMoving(isDragging, dragNodeId) || !!resizingNodeId;
}

/** Camera pan or node pointer work for idle-move / hot-path gating. */
export function isCanvasPointerSessionHot(
    isPanning: boolean,
    isDragging: boolean,
    dragNodeId: string | null,
    resizingNodeId: string | null,
): boolean {
    return isPanning || isCanvasPointerNodeBusy(isDragging, dragNodeId, resizingNodeId);
}

/** Overscan loosens for camera pan or node drag, not resize. */
export function isCanvasPointerLooseningOverscan(
    isPanning: boolean,
    isDragging: boolean,
): boolean {
    return isPanning || isDragging;
}

/**
 * Edge auto-pan follows a node drag, never group-frame or box-select-bounds drag,
 * and never blank-canvas pan (caller passes pan separately).
 */
export function isCanvasPointerNodeDragForEdgePan(
    isDragging: boolean,
    dragNodeId: string | null,
    isDraggingGroup: boolean,
    isDraggingSelectionBounds: boolean,
): boolean {
    return (isDragging || dragNodeId !== null) && !isDraggingGroup && !isDraggingSelectionBounds;
}

/**
 * Viewport pointer session: pan / node drag / node resize.
 * Not marquee, not wires, not group-frame drag. isPanningRef stays in the events hook.
 */
export function useCanvasPointerSession() {
    const [isPanning, setIsPanning] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [dragNodeId, setDragNodeId] = useState<string | null>(null);
    const [resizingNodeId, setResizingNodeId] = useState<string | null>(null);
    const [resizeDirection, setResizeDirection] = useState<NodeResizeDirection | null>(null);

    return {
        isPanning,
        setIsPanning,
        isDragging,
        setIsDragging,
        dragNodeId,
        setDragNodeId,
        resizingNodeId,
        setResizingNodeId,
        resizeDirection,
        setResizeDirection,
    };
}

export type CanvasPointerSession = ReturnType<typeof useCanvasPointerSession>;
