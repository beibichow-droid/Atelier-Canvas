import type { ViewState } from '../../types';
import {
    TRACKPAD_ZOOM_EXP_SENSITIVITY,
    zoomCanvasViewAtOrigin,
} from '../../utils/canvasTrackpadGestures';

/** 经典滚轮缩放：像素模式每 100px 正好 1.2 倍。 */
export const CLASSIC_ZOOM_STEP_LOG2 = Math.log2(1.2);

export function classicWheelZoomFactor(deltaY: number, deltaMode = 0): number {
    if (!deltaY) return 1;
    const perUnit = deltaMode === 1
        ? CLASSIC_ZOOM_STEP_LOG2 / 3
        : deltaMode === 2
            ? CLASSIC_ZOOM_STEP_LOG2
            : CLASSIC_ZOOM_STEP_LOG2 / 100;
    return 2 ** (-deltaY * perUnit);
}
import { applyCanvasWorldZoomTransform } from '../../utils/viewportTransform';
import { publishCanvasZoomChrome } from '../../utils/canvasDragState';

/** 每帧吃掉剩余滚轮量的比例。约 6 帧（100ms）走完一格，和 tapnow 的缓出接近。 */
export const SMOOTH_WHEEL_ZOOM_EASE = 0.35;

/**
 * 鼠标滚轮一格：像素模式下 ≥50 的整数 delta。行/页模式保持原样。
 * 触控板是连续小增量，直接跟手，不走缓出。
 */
export function isMouseWheelNotch(deltaY: number, deltaMode: number): boolean {
    return deltaMode === 0 && Math.abs(deltaY) >= 50 && Number.isInteger(deltaY);
}

/** 本帧要应用的缓出量；剩余不足 1 时一次收完，避免尾巴拖很多帧。 */
export function nextSmoothWheelZoomStep(remaining: number): number {
    if (Math.abs(remaining) < 1) return remaining;
    return remaining * SMOOTH_WHEEL_ZOOM_EASE;
}

/** Node-count settle delay. DOM follow stays live; React commits after this. */
export function resolveCanvasZoomSettleMs(nodeCount: number): number {
    return nodeCount >= 100 ? 220 : nodeCount >= 30 ? 180 : nodeCount >= 12 ? 140 : 120;
}

/** Zoom-frame world write uses React isPanning, not isCanvasPanningActive. */
export function shouldApplyCanvasZoomWorldTransform(isPanning: boolean): boolean {
    return !isPanning;
}

/**
 * 滚轮帧：网格/小窗跟手，世界层只写 transform。
 * 节点订阅留到停轮后的 React settle。
 */
export function applyCanvasZoomViewFrame(
    view: ViewState,
    worldEl: HTMLElement | null | undefined,
    isPanning: boolean,
): void {
    publishCanvasZoomChrome(view);
    if (worldEl && shouldApplyCanvasZoomWorldTransform(isPanning)) {
        applyCanvasWorldZoomTransform(worldEl, view);
    }
}

export type CanvasWheelZoomFrame =
    | { type: 'sync-only' }
    | { type: 'apply'; view: ViewState };

/**
 * Wheel camera. Locked zoom pans Y only (rounded). Unlocked uses the same
 * exp + origin formula as trackpad zoomCanvasViewAtOrigin.
 */
export function resolveCanvasWheelZoomFrame(p: {
    view: ViewState;
    deltaY: number;
    isZoomLocked: boolean;
    originX: number;
    originY: number;
    minZoom: number;
    maxZoom: number;
}): CanvasWheelZoomFrame {
    if (p.isZoomLocked) {
        return {
            type: 'apply',
            view: {
                zoom: p.view.zoom,
                x: p.view.x,
                y: Math.round((p.view.y - p.deltaY) * 100) / 100,
            },
        };
    }
    const factor = Math.exp(-p.deltaY * TRACKPAD_ZOOM_EXP_SENSITIVITY);
    const next = zoomCanvasViewAtOrigin(p.view, factor, p.originX, p.originY, {
        minZoom: p.minZoom,
        maxZoom: p.maxZoom,
    });
    if (next.zoom === p.view.zoom) return { type: 'sync-only' };
    return { type: 'apply', view: next };
}

/** 滚轮相机。普通滚轮缩放走原来的指数；Ctrl 缩放走经典的 1.2 倍档。pan 按像素平移。 */
export function resolveCanvasWheelCamera(p: {
    view: ViewState;
    deltaX: number;
    deltaY: number;
    mode: 'zoom' | 'pan';
    zoomStep?: 'atelier' | 'classic';
    deltaMode?: number;
    originX: number;
    originY: number;
    minZoom: number;
    maxZoom: number;
}): CanvasWheelZoomFrame {
    if (p.mode === 'pan') {
        if (p.deltaX === 0 && p.deltaY === 0) return { type: 'sync-only' };
        return {
            type: 'apply',
            view: {
                zoom: p.view.zoom,
                x: Math.round((p.view.x - p.deltaX) * 100) / 100,
                y: Math.round((p.view.y - p.deltaY) * 100) / 100,
            },
        };
    }
    if (p.zoomStep === 'classic') {
        const next = zoomCanvasViewAtOrigin(
            p.view,
            classicWheelZoomFactor(p.deltaY, p.deltaMode),
            p.originX,
            p.originY,
            { minZoom: p.minZoom, maxZoom: p.maxZoom },
        );
        if (next.zoom === p.view.zoom) return { type: 'sync-only' };
        return { type: 'apply', view: next };
    }
    return resolveCanvasWheelZoomFrame({
        view: p.view,
        deltaY: p.deltaY,
        isZoomLocked: false,
        originX: p.originX,
        originY: p.originY,
        minZoom: p.minZoom,
        maxZoom: p.maxZoom,
    });
}
