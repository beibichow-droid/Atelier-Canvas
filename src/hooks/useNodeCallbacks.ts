import { useCallback, useEffect, useRef } from 'react';
import type { CanvasNode } from '../types';

export interface NodeCallbacks {
    onMouseDown: (e: React.MouseEvent) => void;
    onMouseUp: (e: React.MouseEvent) => void;
    onDelete: () => void;
    onStartResize: (direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' }) => void;
    onStartConnectFromOutput: (e: React.MouseEvent) => void;
    onStartConnectFromInput: (e: React.MouseEvent) => void;
    onBeginConnectGesture?: () => void;
    onConnectToInput: (e: React.MouseEvent) => void;
    onConnectToOutput: (e: React.MouseEvent) => void;
}

interface UseNodeCallbacksProps {
    nodes: CanvasNode[];
    nodesRef: React.RefObject<CanvasNode[]>;
    handleNodeMouseDown: (e: React.MouseEvent, node: CanvasNode) => void;
    handleNodeMouseUp: (e: React.MouseEvent, node: CanvasNode) => void;
    deleteNode: (nodeId: string) => void;
    handleStartResize: (nodeId: string, direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' }) => void;
    handleStartConnectFromOutput: (e: React.MouseEvent, nodeId: string) => void;
    handleStartConnectFromInput: (e: React.MouseEvent, nodeId: string) => void;
    onBeginConnectGesture?: () => void;
    handleConnectToInput: (e: React.MouseEvent, nodeId: string) => void;
    handleConnectToOutput: (e: React.MouseEvent, nodeId: string) => void;
}

/**
 * P1优化: 节点回调工厂 - 缓存回调函数避免破坏memo
 * 
 * 为每个节点创建并缓存回调函数，避免在渲染时创建新的函数引用
 * 这样可以让React.memo更有效地工作，减少不必要的重渲染
 */
export const useNodeCallbacks = ({
    nodes,
    nodesRef,
    handleNodeMouseDown,
    handleNodeMouseUp,
    deleteNode,
    handleStartResize,
    handleStartConnectFromOutput,
    handleStartConnectFromInput,
    onBeginConnectGesture,
    handleConnectToInput,
    handleConnectToOutput,
}: UseNodeCallbacksProps) => {
    const nodeCallbacksRef = useRef<Map<string, NodeCallbacks>>(new Map());

    // CanvasNodeSlot 会在节点本身未变化时跳过 render。事件回调因此不能捕获
    // “创建该节点那一帧”的 handler（那一帧可能正处于框选/API 回填等临时状态），
    // 否则新节点会永久保留旧的禁拖判断。稳定回调统一从 ref 读取最新 handler。
    const handlersRef = useRef({
        handleNodeMouseDown,
        handleNodeMouseUp,
        deleteNode,
        handleStartResize,
        handleStartConnectFromOutput,
        handleStartConnectFromInput,
        onBeginConnectGesture,
        handleConnectToInput,
        handleConnectToOutput,
    });
    handlersRef.current = {
        handleNodeMouseDown,
        handleNodeMouseUp,
        deleteNode,
        handleStartResize,
        handleStartConnectFromOutput,
        handleStartConnectFromInput,
        onBeginConnectGesture,
        handleConnectToInput,
        handleConnectToOutput,
    };
    const renderedNodeFallbackRef = useRef<Map<string, CanvasNode>>(new Map());

    const getNodeCallbacks = useCallback((renderedNode: CanvasNode) => {
        const nodeId = renderedNode.id;
        renderedNodeFallbackRef.current.set(nodeId, renderedNode);

        const cached = nodeCallbacksRef.current.get(nodeId);
        if (cached) return cached;

        const callbacks: NodeCallbacks = {
            onMouseDown: (e: React.MouseEvent) => {
                // 新节点已进入 React 树、但 nodesRef 的 effect 尚未执行时，仍允许它起拖。
                const node = nodesRef.current?.find(n => n.id === nodeId)
                    ?? renderedNodeFallbackRef.current.get(nodeId);
                if (node) handlersRef.current.handleNodeMouseDown(e, node);
            },
            onMouseUp: (e: React.MouseEvent) => {
                const node = nodesRef.current?.find(n => n.id === nodeId)
                    ?? renderedNodeFallbackRef.current.get(nodeId);
                if (node) handlersRef.current.handleNodeMouseUp(e, node);
            },
            onDelete: () => handlersRef.current.deleteNode(nodeId),
            onStartResize: (direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' }) =>
                handlersRef.current.handleStartResize(nodeId, direction),
            onStartConnectFromOutput: (e: React.MouseEvent) =>
                handlersRef.current.handleStartConnectFromOutput(e, nodeId),
            onStartConnectFromInput: (e: React.MouseEvent) =>
                handlersRef.current.handleStartConnectFromInput(e, nodeId),
            onBeginConnectGesture: () => handlersRef.current.onBeginConnectGesture?.(),
            onConnectToInput: (e: React.MouseEvent) =>
                handlersRef.current.handleConnectToInput(e, nodeId),
            onConnectToOutput: (e: React.MouseEvent) =>
                handlersRef.current.handleConnectToOutput(e, nodeId),
        };
        nodeCallbacksRef.current.set(nodeId, callbacks);
        return callbacks;
    }, [nodesRef]);

    // 清理已删除节点的回调缓存
    useEffect(() => {
        const currentIds = new Set(nodes.map(n => n.id));
        nodeCallbacksRef.current.forEach((_, id) => {
            if (!currentIds.has(id)) {
                nodeCallbacksRef.current.delete(id);
                renderedNodeFallbackRef.current.delete(id);
            }
        });
    }, [nodes]);

    return {
        getNodeCallbacks,
    };
};
