import { expect, it } from 'vitest';
import {
    CANVAS_PINCH_MIN_DISTANCE,
    CANVAS_TOUCH_PAN_SLOP_PX,
    canvasPinchPair,
    decideCanvasTouchPointerDown,
    decideCanvasTouchPointerMove,
    decideCanvasTouchPointerUp,
    isCanvasPinchAnchorReady,
    resolveCanvasPinchView,
    shouldApplyCanvasPinchScale,
} from './canvasTouchPinchSession';

const downIdle = {
    pointerType: 'touch',
    overFullscreen: false,
    isGestureTarget: true,
    isPassthroughTarget: false,
    trackedPointerCount: 0,
    onNodeOrConnector: false,
    nodeDragActive: false,
    selecting: false,
    connecting: false,
    draggingGroup: false,
    draggingSelectionBounds: false,
    doodleCursor: false,
};

it('classifies touch down: pinch on a second finger, node passthrough before blocked, source/target wire only', () => {
    expect(decideCanvasTouchPointerDown({ ...downIdle, pointerType: 'mouse' }).type).toBe('ignore');
    expect(decideCanvasTouchPointerDown({ ...downIdle, pointerType: 'pen' }).type).toBe('blank-pan-pending');
    expect(decideCanvasTouchPointerDown({ ...downIdle, overFullscreen: true }).type).toBe('ignore');
    expect(decideCanvasTouchPointerDown({ ...downIdle, isPassthroughTarget: true }).type).toBe('passthrough-auto');
    expect(decideCanvasTouchPointerDown({ ...downIdle, trackedPointerCount: 1 }).type).toBe('pinch-begin');
    expect(decideCanvasTouchPointerDown({
        ...downIdle,
        onNodeOrConnector: true,
        connecting: true,
    }).type).toBe('node-passthrough');
    expect(decideCanvasTouchPointerDown({ ...downIdle, connecting: true }).type).toBe('blocked');
    expect(decideCanvasTouchPointerDown({ ...downIdle, selecting: true }).type).toBe('blocked');
    expect(decideCanvasTouchPointerDown({ ...downIdle, doodleCursor: true }).type).toBe('doodle');
    expect(decideCanvasTouchPointerDown(downIdle).type).toBe('blank-pan-pending');
});

it('uses the 10px touch slop and does not eat pinch with leftover pan', () => {
    const pending = { x: 0, y: 0 };
    expect(decideCanvasTouchPointerMove({
        pinchPointerCount: 2,
        isNodePassthrough: false,
        pending,
        isPanning: true,
        pointer: { x: 1, y: 1 },
    }).type).toBe('pinch');
    expect(decideCanvasTouchPointerMove({
        pinchPointerCount: 1,
        isNodePassthrough: true,
        pending,
        isPanning: false,
        pointer: { x: 40, y: 40 },
    }).type).toBe('node-passthrough');
    expect(decideCanvasTouchPointerMove({
        pinchPointerCount: 1,
        isNodePassthrough: false,
        pending,
        isPanning: false,
        pointer: { x: CANVAS_TOUCH_PAN_SLOP_PX - 1, y: 0 },
    }).type).toBe('wait-slop');
    expect(decideCanvasTouchPointerMove({
        pinchPointerCount: 1,
        isNodePassthrough: false,
        pending,
        isPanning: false,
        pointer: { x: CANVAS_TOUCH_PAN_SLOP_PX, y: 0 },
    })).toEqual({ type: 'begin-pan', dx: CANVAS_TOUCH_PAN_SLOP_PX, dy: 0 });
    expect(decideCanvasTouchPointerMove({
        pinchPointerCount: 1,
        isNodePassthrough: false,
        pending: null,
        isPanning: true,
        pointer: { x: 8, y: 8 },
    }).type).toBe('pan-schedule');
});

it('classifies touch up after deleting the released pointer', () => {
    expect(decideCanvasTouchPointerUp({
        tracked: false,
        remainingCount: 0,
        wasNodePassthrough: false,
        pendingOnly: false,
    }).type).toBe('restore-touch-action');
    expect(decideCanvasTouchPointerUp({
        tracked: true,
        remainingCount: 2,
        wasNodePassthrough: false,
        pendingOnly: false,
    }).type).toBe('pinch-continue');
    expect(decideCanvasTouchPointerUp({
        tracked: true,
        remainingCount: 1,
        wasNodePassthrough: false,
        pendingOnly: false,
    }).type).toBe('pinch-to-one');
    expect(decideCanvasTouchPointerUp({
        tracked: true,
        remainingCount: 0,
        wasNodePassthrough: true,
        pendingOnly: true,
    }).type).toBe('node-passthrough-end');
    expect(decideCanvasTouchPointerUp({
        tracked: true,
        remainingCount: 0,
        wasNodePassthrough: false,
        pendingOnly: true,
    }).type).toBe('pending-tap');
    expect(decideCanvasTouchPointerUp({
        tracked: true,
        remainingCount: 0,
        wasNodePassthrough: false,
        pendingOnly: false,
    }).type).toBe('live-release');
});

it('skips the first pinch frame and locked scale, then pans+zooms at the origin', () => {
    expect(canvasPinchPair({ x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({
        mid: { x: 5, y: 0 },
        dist: 10,
    });
    expect(isCanvasPinchAnchorReady(null, 12)).toBe(false);
    expect(isCanvasPinchAnchorReady({ x: 1, y: 1 }, CANVAS_PINCH_MIN_DISTANCE - 1)).toBe(false);
    expect(isCanvasPinchAnchorReady({ x: 1, y: 1 }, CANVAS_PINCH_MIN_DISTANCE)).toBe(true);
    expect(shouldApplyCanvasPinchScale(1.2, true)).toBe(false);
    expect(shouldApplyCanvasPinchScale(Number.POSITIVE_INFINITY, false)).toBe(false);

    const view = { x: 0, y: 0, zoom: 1 };
    const panned = resolveCanvasPinchView({
        view,
        mid: { x: 12, y: 4 },
        prevMid: { x: 10, y: 4 },
        dist: 20,
        prevDist: 20,
        origin: { x: 12, y: 4 },
        isZoomLocked: false,
        minZoom: 0.1,
        maxZoom: 8,
    });
    expect(panned.view).toEqual({ x: 2, y: 0, zoom: 1 });
    expect(panned.zooming).toBe(false);

    const zoomed = resolveCanvasPinchView({
        view,
        mid: { x: 10, y: 10 },
        prevMid: { x: 10, y: 10 },
        dist: 20,
        prevDist: 10,
        origin: { x: 10, y: 10 },
        isZoomLocked: false,
        minZoom: 0.1,
        maxZoom: 8,
    });
    expect(zoomed.view.zoom).toBe(2);
    expect(zoomed.zooming).toBe(true);

    const locked = resolveCanvasPinchView({
        view,
        mid: { x: 10, y: 10 },
        prevMid: { x: 10, y: 10 },
        dist: 20,
        prevDist: 10,
        origin: { x: 10, y: 10 },
        isZoomLocked: true,
        minZoom: 0.1,
        maxZoom: 8,
    });
    expect(locked.view.zoom).toBe(1);
    expect(locked.zooming).toBe(false);
});
