import { expect, it } from 'vitest';
import {
    CANVAS_PAN_SLOP_PX,
    createCanvasPanOrigin,
    decidePanWindowMove,
    isReactViewBehindViewRef,
    nextLivePanPosition,
    shouldBeginCanvasPan,
    shouldCancelPendingPanOnRelease,
    shouldEndLivePanOnWindowRelease,
    shouldSkipCanvasViewportCatchUp,
    shouldSkipCanvasWorldViewSync,
    resolveNodesVisibilityView,
    CANVAS_ZOOM_PAN_HANDOFF_MS,
    CANVAS_ZOOM_VIEW_COMMIT_MS,
    shouldEnableCanvasGestureLite,
    shouldEnableCanvasPanLite,
} from './canvasPanPolicy';
import {
    applySelectionBoxDivStyle,
    applyVisiblePositionsToNodes,
    collectVisibleDragPositionUpdates,
    sameAlignmentGuides,
} from './selectionBoxDom';
import { isCurrentNodeElement } from './canvasEventHitTest';
import { getResizeAspectRatioLockDims, planNodeResizeFrame } from './nodeResizeGeometry';
import type { CanvasNode } from '../../types';
import type { AlignmentGuide } from '../../utils/snapToGrid';

it('computes live pan from an absolute origin without chasing stale deltas', () => {
    const origin = createCanvasPanOrigin({ x: 10, y: 20 }, { x: 100, y: 200 }, { x: 4, y: 6 });
    expect(origin).toEqual({ viewX: 6, viewY: 14, clientX: 96, clientY: 194 });
    const moved = nextLivePanPosition({
        origin,
        view: { x: 10, y: 20 },
        clientX: 130,
        clientY: 210,
        lastMouse: { x: 100, y: 200 },
    });
    expect(moved).toEqual({ x: 40, y: 30, lastMouse: null });
    expect(
        nextLivePanPosition({
            origin: null,
            view: { x: 0, y: 0 },
            clientX: 5,
            clientY: 0,
            lastMouse: { x: 5, y: 0 },
        }),
    ).toBeNull();
});

it('enables pan-lite only while panning, not while zooming', () => {
    expect(shouldEnableCanvasPanLite({ panning: true, zooming: false })).toBe(true);
    expect(shouldEnableCanvasPanLite({ panning: true, zooming: true })).toBe(false);
    expect(shouldEnableCanvasPanLite({ panning: false, zooming: true })).toBe(false);
    expect(shouldEnableCanvasPanLite({ panning: false, zooming: false })).toBe(false);
});

it('enables gesture-lite for live zoom, pan, or pending pan', () => {
    expect(shouldEnableCanvasGestureLite({
        panning: false,
        zooming: false,
        panPending: false,
    })).toBe(false);
    expect(shouldEnableCanvasGestureLite({
        panning: false,
        zooming: true,
        panPending: false,
    })).toBe(true);
    expect(shouldEnableCanvasGestureLite({
        panning: false,
        zooming: false,
        panPending: true,
    })).toBe(true);
    expect(shouldEnableCanvasGestureLite({
        panning: false,
        zooming: false,
        panPending: false,
        held: true,
    })).toBe(true);
});

it('delays zoom-end flush 150ms so zoom-then-pan does not rubber-band', () => {
    expect(CANVAS_ZOOM_PAN_HANDOFF_MS).toBe(150);
    expect(CANVAS_ZOOM_VIEW_COMMIT_MS).toBe(800);
});

it('does not let generation commits rewrite canvas-world during zoom-pan handoff', () => {
    expect(shouldSkipCanvasWorldViewSync({
        interacting: false,
        hookPanning: false,
        viewRefPending: false,
        dragStatePanning: false,
        panPending: true,
        cullFrozen: false,
    })).toBe(true);
    expect(shouldSkipCanvasWorldViewSync({
        interacting: false,
        hookPanning: false,
        viewRefPending: false,
        dragStatePanning: false,
        panPending: false,
        cullFrozen: false,
    })).toBe(false);
});

it('skips viewport catch-up while a pan is pending or cull is frozen', () => {
    expect(shouldSkipCanvasViewportCatchUp({
        panning: false,
        zooming: false,
        interacting: false,
        panPending: false,
    })).toBe(false);
    expect(shouldSkipCanvasViewportCatchUp({
        panning: false,
        zooming: false,
        interacting: false,
        panPending: true,
    })).toBe(true);
    expect(shouldSkipCanvasViewportCatchUp({
        panning: false,
        zooming: false,
        interacting: false,
        panPending: false,
        cullFrozen: true,
    })).toBe(true);
});

it('keeps visibility culling on the freeze snapshot instead of the live camera', () => {
    const live = { x: 80, y: 40, zoom: 1 };
    const frozen = { x: 10, y: 20, zoom: 1 };
    expect(resolveNodesVisibilityView({
        cullFreeze: frozen,
        frozen: true,
        frozenView: { x: 0, y: 0, zoom: 1 },
        liveView: live,
    })).toBe(frozen);
    expect(resolveNodesVisibilityView({
        cullFreeze: null,
        frozen: false,
        frozenView: frozen,
        liveView: live,
    })).toBe(live);
});

it('starts canvas pan only after the 1px slop', () => {
    expect(CANVAS_PAN_SLOP_PX).toBe(1);
    expect(shouldBeginCanvasPan(0, 0)).toBe(false);
    expect(shouldBeginCanvasPan(1, 0)).toBe(true);
});

it('ignores leftover window moves after mouseup unless a new pending pan exists', () => {
    const leftover = {
        mouseUpFired: true,
        isPanning: false,
        pendingStart: null,
        isMiddleMouse: false,
        buttons: 1,
        clientX: 10,
        clientY: 10,
    };
    expect(decidePanWindowMove(leftover)).toEqual({ type: 'ignore' });
    expect(decidePanWindowMove({
        ...leftover,
        pendingStart: { x: 10, y: 10 },
        clientX: 10,
        clientY: 10,
    })).toEqual({ type: 'wait-slop' });
    expect(decidePanWindowMove({
        ...leftover,
        pendingStart: { x: 10, y: 10 },
        clientX: 12,
        clientY: 10,
    })).toEqual({ type: 'begin', dx: 2, dy: 0 });
});

it('releases pan when the pressed button lifts, then schedules live frames', () => {
    expect(decidePanWindowMove({
        mouseUpFired: false,
        isPanning: true,
        pendingStart: null,
        isMiddleMouse: false,
        buttons: 0,
        clientX: 1,
        clientY: 1,
    })).toEqual({ type: 'release' });
    expect(decidePanWindowMove({
        mouseUpFired: false,
        isPanning: true,
        pendingStart: null,
        isMiddleMouse: false,
        buttons: 0,
        clientX: 1,
        clientY: 1,
        ignoreReleasedButtons: true,
    })).toEqual({ type: 'schedule' });
    expect(decidePanWindowMove({
        mouseUpFired: false,
        isPanning: true,
        pendingStart: null,
        isMiddleMouse: true,
        buttons: 4,
        clientX: 1,
        clientY: 1,
    })).toEqual({ type: 'schedule' });
    expect(decidePanWindowMove({
        mouseUpFired: false,
        isPanning: true,
        pendingStart: null,
        isMiddleMouse: true,
        buttons: 0,
        clientX: 1,
        clientY: 1,
    })).toEqual({ type: 'release' });
    expect(decidePanWindowMove({
        mouseUpFired: false,
        isPanning: true,
        pendingStart: null,
        isMiddleMouse: false,
        holdButtons: 2,
        buttons: 2,
        clientX: 1,
        clientY: 1,
    })).toEqual({ type: 'schedule' });
});

it('keeps click-without-slop from running the live pan mouseup path', () => {
    expect(shouldCancelPendingPanOnRelease(true, false)).toBe(true);
    expect(shouldCancelPendingPanOnRelease(true, true)).toBe(false);
    expect(shouldEndLivePanOnWindowRelease(false, false, false)).toBe(false);
    expect(shouldEndLivePanOnWindowRelease(true, false, false)).toBe(true);
    expect(shouldEndLivePanOnWindowRelease(false, true, false)).toBe(true);
    expect(shouldEndLivePanOnWindowRelease(false, false, true)).toBe(true);
});

it('detects lagged React view vs viewRef', () => {
    expect(isReactViewBehindViewRef({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0, zoom: 1 })).toBe(false);
    expect(isReactViewBehindViewRef({ x: 0, y: 0, zoom: 1 }, { x: 2, y: 0, zoom: 1 })).toBe(true);
});

it('compares alignment guides by geometry, not array identity', () => {
    const a: AlignmentGuide[] = [{ x1: 0, y1: 0, x2: 10, y2: 0, orientation: 'horizontal' }];
    const b: AlignmentGuide[] = [{ x1: 0, y1: 0, x2: 10, y2: 0, orientation: 'horizontal' }];
    expect(sameAlignmentGuides(a, b)).toBe(true);
    expect(sameAlignmentGuides(a, [{ ...a[0], x2: 11 }])).toBe(false);
    expect(sameAlignmentGuides(a, [{ ...a[0], label: '112' }])).toBe(false);
    expect(sameAlignmentGuides(null, null)).toBe(true);
});

it('writes marquee box in world coordinates', () => {
    const el = { style: {} as CSSStyleDeclaration } as HTMLDivElement;
    applySelectionBoxDivStyle(el, { startX: 40, startY: 10 }, { endX: 10, endY: 50 });
    expect(el.style.left).toBe('10px');
    expect(el.style.top).toBe('10px');
    expect(el.style.width).toBe('30px');
    expect(el.style.height).toBe('40px');
});

it('only treats connected elements with matching data-node-id as the current node', () => {
    const el = {
        isConnected: true,
        getAttribute: (name: string) => (name === 'data-node-id' ? 'n1' : null),
    } as HTMLElement;
    expect(isCurrentNodeElement(el, 'n1')).toBe(true);
    expect(isCurrentNodeElement(el, 'n2')).toBe(false);
    expect(isCurrentNodeElement({ ...el, isConnected: false }, 'n1')).toBe(false);
});

it('locks input-image audio strip and gen preview sizes during resize', () => {
    expect(
        getResizeAspectRatioLockDims({
            type: 'input-image',
            settings: { mediaType: 'audio' },
        } as CanvasNode),
    ).toEqual({ w: 440, h: 96 });
    expect(
        getResizeAspectRatioLockDims({
            type: 'input-image',
            settings: { imageSize: '800×600' },
        } as CanvasNode),
    ).toEqual({ w: 800, h: 600 });
    expect(
        getResizeAspectRatioLockDims({
            type: 'text-node',
            settings: {},
        } as CanvasNode),
    ).toBeNull();
});

it('keeps the bottom-right corner fixed when dragging the left edge', () => {
    const frame = planNodeResizeFrame({
        resizeDirection: { horizontal: 'left', vertical: 'none' },
        startState: { x: 100, y: 50, width: 400, height: 300 },
        adjX: 150,
        adjY: 50,
        node: { type: 'text-node', settings: {} } as CanvasNode,
    });
    expect(frame.newX + frame.newWidth).toBe(500);
    expect(frame.newY).toBe(50);
    expect(frame.newHeight).toBe(300);
    expect(frame.newWidth).toBe(350);
});

it('enforces audio-strip aspect when resizing input-image audio', () => {
    const frame = planNodeResizeFrame({
        resizeDirection: { horizontal: 'right', vertical: 'none' },
        startState: { x: 0, y: 0, width: 440, height: 96 },
        adjX: 880,
        adjY: 0,
        node: {
            type: 'input-image',
            settings: { mediaType: 'audio' },
        } as CanvasNode,
    });
    expect(frame.newX).toBe(0);
    expect(frame.newY).toBe(0);
    expect(frame.newWidth / frame.newHeight).toBeCloseTo(440 / 96, 5);
    expect(frame.newWidth).toBeGreaterThanOrEqual(150);
});

it('commits only visible drag positions that drifted from React state', () => {
    const updates = collectVisibleDragPositionUpdates({
        ids: ['a', 'b', 'missing'],
        getNode: (id) => (id === 'a' ? { x: 10, y: 10 } : id === 'b' ? { x: 20, y: 20 } : undefined),
        getPending: (id) => (id === 'a' ? { x: 40, y: 10 } : undefined),
        getLive: () => null,
        readDom: (_id, fallback) => fallback,
    });
    expect(updates.get('a')).toEqual({ x: 40, y: 10 });
    expect(updates.has('b')).toBe(false);
    expect(
        applyVisiblePositionsToNodes(
            [
                { id: 'a', x: 10, y: 10 },
                { id: 'b', x: 20, y: 20 },
            ],
            updates,
        ),
    ).toEqual([
        { id: 'a', x: 40, y: 10 },
        { id: 'b', x: 20, y: 20 },
    ]);
});
