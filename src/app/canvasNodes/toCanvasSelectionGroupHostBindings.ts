import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';

export type CanvasSelectionGroupSession = {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    reverseBatchConnectionActive: boolean;
    isCanvasPanningActive: boolean;
};

export type CanvasSelectionGroupDocument = {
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
};

/**
 * Overlay/group chrome session. Pan is isCanvasPanningActive
 * (isPanning || canvasViewPanning), not React isPanning.
 */
export function toCanvasSelectionGroupSession(
    params: CanvasSelectionGroupSession,
): CanvasSelectionGroupSession {
    return params;
}

/**
 * Selection document + group/stack/library commands.
 * Overlay onGroupSelect stays handleGroupSelect; group chrome uses setSelectedGroupId.
 */
export function toCanvasSelectionGroupDocument(
    params: CanvasSelectionGroupDocument,
): CanvasSelectionGroupDocument {
    return params;
}
