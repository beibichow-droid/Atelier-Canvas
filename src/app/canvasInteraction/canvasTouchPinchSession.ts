import type { ViewState } from '../../types';
import { panCanvasView, zoomCanvasViewAtOrigin } from '../../utils/canvasTrackpadGestures';
import { isTouchLike } from './canvasPointerKind';
import { shouldBeginCanvasPan } from './canvasPanPolicy';

/** 触屏空白待定平移起手阈值；比鼠标 1px 更宽，避免点选被当成平移 */
export const CANVAS_TOUCH_PAN_SLOP_PX = 10;

/** 双指距离过近时不当捏合，等下一帧锚点 */
export const CANVAS_PINCH_MIN_DISTANCE = 8;

const PINCH_SCALE_EPSILON = 1e-5;
const PINCH_ZOOM_DELTA = 0.0001;

export type CanvasTouchPointerDownSession =
    | { type: 'ignore' }
    | { type: 'passthrough-auto' }
    | { type: 'pinch-begin' }
    | { type: 'node-passthrough' }
    | { type: 'blocked' }
    | { type: 'doodle' }
    | { type: 'blank-pan-pending' };

export type CanvasTouchPointerMoveSession =
    | { type: 'pinch' }
    | { type: 'node-passthrough' }
    | { type: 'wait-slop' }
    | { type: 'begin-pan'; dx: number; dy: number }
    | { type: 'pan-schedule' }
    | { type: 'continue' };

export type CanvasTouchPointerUpSession =
    | { type: 'ignore' }
    | { type: 'restore-touch-action' }
    | { type: 'pinch-continue' }
    | { type: 'pinch-to-one' }
    | { type: 'node-passthrough-end' }
    | { type: 'pending-tap' }
    | { type: 'live-release' };

export function canvasPinchPair(
    a: { x: number; y: number },
    b: { x: number; y: number },
): { mid: { x: number; y: number }; dist: number } {
    return {
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        dist: Math.hypot(a.x - b.x, a.y - b.y),
    };
}

export function isCanvasPinchAnchorReady(
    prevMid: { x: number; y: number } | null,
    prevDist: number | null,
    minDistance = CANVAS_PINCH_MIN_DISTANCE,
): prevMid is { x: number; y: number } {
    return !!prevMid && prevDist != null && prevDist >= minDistance;
}

export function shouldApplyCanvasPinchScale(scaleFactor: number, isZoomLocked: boolean): boolean {
    return !isZoomLocked && Number.isFinite(scaleFactor) && Math.abs(scaleFactor - 1) > PINCH_SCALE_EPSILON;
}

/**
 * Classify touch pointerdown. Capture / mouseup / pan-origin writes stay in the hook.
 * Connecting is source/target only — not batch multi-connect.
 */
export function decideCanvasTouchPointerDown(p: {
    pointerType: string;
    overFullscreen: boolean;
    isGestureTarget: boolean;
    isPassthroughTarget: boolean;
    trackedPointerCount: number;
    onNodeOrConnector: boolean;
    nodeDragActive: boolean;
    selecting: boolean;
    connecting: boolean;
    draggingGroup: boolean;
    draggingSelectionBounds: boolean;
    doodleCursor: boolean;
}): CanvasTouchPointerDownSession {
    if (!isTouchLike(p.pointerType)) return { type: 'ignore' };
    if (p.overFullscreen) return { type: 'ignore' };
    if (!p.isGestureTarget) return { type: 'ignore' };
    if (p.isPassthroughTarget) return { type: 'passthrough-auto' };
    if (p.trackedPointerCount >= 1) return { type: 'pinch-begin' };
    if (p.onNodeOrConnector) return { type: 'node-passthrough' };
    if (
        p.nodeDragActive ||
        p.selecting ||
        p.connecting ||
        p.draggingGroup ||
        p.draggingSelectionBounds
    ) {
        return { type: 'blocked' };
    }
    if (p.doodleCursor) return { type: 'doodle' };
    return { type: 'blank-pan-pending' };
}

export function decideCanvasTouchPointerMove(p: {
    pinchPointerCount: number;
    isNodePassthrough: boolean;
    pending: { x: number; y: number } | null;
    isPanning: boolean;
    pointer: { x: number; y: number };
}): CanvasTouchPointerMoveSession {
    if (p.pinchPointerCount >= 2) return { type: 'pinch' };
    if (p.isNodePassthrough) return { type: 'node-passthrough' };
    if (p.pending && !p.isPanning) {
        const dx = p.pointer.x - p.pending.x;
        const dy = p.pointer.y - p.pending.y;
        if (!shouldBeginCanvasPan(dx, dy, CANVAS_TOUCH_PAN_SLOP_PX)) return { type: 'wait-slop' };
        return { type: 'begin-pan', dx, dy };
    }
    if (p.isPanning) return { type: 'pan-schedule' };
    return { type: 'continue' };
}

/** remainingCount is after deleting the released pointer when tracked. */
export function decideCanvasTouchPointerUp(p: {
    tracked: boolean;
    remainingCount: number;
    wasNodePassthrough: boolean;
    pendingOnly: boolean;
}): CanvasTouchPointerUpSession {
    if (!p.tracked) {
        return p.remainingCount === 0 ? { type: 'restore-touch-action' } : { type: 'ignore' };
    }
    if (p.remainingCount >= 2) return { type: 'pinch-continue' };
    if (p.remainingCount === 1) return { type: 'pinch-to-one' };
    if (p.wasNodePassthrough) return { type: 'node-passthrough-end' };
    if (p.pendingOnly) return { type: 'pending-tap' };
    return { type: 'live-release' };
}

export function resolveCanvasPinchView(p: {
    view: ViewState;
    mid: { x: number; y: number };
    prevMid: { x: number; y: number };
    dist: number;
    prevDist: number;
    origin: { x: number; y: number };
    isZoomLocked: boolean;
    minZoom: number;
    maxZoom: number;
}): { view: ViewState; zooming: boolean } {
    const scaleFactor = p.dist / p.prevDist;
    let next = panCanvasView(p.view, p.mid.x - p.prevMid.x, p.mid.y - p.prevMid.y);
    if (shouldApplyCanvasPinchScale(scaleFactor, p.isZoomLocked)) {
        next = zoomCanvasViewAtOrigin(
            next,
            scaleFactor,
            p.origin.x,
            p.origin.y,
            { minZoom: p.minZoom, maxZoom: p.maxZoom },
        );
    }
    return {
        view: next,
        zooming: Math.abs(next.zoom - p.view.zoom) > PINCH_ZOOM_DELTA,
    };
}
