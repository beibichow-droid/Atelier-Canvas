import {
    getLatestCanvasView,
    subscribeCanvasView,
    subscribeCanvasZoomChrome,
} from '../../utils/canvasDragState';

export const CANVAS_CONNECTOR_MIN_SCALE = 0.25;
export const CANVAS_CONNECTOR_MAX_SCALE = 2.5;

/**
 * 节点两侧「+」端口的缩放补偿系数：
 * - 缩小画布（zoom < 1）时放大相对比例（上限 2.5x），避免缩成难以看清/点击的小点；
 * - 放大画布（zoom > 1）时缩小相对比例（下限 0.25x），避免随节点膨大成巨圈。
 */
export function getCanvasConnectorUiScale(zoom: number): number {
    if (!Number.isFinite(zoom) || zoom <= 0) return 1;
    return Math.min(CANVAS_CONNECTOR_MAX_SCALE, Math.max(CANVAS_CONNECTOR_MIN_SCALE, 1 / zoom));
}

const activeConnectors = new Set<HTMLElement>();
const lastWrittenTransform = new WeakMap<HTMLElement, string>();
let lastZoom = NaN;
let unsubscribe: (() => void) | null = null;

function writeScale(el: HTMLElement, scale: number): void {
    const value = scale === 1 ? '' : `translateY(-50%) scale(${scale})`;
    if (lastWrittenTransform.get(el) === value) return;
    lastWrittenTransform.set(el, value);
    el.style.transform = value;
}

function applyAll(zoom: number): void {
    if (zoom === lastZoom) return;
    lastZoom = zoom;
    const scale = getCanvasConnectorUiScale(zoom);
    activeConnectors.forEach((el) => writeScale(el, scale));
}

function ensureSubscribed(): void {
    if (unsubscribe) return;
    lastZoom = NaN;
    const offView = subscribeCanvasView((view) => applyAll(view.zoom));
    const offZoom = subscribeCanvasZoomChrome((view) => applyAll(view.zoom));
    unsubscribe = () => {
        offView();
        offZoom();
    };
}

function releaseSubscriptionIfIdle(): void {
    if (activeConnectors.size > 0 || !unsubscribe) return;
    unsubscribe();
    unsubscribe = null;
    lastZoom = NaN;
}

/**
 * 仅订阅当前可见（悬停/选中/拨盘打开）的端口元素，缩放帧同帧直写 transform；
 * 其余未聚焦节点零监听、零样式重算，空闲时自动退订。
 */
export function setConnectorScaleActive(
    el: HTMLElement | null | undefined,
    active: boolean,
): void {
    if (!el) return;
    if (active) {
        if (activeConnectors.has(el)) return;
        activeConnectors.add(el);
        writeScale(el, getCanvasConnectorUiScale(getLatestCanvasView().zoom));
        ensureSubscribed();
        return;
    }
    if (!activeConnectors.delete(el)) return;
    lastWrittenTransform.delete(el);
    el.style.transform = '';
    releaseSubscriptionIfIdle();
}
