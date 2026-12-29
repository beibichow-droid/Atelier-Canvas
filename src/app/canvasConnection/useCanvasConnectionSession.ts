import { useState, type Dispatch, type SetStateAction } from 'react';

type ConnectingWireMenuState = {
    visible: boolean;
    x: number;
    y: number;
    sourceNodeId?: string;
    targetNodeId?: string;
    sourceNodeIds?: string[];
};

export type CanvasConnectingInputType =
    | 'default'
    | 'oref'
    | 'sref'
    | 'veo_start'
    | 'veo_end';

export interface CanvasConnectionSession {
    connectingSource: string | null;
    setConnectingSource: Dispatch<SetStateAction<string | null>>;
    connectingTarget: string | null;
    setConnectingTarget: Dispatch<SetStateAction<string | null>>;
    connectingInputType: CanvasConnectingInputType | null;
    setConnectingInputType: Dispatch<SetStateAction<CanvasConnectingInputType | null>>;
    multiConnectingSourceIds: string[] | null;
    setMultiConnectingSourceIds: Dispatch<SetStateAction<string[] | null>>;
    multiConnectingTargetIds: string[] | null;
    setMultiConnectingTargetIds: Dispatch<SetStateAction<string[] | null>>;
}

/** React state boundary for one active canvas connection gesture. */
export function useCanvasConnectionSession(): CanvasConnectionSession {
    const [connectingSource, setConnectingSource] = useState<string | null>(null);
    const [connectingTarget, setConnectingTarget] = useState<string | null>(null);
    const [connectingInputType, setConnectingInputType] =
        useState<CanvasConnectingInputType | null>(null);
    const [multiConnectingSourceIds, setMultiConnectingSourceIds] =
        useState<string[] | null>(null);
    const [multiConnectingTargetIds, setMultiConnectingTargetIds] =
        useState<string[] | null>(null);

    return {
        connectingSource,
        setConnectingSource,
        connectingTarget,
        setConnectingTarget,
        connectingInputType,
        setConnectingInputType,
        multiConnectingSourceIds,
        setMultiConnectingSourceIds,
        multiConnectingTargetIds,
        setMultiConnectingTargetIds,
    };
}

/** Sticky create-node menus stay; only connection-drop menus dismiss. */
export function dismissConnectingWireContextMenu<T extends ConnectingWireMenuState>(
    prev: T,
): T | { visible: false; x: number; y: number } {
    return prev.visible && (prev.sourceNodeId ?? prev.targetNodeId ?? prev.sourceNodeIds?.length)
        ? { visible: false, x: 0, y: 0 }
        : prev;
}

/** Clears live wire ids, drop-menu, hovered group, and connection-drop context menu. */
export function cancelCanvasConnectionGesture(p: {
    clearConnectionDropMenuState: () => void;
    setConnectingSource: Dispatch<SetStateAction<string | null>>;
    setConnectingTarget: Dispatch<SetStateAction<string | null>>;
    setConnectingInputType: Dispatch<SetStateAction<CanvasConnectingInputType | null>>;
    setMultiConnectingSourceIds: Dispatch<SetStateAction<string[] | null>>;
    setMultiConnectingTargetIds: Dispatch<SetStateAction<string[] | null>>;
    setHoveredGroupId: (id: string | null) => void;
    setContextMenu: (updater: (prev: ConnectingWireMenuState) => ConnectingWireMenuState | { visible: false; x: number; y: number }) => void;
}): void {
    p.clearConnectionDropMenuState();
    p.setConnectingSource(null);
    p.setConnectingTarget(null);
    p.setConnectingInputType(null);
    p.setMultiConnectingSourceIds(null);
    p.setMultiConnectingTargetIds(null);
    p.setHoveredGroupId(null);
    p.setContextMenu(dismissConnectingWireContextMenu);
}
