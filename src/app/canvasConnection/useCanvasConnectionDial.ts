import {
    useCallback,
    useEffect,
    useState,
    type Dispatch,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode, Connection } from '../../types';
import { createNode, getNodeDefaultSize } from '../../utils/nodeFactory';
import { syncMirroredCanvasSelectedNodeIds } from '../../utils/canvasSelectionGuard';
import { loadCanvasNodeDefaultSettings } from '../canvasNodes/canvasNodeCreationPolicy';
import { resolveCanvasConnectionInputType } from './canvasConnectionPolicy';
import type { CanvasConnectionSession } from './useCanvasConnectionSession';

export {
    resolveCanvasConnectionInputType as resolveConnectionDialInputType,
} from './canvasConnectionPolicy';

export interface ConnectionDialOption {
    type: string;
    label: string;
    icon?: string;
}

export interface CanvasConnectionDialState {
    visible: boolean;
    nodeId: string | null;
    portDirection: 'output' | 'input' | null;
    x: number;
    y: number;
    options: ConnectionDialOption[];
}

interface UseCanvasConnectionDialOptions {
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    forceEndCanvasInteractionRef: MutableRefObject<() => void>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setConnectingSource: CanvasConnectionSession['setConnectingSource'];
    setConnectingTarget: CanvasConnectionSession['setConnectingTarget'];
    setConnectingInputType: CanvasConnectionSession['setConnectingInputType'];
    generateId: () => string;
}

export interface CanvasConnectionDialController {
    connectionDial: CanvasConnectionDialState | null;
    handleShowConnectionDial: (params: Omit<CanvasConnectionDialState, 'visible'>) => void;
    handleHideConnectionDial: () => void;
    handleConnectionDialSelect: (option: ConnectionDialOption) => void;
    clearConnectionDial: () => void;
}

export function resolveConnectionDialNodePosition(
    anchorNode: CanvasNode | undefined,
    direction: 'output' | 'input',
    newNodeSize: { w: number; h: number },
): { x: number; y: number } {
    if (!anchorNode) return { x: 200, y: 200 };
    const gap = 80;
    return direction === 'input'
        ? { x: anchorNode.x - newNodeSize.w - gap, y: anchorNode.y }
        : {
              x: anchorNode.x + (anchorNode.width ?? 320) + gap,
              y: anchorNode.y,
          };
}

/** State and commands for the endpoint quick-create dial. */
export function useCanvasConnectionDial({
    selectedNodeId,
    selectedNodeIds,
    nodesRef,
    selectedNodeIdsRef,
    forceEndCanvasInteractionRef,
    setNodes,
    setConnections,
    setSelectedNodeId,
    setSelectedNodeIds,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    generateId,
}: UseCanvasConnectionDialOptions): CanvasConnectionDialController {
    const [connectionDial, setConnectionDial] =
        useState<CanvasConnectionDialState | null>(null);

    const handleShowConnectionDial = useCallback((
        params: Omit<CanvasConnectionDialState, 'visible'>,
    ) => {
        setConnectingSource(null);
        setConnectingTarget(null);
        setConnectingInputType(null);
        setSelectedNodeId(params.nodeId);
        setConnectionDial({ visible: true, ...params });
    }, [
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setSelectedNodeId,
    ]);

    const handleHideConnectionDial = useCallback(() => {
        setConnectionDial((previous) =>
            previous ? { ...previous, visible: false } : previous,
        );
    }, []);

    const clearConnectionDial = useCallback(() => {
        setConnectionDial(null);
    }, []);

    useEffect(() => {
        if (!selectedNodeId && selectedNodeIds.size === 0) {
            if (connectionDial?.visible) setConnectionDial(null);
            return;
        }
        if (
            connectionDial?.nodeId &&
            selectedNodeId !== connectionDial.nodeId &&
            !selectedNodeIds.has(connectionDial.nodeId)
        ) {
            setConnectionDial(null);
        }
    }, [connectionDial, selectedNodeId, selectedNodeIds]);

    const handleConnectionDialSelect = useCallback((option: ConnectionDialOption) => {
        if (!connectionDial?.nodeId || !connectionDial.portDirection) return;
        const anchorNodeId = connectionDial.nodeId;
        const direction = connectionDial.portDirection;
        const anchorNode = nodesRef.current.find((node) => node.id === anchorNodeId);
        const position = resolveConnectionDialNodePosition(
            anchorNode,
            direction,
            getNodeDefaultSize(option.type),
        );
        const newId = generateId();
        const defaultSettings = loadCanvasNodeDefaultSettings(option.type);

        setNodes((previous) => [
            ...previous,
            createNode(
                newId,
                option.type,
                position.x,
                position.y,
                undefined,
                defaultSettings,
                previous,
            ),
        ]);

        const fromNodeId = direction === 'input' ? newId : anchorNodeId;
        const toNodeId = direction === 'input' ? anchorNodeId : newId;
        const sourceNodeType = direction === 'input' ? option.type : anchorNode?.type;
        const targetNodeType = direction === 'input' ? anchorNode?.type : option.type;
        const inputType = resolveCanvasConnectionInputType(sourceNodeType, targetNodeType);
        setConnections((previous) => [
            ...previous,
            {
                id: generateId(),
                from: fromNodeId,
                to: toNodeId,
                ...(inputType ? { inputType } : {}),
            },
        ]);
        setSelectedNodeId(newId);
        setSelectedNodeIds(new Set([newId]));
        selectedNodeIdsRef.current = new Set([newId]);
        syncMirroredCanvasSelectedNodeIds(selectedNodeIdsRef.current);
        forceEndCanvasInteractionRef.current();
        setConnectionDial(null);
    }, [
        connectionDial,
        forceEndCanvasInteractionRef,
        generateId,
        nodesRef,
        selectedNodeIdsRef,
        setConnections,
        setNodes,
        setSelectedNodeId,
        setSelectedNodeIds,
    ]);

    return {
        connectionDial,
        handleShowConnectionDial,
        handleHideConnectionDial,
        handleConnectionDialSelect,
        clearConnectionDial,
    };
}
