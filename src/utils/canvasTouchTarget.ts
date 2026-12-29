/** 触屏点在这些控件上时交给元素自己处理，不抢画布平移/缩放 */
const CANVAS_TOUCH_PASSTHROUGH_SELECTOR = [
    'button:not(.connector)',
    'input',
    'textarea',
    'select',
    'a',
    '[contenteditable="true"]',
    '[data-scrollable="true"]',
    '[data-model-select-area]',
    '[data-gen-prompt-panel]',
    '[data-prompt-editor-area]',
    '[data-gen-version-gallery]',
    '[data-table-editor-scroll]',
    '[data-edit-image-bottom-panel]',
    '[data-edit-image-tools-toolbar]',
    '[data-edit-image-workspace]',
    '[data-edit-image-layers-panel]',
    '[data-eraser-tool-panel]',
    '[data-inpaint-crop-panel]',
    '[data-canvas-minimap]',
    '[data-canvas-viewport-bar]',
    '[data-canvas-bottom-left-dock]',
    '[data-canvas-navigator-stats]',
    '[data-free-split-modal]',
    '[data-grid-split-modal]',
    '[role="dialog"]',
    '[role="menu"]',
    '.node-dropdown-button',
    '.node-dropdown-menu',
    '.sidebar',
    '.toolbar',
].join(',');

const CANVAS_TOUCH_NODE_OR_CONNECTOR_SELECTOR = [
    '.connector',
    '.input-point',
    '.node-wrapper',
    '.node-input-connector-hit',
    '.node-output-connector-hit',
    '[data-box-select-drag-handle]',
    '[data-box-select-batch-connect]',
    '[data-group-output-connector]',
    '[data-stack-output-connector]',
    '[data-group-resize-handle]',
].join(',');

export function isCanvasTouchPassthroughTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !!target.closest(CANVAS_TOUCH_PASSTHROUGH_SELECTOR);
}

export function isCanvasTouchNodeOrConnectorTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (isCanvasTouchPassthroughTarget(target)) return false;
    return !!target.closest(CANVAS_TOUCH_NODE_OR_CONNECTOR_SELECTOR);
}

export function findCanvasTouchNodeId(target: EventTarget | null): string | null {
    if (!(target instanceof Element)) return null;
    if (isCanvasTouchPassthroughTarget(target)) return null;
    const el = target.closest('[data-node-id], .node-wrapper') as HTMLElement | null;
    return el?.getAttribute('data-node-id') || null;
}

export function isCanvasTouchGestureTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return !!target.closest('#canvas-bg, .canvas-world, .node-wrapper');
}

type MouseButtonsSource = {
    buttons?: number;
    sourceCapabilities?: { firesTouchEvents?: boolean } | null;
};

let canvasTouchGestureActive = false;
let canvasTouchNodeGestureActive = false;

/** 空白平移 / 捏合 / 节点拖都算画布触屏手势，用来挡住兼容 mouse 回声。 */
export function markCanvasTouchGesture(): void {
    canvasTouchGestureActive = true;
}

export function clearCanvasTouchGesture(): void {
    canvasTouchGestureActive = false;
}

export function isCanvasTouchGestureActive(): boolean {
    return canvasTouchGestureActive;
}

/** 手指落在节点/连接点上时标记，避免兼容 mousemove（buttons=0）被当成松手。 */
export function markCanvasTouchNodeGesture(): void {
    canvasTouchNodeGestureActive = true;
    canvasTouchGestureActive = true;
}

export function clearCanvasTouchNodeGesture(): void {
    canvasTouchNodeGestureActive = false;
}

export function isCanvasTouchNodeGestureActive(): boolean {
    return canvasTouchNodeGestureActive;
}

export function isAnyCanvasTouchGestureActive(): boolean {
    return canvasTouchGestureActive || canvasTouchNodeGestureActive;
}

export function isTouchCompatibilityMouseEvent(e: MouseButtonsSource): boolean {
    return e.sourceCapabilities?.firesTouchEvents === true;
}

/** 触屏拖节点时兼容 mouse 事件 buttons 常为 0，不能当松手。 */
export function shouldEndNodeDragFromReleasedButtons(
    e: MouseButtonsSource,
    touchGestureActive = isAnyCanvasTouchGestureActive(),
): boolean {
    if (e.buttons === undefined) return false;
    if ((e.buttons & 1) !== 0) return false;
    if (touchGestureActive) return false;
    if (isTouchCompatibilityMouseEvent(e)) return false;
    return true;
}
