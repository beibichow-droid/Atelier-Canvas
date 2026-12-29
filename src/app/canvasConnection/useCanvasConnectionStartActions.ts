import {
    useCallback,
    type Dispatch,
    type MouseEvent as ReactMouseEvent,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import {
    getConnectableNodeIdsInExpandedGroup,
    getGroupOutputConnectAnchor,
} from '../../utils/groupHelpers';
import type { CanvasConnectionSession } from './useCanvasConnectionSession';

interface MultiConnectionSelectionAnchor {
    dialPosition: { x: number; y: number };
}

interface UseCanvasConnectionStartActionsOptions {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    multiImageSelection: MultiConnectionSelectionAnchor | null;
    mousePosRef: MutableRefObject<{ x: number; y: number }>;
    forceEndCanvasInteractionRef: MutableRefObject<() => void>;
    cancelConnectingWireStateRef: MutableRefObject<() => void>;
    setMousePos: Dispatch<SetStateAction<{ x: number; y: number }>>;
    setConnectingSource: CanvasConnectionSession['setConnectingSource'];
    setConnectingTarget: CanvasConnectionSession['setConnectingTarget'];
    setConnectingInputType: CanvasConnectionSession['setConnectingInputType'];
    setMultiConnectingSourceIds: CanvasConnectionSession['setMultiConnectingSourceIds'];
    setMultiConnectingTargetIds: CanvasConnectionSession['setMultiConnectingTargetIds'];
}

export interface CanvasConnectionStartActions {
    handleStartMultiConnection: (
        sourceNodeIds: string[],
        anchor?: { x: number; y: number },
    ) => void;
    handleStartBoxSelectBatchConnect: (
        sourceNodeIds: string[],
        anchor: { x: number; y: number },
        event: ReactMouseEvent,
    ) => void;
    handleStartGroupConnect: (
        groupId: string,
        nodeIds: string[],
        event: ReactMouseEvent,
    ) => void;
    handleStartReverseBatchConnection: (targetNodeIds: string[]) => void;
}

export function normalizeConnectionNodeIds(nodeIds: readonly string[]): string[] {
    return [...new Set(nodeIds.filter(Boolean))];
}

/** Stable entry points for forward, reverse, selection and group connection gestures. */
export function useCanvasConnectionStartActions({
    groups,
    nodes,
    multiImageSelection,
    mousePosRef,
    forceEndCanvasInteractionRef,
    cancelConnectingWireStateRef,
    setMousePos,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMultiConnectingSourceIds,
    setMultiConnectingTargetIds,
}: UseCanvasConnectionStartActionsOptions): CanvasConnectionStartActions {
    const handleStartMultiConnection = useCallback((
        sourceNodeIds: string[],
        anchor?: { x: number; y: number },
    ) => {
        forceEndCanvasInteractionRef.current();
        cancelConnectingWireStateRef.current();
        const uniqueSourceIds = normalizeConnectionNodeIds(sourceNodeIds);
        setConnectingSource(null);
        setConnectingTarget(null);
        setConnectingInputType(null);
        setMultiConnectingTargetIds(null);
        setMultiConnectingSourceIds(uniqueSourceIds.length > 0 ? uniqueSourceIds : null);

        if (anchor) {
            mousePosRef.current = anchor;
            setMousePos(anchor);
        } else if (multiImageSelection) {
            const dialAnchor = {
                x: multiImageSelection.dialPosition.x,
                y: multiImageSelection.dialPosition.y,
            };
            mousePosRef.current = dialAnchor;
            setMousePos(dialAnchor);
        }
    }, [
        cancelConnectingWireStateRef,
        forceEndCanvasInteractionRef,
        mousePosRef,
        multiImageSelection,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setMousePos,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
    ]);

    const handleStartBoxSelectBatchConnect = useCallback((
        sourceNodeIds: string[],
        anchor: { x: number; y: number },
        event: ReactMouseEvent,
    ) => {
        event.preventDefault();
        event.stopPropagation();
        handleStartMultiConnection(sourceNodeIds, anchor);
    }, [handleStartMultiConnection]);

    const handleStartGroupConnect = useCallback((
        groupId: string,
        _nodeIds: string[],
        event: ReactMouseEvent,
    ) => {
        event.preventDefault();
        event.stopPropagation();
        const group = groups.find((candidate) => candidate.id === groupId);
        if (!group) return;
        const connectableIds = group.collapsed && group.stackMode === 'card'
            ? group.nodeIds.filter((id) => nodes.some((node) => node.id === id))
            : getConnectableNodeIdsInExpandedGroup(group, nodes);
        const uniqueIds = normalizeConnectionNodeIds(connectableIds);
        if (uniqueIds.length === 0) return;

        setConnectingSource(null);
        setConnectingTarget(null);
        setConnectingInputType(null);
        setMultiConnectingTargetIds(null);
        setMultiConnectingSourceIds(uniqueIds);
        const outputAnchor = getGroupOutputConnectAnchor(group, nodes);
        setMousePos({ x: outputAnchor.x, y: outputAnchor.y });
    }, [
        groups,
        nodes,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setMousePos,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
    ]);

    const handleStartReverseBatchConnection = useCallback((targetNodeIds: string[]) => {
        setMultiConnectingTargetIds(targetNodeIds);
    }, [setMultiConnectingTargetIds]);

    return {
        handleStartMultiConnection,
        handleStartBoxSelectBatchConnect,
        handleStartGroupConnect,
        handleStartReverseBatchConnection,
    };
}
