export type CanvasStageDropMenu = {
    visible: boolean;
    sourceNodeId?: string | null;
    targetNodeId?: string | null;
    sourceNodeIds?: string[] | null;
};

/** Leave-canvas wire check uses !== null; empty string still counts as an active gesture. */
export function isCanvasStageLeaveWireActive(p: {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null | undefined;
    multiConnectingTargetIds: string[] | null | undefined;
}): boolean {
    return (
        p.connectingSource !== null ||
        p.connectingTarget !== null ||
        !!p.multiConnectingSourceIds?.length ||
        !!p.multiConnectingTargetIds?.length
    );
}

/** Stage CSS `canvas-connecting-wire` uses truthiness, matching the current class contract. */
export function isCanvasStageConnectingWireClass(p: {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null | undefined;
    multiConnectingTargetIds: string[] | null | undefined;
}): boolean {
    return Boolean(
        p.connectingSource ||
            p.multiConnectingSourceIds?.length ||
            p.connectingTarget ||
            p.multiConnectingTargetIds?.length,
    );
}

export function isCanvasStageConnectionDropMenuOpen(menu: CanvasStageDropMenu): boolean {
    return Boolean(
        menu.visible &&
            (menu.sourceNodeId || menu.targetNodeId || menu.sourceNodeIds?.length),
    );
}

/** Leave uses React drag id or the live ref; visual class uses React drag id only. */
export function isCanvasStageLeaveNodeDragging(
    dragNodeId: string | null,
    dragNodeIdRef: string | null,
): boolean {
    return dragNodeId != null || dragNodeIdRef != null;
}

/** Leave pan is React isPanning or the live ref, not isCanvasPanningActive. */
export function isCanvasStageLeavePanning(isPanning: boolean, isPanningRef: boolean): boolean {
    return isPanning || isPanningRef;
}

export function shouldCancelWireOnStageLeave(
    connectionActive: boolean,
    dropMenuOpen: boolean,
    honorLeave = true,
): boolean {
    return honorLeave && connectionActive && !dropMenuOpen;
}

export function shouldEndNodeDragOnStageLeave(
    nodeDragging: boolean,
    buttons: number,
    honorLeave = true,
): boolean {
    return honorLeave && nodeDragging && (buttons & 1) === 0;
}

export function shouldIdleResetOnStageLeave(p: {
    connectionActive: boolean;
    nodeDragging: boolean;
    actuallyPanning: boolean;
}): boolean {
    return !p.connectionActive && !p.nodeDragging && !p.actuallyPanning;
}

export function isCanvasStageDoodlePenDown(activeTool: string, pointerType: string): boolean {
    return activeTool === 'doodle' && pointerType === 'pen';
}
