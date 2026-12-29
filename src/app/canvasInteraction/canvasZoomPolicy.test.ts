import { expect, it } from 'vitest';
import {
    applyCanvasZoomViewFrame,
    classicWheelZoomFactor,
    isMouseWheelNotch,
    nextSmoothWheelZoomStep,
    resolveCanvasWheelCamera,
    resolveCanvasWheelZoomFrame,
    resolveCanvasZoomSettleMs,
    shouldApplyCanvasZoomWorldTransform,
} from './canvasZoomPolicy';

it('lengthens React zoom settle as the graph grows', () => {
    expect(resolveCanvasZoomSettleMs(0)).toBe(120);
    expect(resolveCanvasZoomSettleMs(11)).toBe(120);
    expect(resolveCanvasZoomSettleMs(12)).toBe(140);
    expect(resolveCanvasZoomSettleMs(29)).toBe(140);
    expect(resolveCanvasZoomSettleMs(30)).toBe(180);
    expect(resolveCanvasZoomSettleMs(99)).toBe(180);
    expect(resolveCanvasZoomSettleMs(100)).toBe(220);
});

it('skips world transform while React isPanning, not isCanvasPanningActive', () => {
    expect(shouldApplyCanvasZoomWorldTransform(false)).toBe(true);
    expect(shouldApplyCanvasZoomWorldTransform(true)).toBe(false);
    applyCanvasZoomViewFrame({ x: 1, y: 2, zoom: 1 }, null, true);
});

it('locked wheel pans Y only; unlocked exp-zooms at origin and syncs when zoom is unchanged', () => {
    const view = { x: 10, y: 20, zoom: 1 };
    expect(resolveCanvasWheelZoomFrame({
        view,
        deltaY: 50,
        isZoomLocked: true,
        originX: 0,
        originY: 0,
        minZoom: 0.1,
        maxZoom: 8,
    })).toEqual({
        type: 'apply',
        view: { zoom: 1, x: 10, y: -30 },
    });

    const zoomed = resolveCanvasWheelZoomFrame({
        view,
        deltaY: -Math.log(2) / 0.001,
        isZoomLocked: false,
        originX: 10,
        originY: 20,
        minZoom: 0.1,
        maxZoom: 8,
    });
    expect(zoomed.type).toBe('apply');
    if (zoomed.type === 'apply') {
        expect(zoomed.view.zoom).toBe(2);
        expect(zoomed.view.x).toBe(10);
        expect(zoomed.view.y).toBe(20);
    }

    expect(resolveCanvasWheelZoomFrame({
        view: { x: 0, y: 0, zoom: 8 },
        deltaY: -100,
        isZoomLocked: false,
        originX: 0,
        originY: 0,
        minZoom: 0.1,
        maxZoom: 8,
    }).type).toBe('sync-only');
});

it('zooms one classic notch to 1.2 and leaves the plain wheel curve alone', () => {
    expect(classicWheelZoomFactor(100, 0)).toBeCloseTo(1 / 1.2, 6);
    expect(classicWheelZoomFactor(-100, 0)).toBeCloseTo(1.2, 6);
    expect(classicWheelZoomFactor(3, 1)).toBeCloseTo(1 / 1.2, 6);
    const view = { x: 0, y: 0, zoom: 1 };
    const classic = resolveCanvasWheelCamera({
        view,
        deltaX: 0,
        deltaY: -100,
        mode: 'zoom',
        zoomStep: 'classic',
        originX: 0,
        originY: 0,
        minZoom: 0.1,
        maxZoom: 8,
    });
    expect(classic.type).toBe('apply');
    if (classic.type === 'apply') expect(classic.view.zoom).toBeCloseTo(1.2, 4);
});

it('pans both axes when the wheel camera is in pan mode', () => {
    expect(resolveCanvasWheelCamera({
        view: { x: 10, y: 20, zoom: 1 },
        deltaX: 4,
        deltaY: 6,
        mode: 'pan',
        originX: 0,
        originY: 0,
        minZoom: 0.1,
        maxZoom: 8,
    })).toEqual({ type: 'apply', view: { x: 6, y: 14, zoom: 1 } });
});

it('eases mouse wheel notches but lets trackpad deltas follow directly', () => {
    expect(isMouseWheelNotch(100, 0)).toBe(true);
    expect(isMouseWheelNotch(-120, 0)).toBe(true);
    expect(isMouseWheelNotch(4.5, 0)).toBe(false);
    expect(isMouseWheelNotch(30, 0)).toBe(false);
    expect(isMouseWheelNotch(3, 1)).toBe(false);
    let remaining = 100;
    let frames = 0;
    while (remaining !== 0 && frames < 30) {
        remaining -= nextSmoothWheelZoomStep(remaining);
        frames += 1;
    }
    expect(remaining).toBe(0);
    expect(frames).toBeLessThan(15);
});
