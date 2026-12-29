import {
    useCallback,
    useMemo,
    type Dispatch,
    type SetStateAction,
} from 'react';
import type { CanvasNode, Connection } from '../types';

interface UseCanvasSelectionGroupBindingsOptions {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    reverseBatchConnectionActive: boolean;
    isCanvasPanningActive: boolean;
    selectedNodeIds: Set<string>;
    nodes: CanvasNode[];
    connections: Connection[];
    createGroup: (nodeIds: string[]) => unknown;
    createStackCard: (
        nodeIds: string[],
        position?: { x: number; y: number },
    ) => unknown;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
    setShowCollectionForBoxSelect: Dispatch<SetStateAction<boolean>>;
    setShowBoxSelectBounds: Dispatch<SetStateAction<boolean>>;
    openSaveSelectedNodesToMaterialLibrary: (
        nodeIds: Set<string>,
        nodes: CanvasNode[],
        connections: Connection[],
    ) => Promise<void>;
}

export interface CanvasSelectionGroupBindings {
    groupConnectionBlocked: boolean;
    batchConnectionHandleHidden: boolean;
    handleCreateGroup: (nodeIds: string[]) => void;
    handleStackCollapse: (
        nodeIds: string[],
        position?: { x: number; y: number },
    ) => void;
    handleClearSelection: () => void;
    handleGroupSelect: (groupId: string | null) => void;
    handleSaveSelectedToMaterialLibrary: (nodeIds?: string[] | Set<string>) => void;
}

export function isCanvasGroupConnectionBlocked(options: {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    isCanvasPanningActive: boolean;
}): boolean {
    return Boolean(
        options.connectingSource ||
        options.connectingTarget ||
        options.multiConnectingSourceIds?.length ||
        options.multiConnectingTargetIds?.length ||
        options.isCanvasPanningActive
    );
}

/** Stable adapters shared by selection, collection and group chrome layers. */
export function useCanvasSelectionGroupBindings({
    connectingSource,
    connectingTarget,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    reverseBatchConnectionActive,
    isCanvasPanningActive,
    selectedNodeIds,
    nodes,
    connections,
    createGroup,
    createStackCard,
    setSelectedNodeIds,
    setSelectedNodeId,
    setSelectedGroupId,
    setShowCollectionForBoxSelect,
    setShowBoxSelectBounds,
    openSaveSelectedNodesToMaterialLibrary,
}: UseCanvasSelectionGroupBindingsOptions): CanvasSelectionGroupBindings {
    const groupConnectionBlocked = useMemo(
        () => isCanvasGroupConnectionBlocked({
            connectingSource,
            connectingTarget,
            multiConnectingSourceIds,
            multiConnectingTargetIds,
            isCanvasPanningActive,
        }),
        [
            connectingSource,
            connectingTarget,
            isCanvasPanningActive,
            multiConnectingSourceIds,
            multiConnectingTargetIds,
        ],
    );

    const handleCreateGroup = useCallback((nodeIds: string[]) => {
        if (nodeIds.length >= 2) createGroup(nodeIds);
    }, [createGroup]);

    const handleStackCollapse = useCallback((
        nodeIds: string[],
        position?: { x: number; y: number },
    ) => {
        createStackCard(nodeIds, position);
    }, [createStackCard]);

    const handleClearSelection = useCallback(() => {
        setSelectedNodeIds(new Set());
        setSelectedNodeId(null);
        setShowCollectionForBoxSelect(false);
        setShowBoxSelectBounds(false);
    }, [
        setSelectedNodeId,
        setSelectedNodeIds,
        setShowBoxSelectBounds,
        setShowCollectionForBoxSelect,
    ]);

    const handleGroupSelect = useCallback((groupId: string | null) => {
        setSelectedGroupId(groupId);
        setSelectedNodeId(null);
        setSelectedNodeIds(new Set());
        setShowCollectionForBoxSelect(false);
        setShowBoxSelectBounds(false);
    }, [
        setSelectedGroupId,
        setSelectedNodeId,
        setSelectedNodeIds,
        setShowBoxSelectBounds,
        setShowCollectionForBoxSelect,
    ]);

    const handleSaveSelectedToMaterialLibrary = useCallback((nodeIds?: string[] | Set<string>) => {
        const ids = nodeIds instanceof Set ? nodeIds : new Set(nodeIds ?? selectedNodeIds);
        void openSaveSelectedNodesToMaterialLibrary(ids, nodes, connections);
    }, [
        connections,
        nodes,
        openSaveSelectedNodesToMaterialLibrary,
        selectedNodeIds,
    ]);

    return {
        groupConnectionBlocked,
        batchConnectionHandleHidden:
            reverseBatchConnectionActive || groupConnectionBlocked,
        handleCreateGroup,
        handleStackCollapse,
        handleClearSelection,
        handleGroupSelect,
        handleSaveSelectedToMaterialLibrary,
    };
}

/** Overlay slot: binding handlers keep their names; the layer uses on* aliases. */
export type CanvasSelectionOverlayBindingProps = {
    batchConnectionHandleHidden: boolean;
    groupConnectionBlocked: boolean;
    onCreateGroup: CanvasSelectionGroupBindings['handleCreateGroup'];
    onStackCollapse: CanvasSelectionGroupBindings['handleStackCollapse'];
    onClearSelection: CanvasSelectionGroupBindings['handleClearSelection'];
    onGroupSelect: CanvasSelectionGroupBindings['handleGroupSelect'];
    onSaveToMaterialLibrary: CanvasSelectionGroupBindings['handleSaveSelectedToMaterialLibrary'];
};

export type CanvasGroupChromeBindingProps = {
    groupConnectionBlocked: boolean;
};

export function toSelectionOverlayBindingProps(
    bindings: CanvasSelectionGroupBindings,
): CanvasSelectionOverlayBindingProps {
    return {
        batchConnectionHandleHidden: bindings.batchConnectionHandleHidden,
        groupConnectionBlocked: bindings.groupConnectionBlocked,
        onCreateGroup: bindings.handleCreateGroup,
        onStackCollapse: bindings.handleStackCollapse,
        onClearSelection: bindings.handleClearSelection,
        onGroupSelect: bindings.handleGroupSelect,
        onSaveToMaterialLibrary: bindings.handleSaveSelectedToMaterialLibrary,
    };
}

/** Chrome keeps its own onGroupSelect (setSelectedGroupId); only the blocked flag is shared. */
export function toGroupChromeBindingProps(
    bindings: CanvasSelectionGroupBindings,
): CanvasGroupChromeBindingProps {
    return {
        groupConnectionBlocked: bindings.groupConnectionBlocked,
    };
}
