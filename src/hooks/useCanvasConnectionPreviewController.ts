import {
    useCallback,
    useEffect,
    useRef,
    type Dispatch,
    type MouseEvent as ReactMouseEvent,
    type MutableRefObject,
    type RefObject,
    type SetStateAction,
} from 'react';
import type { CanvasNode, NodeGroup, ViewState } from '../types';
import { clearConnectWireTargetHover } from '../utils/connectWireTargetHover';
import { canvasClientToWorld } from '../utils/canvasRenderScale';
import { resolvePointerDropTarget } from '../utils/resolvePointerDropTarget';
import { applyConnectingWirePreview } from '../app/canvasConnection/applyConnectingWirePreview';

export { getMultiConnectingLineElement } from '../app/canvasConnection/multiConnectingLineCache';

export interface ConnectionDropMenuState {
    visible: boolean;
    x: number;
    y: number;
    worldX?: number;
    worldY?: number;
    sourceNodeId?: string;
    sourceNodeIds?: string[];
    targetNodeId?: string;
    inputType?: string;
    stickyConnectionMenu?: boolean;
}

interface UseCanvasConnectionPreviewControllerOptions {
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    multiConnectingSourceIds?: string[] | null;
    multiConnectingTargetIds?: string[] | null;
    groupsRef?: MutableRefObject<NodeGroup[]>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    canvasRef: RefObject<HTMLDivElement>;
    viewRef: MutableRefObject<ViewState>;
    mousePosRef: MutableRefObject<{ x: number; y: number }>;
    connectingLineRef: RefObject<SVGGElement>;
    connectingLineReverseRef: RefObject<SVGGElement>;
    handleCanvasMouseMoveRef: MutableRefObject<(event: ReactMouseEvent) => void>;
    handleCanvasMouseUpRef: MutableRefObject<(event?: ReactMouseEvent) => void>;
    setContextMenu: Dispatch<SetStateAction<ConnectionDropMenuState>>;
    updateConnectingLineDOM: (
        groupEl: SVGGElement | null,
        fromX: number,
        fromY: number,
        toX: number,
        toY: number,
    ) => void;
}

export interface CanvasConnectionPreviewController {
    lastConnectingClientPosRef: MutableRefObject<{ x: number; y: number } | null>;
    lastConnectHoverNodeIdRef: MutableRefObject<string | null>;
    duplicateBlockedNodeIdsRef: MutableRefObject<Set<string>>;
    connectionMenuStickyRef: MutableRefObject<boolean>;
    connectingSourceRef: MutableRefObject<string | null>;
    connectingTargetRef: MutableRefObject<string | null>;
    connectingInputTypeRef: MutableRefObject<string | null>;
    multiConnectingSourceIdsRef: MutableRefObject<string[] | null | undefined>;
    multiConnectingTargetIdsRef: MutableRefObject<string[] | null | undefined>;
    connectingWireDraggingRef: MutableRefObject<boolean>;
    suppressConnectionMenuDismissClickRef: MutableRefObject<boolean>;
    clearConnectionDropMenuState: () => void;
    isConnectionDropMenuHit: (target: EventTarget | null) => boolean;
    resolveEventTargetElement: (
        event?: {
            target?: EventTarget | null;
            clientX?: number;
            clientY?: number;
        } | null,
    ) => HTMLElement | null;
    updateMultiConnectingPreviewTips: (
        tipX: number,
        tipY: number,
        options?: {
            sourceNodeIds?: string[] | null;
            targetNodeIds?: string[] | null;
        },
    ) => void;
    stickConnectionDropMenu: (
        clientX: number,
        clientY: number,
        options: {
            sourceNodeId?: string;
            targetNodeId?: string;
            sourceNodeIds?: string[];
            inputType?: string | null;
        },
    ) => void;
}

/** Owns connection preview refs, DOM updates and sticky drop-menu positioning. */
export function useCanvasConnectionPreviewController({
    connectingSource,
    connectingTarget,
    connectingInputType,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    groupsRef,
    nodesRef,
    canvasRef,
    viewRef,
    mousePosRef,
    connectingLineRef,
    connectingLineReverseRef,
    handleCanvasMouseMoveRef,
    handleCanvasMouseUpRef,
    setContextMenu,
    updateConnectingLineDOM,
}: UseCanvasConnectionPreviewControllerOptions): CanvasConnectionPreviewController {
    const lastConnectingClientPosRef = useRef<{ x: number; y: number } | null>(null);
    const lastConnectHoverNodeIdRef = useRef<string | null>(null);
    const duplicateBlockedNodeIdsRef = useRef<Set<string>>(new Set());
    const connectionMenuStickyRef = useRef(false);
    const connectingSourceRef = useRef(connectingSource);
    const connectingTargetRef = useRef(connectingTarget);
    const connectingInputTypeRef = useRef(connectingInputType);
    const multiConnectingSourceIdsRef = useRef(multiConnectingSourceIds);
    const multiConnectingTargetIdsRef = useRef(multiConnectingTargetIds);
    const connectingWireDraggingRef = useRef(false);
    const connectionMenuOpenRafRef = useRef(0);
    const suppressConnectionMenuDismissClickRef = useRef(false);

    connectingSourceRef.current = connectingSource;
    connectingTargetRef.current = connectingTarget;
    connectingInputTypeRef.current = connectingInputType;
    multiConnectingSourceIdsRef.current = multiConnectingSourceIds;
    multiConnectingTargetIdsRef.current = multiConnectingTargetIds;

    const clearConnectionDropMenuState = useCallback(() => {
        if (connectionMenuOpenRafRef.current) {
            cancelAnimationFrame(connectionMenuOpenRafRef.current);
            connectionMenuOpenRafRef.current = 0;
        }
        connectionMenuStickyRef.current = false;
        suppressConnectionMenuDismissClickRef.current = false;
        connectingWireDraggingRef.current = false;
        connectingSourceRef.current = null;
        connectingTargetRef.current = null;
        multiConnectingSourceIdsRef.current = null;
        multiConnectingTargetIdsRef.current = null;
        setContextMenu((previous) =>
            previous.visible &&
            (previous.sourceNodeId ||
                previous.targetNodeId ||
                (previous.sourceNodeIds && previous.sourceNodeIds.length > 0))
                ? { visible: false, x: 0, y: 0 }
                : previous,
        );
    }, [setContextMenu]);

    const isConnectionDropMenuHit = useCallback((target: EventTarget | null) => {
        const element = target as HTMLElement | null;
        return Boolean(element?.closest?.('[data-connection-drop-menu]'));
    }, []);

    const resolveEventTargetElement = useCallback((event?: {
        target?: EventTarget | null;
        clientX?: number;
        clientY?: number;
    } | null) => (
        resolvePointerDropTarget(
            event?.clientX,
            event?.clientY,
            event?.target,
        ) as HTMLElement | null
    ), []);

    const updateMultiConnectingPreviewTips = useCallback((
        tipX: number,
        tipY: number,
        options?: {
            sourceNodeIds?: string[] | null;
            targetNodeIds?: string[] | null;
        },
    ) => {
        applyConnectingWirePreview({
            multiSourceIds: options?.sourceNodeIds ?? multiConnectingSourceIds,
            multiTargetIds: options?.targetNodeIds ?? multiConnectingTargetIds,
            worldX: tipX,
            worldY: tipY,
            getNode: (id) => nodesRef.current.find((node) => node.id === id),
            groups: groupsRef?.current ?? [],
            nodes: nodesRef.current,
            connectingLine: connectingLineRef.current,
            connectingLineReverse: connectingLineReverseRef.current,
            updateConnectingLineDOM,
        });
    }, [
        connectingLineRef,
        connectingLineReverseRef,
        groupsRef,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
        nodesRef,
        updateConnectingLineDOM,
    ]);

    const stickConnectionDropMenu = useCallback((
        clientX: number,
        clientY: number,
        options: {
            sourceNodeId?: string;
            targetNodeId?: string;
            sourceNodeIds?: string[];
            inputType?: string | null;
        },
    ) => {
        const canvasRect = canvasRef.current?.getBoundingClientRect();
        if (!canvasRect) return;
        const world = canvasClientToWorld(
            clientX,
            clientY,
            {
                left: canvasRect.left,
                top: canvasRect.top,
                width: canvasRect.width,
                height: canvasRect.height,
            },
            viewRef.current,
            canvasRef.current,
        );
        connectionMenuStickyRef.current = true;
        connectingWireDraggingRef.current = false;
        suppressConnectionMenuDismissClickRef.current = true;
        window.setTimeout(() => {
            suppressConnectionMenuDismissClickRef.current = false;
        }, 450);
        mousePosRef.current = { x: world.x, y: world.y };
        applyConnectingWirePreview({
            sourceId: options.sourceNodeIds?.length ? null : (options.sourceNodeId ?? options.sourceNodeIds?.[0]),
            targetId: options.targetNodeId,
            multiSourceIds: options.sourceNodeIds,
            worldX: world.x,
            worldY: world.y,
            getNode: (id) => nodesRef.current.find((node) => node.id === id),
            groups: groupsRef?.current ?? [],
            nodes: nodesRef.current,
            connectingLine: connectingLineRef.current,
            connectingLineReverse: connectingLineReverseRef.current,
            updateConnectingLineDOM,
        });

        if (connectionMenuOpenRafRef.current) {
            cancelAnimationFrame(connectionMenuOpenRafRef.current);
        }
        connectionMenuOpenRafRef.current = requestAnimationFrame(() => {
            connectionMenuOpenRafRef.current = 0;
            if (!connectionMenuStickyRef.current) return;
            setContextMenu({
                visible: true,
                x: clientX,
                y: clientY,
                worldX: world.x,
                worldY: world.y,
                sourceNodeId: options.sourceNodeId,
                targetNodeId: options.targetNodeId,
                sourceNodeIds: options.sourceNodeIds,
                ...(options.inputType && options.inputType !== 'default'
                    ? { inputType: options.inputType }
                    : {}),
                stickyConnectionMenu: true,
            });
        });
    }, [
        canvasRef,
        connectingLineRef,
        connectingLineReverseRef,
        groupsRef,
        mousePosRef,
        nodesRef,
        setContextMenu,
        updateConnectingLineDOM,
        viewRef,
    ]);

    useEffect(() => {
        const active = Boolean(
            connectingSource ||
            connectingTarget ||
            multiConnectingSourceIds?.length ||
            multiConnectingTargetIds?.length
        );
        if (!active && connectionMenuStickyRef.current) {
            if (connectionMenuOpenRafRef.current) {
                cancelAnimationFrame(connectionMenuOpenRafRef.current);
                connectionMenuOpenRafRef.current = 0;
            }
            connectionMenuStickyRef.current = false;
        }
    }, [
        connectingSource,
        connectingTarget,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
    ]);

    useEffect(() => () => {
        if (connectionMenuOpenRafRef.current) {
            cancelAnimationFrame(connectionMenuOpenRafRef.current);
            connectionMenuOpenRafRef.current = 0;
        }
        clearConnectWireTargetHover(lastConnectHoverNodeIdRef);
    }, []);

    useEffect(() => {
        const isWireDrag = Boolean(
            connectingSource ||
            connectingTarget ||
            multiConnectingSourceIds?.length ||
            multiConnectingTargetIds?.length
        );
        if (!isWireDrag) {
            clearConnectWireTargetHover(lastConnectHoverNodeIdRef);
            connectingWireDraggingRef.current = false;
            return;
        }
        connectingWireDraggingRef.current = !connectionMenuStickyRef.current;
        const onWindowMove = (event: PointerEvent | MouseEvent) => {
            if (connectionMenuStickyRef.current) return;
            handleCanvasMouseMoveRef.current({
                clientX: event.clientX,
                clientY: event.clientY,
                buttons: 'buttons' in event ? (event.buttons || 1) : 1,
            } as ReactMouseEvent);
        };
        const onWindowUp = (event: MouseEvent) => {
            handleCanvasMouseUpRef.current({
                clientX: event.clientX,
                clientY: event.clientY,
                target: event.target,
            } as unknown as ReactMouseEvent);
        };
        // 只听 pointermove：鼠标会同时打出 mousemove + pointermove，热路径会跑两遍。
        window.addEventListener('pointermove', onWindowMove);
        window.addEventListener('mouseup', onWindowUp);
        window.addEventListener('pointerup', onWindowUp);
        window.addEventListener('pointercancel', onWindowUp);
        return () => {
            window.removeEventListener('pointermove', onWindowMove);
            window.removeEventListener('mouseup', onWindowUp);
            window.removeEventListener('pointerup', onWindowUp);
            window.removeEventListener('pointercancel', onWindowUp);
        };
    }, [
        connectingSource,
        connectingTarget,
        handleCanvasMouseMoveRef,
        handleCanvasMouseUpRef,
        multiConnectingSourceIds,
        multiConnectingTargetIds,
    ]);

    return {
        lastConnectingClientPosRef,
        lastConnectHoverNodeIdRef,
        duplicateBlockedNodeIdsRef,
        connectionMenuStickyRef,
        connectingSourceRef,
        connectingTargetRef,
        connectingInputTypeRef,
        multiConnectingSourceIdsRef,
        multiConnectingTargetIdsRef,
        connectingWireDraggingRef,
        suppressConnectionMenuDismissClickRef,
        clearConnectionDropMenuState,
        isConnectionDropMenuHit,
        resolveEventTargetElement,
        updateMultiConnectingPreviewTips,
        stickConnectionDropMenu,
    };
}
