import { getLatestCanvasView, subscribeCanvasView, subscribeCanvasZoomChrome } from './canvasDragState';

/**
 * 节点标题：字号 clamp(12, 12/zoom, 60) 世界像素。
 * 0.2 ≤ zoom ≤ 1 时屏幕上恒为 12px；放大后随画布变大；缩到 0.2 以下封顶 5 倍。
 */
export function getCanvasNodeLabelScale(zoom: number): number {
    if (!Number.isFinite(zoom) || zoom <= 0) return 1;
    return Math.min(5, Math.max(1, 1 / zoom));
}

/**
 * 顶栏锚在标题之上。标题按 1/zoom 变高后，固定世界间距会被标题穿过去。
 * 正常缩放仍用原来的固定间距。
 */
export function canvasToolbarClearance(fixedGapPx: number): string {
    return `max(${fixedGapPx}px, calc(6px + 32px * var(--float-scale, 1)))`;
}

const labels = new Set<HTMLElement>();
let lastZoom = NaN;
let unsubscribe: (() => void) | null = null;

/** 每个标题上次写入的值：值没变就不 setProperty，否则每次写都会让整个标题子树重算样式 */
const lastWritten = new WeakMap<HTMLElement, string>();

function write(el: HTMLElement, zoom: number): void {
    const prev = lastWritten.get(el);
    const label = String(getCanvasNodeLabelScale(zoom));
    if (prev !== label) el.style.setProperty('--node-label-scale', label);
    lastWritten.set(el, label);
}

function applyAll(zoom: number): void {
    if (zoom === lastZoom) return;
    lastZoom = zoom;
    labels.forEach((el) => write(el, zoom));
}

/**
 * 只写已挂载标题自身的 CSS 变量，不动 canvas-world 上的全局变量，
 * 缩放帧的样式重算范围仅限这些标题子树。
 */
export function registerCanvasNodeLabel(el: HTMLElement): () => void {
    labels.add(el);
    write(el, getLatestCanvasView().zoom);
    if (!unsubscribe) {
        lastZoom = NaN;
        const offView = subscribeCanvasView((view) => applyAll(view.zoom));
        const offZoom = subscribeCanvasZoomChrome((view) => applyAll(view.zoom));
        unsubscribe = () => {
            offView();
            offZoom();
        };
    }
    return () => {
        labels.delete(el);
        if (labels.size === 0 && unsubscribe) {
            unsubscribe();
            unsubscribe = null;
        }
    };
}
