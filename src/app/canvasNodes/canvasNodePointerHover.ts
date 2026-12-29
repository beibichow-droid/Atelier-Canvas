import { isCanvasViewInteracting, subscribeCanvasViewInteracting, subscribeCanvasPanActivity, subscribeCanvasZoomActivity } from '../../utils/canvasDragState';

const HOVER_NODE_TYPES = new Set(['gen-video', 'topaz-upscale', 'input-image']);

type Listener = (nodeId: string | null) => void;

const listeners = new Set<Listener>();
let attached = false;
let currentId: string | null = null;

/** Use viewport hit testing so the inset canvas, clipped edges and overlay panels share one boundary. */
export function canvasVideoNodeIdFromPoint(x: number, y: number): string | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.getElementById('canvas-bg');
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return null;
    const stack =
        typeof document.elementsFromPoint === 'function'
            ? document.elementsFromPoint(x, y)
            : [document.elementFromPoint(x, y)];
    for (const el of stack) {
        if (!(el instanceof Element)) continue;
        if (el.id === 'canvas-probe-media-pool' || el.closest('#canvas-probe-media-pool')) continue;
        // A sidebar/dialog/menu above the canvas must block playback underneath it.
        if (!canvas.contains(el)) return null;
        const node = el.closest('.node-wrapper') as HTMLElement | null;
        if (!node || !canvas.contains(node)) return null;
        const type = node.getAttribute('data-node-type') || '';
        if (!HOVER_NODE_TYPES.has(type)) return null;
        const id = node.getAttribute('data-node-id');
        if (id) return id;
    }
    return null;
}

function publish(next: string | null): void {
    if (next === currentId) return;
    currentId = next;
    for (const listener of listeners) listener(next);
}

/** 用事件自带的 target，避免每次移动再 elementsFromPoint 做一次全页命中。 */
export function canvasVideoNodeIdFromTarget(target: EventTarget | null): string | null {
    if (typeof document === 'undefined' || !(target instanceof Element)) return null;
    const canvas = document.getElementById('canvas-bg');
    if (!canvas || !canvas.contains(target)) return null;
    const node = target.closest('.node-wrapper') as HTMLElement | null;
    if (!node || !canvas.contains(node)) return null;
    const type = node.getAttribute('data-node-type') || '';
    if (!HOVER_NODE_TYPES.has(type)) return null;
    return node.getAttribute('data-node-id');
}

let lastTarget: EventTarget | null = null;
let lastPoint: { x: number; y: number } | null = null;
let recheckTimer: ReturnType<typeof setTimeout> | null = null;
let recheckIdle = 0;
let unsubscribeGesture: (() => void) | null = null;

/** 松手后 React 提交、可见集挂载都落在随后几帧；此时测布局会把整次重排同步拽进来（实测 80ms 长任务）。 */
const GESTURE_RECHECK_DELAY_MS = 260;

function cancelRecheck(): void {
    if (recheckTimer != null) clearTimeout(recheckTimer);
    recheckTimer = null;
    if (recheckIdle && typeof cancelIdleCallback === 'function') cancelIdleCallback(recheckIdle);
    recheckIdle = 0;
}

function recheckAfterGesture(): void {
    cancelRecheck();
    if (isCanvasViewInteracting() || !lastPoint) return;
    // 等拖动挡板撤掉、松手提交完成后，在空闲时命中一次；移动热路径不测布局。
    recheckTimer = setTimeout(() => {
        recheckTimer = null;
        const run = () => {
            recheckIdle = 0;
            if (!lastPoint || isCanvasViewInteracting()) return;
            lastTarget = null;
            publish(canvasVideoNodeIdFromPoint(lastPoint.x, lastPoint.y));
        };
        if (typeof requestIdleCallback === 'function') recheckIdle = requestIdleCallback(run, { timeout: 500 });
        else run();
    }, GESTURE_RECHECK_DELAY_MS);
}

function onPointerMove(event: PointerEvent): void {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    lastPoint = { x: event.clientX, y: event.clientY };
    if (isCanvasViewInteracting()) return;
    const target = event.target;
    if (target === lastTarget) return;
    lastTarget = target;
    publish(canvasVideoNodeIdFromTarget(target));
}

function clearHover(): void {
    lastTarget = null;
    lastPoint = null;
    publish(null);
}
function onPointerOut(event: PointerEvent): void {
    if (!event.relatedTarget) clearHover();
}
function onVisibilityChange(): void {
    if (document.hidden) clearHover();
}

function attach(): void {
    if (attached || typeof document === 'undefined') return;
    attached = true;
    document.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    document.addEventListener('pointerover', onPointerMove, { passive: true, capture: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', clearHover);
    const unsubView = subscribeCanvasViewInteracting(recheckAfterGesture);
    const unsubPan = subscribeCanvasPanActivity(recheckAfterGesture);
    const unsubZoom = subscribeCanvasZoomActivity(recheckAfterGesture);
    unsubscribeGesture = () => { unsubView(); unsubPan(); unsubZoom(); };
}

function detachIfIdle(): void {
    if (listeners.size > 0 || !attached || typeof document === 'undefined') return;
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('pointerover', onPointerMove, true);
    document.removeEventListener('pointerout', onPointerOut, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('blur', clearHover);
    unsubscribeGesture?.();
    unsubscribeGesture = null;
    cancelRecheck();
    lastTarget = null;
    lastPoint = null;
    attached = false;
    currentId = null;
}

export function subscribeCanvasVideoNodePointerHover(listener: Listener): () => void {
    listeners.add(listener);
    listener(currentId);
    attach();
    return () => {
        listeners.delete(listener);
        detachIfIdle();
    };
}
