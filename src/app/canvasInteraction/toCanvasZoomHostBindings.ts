import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { ViewState } from '../../types';

export type CanvasZoomViewport = {
    canvasRef: RefObject<HTMLDivElement>;
    setView: Dispatch<SetStateAction<ViewState>>;
    viewRef: { current: ViewState };
    canvasContentRef?: RefObject<HTMLDivElement>;
    onViewFrame?: (view: ViewState) => void;
};

export type CanvasZoomLock = {
    isZoomLocked?: boolean;
};

export type CanvasZoomOverlay = {
    nodeCount?: number;
    canvasMounted?: boolean;
};

/** Camera refs + live frame. World write policy stays in onViewFrame. */
export function toCanvasZoomViewport(params: CanvasZoomViewport): CanvasZoomViewport {
    return params;
}

/** Zoom lock only. Overlay unmount is canvasMounted, not this flag. */
export function toCanvasZoomLock(params: CanvasZoomLock): CanvasZoomLock {
    return params;
}

/**
 * Overlay-unmount + settle size. canvasMounted is !canvasSuspendedForOverlay.
 * Wheel hijack and settle timers stay in useCanvasZoom.
 */
export function toCanvasZoomOverlay(params: CanvasZoomOverlay): CanvasZoomOverlay {
    return params;
}

/** Single App host: viewport + lock + overlay-unmount. */
export function toCanvasZoomHost(p: CanvasZoomViewport & CanvasZoomLock & CanvasZoomOverlay) {
    return {
        ...toCanvasZoomViewport({
            canvasRef: p.canvasRef,
            setView: p.setView,
            viewRef: p.viewRef,
            canvasContentRef: p.canvasContentRef,
            onViewFrame: p.onViewFrame,
        }),
        ...toCanvasZoomLock({ isZoomLocked: p.isZoomLocked }),
        ...toCanvasZoomOverlay({ nodeCount: p.nodeCount, canvasMounted: p.canvasMounted }),
    };
}
