import { formatViewportTransform } from '../../utils/viewportTransform';

/** 空白左键待定平移起手阈值（屏像素）；1px 即可区分点击与拖，起手更跟手 */
export const CANVAS_PAN_SLOP_PX = 1;

/** React view 是否滞后于 viewRef（平移/缩放 commit 走 startTransition 时常见） */
export function isReactViewBehindViewRef(
    view: { x: number; y: number; zoom: number },
    ref: { x: number; y: number; zoom: number },
): boolean {
    return (
        Math.abs(view.x - ref.x) > 0.5 ||
        Math.abs(view.y - ref.y) > 0.5 ||
        Math.abs(view.zoom - ref.zoom) > 0.0001
    );
}

/** 拖动画布灵敏度：鼠标移 1px，画布移多少屏像素。>1 时拖得更省力。 */
export const CANVAS_PAN_GAIN = 1.25;

export function shouldBeginCanvasPan(dx: number, dy: number, slopPx = CANVAS_PAN_SLOP_PX): boolean {
    return dx * dx + dy * dy >= slopPx * slopPx;
}

/** 与 canvas-world transform（formatViewportTransform）对齐的 view，避免框选换算与节点渲染偏差 */
export function getSnappedViewForCoords(view: { x: number; y: number; zoom: number }) {
    const f = formatViewportTransform(view);
    return { x: f.x, y: f.y, zoom: f.zoom };
}

export type CanvasPanOrigin = {
    viewX: number;
    viewY: number;
    clientX: number;
    clientY: number;
};

/** Absolute pan origin so coalesced moves jump to the latest pointer, never chase stale deltas. */
export function createCanvasPanOrigin(
    view: { x: number; y: number },
    client: { x: number; y: number },
    delta: { x: number; y: number } = { x: 0, y: 0 },
): CanvasPanOrigin {
    return {
        viewX: view.x - delta.x,
        viewY: view.y - delta.y,
        clientX: client.x - delta.x,
        clientY: client.y - delta.y,
    };
}

/** Next camera XY for a live pan frame. Origin path does not rewrite lastMouse (matches current hot path). */
export function nextLivePanPosition(params: {
    origin: CanvasPanOrigin | null;
    view: { x: number; y: number };
    clientX: number;
    clientY: number;
    lastMouse: { x: number; y: number };
    /** 平移倍率，缺省 1（与光标 1:1）。 */
    gain?: number;
}): { x: number; y: number; lastMouse: { x: number; y: number } | null } | null {
    const { origin, view, clientX, clientY, lastMouse, gain = 1 } = params;
    if (origin) {
        const x = origin.viewX + (clientX - origin.clientX) * gain;
        const y = origin.viewY + (clientY - origin.clientY) * gain;
        if (x === view.x && y === view.y) return null;
        return { x, y, lastMouse: null };
    }
    const deltaX = clientX - lastMouse.x;
    const deltaY = clientY - lastMouse.y;
    if (deltaX === 0 && deltaY === 0) return null;
    return {
        x: view.x + deltaX * gain,
        y: view.y + deltaY * gain,
        lastMouse: { x: clientX, y: clientY },
    };
}

export type PanWindowMoveDecision =
    | { type: 'ignore' }
    | { type: 'release' }
    | { type: 'wait-slop' }
    | { type: 'begin'; dx: number; dy: number }
    | { type: 'schedule' };

/** Window mousemove policy for pending slop vs live pan. Does not mutate camera or listeners. */
export function decidePanWindowMove(p: {
    mouseUpFired: boolean;
    isPanning: boolean;
    pendingStart: { x: number; y: number } | null;
    isMiddleMouse: boolean;
    /** 按住哪颗键才算还在拖。缺省：中键平移看中键，其余看左键。 */
    holdButtons?: number;
    buttons: number;
    clientX: number;
    clientY: number;
    /** 触屏兼容 mousemove 的 buttons 常为 0，不能当松手。 */
    ignoreReleasedButtons?: boolean;
}): PanWindowMoveDecision {
    const pendingPan = !!p.pendingStart && !p.isPanning;
    if (p.mouseUpFired && !pendingPan) return { type: 'ignore' };
    if (!p.isPanning && !pendingPan) return { type: 'ignore' };
    if (!p.ignoreReleasedButtons) {
        const hold = p.holdButtons ?? (p.isMiddleMouse ? 4 : 1);
        if ((p.buttons & hold) === 0) return { type: 'release' };
    }
    if (pendingPan) {
        if (!p.pendingStart) return { type: 'ignore' };
        const dx = p.clientX - p.pendingStart.x;
        const dy = p.clientY - p.pendingStart.y;
        if (!shouldBeginCanvasPan(dx, dy)) return { type: 'wait-slop' };
        return { type: 'begin', dx, dy };
    }
    return { type: 'schedule' };
}

export function shouldCancelPendingPanOnRelease(pending: boolean, isPanning: boolean): boolean {
    return pending && !isPanning;
}

export function shouldEndLivePanOnWindowRelease(
    isMiddleMouse: boolean,
    isPanning: boolean,
    pending: boolean,
): boolean {
    return isMiddleMouse || isPanning || pending;
}

/** qiaodomayi onPanZoomEnd: push zoom-end flush / settled 150ms so zoom→pan does not rubber-band. */
export const CANVAS_ZOOM_PAN_HANDOFF_MS = 150;

/**
 * qiaodomayi 可见集 300ms 防抖再放宽：缩放后的 setView / zoom class / LOD
 * 不得插进「停轮 → 第一下拖」。800ms 内开拖则整段取消，松手再提交。
 */
export const CANVAS_ZOOM_VIEW_COMMIT_MS = 800;

/** qiaodomayi-style: viewport catch-up / visible-set work stays off the pointer-down frame. */
export function shouldSkipCanvasViewportCatchUp(p: {
    panning: boolean;
    zooming: boolean;
    interacting: boolean;
    panPending: boolean;
    cullFrozen?: boolean;
}): boolean {
    return p.panning || p.zooming || p.interacting || p.panPending || !!p.cullFrozen;
}

export function resolveNodesVisibilityView<T extends { x: number; y: number; zoom: number }>(p: {
    cullFreeze: T | null;
    frozen: boolean;
    frozenView: T;
    liveView: T;
}): T {
    if (p.cullFreeze) return p.cullFreeze;
    return p.frozen ? p.frozenView : p.liveView;
}

/** Hang the cheap overlay-lite flag whenever zoom/pan is live, pending, or in the zoom→pan hold. */
export function shouldEnableCanvasGestureLite(p: {
    panning: boolean;
    zooming: boolean;
    panPending: boolean;
    held?: boolean;
}): boolean {
    return p.panning || p.zooming || p.panPending || !!p.held;
}

/** 纯平移才藏提示词/参考条。缩放要留着，否则滚轮时像被卸掉。 */
export function shouldEnableCanvasPanLite(p: { panning: boolean; zooming: boolean }): boolean {
    return p.panning && !p.zooming;
}

/** 纯平移提层上限缩放：超过此倍率不再提整层，避免超大世界纹理占显存或回退。 */
export const CANVAS_PAN_COMPOSITOR_MAX_ZOOM = 1.25;
/** 中远景缩放阈值（与微缩略图档 75% 对齐）：此缩放及以下节点密集，平移直接提层走 GPU 合成。 */
export const CANVAS_PAN_COMPOSITOR_DENSE_ZOOM = 0.75;
/** 近景平移提层的可见节点阈值：避免小项目 2~3 个节点无谓提层。 */
export const CANVAS_PAN_COMPOSITOR_VISIBLE_THRESHOLD = 12;

/**
 * 纯平移起手是否给世界层挂 will-change: transform。
 * 平移期间 zoom 恒定，不会出现缩放重栅格发糊，松手后由 setCanvasPanning(false) 释放；
 * 中远景（≤75%）或同屏节点密集（≥12 且 ≤125%）时提层，避免 50% 缩放几十个卡片逐帧整屏重绘。
 */
export function shouldPrimeCanvasWorldCompositorOnPan(p: {
    zoom: number;
    visibleNodeCount?: number;
}): boolean {
    if (!Number.isFinite(p.zoom) || p.zoom <= 0) return false;
    if (p.zoom <= CANVAS_PAN_COMPOSITOR_DENSE_ZOOM) return true;
    if (p.zoom > CANVAS_PAN_COMPOSITOR_MAX_ZOOM) return false;
    return (p.visibleNodeCount ?? 0) >= CANVAS_PAN_COMPOSITOR_VISIBLE_THRESHOLD;
}

/** Generation commits must not rewrite canvas-world over a live / just-zoomed camera. */
export function shouldSkipCanvasWorldViewSync(p: {
    interacting: boolean;
    hookPanning: boolean;
    viewRefPending: boolean;
    dragStatePanning: boolean;
    panPending: boolean;
    cullFrozen: boolean;
}): boolean {
    return (
        p.interacting ||
        p.hookPanning ||
        p.viewRefPending ||
        p.dragStatePanning ||
        p.panPending ||
        p.cullFrozen
    );
}
