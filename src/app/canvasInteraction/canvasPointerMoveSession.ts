export type CanvasPointerMoveSession =
    | { type: 'ignore' }
    | { type: 'pan-live-schedule' }
    | { type: 'pan-pending' }
    | { type: 'continue' };

/**
 * Canvas mousemove session router.
 * Live pan is owned by the window listener when attached; leftover React
 * pan without that listener still schedules a frame. Wire drag must not be
 * eaten by a leftover panning flag.
 */
export function decideCanvasPointerMoveSession(p: {
    overFullscreenModal: boolean;
    draggingSelectionBounds: boolean;
    isPanning: boolean;
    isWireDrag: boolean;
    panWindowMoveAttached: boolean;
    pendingPan: boolean;
    draggingGroup: boolean;
}): CanvasPointerMoveSession {
    if (p.overFullscreenModal) return { type: 'ignore' };
    if (p.draggingSelectionBounds) return { type: 'ignore' };
    if (p.isPanning && !p.isWireDrag) {
        return p.panWindowMoveAttached ? { type: 'ignore' } : { type: 'pan-live-schedule' };
    }
    if (
        p.pendingPan &&
        !p.isWireDrag &&
        !p.draggingGroup &&
        !p.draggingSelectionBounds
    ) {
        return { type: 'pan-pending' };
    }
    return { type: 'continue' };
}

export function isCanvasWireDragActive(p: {
    connectingSource: string | null;
    connectingTarget: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
}): boolean {
    return (
        !!p.connectingSource ||
        !!p.connectingTarget ||
        !!(p.multiConnectingSourceIds && p.multiConnectingSourceIds.length > 0) ||
        !!(p.multiConnectingTargetIds && p.multiConnectingTargetIds.length > 0)
    );
}
