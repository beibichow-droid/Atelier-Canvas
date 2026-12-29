/** Portal 工具弹层与生图提示词面板命中：双击/平移不应穿透到画布手势。 */

const GEN_PROMPT_PANEL_DBLCLICK_SELECTOR =
    '[data-gen-prompt-panel], [data-prompt-editor-area], [data-scrollable="true"], [data-node-header-toolbar], [data-model-select-area], [data-edit-image-bottom-panel], [data-edit-image-tools-toolbar], [data-edit-image-layers-panel], [data-eraser-tool-panel], [data-free-split-modal], [data-grid-split-modal], [data-layer-split-panel], [data-image-fusion-board], [data-one-click-layer-panel], [data-canvas-pin-ui], [contenteditable="true"]';

/** 自由裁切 / 宫格切分全屏弹层是否挂载（Portal 在 body，不依赖命中测试） */
export function isFullscreenToolModalOpen(): boolean {
    if (typeof document === 'undefined') return false;
    // 这个检查在每次 pointermove 中运行；按类索引查询，避免遍历整张多节点画布。
    return document.getElementsByClassName('canvas-fullscreen-tool-modal').length > 0;
}

export function isOverFullscreenToolModal(_clientX: number, _clientY: number): boolean {
    if (typeof document === 'undefined') return false;
    // Portal 事件仍可能沿 React 树冒泡到画布；弹层打开期间一律视为占用指针
    if (isFullscreenToolModalOpen()) return true;
    // 无弹层挂载时 elementFromPoint 只会返回 false，且会强制 hit-test / layout
    return false;
}

export function isGenPromptPanelDoubleClickTarget(
    target: HTMLElement | null,
    clientX: number,
    clientY: number,
): boolean {
    const matches = (el: HTMLElement | null) =>
        !!el &&
        (el.closest(GEN_PROMPT_PANEL_DBLCLICK_SELECTOR) !== null ||
            el.closest('[class*="group/prompt"]') !== null);
    if (matches(target)) return true;
    if (typeof document === 'undefined') return false;
    const underCursor = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    return matches(underCursor);
}

export function isCurrentNodeElement(el: HTMLElement | null | undefined, nodeId: string): el is HTMLElement {
    return !!el && el.isConnected && el.getAttribute('data-node-id') === nodeId;
}
