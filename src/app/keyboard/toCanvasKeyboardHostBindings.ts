import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';

export type CanvasKeyboardDocument = {
    nodesRef: MutableRefObject<CanvasNode[]>;
    connectionsRef: MutableRefObject<Connection[]>;
    mousePosRef: MutableRefObject<{ x: number; y: number }>;
    deleteNode: (id: string) => void;
    deleteNodes?: (ids: string[]) => void;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups?: Dispatch<SetStateAction<NodeGroup[]>>;
    onSave?: () => Promise<void>;
};

export type CanvasKeyboardSelection = {
    selectedNodeIdRef: MutableRefObject<string | null>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    selectedConnectionIdRef: MutableRefObject<string | null>;
    setSelectedNodeId: (id: string | null) => void;
    setSelectedNodeIds: (ids: Set<string>) => void;
    setSelectedConnectionId: (id: string | null) => void;
    selectedGroupIdRef?: MutableRefObject<string | null>;
    groupsRef?: MutableRefObject<NodeGroup[]>;
    onDeleteCollapsedStackGroup?: (groupId: string) => void;
    onClearGroupSelection?: () => void;
    setSelectedGroupId?: Dispatch<SetStateAction<string | null>>;
};

export type CanvasKeyboardDoodle = {
    tryConsumeUndoForDoodle?: () => boolean;
    tryConsumeDoodleSubToolKey?: (e: KeyboardEvent) => boolean;
};

export type CanvasKeyboardHistory = {
    onUndo?: () => void;
    onRedo?: () => void;
};

/** Graph + save. Copy/paste internals stay in the hook. */
export function toCanvasKeyboardDocument(
    params: CanvasKeyboardDocument,
): CanvasKeyboardDocument {
    return params;
}

/**
 * Selection + Del targets. onClearGroupSelection is setSelectedGroupId(null),
 * not overlay handleGroupSelect.
 */
export function toCanvasKeyboardSelection(
    params: CanvasKeyboardSelection,
): CanvasKeyboardSelection {
    return params;
}

/** Doodle consume fns from useDoodleKeyboard. Subtool keys stay V/B/E. */
export function toCanvasKeyboardDoodle(
    params: CanvasKeyboardDoodle,
): CanvasKeyboardDoodle {
    return params;
}

export function toCanvasKeyboardHistory(params: CanvasKeyboardHistory): CanvasKeyboardHistory {
    return params;
}

/** Single App host: document + selection + doodle consume fns + graph undo. */
export function toCanvasKeyboardHost(
    p: CanvasKeyboardDocument & CanvasKeyboardSelection & CanvasKeyboardDoodle & CanvasKeyboardHistory,
) {
    return {
        ...toCanvasKeyboardDocument({
            nodesRef: p.nodesRef,
            connectionsRef: p.connectionsRef,
            mousePosRef: p.mousePosRef,
            deleteNode: p.deleteNode,
            deleteNodes: p.deleteNodes,
            setNodes: p.setNodes,
            setConnections: p.setConnections,
            setGroups: p.setGroups,
            onSave: p.onSave,
        }),
        ...toCanvasKeyboardSelection({
            selectedNodeIdRef: p.selectedNodeIdRef,
            selectedNodeIdsRef: p.selectedNodeIdsRef,
            selectedConnectionIdRef: p.selectedConnectionIdRef,
            setSelectedNodeId: p.setSelectedNodeId,
            setSelectedNodeIds: p.setSelectedNodeIds,
            setSelectedConnectionId: p.setSelectedConnectionId,
            selectedGroupIdRef: p.selectedGroupIdRef,
            groupsRef: p.groupsRef,
            onDeleteCollapsedStackGroup: p.onDeleteCollapsedStackGroup,
            onClearGroupSelection: p.onClearGroupSelection,
            setSelectedGroupId: p.setSelectedGroupId,
        }),
        ...toCanvasKeyboardDoodle({
            tryConsumeUndoForDoodle: p.tryConsumeUndoForDoodle,
            tryConsumeDoodleSubToolKey: p.tryConsumeDoodleSubToolKey,
        }),
        ...toCanvasKeyboardHistory({
            onUndo: p.onUndo,
            onRedo: p.onRedo,
        }),
    };
}
