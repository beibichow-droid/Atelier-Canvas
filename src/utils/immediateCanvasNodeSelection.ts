const NODE_SELECTOR = '.node-wrapper[data-node-id]';
const IMMEDIATE_CLASS = 'node-selection-immediate';
const HIDDEN_CLASS = 'node-selection-hidden';
const BOX_HIDDEN_ATTR = 'data-selection-chrome-hidden';
const BOX_CHROME_SELECTOR =
    '[data-box-select-bounds], [data-box-select-toolbar], [data-box-select-batch-connect]';
export const CONNECTION_SELECTION_CHROME_EVENT = 'canvasConnectionSelectionChrome';
let connectionSelectionChromeHidden = false;

export function isCanvasConnectionSelectionChromeHidden(): boolean {
    return connectionSelectionChromeHidden;
}

function setConnectionSelectionChromeHidden(hidden: boolean): void {
    const changed = connectionSelectionChromeHidden !== hidden;
    connectionSelectionChromeHidden = hidden;
    const canvas = document.getElementById('canvas-bg');
    if (hidden) canvas?.setAttribute('data-connection-selection-hidden', '');
    else canvas?.removeAttribute('data-connection-selection-hidden');
    if (changed) window.dispatchEvent(new Event(CONNECTION_SELECTION_CHROME_EVENT));
}

/**
 * 空白平移期间被藏掉选中效果的节点。节点外壳 className 由 React 整串写入，
 * 平移中外壳重渲染会冲掉 DOM 上的 HIDDEN_CLASS，外壳渲染时据此补回。
 */
const hiddenSelectionNodeIds = new Set<string>();

export function isCanvasNodeSelectionChromeHidden(nodeId: string): boolean {
    return hiddenSelectionNodeIds.has(nodeId);
}

/** 取消选中已提交到 React 后调用：之后再选中同一节点要正常显示。 */
export function forgetHiddenCanvasNodeSelectionChrome(): void {
    hiddenSelectionNodeIds.clear();
    // SVG 的临时样式由连线层在 React 提交取消选中后移除。
    connectionSelectionChromeHidden = false;
}

function escapeNodeId(nodeId: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(nodeId);
    }
    return nodeId.replace(/["\\]/g, '\\$&');
}

export function selectionSetEquals(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    if (a.size !== b.size) return false;
    for (const id of a) if (!b.has(id)) return false;
    return true;
}

/**
 * Paints selection feedback in the current pointer-down frame. React state
 * remains authoritative; this class only bridges expensive canvas commits.
 */
export function showImmediateCanvasNodeSelection(nodeId: string): void {
    if (typeof document === 'undefined') return;
    setConnectionSelectionChromeHidden(false);
    hiddenSelectionNodeIds.clear();

    document.querySelectorAll<HTMLElement>(`${NODE_SELECTOR}.${IMMEDIATE_CLASS}`).forEach((element) => {
        if (element.dataset.nodeId !== nodeId) element.classList.remove(IMMEDIATE_CLASS);
    });

    const target = document.querySelector<HTMLElement>(
        `.node-wrapper[data-node-id="${escapeNodeId(nodeId)}"]`,
    );
    target?.style.removeProperty('--canvas-node-toolbar-visibility');
    target?.classList.add(IMMEDIATE_CLASS);
}

export function clearImmediateCanvasNodeSelection(element: HTMLElement | null, isSelected = false): void {
    element?.classList.remove(IMMEDIATE_CLASS);
    if (isSelected) element?.style.removeProperty('--canvas-node-toolbar-visibility');
}

/** 框选跟手：只改 immediate class，不写 React selection。 */
export function syncMarqueeLiveNodeSelection(ids: ReadonlySet<string>): void {
    if (typeof document === 'undefined') return;
    const keep = new Set<string>();
    document.querySelectorAll<HTMLElement>(`${NODE_SELECTOR}.${IMMEDIATE_CLASS}`).forEach((element) => {
        const id = element.dataset.nodeId;
        if (!id || !ids.has(id)) {
            element.classList.remove(IMMEDIATE_CLASS);
            return;
        }
        keep.add(id);
    });
    ids.forEach((id) => {
        if (keep.has(id)) return;
        document
            .querySelector<HTMLElement>(`.node-wrapper[data-node-id="${escapeNodeId(id)}"]`)
            ?.classList.add(IMMEDIATE_CLASS);
    });
}

export function clearMarqueeLiveNodeSelection(): void {
    if (typeof document === 'undefined') return;
    document.querySelectorAll<HTMLElement>(`${NODE_SELECTOR}.${IMMEDIATE_CLASS}`).forEach((element) => {
        element.classList.remove(IMMEDIATE_CLASS);
    });
}

export function shouldHideLiveSelectionForPendingBlankDeselect(pending: {
    clearNodes?: boolean;
    clearGroups?: boolean;
} | null | undefined): boolean {
    return !!pending?.clearNodes;
}

/**
 * Blank pan / blank click: hide selection chrome in the current frame.
 * React selection stays until mouseup so the pan start does not commit the tree.
 */
export function hideLiveCanvasNodeSelectionChrome(options?: { hideBoxSelect?: boolean }): void {
    if (typeof document === 'undefined') return;
    clearMarqueeLiveNodeSelection();
    document.querySelectorAll<HTMLElement>(
        `${NODE_SELECTOR}.node-selected-border, ${NODE_SELECTOR}[data-node-selected="true"], ${NODE_SELECTOR}.${IMMEDIATE_CLASS}`,
    ).forEach((element) => {
        element.classList.add(HIDDEN_CLASS);
        // 保留到工具栏退场卸载，避免松手提交取消选中时重新闪现。
        element.style.setProperty('--canvas-node-toolbar-visibility', 'hidden');
        if (element.dataset.nodeId) hiddenSelectionNodeIds.add(element.dataset.nodeId);
    });
    if (options?.hideBoxSelect === false) return;
    document.querySelectorAll<HTMLElement>(BOX_CHROME_SELECTOR).forEach((element) => {
        element.setAttribute(BOX_HIDDEN_ATTR, '');
    });
}

export function restoreLiveCanvasNodeSelectionChrome(): void {
    hiddenSelectionNodeIds.clear();
    if (typeof document === 'undefined') return;
    setConnectionSelectionChromeHidden(false);
    document.querySelectorAll<HTMLElement>(`${NODE_SELECTOR}.${HIDDEN_CLASS}`).forEach((element) => {
        element.classList.remove(HIDDEN_CLASS);
        element.style.removeProperty('--canvas-node-toolbar-visibility');
    });
    document.querySelectorAll<HTMLElement>(`[${BOX_HIDDEN_ATTR}]`).forEach((element) => {
        element.removeAttribute(BOX_HIDDEN_ATTR);
    });
}

export function applyPendingBlankDeselectChrome(pending: {
    clearNodes?: boolean;
    clearGroups?: boolean;
    clearConnection?: boolean;
} | null | undefined): void {
    if (typeof document === 'undefined') return;
    if (pending?.clearNodes || pending?.clearConnection) setConnectionSelectionChromeHidden(true);
    if (shouldHideLiveSelectionForPendingBlankDeselect(pending)) {
        hideLiveCanvasNodeSelectionChrome({ hideBoxSelect: true });
    }
}

/** Set 没变则不碰 DOM（对应 qiaodomayi cje 短路）。 */
export function commitMarqueeLiveSelection(
    prev: ReadonlySet<string>,
    next: ReadonlySet<string>,
): ReadonlySet<string> {
    if (selectionSetEquals(prev, next)) return prev;
    syncMarqueeLiveNodeSelection(next);
    return next;
}

