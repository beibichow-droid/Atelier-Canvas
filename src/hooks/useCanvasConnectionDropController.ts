import {
    useCallback,
    type Dispatch,
    type MouseEvent as ReactMouseEvent,
    type MutableRefObject,
    type RefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import { hasSamePortConnection } from '../utils/connectionDuplicate';
import { resolveCustomAgentDropInputType } from '../utils/customAgentConnectionDrop';
import { resolveFramesInputTypeForGenVideo } from '../utils/genVideoFramesConnection';
import { resolveGroupIdForMultiConnect } from '../utils/groupHelpers';
import { shouldTreatWireDropAsBlank } from '../utils/resolvePointerDropTarget';
import type { AlignmentGuide } from '../utils/snapToGrid';

interface ConnectionPoint {
    x: number;
    y: number;
}

interface InputDropTarget {
    nodeId: string;
    inputType: string;
}

interface ConnectionDropMenuOptions {
    sourceNodeId?: string;
    targetNodeId?: string;
    sourceNodeIds?: string[];
    inputType?: string | null;
}

interface UseCanvasConnectionDropControllerOptions {
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    multiConnectingSourceIds?: string[] | null;
    multiConnectingTargetIds?: string[] | null;
    canvasRef: RefObject<HTMLDivElement>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    nodeMapRef: MutableRefObject<Map<string, CanvasNode>>;
    connectionsRef: MutableRefObject<Connection[]>;
    groupsRef?: MutableRefObject<NodeGroup[]>;
    isDraggingSelectionBoundsRef?: MutableRefObject<boolean>;
    lastConnectingClientPosRef: MutableRefObject<ConnectionPoint | null>;
    connectionMenuStickyRef: MutableRefObject<boolean>;
    connectingSourceRef: MutableRefObject<string | null>;
    multiConnectingSourceIdsRef: MutableRefObject<string[] | null | undefined>;
    connectingWireDraggingRef: MutableRefObject<boolean>;
    suppressConnectionMenuDismissClickRef: MutableRefObject<boolean>;
    resolveEventTargetElement: (
        event?: {
            target?: EventTarget | null;
            clientX?: number;
            clientY?: number;
        } | null,
    ) => HTMLElement | null;
    stickConnectionDropMenu: (
        clientX: number,
        clientY: number,
        options: ConnectionDropMenuOptions,
    ) => void;
    clearConnectionDropMenuState: () => void;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setConnectingSource: Dispatch<SetStateAction<string | null>>;
    setConnectingTarget: Dispatch<SetStateAction<string | null>>;
    setConnectingInputType: (value: null) => void;
    setMultiConnectingSourceIds?: Dispatch<SetStateAction<string[] | null>>;
    setMultiConnectingTargetIds?: Dispatch<SetStateAction<string[] | null>>;
    onAlignmentGuidesChange?: (guides: AlignmentGuide[]) => void;
    generateId: () => string;
}

export interface CanvasConnectionDropController {
    isConnectionMenuActive: () => boolean;
    handleConnectionMouseUp: (
        event: ReactMouseEvent | undefined,
        hasActiveNodeDrag: boolean,
    ) => boolean;
    finalizeReverseConnectionAfterDrag: (event?: ReactMouseEvent) => void;
    handleConnectionBackgroundGuard: (target: HTMLElement) => boolean;
    handleConnectionBackgroundClick: (
        event: ReactMouseEvent,
        target: HTMLElement,
    ) => boolean;
}

export function collectMissingConnectionSourceIds(
    connections: Connection[],
    sourceIds: readonly string[],
    targetId: string,
    inputType: string | null | undefined = 'default',
): string[] {
    return sourceIds.filter(
        (sourceId) =>
            !hasSamePortConnection(
                connections,
                sourceId,
                targetId,
                inputType,
            ),
    );
}

/** Owns connection drop hit-testing, edge commits and click fallbacks. */
export function useCanvasConnectionDropController({
    connectingSource,
    connectingTarget,
    connectingInputType,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    canvasRef,
    nodesRef,
    nodeMapRef,
    connectionsRef,
    groupsRef,
    isDraggingSelectionBoundsRef,
    lastConnectingClientPosRef,
    connectionMenuStickyRef,
    connectingSourceRef,
    multiConnectingSourceIdsRef,
    connectingWireDraggingRef,
    suppressConnectionMenuDismissClickRef,
    resolveEventTargetElement,
    stickConnectionDropMenu,
    clearConnectionDropMenuState,
    setNodes,
    setConnections,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMultiConnectingSourceIds,
    setMultiConnectingTargetIds,
    onAlignmentGuidesChange,
    generateId,
}: UseCanvasConnectionDropControllerOptions): CanvasConnectionDropController {
    const getInputDropTargetAtClientPoint = useCallback((
        clientX: number,
        clientY: number,
    ): InputDropTarget | null => {
        if (
            typeof document === 'undefined' ||
            typeof document.elementsFromPoint !== 'function'
        ) {
            return null;
        }
        const hitElements = document.elementsFromPoint(clientX, clientY);
        for (const element of hitElements) {
            if (!(element instanceof HTMLElement)) continue;
            const dropRow = element.closest(
                '[data-agent-wire-drop-row]',
            ) as HTMLElement | null;
            const inputElement = element.closest(
                '[data-input-type]',
            ) as HTMLElement | null;
            const dropSection = element.closest(
                '[data-agent-wire-drop-section]',
            ) as HTMLElement | null;
            const anchor = dropRow || inputElement || dropSection;
            const nodeWrapper = anchor?.closest('.node-wrapper') as HTMLElement | null;
            const nodeId = nodeWrapper?.getAttribute('data-node-id');
            const inputType =
                dropRow?.getAttribute('data-agent-wire-drop-row') ||
                inputElement?.getAttribute('data-input-type') ||
                dropSection?.getAttribute('data-agent-wire-drop-section') ||
                null;
            if (nodeId && inputType) return { nodeId, inputType };
        }

        // Agent output/header/blank areas should still accept a default connection.
        for (const element of hitElements) {
            if (!(element instanceof HTMLElement)) continue;
            const nodeWrapper = element.closest(
                '.node-wrapper[data-node-type="custom-agent"]',
            ) as HTMLElement | null;
            const nodeId = nodeWrapper?.getAttribute('data-node-id');
            if (nodeId) return { nodeId, inputType: 'default' };
        }
        return null;
    }, []);

    const tryConnectSourceToInputDropTarget = useCallback((
        sourceId: string,
        clientX: number,
        clientY: number,
    ): boolean => {
        const dropTarget = getInputDropTargetAtClientPoint(clientX, clientY);
        if (!dropTarget || dropTarget.nodeId === sourceId) return false;

        const targetNode = nodeMapRef.current.get(dropTarget.nodeId);
        const sourceNode = nodeMapRef.current.get(sourceId);
        let inputType = dropTarget.inputType || 'default';
        if (targetNode?.type === 'custom-agent') {
            inputType = resolveCustomAgentDropInputType(sourceNode, inputType);
        }
        if (targetNode?.type === 'gen-video' && (inputType === 'default' || !inputType)) {
            inputType = resolveFramesInputTypeForGenVideo({
                targetNode,
                sourceNode,
                connections: connectionsRef.current || [],
                preferred: inputType,
            });
        }
        const allowMultipleConnections =
            inputType === 'agent_user_input' || inputType === 'agent_meta_prompt';
        if (inputType !== 'default' && !allowMultipleConnections) {
            setConnections((previous) =>
                previous.filter(
                    (connection) =>
                        !(
                            connection.to === dropTarget.nodeId &&
                            (connection.inputType || 'default') === inputType
                        ),
                ),
            );
        }

        const newConnection: Connection = {
            id: generateId(),
            from: sourceId,
            to: dropTarget.nodeId,
            ...(inputType !== 'default'
                ? { inputType: inputType as Connection['inputType'] }
                : {}),
        };
        setConnections((previous) => {
            if (
                hasSamePortConnection(
                    previous,
                    sourceId,
                    dropTarget.nodeId,
                    inputType,
                )
            ) {
                return previous;
            }
            return [...previous, newConnection];
        });
        if (targetNode?.type === 'preview') {
            setNodes((previous) =>
                previous.map((node) =>
                    node.id === sourceId
                        ? {
                              ...node,
                              settings: {
                                  ...(node.settings || {}),
                                  selectedPreviewId: dropTarget.nodeId,
                              },
                          }
                        : node,
                ),
            );
        }
        return true;
    }, [
        connectionsRef,
        generateId,
        getInputDropTargetAtClientPoint,
        nodeMapRef,
        setConnections,
        setNodes,
    ]);

    const handleConnectionMouseUp = useCallback((
        event: ReactMouseEvent | undefined,
        hasActiveNodeDrag: boolean,
    ): boolean => {
        if (
            multiConnectingSourceIds &&
            multiConnectingSourceIds.length > 0 &&
            event &&
            connectingWireDraggingRef.current &&
            !connectionMenuStickyRef.current &&
            !isDraggingSelectionBoundsRef?.current
        ) {
            const connectPos = lastConnectingClientPosRef.current ?? {
                x: event.clientX,
                y: event.clientY,
            };
            const target = resolveEventTargetElement({
                target: event.target,
                clientX: connectPos.x,
                clientY: connectPos.y,
            });
            const nodeWrapper = target?.closest?.('.node-wrapper') ?? null;
            const dropNodeId = nodeWrapper?.getAttribute('data-node-id');
            const dropOnOriginChrome =
                !!dropNodeId &&
                multiConnectingSourceIds.includes(dropNodeId) &&
                shouldTreatWireDropAsBlank(
                    dropNodeId,
                    dropNodeId,
                    nodeWrapper,
                    connectPos.x,
                    connectPos.y,
                );

            if (nodeWrapper && !dropOnOriginChrome) {
                const targetNodeId = nodeWrapper.getAttribute('data-node-id');
                console.log(`[handleCanvasMouseUp] multi-connect to node: ${targetNodeId}`);
                if (targetNodeId) {
                    const validSourceIds = multiConnectingSourceIds.filter(
                        (sourceId) => sourceId !== targetNodeId,
                    );
                    if (validSourceIds.length > 0) {
                        const connections = connectionsRef.current || [];
                        const groupConnectId = resolveGroupIdForMultiConnect(
                            multiConnectingSourceIds,
                            groupsRef?.current ?? [],
                            nodesRef.current,
                        );
                        const anyNewEdge = groupConnectId
                            ? !hasSamePortConnection(
                                  connections,
                                  validSourceIds[0],
                                  targetNodeId,
                                  'default',
                              )
                            : collectMissingConnectionSourceIds(
                                  connections,
                                  validSourceIds,
                                  targetNodeId,
                              ).length > 0;
                        if (!anyNewEdge) {
                            const position = lastConnectingClientPosRef.current ?? {
                                x: event.clientX,
                                y: event.clientY,
                            };
                            stickConnectionDropMenu(position.x, position.y, {
                                sourceNodeId: multiConnectingSourceIds[0],
                                sourceNodeIds: multiConnectingSourceIds,
                            });
                            if (!hasActiveNodeDrag) return true;
                        } else if (groupConnectId) {
                            const newConnection: Connection = {
                                id: generateId(),
                                from: validSourceIds[0],
                                to: targetNodeId,
                                fromGroupId: groupConnectId,
                                fromGroupNodeIds: validSourceIds,
                            };
                            setConnections((previous) => {
                                if (
                                    hasSamePortConnection(
                                        previous,
                                        validSourceIds[0],
                                        targetNodeId,
                                        'default',
                                    )
                                ) {
                                    return previous;
                                }
                                return [...previous, newConnection];
                            });
                        } else {
                            setConnections((previous) => {
                                const additions = collectMissingConnectionSourceIds(
                                    previous,
                                    validSourceIds,
                                    targetNodeId,
                                ).map((sourceId) => ({
                                    id: generateId(),
                                    from: sourceId,
                                    to: targetNodeId,
                                }));
                                return additions.length
                                    ? [...previous, ...additions]
                                    : previous;
                            });
                        }
                    }
                }
                if (!connectionMenuStickyRef.current) {
                    setMultiConnectingSourceIds?.(null);
                    setMultiConnectingTargetIds?.(null);
                }
            } else {
                console.log('[handleCanvasMouseUp] multi-connect to blank, sticking menu');
                const position = lastConnectingClientPosRef.current ?? {
                    x: event.clientX,
                    y: event.clientY,
                };
                stickConnectionDropMenu(position.x, position.y, {
                    sourceNodeId: multiConnectingSourceIds[0],
                    sourceNodeIds: multiConnectingSourceIds,
                });
            }
            if (!hasActiveNodeDrag) return true;
        }

        if (
            connectingSource &&
            event &&
            !connectionMenuStickyRef.current &&
            connectingWireDraggingRef.current &&
            !isDraggingSelectionBoundsRef?.current
        ) {
            const connectPos = lastConnectingClientPosRef.current ?? {
                x: event.clientX,
                y: event.clientY,
            };
            const target = resolveEventTargetElement({
                target: event.target,
                clientX: connectPos.x,
                clientY: connectPos.y,
            });
            if ((event as ReactMouseEvent & { __handledByCustomAgent?: boolean }).__handledByCustomAgent) {
                if (!hasActiveNodeDrag) return true;
            } else {
                const inputTypeElement = target?.closest?.('[data-input-type]') ?? null;
                if (
                    !inputTypeElement &&
                    tryConnectSourceToInputDropTarget(
                        connectingSource,
                        connectPos.x,
                        connectPos.y,
                    )
                ) {
                    clearConnectionDropMenuState();
                    setConnectingSource(null);
                    lastConnectingClientPosRef.current = null;
                    if (!hasActiveNodeDrag) return true;
                } else if (!inputTypeElement) {
                    const nodeWrapper = target?.closest?.('.node-wrapper') ?? null;
                    if (nodeWrapper) {
                        const targetNodeId = nodeWrapper.getAttribute('data-node-id');
                        if (
                            shouldTreatWireDropAsBlank(
                                targetNodeId,
                                connectingSource,
                                nodeWrapper,
                                connectPos.x,
                                connectPos.y,
                            )
                        ) {
                            stickConnectionDropMenu(connectPos.x, connectPos.y, {
                                sourceNodeId: connectingSource,
                            });
                        } else if (targetNodeId && targetNodeId !== connectingSource) {
                            const targetNode = nodeMapRef.current.get(targetNodeId);
                            if (targetNode?.type !== 'custom-agent' && targetNode) {
                                const framesInputType = resolveFramesInputTypeForGenVideo({
                                    targetNode,
                                    sourceNode: nodeMapRef.current.get(connectingSource),
                                    connections: connectionsRef.current || [],
                                    preferred: 'default',
                                });
                                if (
                                    hasSamePortConnection(
                                        connectionsRef.current || [],
                                        connectingSource,
                                        targetNodeId,
                                        framesInputType,
                                    )
                                ) {
                                    stickConnectionDropMenu(connectPos.x, connectPos.y, {
                                        sourceNodeId: connectingSource,
                                    });
                                } else {
                                    if (framesInputType !== 'default') {
                                        setConnections((previous) =>
                                            previous.filter(
                                                (connection) =>
                                                    !(
                                                        connection.to === targetNodeId &&
                                                        (connection.inputType || 'default') ===
                                                            framesInputType
                                                    ),
                                            ),
                                        );
                                    }
                                    const newConnection: Connection = {
                                        id: generateId(),
                                        from: connectingSource,
                                        to: targetNodeId,
                                        ...(framesInputType !== 'default'
                                            ? {
                                                  inputType:
                                                      framesInputType as Connection['inputType'],
                                              }
                                            : {}),
                                    };
                                    setConnections((previous) => [
                                        ...previous,
                                        newConnection,
                                    ]);
                                    if (targetNode.type === 'preview') {
                                        setNodes((previous) =>
                                            previous.map((node) =>
                                                node.id === connectingSource
                                                    ? {
                                                          ...node,
                                                          settings: {
                                                              ...(node.settings || {}),
                                                              selectedPreviewId: targetNodeId,
                                                          },
                                                      }
                                                    : node,
                                            ),
                                        );
                                    }
                                    clearConnectionDropMenuState();
                                    setConnectingSource(null);
                                }
                            }
                        } else {
                            const targetNode = targetNodeId
                                ? nodeMapRef.current.get(targetNodeId)
                                : undefined;
                            if (targetNode?.type !== 'custom-agent') {
                                clearConnectionDropMenuState();
                                setConnectingSource(null);
                            }
                        }
                    } else {
                        const position = lastConnectingClientPosRef.current ?? {
                            x: event.clientX,
                            y: event.clientY,
                        };
                        stickConnectionDropMenu(position.x, position.y, {
                            sourceNodeId: connectingSource,
                        });
                    }
                    if (!hasActiveNodeDrag) return true;
                }
            }
        }

        if (
            connectingTarget &&
            event &&
            !connectionMenuStickyRef.current &&
            connectingWireDraggingRef.current &&
            !isDraggingSelectionBoundsRef?.current
        ) {
            const position = lastConnectingClientPosRef.current ?? {
                x: event.clientX,
                y: event.clientY,
            };
            const target = resolveEventTargetElement({
                target: event.target,
                clientX: position.x,
                clientY: position.y,
            });
            const nodeWrapper = target?.closest?.('.node-wrapper') ?? null;
            if (nodeWrapper) {
                const sourceNodeId = nodeWrapper.getAttribute('data-node-id');
                if (
                    shouldTreatWireDropAsBlank(
                        sourceNodeId,
                        connectingTarget,
                        nodeWrapper,
                        position.x,
                        position.y,
                    )
                ) {
                    stickConnectionDropMenu(position.x, position.y, {
                        targetNodeId: connectingTarget,
                        ...(connectingInputType && connectingInputType !== 'default'
                            ? { inputType: connectingInputType }
                            : {}),
                    });
                } else if (sourceNodeId && sourceNodeId !== connectingTarget) {
                    const allowMultipleConnections =
                        connectingInputType === 'agent_user_input' ||
                        connectingInputType === 'agent_meta_prompt';
                    if (
                        hasSamePortConnection(
                            connectionsRef.current || [],
                            sourceNodeId,
                            connectingTarget,
                            connectingInputType,
                        )
                    ) {
                        const dropPosition = lastConnectingClientPosRef.current ?? {
                            x: event.clientX,
                            y: event.clientY,
                        };
                        stickConnectionDropMenu(dropPosition.x, dropPosition.y, {
                            targetNodeId: connectingTarget,
                            ...(connectingInputType && connectingInputType !== 'default'
                                ? { inputType: connectingInputType }
                                : {}),
                        });
                    } else {
                        if (
                            connectingInputType &&
                            connectingInputType !== 'default' &&
                            !allowMultipleConnections
                        ) {
                            setConnections((previous) =>
                                previous.filter(
                                    (connection) =>
                                        !(
                                            connection.to === connectingTarget &&
                                            (connection.inputType || 'default') ===
                                                connectingInputType
                                        ),
                                ),
                            );
                        }
                        const newConnection: Connection = {
                            id: generateId(),
                            from: sourceNodeId,
                            to: connectingTarget,
                            ...(connectingInputType && connectingInputType !== 'default'
                                ? {
                                      inputType:
                                          connectingInputType as Connection['inputType'],
                                  }
                                : {}),
                        };
                        setConnections((previous) => [...previous, newConnection]);
                        const targetNodeForPreview = nodeMapRef.current.get(connectingTarget);
                        if (targetNodeForPreview?.type === 'preview') {
                            setNodes((previous) =>
                                previous.map((node) =>
                                    node.id === sourceNodeId
                                        ? {
                                              ...node,
                                              settings: {
                                                  ...(node.settings || {}),
                                                  selectedPreviewId: connectingTarget,
                                              },
                                          }
                                        : node,
                                ),
                            );
                        }
                        clearConnectionDropMenuState();
                        setConnectingTarget(null);
                        setConnectingInputType(null);
                    }
                } else {
                    clearConnectionDropMenuState();
                    setConnectingTarget(null);
                    setConnectingInputType(null);
                }
            } else {
                const dropOnSelf = getInputDropTargetAtClientPoint(
                    position.x,
                    position.y,
                );
                if (
                    dropOnSelf &&
                    dropOnSelf.nodeId === connectingTarget &&
                    dropOnSelf.inputType === (connectingInputType || 'default')
                ) {
                    clearConnectionDropMenuState();
                    setConnectingTarget(null);
                    setConnectingInputType(null);
                    lastConnectingClientPosRef.current = null;
                } else {
                    stickConnectionDropMenu(position.x, position.y, {
                        targetNodeId: connectingTarget,
                        inputType: connectingInputType,
                    });
                }
            }
            if (!hasActiveNodeDrag) return true;
        }
        return false;
    }, [
        clearConnectionDropMenuState,
        connectingInputType,
        connectingSource,
        connectingTarget,
        connectingWireDraggingRef,
        connectionMenuStickyRef,
        connectionsRef,
        generateId,
        getInputDropTargetAtClientPoint,
        groupsRef,
        isDraggingSelectionBoundsRef,
        lastConnectingClientPosRef,
        multiConnectingSourceIds,
        nodeMapRef,
        nodesRef,
        resolveEventTargetElement,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setConnections,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        setNodes,
        stickConnectionDropMenu,
        tryConnectSourceToInputDropTarget,
    ]);

    const finalizeReverseConnectionAfterDrag = useCallback((event?: ReactMouseEvent) => {
        if (!connectingTarget || !event) return;
        const target = event.target as HTMLElement;
        let nodeWrapper = target.closest('.node-wrapper');
        if (!nodeWrapper && target.hasAttribute('data-node-id')) nodeWrapper = target;
        if (!nodeWrapper) {
            let current = target.parentElement;
            while (current && current !== canvasRef.current) {
                if (
                    current.classList.contains('node-wrapper') ||
                    current.hasAttribute('data-node-id')
                ) {
                    nodeWrapper = current;
                    break;
                }
                current = current.parentElement;
            }
        }
        if (!nodeWrapper) return;

        const sourceNodeId = nodeWrapper.getAttribute('data-node-id');
        if (sourceNodeId && sourceNodeId !== connectingTarget) {
            const allowMultipleConnections =
                connectingInputType === 'agent_user_input' ||
                connectingInputType === 'agent_meta_prompt';
            if (
                connectingInputType &&
                connectingInputType !== 'default' &&
                !allowMultipleConnections
            ) {
                setConnections((previous) =>
                    previous.filter(
                        (connection) =>
                            !(
                                connection.to === connectingTarget &&
                                (connection.inputType || 'default') ===
                                    connectingInputType
                            ),
                    ),
                );
            }
            const newConnection: Connection = {
                id: generateId(),
                from: sourceNodeId,
                to: connectingTarget,
                ...(connectingInputType && connectingInputType !== 'default'
                    ? { inputType: connectingInputType as Connection['inputType'] }
                    : {}),
            };
            setConnections((previous) => {
                if (
                    hasSamePortConnection(
                        previous,
                        sourceNodeId,
                        connectingTarget,
                        connectingInputType,
                    )
                ) {
                    return previous;
                }
                return [...previous, newConnection];
            });
        }
        setConnectingTarget(null);
        setConnectingInputType(null);
    }, [
        canvasRef,
        connectingInputType,
        connectingTarget,
        generateId,
        setConnectingInputType,
        setConnectingTarget,
        setConnections,
    ]);

    const isConnectionMenuActive = useCallback(() => Boolean(
        suppressConnectionMenuDismissClickRef.current ||
        (connectionMenuStickyRef.current &&
            (connectingSource ||
                connectingTarget ||
                multiConnectingSourceIds?.length ||
                multiConnectingTargetIds?.length)),
    ), [
        connectingSource,
        connectingTarget,
        connectionMenuStickyRef,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
        suppressConnectionMenuDismissClickRef,
    ]);

    const handleConnectionBackgroundGuard = useCallback((
        target: HTMLElement,
    ): boolean => {
        if (suppressConnectionMenuDismissClickRef.current) return true;
        if (
            connectionMenuStickyRef.current &&
            (connectingSource ||
                connectingTarget ||
                multiConnectingSourceIds?.length ||
                multiConnectingTargetIds?.length)
        ) {
            const nodeWrapper = target.closest('.node-wrapper');
            if (!nodeWrapper) {
                clearConnectionDropMenuState();
                setConnectingSource(null);
                setConnectingTarget(null);
                setConnectingInputType(null);
                setMultiConnectingSourceIds?.(null);
                setMultiConnectingTargetIds?.(null);
                lastConnectingClientPosRef.current = null;
                onAlignmentGuidesChange?.([]);
                return true;
            }
        }
        return false;
    }, [
        clearConnectionDropMenuState,
        connectingSource,
        connectingTarget,
        connectionMenuStickyRef,
        lastConnectingClientPosRef,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
        onAlignmentGuidesChange,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        suppressConnectionMenuDismissClickRef,
    ]);

    const handleConnectionBackgroundClick = useCallback((
        event: ReactMouseEvent,
        target: HTMLElement,
    ): boolean => {
        const clickMultiSourceIds = multiConnectingSourceIdsRef.current;
        if (
            clickMultiSourceIds &&
            clickMultiSourceIds.length > 0 &&
            !connectionMenuStickyRef.current &&
            connectingWireDraggingRef.current
        ) {
            const nodeWrapper = target.closest('.node-wrapper');
            if (nodeWrapper) {
                const targetNodeId = nodeWrapper.getAttribute('data-node-id');
                if (targetNodeId) {
                    const validSourceIds = clickMultiSourceIds.filter(
                        (sourceId) => sourceId !== targetNodeId,
                    );
                    if (validSourceIds.length > 0) {
                        const missingSourceIds = collectMissingConnectionSourceIds(
                            connectionsRef.current || [],
                            validSourceIds,
                            targetNodeId,
                        );
                        if (missingSourceIds.length === 0) {
                            const position = lastConnectingClientPosRef.current ?? {
                                x: event.clientX,
                                y: event.clientY,
                            };
                            stickConnectionDropMenu(position.x, position.y, {
                                sourceNodeId: clickMultiSourceIds[0],
                                sourceNodeIds: clickMultiSourceIds,
                            });
                            return true;
                        }
                        setConnections((previous) => {
                            const additions = collectMissingConnectionSourceIds(
                                previous,
                                validSourceIds,
                                targetNodeId,
                            ).map((sourceId) => ({
                                id: generateId(),
                                from: sourceId,
                                to: targetNodeId,
                            }));
                            return additions.length
                                ? [...previous, ...additions]
                                : previous;
                        });
                    }
                }
                clearConnectionDropMenuState();
                setMultiConnectingSourceIds?.(null);
                setMultiConnectingTargetIds?.(null);
            } else {
                const position = lastConnectingClientPosRef.current ?? {
                    x: event.clientX,
                    y: event.clientY,
                };
                stickConnectionDropMenu(position.x, position.y, {
                    sourceNodeId: clickMultiSourceIds[0],
                    sourceNodeIds: clickMultiSourceIds,
                });
            }
            return true;
        }

        if (
            connectingSourceRef.current &&
            !connectionMenuStickyRef.current &&
            connectingWireDraggingRef.current
        ) {
            if ((event as ReactMouseEvent & { __handledByCustomAgent?: boolean }).__handledByCustomAgent) {
                return true;
            }
            if (target.closest('[data-input-type]')) return true;

            const connectPos = lastConnectingClientPosRef.current ?? {
                x: event.clientX,
                y: event.clientY,
            };
            const dropTarget = resolveEventTargetElement({
                target: event.target,
                clientX: connectPos.x,
                clientY: connectPos.y,
            });
            if (
                tryConnectSourceToInputDropTarget(
                    connectingSourceRef.current,
                    connectPos.x,
                    connectPos.y,
                )
            ) {
                clearConnectionDropMenuState();
                setConnectingSource(null);
                lastConnectingClientPosRef.current = null;
                return true;
            }

            const nodeWrapper = dropTarget?.closest?.('.node-wrapper') ?? null;
            if (nodeWrapper) {
                const targetNodeId = nodeWrapper.getAttribute('data-node-id');
                if (targetNodeId && targetNodeId !== connectingSource) {
                    const targetNode = nodeMapRef.current.get(targetNodeId);
                    if (targetNode?.type === 'custom-agent') return true;

                    const framesInputType = resolveFramesInputTypeForGenVideo({
                        targetNode,
                        sourceNode: nodeMapRef.current.get(connectingSourceRef.current),
                        connections: connectionsRef.current || [],
                        preferred: 'default',
                    });
                    if (
                        hasSamePortConnection(
                            connectionsRef.current || [],
                            connectingSourceRef.current,
                            targetNodeId,
                            framesInputType,
                        )
                    ) {
                        stickConnectionDropMenu(connectPos.x, connectPos.y, {
                            sourceNodeId: connectingSourceRef.current,
                        });
                        return true;
                    }
                    if (framesInputType !== 'default') {
                        setConnections((previous) =>
                            previous.filter(
                                (connection) =>
                                    !(
                                        connection.to === targetNodeId &&
                                        (connection.inputType || 'default') === framesInputType
                                    ),
                            ),
                        );
                    }
                    const newConnection: Connection = {
                        id: generateId(),
                        from: connectingSourceRef.current,
                        to: targetNodeId,
                        ...(framesInputType !== 'default'
                            ? { inputType: framesInputType as Connection['inputType'] }
                            : {}),
                    };
                    setConnections((previous) => [...previous, newConnection]);
                    if (targetNode?.type === 'preview') {
                        setNodes((previous) =>
                            previous.map((node) =>
                                node.id === connectingSourceRef.current
                                    ? {
                                          ...node,
                                          settings: {
                                              ...(node.settings || {}),
                                              selectedPreviewId: targetNodeId,
                                          },
                                      }
                                    : node,
                            ),
                        );
                    }
                    clearConnectionDropMenuState();
                    setConnectingSource(null);
                } else {
                    if (
                        shouldTreatWireDropAsBlank(
                            targetNodeId,
                            connectingSourceRef.current,
                            nodeWrapper,
                            connectPos.x,
                            connectPos.y,
                        )
                    ) {
                        stickConnectionDropMenu(connectPos.x, connectPos.y, {
                            sourceNodeId: connectingSourceRef.current,
                        });
                        return true;
                    }
                    const targetNode = targetNodeId
                        ? nodeMapRef.current.get(targetNodeId)
                        : undefined;
                    if (targetNode?.type === 'custom-agent') return true;
                    clearConnectionDropMenuState();
                    setConnectingSource(null);
                }
            } else {
                if (
                    tryConnectSourceToInputDropTarget(
                        connectingSourceRef.current,
                        connectPos.x,
                        connectPos.y,
                    )
                ) {
                    clearConnectionDropMenuState();
                    setConnectingSource(null);
                    lastConnectingClientPosRef.current = null;
                    return true;
                }
                stickConnectionDropMenu(connectPos.x, connectPos.y, {
                    sourceNodeId: connectingSourceRef.current,
                });
            }
            return true;
        }

        if (connectingTarget && !connectionMenuStickyRef.current) {
            const position = lastConnectingClientPosRef.current ?? {
                x: event.clientX,
                y: event.clientY,
            };
            const dropTarget = resolveEventTargetElement({
                target: event.target,
                clientX: position.x,
                clientY: position.y,
            });
            const nodeWrapper = dropTarget?.closest?.('.node-wrapper') ?? null;
            if (nodeWrapper) {
                const sourceNodeId = nodeWrapper.getAttribute('data-node-id');
                if (
                    shouldTreatWireDropAsBlank(
                        sourceNodeId,
                        connectingTarget,
                        nodeWrapper,
                        position.x,
                        position.y,
                    )
                ) {
                    stickConnectionDropMenu(position.x, position.y, {
                        targetNodeId: connectingTarget,
                        ...(connectingInputType && connectingInputType !== 'default'
                            ? { inputType: connectingInputType }
                            : {}),
                    });
                    return true;
                }
                if (sourceNodeId && sourceNodeId !== connectingTarget) {
                    if (
                        hasSamePortConnection(
                            connectionsRef.current || [],
                            sourceNodeId,
                            connectingTarget,
                            connectingInputType,
                        )
                    ) {
                        stickConnectionDropMenu(position.x, position.y, {
                            targetNodeId: connectingTarget,
                            ...(connectingInputType && connectingInputType !== 'default'
                                ? { inputType: connectingInputType }
                                : {}),
                        });
                        return true;
                    }
                    const allowMultipleConnections =
                        connectingInputType === 'agent_user_input' ||
                        connectingInputType === 'agent_meta_prompt';
                    if (
                        connectingInputType &&
                        connectingInputType !== 'default' &&
                        !allowMultipleConnections
                    ) {
                        setConnections((previous) =>
                            previous.filter(
                                (connection) =>
                                    !(
                                        connection.to === connectingTarget &&
                                        (connection.inputType || 'default') ===
                                            connectingInputType
                                    ),
                            ),
                        );
                    }
                    const newConnection: Connection = {
                        id: generateId(),
                        from: sourceNodeId,
                        to: connectingTarget,
                        ...(connectingInputType && connectingInputType !== 'default'
                            ? {
                                  inputType:
                                      connectingInputType as Connection['inputType'],
                              }
                            : {}),
                    };
                    setConnections((previous) => [...previous, newConnection]);
                    const targetNodeForPreview = nodeMapRef.current.get(connectingTarget);
                    if (targetNodeForPreview?.type === 'preview') {
                        setNodes((previous) =>
                            previous.map((node) =>
                                node.id === sourceNodeId
                                    ? {
                                          ...node,
                                          settings: {
                                              ...(node.settings || {}),
                                              selectedPreviewId: connectingTarget,
                                          },
                                      }
                                    : node,
                            ),
                        );
                    }
                }
                clearConnectionDropMenuState();
                setConnectingTarget(null);
                setConnectingInputType(null);
            } else {
                if (canvasRef.current?.getBoundingClientRect()) {
                    const dropOnSelf = getInputDropTargetAtClientPoint(
                        position.x,
                        position.y,
                    );
                    if (
                        dropOnSelf &&
                        dropOnSelf.nodeId === connectingTarget &&
                        dropOnSelf.inputType === (connectingInputType || 'default')
                    ) {
                        clearConnectionDropMenuState();
                        setConnectingTarget(null);
                        setConnectingInputType(null);
                        lastConnectingClientPosRef.current = null;
                        return true;
                    }
                    stickConnectionDropMenu(position.x, position.y, {
                        targetNodeId: connectingTarget,
                        inputType: connectingInputType,
                    });
                    return true;
                }
                clearConnectionDropMenuState();
                setConnectingTarget(null);
                setConnectingInputType(null);
            }
            return true;
        }
        return false;
    }, [
        canvasRef,
        clearConnectionDropMenuState,
        connectingInputType,
        connectingSource,
        connectingSourceRef,
        connectingTarget,
        connectingWireDraggingRef,
        connectionMenuStickyRef,
        connectionsRef,
        generateId,
        getInputDropTargetAtClientPoint,
        lastConnectingClientPosRef,
        multiConnectingSourceIds,
        multiConnectingSourceIdsRef,
        multiConnectingTargetIds,
        nodeMapRef,
        onAlignmentGuidesChange,
        resolveEventTargetElement,
        setConnectingInputType,
        setConnectingSource,
        setConnectingTarget,
        setConnections,
        setMultiConnectingSourceIds,
        setMultiConnectingTargetIds,
        setNodes,
        stickConnectionDropMenu,
        suppressConnectionMenuDismissClickRef,
        tryConnectSourceToInputDropTarget,
    ]);

    return {
        isConnectionMenuActive,
        handleConnectionMouseUp,
        finalizeReverseConnectionAfterDrag,
        handleConnectionBackgroundGuard,
        handleConnectionBackgroundClick,
    };
}
