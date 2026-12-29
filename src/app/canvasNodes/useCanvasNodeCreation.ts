import {
    useCallback,
    type Dispatch,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import type {
    CanvasNode,
    Connection,
    ContextMenuState,
    ViewState,
} from '../../types';
import {
    resolveConnectionDropNodePosition,
    resolveConnectionDropPort,
} from '../../utils/canvasCreatePosition';
import { createNode, getNodeDefaultSize } from '../../utils/nodeFactory';
import { syncMirroredCanvasSelectedNodeIds } from '../../utils/canvasSelectionGuard';
import type { CanvasConnectionSession } from '../canvasConnection/useCanvasConnectionSession';
import {
    buildNodeCreationConnections,
    resolveCanvasCenterNodePosition,
    resolveCanvasNodeCreationDescriptor,
    resolveCanvasNodeCreateType,
    type CanvasViewportSize,
} from './canvasNodeCreationPolicy';

interface UseCanvasNodeCreationOptions {
    canvasInnerViewport: CanvasViewportSize;
    viewRef: MutableRefObject<ViewState>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    forceEndCanvasInteractionRef: MutableRefObject<() => void>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState>>;
    setConnectingSource: CanvasConnectionSession['setConnectingSource'];
    setConnectingTarget: CanvasConnectionSession['setConnectingTarget'];
    setConnectingInputType: CanvasConnectionSession['setConnectingInputType'];
    setMultiConnectingSourceIds: CanvasConnectionSession['setMultiConnectingSourceIds'];
    setMultiConnectingTargetIds: CanvasConnectionSession['setMultiConnectingTargetIds'];
    generateId: () => string;
}

export interface CanvasNodeCreationController {
    addNode: (
        type: string,
        x?: number,
        y?: number,
        sourceNodeId?: string,
        targetNodeId?: string,
        sourceNodeIds?: string[],
    ) => string;
    handleCreateNodeAtCanvasCenter: (type: string) => void;
    handleAddMemoryFileTextNode: (payload: { name: string; markdown: string }) => void;
}

/** Commands that create ordinary canvas nodes and commit their shared UI state. */
export function useCanvasNodeCreation({
    canvasInnerViewport,
    viewRef,
    nodesRef,
    selectedNodeIdsRef,
    forceEndCanvasInteractionRef,
    setNodes,
    setConnections,
    setSelectedNodeId,
    setSelectedNodeIds,
    setContextMenu,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMultiConnectingSourceIds,
    setMultiConnectingTargetIds,
    generateId,
}: UseCanvasNodeCreationOptions): CanvasNodeCreationController {
    const selectCreatedNode = useCallback((nodeId: string) => {
        setSelectedNodeId(nodeId);
        setSelectedNodeIds(new Set([nodeId]));
        selectedNodeIdsRef.current = new Set([nodeId]);
        syncMirroredCanvasSelectedNodeIds(selectedNodeIdsRef.current);
        forceEndCanvasInteractionRef.current();
    }, [
        forceEndCanvasInteractionRef,
        selectedNodeIdsRef,
        setSelectedNodeId,
        setSelectedNodeIds,
    ]);

    const addNode = useCallback((
        type: string,
        x?: number,
        y?: number,
        sourceNodeId?: string,
        targetNodeId?: string,
        sourceNodeIds?: string[],
    ) => {
        const id = generateId();
        const descriptor = resolveCanvasNodeCreationDescriptor(type);
        const dropPort = resolveConnectionDropPort({
            sourceNodeId,
            sourceNodeIds,
            targetNodeId,
        });
        const anchorX = x ?? 100;
        const anchorY = y ?? 100;
        setNodes((previous) => {
            const node = createNode(
                id,
                descriptor.createType,
                anchorX,
                anchorY,
                descriptor.name,
                descriptor.defaultSettings,
                previous,
            );
            if (descriptor.size) {
                node.width = descriptor.size.width;
                node.height = descriptor.size.height;
            }
            if (dropPort) {
                const placed = resolveConnectionDropNodePosition(
                    { x: anchorX, y: anchorY },
                    { w: node.width, h: node.height },
                    dropPort,
                );
                node.x = placed.x;
                node.y = placed.y;
            }
            return [...previous, node];
        });
        selectCreatedNode(id);

        const { incoming, outgoing } = buildNodeCreationConnections({
            nodeId: id,
            requestedType: type,
            sourceNodeId,
            targetNodeId,
            sourceNodeIds,
            sourceNodes: nodesRef.current,
            generateId,
        });
        if (incoming.length > 0) {
            setConnections((previous) => [...previous, ...incoming]);
        }
        if (outgoing.length > 0) {
            setConnections((previous) => [...previous, ...outgoing]);
        }

        setContextMenu({ visible: false, x: 0, y: 0 });
        setConnectingSource(null);
        setConnectingTarget(null);
        setConnectingInputType(null);
        setMultiConnectingSourceIds(null);
        setMultiConnectingTargetIds(null);
        return id;
    }, [
        generateId,
        nodesRef,
        selectCreatedNode,
        setConnections,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setContextMenu,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        setNodes,
    ]);

    const handleCreateNodeAtCanvasCenter = useCallback((type: string) => {
        const createType = resolveCanvasNodeCreateType(type);
        const custom = resolveCanvasNodeCreationDescriptor(type).size;
        const position = resolveCanvasCenterNodePosition(
            viewRef.current,
            canvasInnerViewport,
            custom ? { w: custom.width, h: custom.height } : getNodeDefaultSize(createType),
        );
        const nodeId = addNode(type, position.x, position.y);
        if (type === 'smart-build') {
            window.dispatchEvent(new CustomEvent('qiaodoumayi-open-director-3d', { detail: { nodeId } }));
        }
    }, [addNode, canvasInnerViewport, viewRef]);

    const handleAddMemoryFileTextNode = useCallback((payload: {
        name: string;
        markdown: string;
    }) => {
        const markdown = String(payload?.markdown || '').trim();
        if (!markdown) return;
        const name = String(payload?.name || '').trim() || '文本';
        const width = 320;
        const height = 400;
        const position = resolveCanvasCenterNodePosition(
            viewRef.current,
            canvasInnerViewport,
            { w: width, h: height },
        );
        const id = generateId();
        setNodes((previous) => {
            const node = createNode(id, 'text-node', position.x, position.y, name, {
                text: markdown,
                textNodeComposerOpen: false,
                textNodeUserFormatted: true,
            }, previous);
            node.width = width;
            node.height = height;
            node.content = markdown;
            node.prompt = markdown;
            return [...previous, node];
        });
        selectCreatedNode(id);
    }, [
        canvasInnerViewport,
        generateId,
        selectCreatedNode,
        setNodes,
        viewRef,
    ]);

    return {
        addNode,
        handleCreateNodeAtCanvasCenter,
        handleAddMemoryFileTextNode,
    };
}
