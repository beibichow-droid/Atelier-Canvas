export const CANVAS_BLANK_REF_PICK_BLOCK_SELECTOR =
    'button, input, textarea, select, [contenteditable="true"], .node-dropdown-button, .node-dropdown-menu, [data-model-select-area], [data-canvas-reference-pick-banner], [data-edit-image-bottom-panel], [data-edit-image-tools-toolbar], [data-edit-image-layers-panel], [data-eraser-tool-panel], [data-canvas-pin-ui]';

/** Edge hit paths are not interactive: pending pan must still start on a wire. */
export const CANVAS_BLANK_INTERACTIVE_SELECTOR =
    'button, input, img, .clickable-area, .mj-grid-quadrant, textarea, select, [contenteditable="true"], video, .node-dropdown-button, .node-dropdown-menu, [data-chart-row-col], [data-model-select-area], [data-edit-image-bottom-panel], [data-edit-image-tools-toolbar], [data-edit-image-layers-panel], [data-eraser-tool-panel], [data-canvas-pin-ui], [data-video-aspect-crop-panel], [data-image-aspect-crop-panel]';

export const CANVAS_BLANK_FORM_SELECTOR =
    'input, textarea, select, button, [contenteditable="true"]';

export const CANVAS_BLANK_GROUP_EMPTY_BLOCK_SELECTOR =
    '.node-wrapper, .connector, [data-box-select-bounds], [data-group-toolbar], [data-group-resize-handle], [data-group-edge-zone]';

export const CANVAS_BLANK_GROUP_UI_SELECTOR =
    '[data-group-toolbar], [data-group-label], [data-group-resize-handle], [data-group-edge-zone]';

export type CanvasBlankPointerDownIntent =
    | { type: 'ignore' }
    | { type: 'marquee' }
    | { type: 'box-drag' }
    | { type: 'group-drag'; groupId: string }
    | { type: 'pending-pan'; clearNodes: boolean; clearGroups: boolean };

/** Recovered watchdog press: only re-target a node the original event missed. */
export function shouldRedispatchRecoveredBlankPointer(p: {
    recoveredNode: HTMLElement | null;
    originalNode: HTMLElement | null;
    canvasContainsRecovered: boolean;
}): boolean {
    return !!p.recoveredNode && !p.originalNode && p.canvasContainsRecovered;
}

export function isCanvasPanHitShieldTarget(target: EventTarget | null): boolean {
    if (!target || typeof target !== 'object') return false;
    const el = target as { id?: string; closest?: (sel: string) => unknown };
    return el.id === 'canvas-pan-hit-shield' || !!el.closest?.('#canvas-pan-hit-shield');
}

/** Fast pan / zoom → click: original hit-test often lands on leftover blockers. */
export function hasLeftoverCanvasNodeHitBlockers(p: {
    panPending: boolean;
    panningClass: boolean;
    localPanningClass: boolean;
    viewportInteractingClass: boolean;
    zooming: boolean;
}): boolean {
    return (
        p.panPending ||
        p.panningClass ||
        p.localPanningClass ||
        p.viewportInteractingClass ||
        p.zooming
    );
}

/** Fast pan → click: original hit-test often lands on the shield / leftover blockers. */
export function shouldProbeMissedNodeUnderBlankPointer(p: {
    tokenMatch: boolean;
    fromShield: boolean;
    originalNode: boolean;
    leftoverBlockers: boolean;
}): boolean {
    if (p.originalNode) return false;
    return p.tokenMatch || p.fromShield || p.leftoverBlockers;
}

/** Force style/layout so pointer-events and transform hit-test catch up this frame. */
export function flushCanvasPointerHitTest(el: HTMLElement | null | undefined): void {
    if (!el) return;
    void el.getBoundingClientRect();
}

/**
 * Re-hit a node after zoom/pan blockers are lifted.
 * elementFromPoint can still miss for one frame (compositor lag after scale);
 * fall back to layout boxes, which follow the live canvas-world transform.
 */
export function findNodeWrapperUnderPoint(
    clientX: number,
    clientY: number,
    root: ParentNode | null | undefined,
    options?: { layoutFallback?: boolean },
): { target: HTMLElement; node: HTMLElement } | null {
    const top =
        typeof document !== 'undefined'
            ? (document.elementFromPoint(clientX, clientY) as HTMLElement | null)
            : null;
    const fromPoint = top?.closest?.('.node-wrapper') as HTMLElement | null;
    if (fromPoint && (!root || root.contains(fromPoint))) {
        const target = top && fromPoint.contains(top) ? top : fromPoint;
        return { target, node: fromPoint };
    }
    if (options?.layoutFallback === false) return null;
    if (!root || typeof root.querySelectorAll !== 'function') return null;
    const wrappers = root.querySelectorAll('.node-wrapper');
    for (let i = wrappers.length - 1; i >= 0; i--) {
        const el = wrappers[i] as HTMLElement;
        if (el.style.pointerEvents === 'none') continue;
        const r = el.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
            return { target: el, node: el };
        }
    }
    return null;
}

export function shouldIgnoreCanvasBlankPointerEarly(p: {
    overGroupResizeHandle: boolean;
    hasTextSelection: boolean;
    overNode: boolean;
}): boolean {
    if (p.overGroupResizeHandle) return true;
    return p.hasTextSelection && p.overNode;
}

/**
 * Select-tool blank canvas intent. Blur / dropdown close / selection-guard
 * stay in useCanvasEvents; this only classifies the gesture.
 */
export function resolveCanvasBlankPointerDown(p: {
    button: number;
    ctrlOrMeta: boolean;
    compactRefPickActive: boolean;
    overRefPickBlock: boolean;
    overGenPrompt: boolean;
    overInteractive: boolean;
    overFormControl: boolean;
    overNode: boolean;
    overConnector: boolean;
    overImageReorder: boolean;
    isDraggingGroup: boolean;
    isResizingGroup: boolean;
    isDraggingSelectionBounds: boolean;
    overBoxSelectHandle: boolean;
    insideBoxSelection: boolean;
    overGroupUi: boolean;
    overGroupEmptyBlock: boolean;
    groupIdAtEmpty: string | null;
    hadSelection: boolean;
    /** 空白左键拖动。缺省保持当前画布：平移。 */
    blankLeftDrag?: 'pan' | 'marquee';
    /** 缺省 true：Ctrl/⌘ + 左键空白仍是框选。 */
    marqueeOnModifier?: boolean;
}): CanvasBlankPointerDownIntent {
    const allowPanDuringRefPick =
        p.compactRefPickActive && p.button === 0 && !p.overRefPickBlock;
    if (!allowPanDuringRefPick) {
        if (p.overGenPrompt || p.overInteractive || p.overFormControl || p.overNode || p.overConnector) {
            return { type: 'ignore' };
        }
    }
    if (p.overImageReorder) return { type: 'ignore' };
    if (p.button === 0 && p.marqueeOnModifier !== false && p.ctrlOrMeta) return { type: 'marquee' };
    if (p.isDraggingGroup || p.isResizingGroup || p.isDraggingSelectionBounds) {
        return { type: 'ignore' };
    }
    if (
        p.button === 0 &&
        !p.ctrlOrMeta &&
        p.overBoxSelectHandle &&
        p.insideBoxSelection
    ) {
        return { type: 'box-drag' };
    }
    if (
        p.button === 0 &&
        !p.ctrlOrMeta &&
        p.groupIdAtEmpty &&
        !p.isResizingGroup &&
        !p.overGroupEmptyBlock
    ) {
        return { type: 'group-drag', groupId: p.groupIdAtEmpty };
    }
    if (p.button === 0 && p.blankLeftDrag === 'marquee') return { type: 'marquee' };
    return {
        type: 'pending-pan',
        clearNodes: p.hadSelection && !p.insideBoxSelection,
        clearGroups: !p.overGroupUi,
    };
}
