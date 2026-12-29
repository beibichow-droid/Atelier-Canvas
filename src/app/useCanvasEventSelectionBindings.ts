import {
    useCallback,
    type Dispatch,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode } from '../types';
import { calculateBoxSelectBounds } from '../utils/groupHelpers';
import type { BoxSelectGroupDragOptions } from '../hooks/useBoxSelectGroupDrag';

interface UseCanvasEventSelectionBindingsOptions {
    selectedNodeIds: Set<string>;
    nodes: CanvasNode[];
    cancelConnectingWireStateRef: MutableRefObject<() => void>;
    minimapDragEndRef: MutableRefObject<() => void>;
    syncBatchConnectionModeFromMouse: (overrideSelectedIds?: string[]) => void;
    startBoxSelectGroupDrag: (
        clientX: number,
        clientY: number,
        options?: BoxSelectGroupDragOptions,
    ) => void;
    cancelBoxSelectGroupDrag: () => void;
    cancelActiveGroupDrag: () => void;
    handleGroupResizeEnd: () => void;
    setShowBoxSelectBounds: Dispatch<SetStateAction<boolean>>;
    setShowCollectionForBoxSelect: Dispatch<SetStateAction<boolean>>;
    setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
}

export interface CanvasEventSelectionBindings {
    onBoxSelectComplete: (nodeIds: string[]) => void;
    onSelectionCleared: () => void;
    onClearGroupSelection: () => void;
    isPointInsideBoxSelection: (worldX: number, worldY: number) => boolean;
    onBoxSelectionDragStart: (
        clientX: number,
        clientY: number,
        options?: BoxSelectGroupDragOptions,
    ) => void;
    onCancelBoxSelectGroupDrag: () => void;
    onForceEndInteraction: () => void;
}

export function isPointInsideCanvasSelection(
    selectedNodeIds: ReadonlySet<string>,
    nodes: CanvasNode[],
    worldX: number,
    worldY: number,
): boolean {
    if (selectedNodeIds.size < 2) return false;
    const bounds = calculateBoxSelectBounds(Array.from(selectedNodeIds), nodes);
    if (bounds.width <= 0 || bounds.height <= 0) return false;
    return (
        worldX >= bounds.x &&
        worldX <= bounds.x + bounds.width &&
        worldY >= bounds.y &&
        worldY <= bounds.y + bounds.height
    );
}

/** Stable App-level adapters for canvas selection and group-drag events. */
export function useCanvasEventSelectionBindings({
    selectedNodeIds,
    nodes,
    cancelConnectingWireStateRef,
    minimapDragEndRef,
    syncBatchConnectionModeFromMouse,
    startBoxSelectGroupDrag,
    cancelBoxSelectGroupDrag,
    cancelActiveGroupDrag,
    handleGroupResizeEnd,
    setShowBoxSelectBounds,
    setShowCollectionForBoxSelect,
    setSelectedGroupId,
}: UseCanvasEventSelectionBindingsOptions): CanvasEventSelectionBindings {
    const onBoxSelectComplete = useCallback((nodeIds: string[]) => {
        if (nodeIds.length >= 2) {
            setShowBoxSelectBounds(true);
            setShowCollectionForBoxSelect(true);
            syncBatchConnectionModeFromMouse(nodeIds);
        } else {
            setShowBoxSelectBounds(false);
        }
    }, [
        setShowBoxSelectBounds,
        setShowCollectionForBoxSelect,
        syncBatchConnectionModeFromMouse,
    ]);

    const onSelectionCleared = useCallback(() => {
        setShowCollectionForBoxSelect(false);
        setShowBoxSelectBounds(false);
        setSelectedGroupId(null);
    }, [
        setSelectedGroupId,
        setShowBoxSelectBounds,
        setShowCollectionForBoxSelect,
    ]);

    const onClearGroupSelection = useCallback(() => {
        setSelectedGroupId(null);
    }, [setSelectedGroupId]);

    const isPointInsideBoxSelection = useCallback((worldX: number, worldY: number) => {
        return isPointInsideCanvasSelection(
            selectedNodeIds,
            nodes,
            worldX,
            worldY,
        );
    }, [nodes, selectedNodeIds]);

    const onBoxSelectionDragStart = useCallback((
        clientX: number,
        clientY: number,
        options?: BoxSelectGroupDragOptions,
    ) => {
        cancelConnectingWireStateRef.current();
        startBoxSelectGroupDrag(clientX, clientY, options);
    }, [cancelConnectingWireStateRef, startBoxSelectGroupDrag]);

    const onCancelBoxSelectGroupDrag = useCallback(() => {
        cancelBoxSelectGroupDrag();
        cancelActiveGroupDrag();
    }, [cancelActiveGroupDrag, cancelBoxSelectGroupDrag]);

    const onForceEndInteraction = useCallback(() => {
        cancelBoxSelectGroupDrag();
        cancelActiveGroupDrag();
        handleGroupResizeEnd();
        minimapDragEndRef.current();
    }, [
        cancelActiveGroupDrag,
        cancelBoxSelectGroupDrag,
        handleGroupResizeEnd,
        minimapDragEndRef,
    ]);

    return {
        onBoxSelectComplete,
        onSelectionCleared,
        onClearGroupSelection,
        isPointInsideBoxSelection,
        onBoxSelectionDragStart,
        onCancelBoxSelectGroupDrag,
        onForceEndInteraction,
    };
}
