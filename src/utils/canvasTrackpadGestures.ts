import type { ViewState } from '../types';
import { CANVAS_CONFIG } from '../config/canvas';

/** 与 useCanvasZoom 的 ZOOM_EXP_SENSITIVITY 一致 */
export const TRACKPAD_ZOOM_EXP_SENSITIVITY = 0.001;

export type TrackpadZoomBounds = {
    minZoom?: number;
    maxZoom?: number;
};

function clampZoom(zoom: number, bounds?: TrackpadZoomBounds): number {
    const min = bounds?.minZoom ?? CANVAS_CONFIG.MIN_ZOOM;
    const max = bounds?.maxZoom ?? CANVAS_CONFIG.MAX_ZOOM;
    return Math.min(max, Math.max(min, zoom));
}

/** 相对平移：与空白处拖动画布相同，1 屏幕像素 = 1 view 像素 */
export function panCanvasView(view: ViewState, dx: number, dy: number): ViewState {
    if (dx === 0 && dy === 0) return view;
    return {
        x: view.x + dx,
        y: view.y + dy,
        zoom: view.zoom,
    };
}

/**
 * 以画布内坐标原点缩放，公式与滚轮缩放相同：
 * newX = originX - (originX - x) * (newZoom / zoom)
 */
export function zoomCanvasViewAtOrigin(
    view: ViewState,
    factor: number,
    originX: number,
    originY: number,
    bounds?: TrackpadZoomBounds,
): ViewState {
    if (!Number.isFinite(factor) || factor === 1) return view;
    let newZoom = clampZoom(view.zoom * factor, bounds);
    newZoom = Math.round(newZoom * 10000) / 10000;
    if (newZoom === view.zoom) return view;
    const scale = newZoom / view.zoom;
    return {
        zoom: newZoom,
        x: Math.round((originX - (originX - view.x) * scale) * 100) / 100,
        y: Math.round((originY - (originY - view.y) * scale) * 100) / 100,
    };
}

export function zoomCanvasViewAtViewportCenter(
    view: ViewState,
    factor: number,
    viewportWidth: number,
    viewportHeight: number,
    bounds?: TrackpadZoomBounds,
): ViewState {
    return zoomCanvasViewAtOrigin(
        view,
        factor,
        viewportWidth / 2,
        viewportHeight / 2,
        bounds,
    );
}

export type TrackpadPinchOptions = TrackpadZoomBounds & {
    zoomLocked: boolean;
    viewportWidth: number;
    viewportHeight: number;
};

/** 双指：中点平移 + 间距比缩放（锁定缩放时只平移） */
export function applyTrackpadPinch(
    view: ViewState,
    panDx: number,
    panDy: number,
    scaleFactor: number,
    options: TrackpadPinchOptions,
): ViewState {
    const panned = panCanvasView(view, panDx, panDy);
    if (options.zoomLocked) return panned;
    return zoomCanvasViewAtViewportCenter(
        panned,
        scaleFactor,
        options.viewportWidth,
        options.viewportHeight,
        options,
    );
}

export type TrackpadWheelOptions = TrackpadPinchOptions;

/** 触控板上滚轮：锁定缩放时上下浏览，否则按画布指数曲线缩放 */
export function applyTrackpadWheel(
    view: ViewState,
    deltaY: number,
    options: TrackpadWheelOptions,
): ViewState {
    if (deltaY === 0) return view;
    if (options.zoomLocked) {
        return panCanvasView(view, 0, -deltaY);
    }
    const factor = Math.exp(-deltaY * TRACKPAD_ZOOM_EXP_SENSITIVITY);
    return zoomCanvasViewAtViewportCenter(
        view,
        factor,
        options.viewportWidth,
        options.viewportHeight,
        options,
    );
}

export function trackpadMidpoint(
    points: ReadonlyArray<{ x: number; y: number }>,
): { x: number; y: number } | null {
    if (points.length === 0) return null;
    let x = 0;
    let y = 0;
    for (const point of points) {
        x += point.x;
        y += point.y;
    }
    return { x: x / points.length, y: y / points.length };
}

export function trackpadDistance(
    a: { x: number; y: number },
    b: { x: number; y: number },
): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}
