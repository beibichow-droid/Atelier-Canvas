/**
 * 窗口拉边 / 最大化期间的尺寸突发。
 *
 * 系统会在动画的每一帧派发 resize，紧接着 ResizeObserver。
 * 若在这些回调里读 getBoundingClientRect 或重铺连线背板，会强制整棵画布布局，
 * 拖动和最大化就一顿一顿。这里只记「还在变」，等尺寸安静后再分两拍：
 * settle 仍视为进行中（可见性可以提交，但不要在同一拍重画连线）；
 * 下一帧 release 再补网格、连线和锚点。
 */

export const CANVAS_WINDOW_RESIZE_SETTLE_MS = 160;

type Listener = () => void;

let resizing = false;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let releaseFrame: number | ReturnType<typeof setTimeout> | null = null;
let releaseFrameIsTimer = false;
const settleListeners = new Set<Listener>();
const releaseListeners = new Set<Listener>();

export function isCanvasWindowResizing(): boolean {
    return resizing;
}

export function subscribeCanvasWindowResizeSettle(listener: Listener): () => void {
    settleListeners.add(listener);
    return () => {
        settleListeners.delete(listener);
    };
}

export function subscribeCanvasWindowResizeRelease(listener: Listener): () => void {
    releaseListeners.add(listener);
    return () => {
        releaseListeners.delete(listener);
    };
}

function scheduleReleaseFrame(callback: () => void): number | ReturnType<typeof setTimeout> {
    if (typeof requestAnimationFrame === 'function') {
        releaseFrameIsTimer = false;
        return requestAnimationFrame(callback);
    }
    releaseFrameIsTimer = true;
    return setTimeout(callback, 16);
}

function cancelReleaseFrame(): void {
    if (releaseFrame == null) return;
    if (releaseFrameIsTimer) clearTimeout(releaseFrame as ReturnType<typeof setTimeout>);
    else cancelAnimationFrame(releaseFrame as number);
    releaseFrame = null;
}

function emit(listeners: Set<Listener>): void {
    for (const listener of [...listeners]) {
        try {
            listener();
        } catch (error) {
            console.error('[canvasWindowResize] listener error:', error);
        }
    }
}

export function noteCanvasWindowResize(): void {
    resizing = true;
    cancelReleaseFrame();
    if (settleTimer != null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
        settleTimer = null;
        emit(settleListeners);
        if (!resizing || settleTimer != null) return;
        releaseFrame = scheduleReleaseFrame(() => {
            releaseFrame = null;
            if (settleTimer != null) return;
            resizing = false;
            emit(releaseListeners);
        });
    }, CANVAS_WINDOW_RESIZE_SETTLE_MS);
}

export function resetCanvasWindowResizeForTests(): void {
    if (settleTimer != null) clearTimeout(settleTimer);
    settleTimer = null;
    cancelReleaseFrame();
    resizing = false;
}
