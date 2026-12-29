export type CanvasWheelSession =
    | { type: 'ignore' }
    | { type: 'hijack-y'; el: HTMLElement }
    | { type: 'hijack-gallery'; scrollHost: HTMLElement | null }
    | { type: 'hijack-block' }
    | { type: 'hijack-table'; el: HTMLElement }
    | { type: 'canvas-zoom' };

export const CANVAS_ZOOM_WHEEL_SESSION: CanvasWheelSession = { type: 'canvas-zoom' };

/** 缩放 wheel 事件间隔小于此值视为同一手势，沿用缩放会话 */
export const CANVAS_WHEEL_ZOOM_LATCH_MS = 200;

export type CanvasWheelHits = {
    portalDropdown: boolean;
    splitModal: boolean;
    modelDropdown: HTMLElement | null;
    modelSelectArea: boolean;
    genGallery: boolean;
    genGalleryScrollHost: HTMLElement | null;
    inpaintScroll: HTMLElement | null;
    textNodeScroll: HTMLElement | null;
    tableEditor: HTMLElement | null;
    genericScrollY: HTMLElement | null;
    videoFramesScroll: HTMLElement | null;
    videoFramesBlock: boolean;
};

export function decideCanvasWheelSession(h: CanvasWheelHits): CanvasWheelSession {
    if (h.portalDropdown || h.splitModal) return { type: 'ignore' };
    if (h.modelDropdown) return { type: 'hijack-y', el: h.modelDropdown };
    if (h.modelSelectArea) return { type: 'hijack-block' };
    if (h.genGallery) return { type: 'hijack-gallery', scrollHost: h.genGalleryScrollHost };
    if (h.inpaintScroll) return { type: 'hijack-y', el: h.inpaintScroll };
    if (h.textNodeScroll) return { type: 'hijack-y', el: h.textNodeScroll };
    if (h.tableEditor) return { type: 'hijack-table', el: h.tableEditor };
    if (h.genericScrollY) return { type: 'hijack-y', el: h.genericScrollY };
    if (h.videoFramesScroll) return { type: 'hijack-y', el: h.videoFramesScroll };
    if (h.videoFramesBlock) return { type: 'hijack-block' };
    return { type: 'canvas-zoom' };
}

function canScrollY(el: HTMLElement): boolean {
    return el.scrollHeight > el.clientHeight + 1;
}

function overflowYAllowsScroll(el: HTMLElement): boolean {
    const oy = window.getComputedStyle(el).overflowY;
    const overflow = window.getComputedStyle(el).overflow;
    return oy === 'auto' || oy === 'scroll' || overflow === 'auto';
}

function isModelDropdownScroller(el: HTMLElement): boolean {
    return el.classList.contains('max-h-64') || el.classList.contains('overflow-y-auto');
}

function findInpaintScrollHost(target: HTMLElement, panel: HTMLElement): HTMLElement | null {
    let scrollHost: HTMLElement | null = target;
    while (scrollHost && panel.contains(scrollHost)) {
        if (canScrollY(scrollHost)) {
            const oy = window.getComputedStyle(scrollHost).overflowY;
            if (oy === 'auto' || oy === 'scroll' || scrollHost.classList.contains('overflow-y-auto')) {
                return scrollHost;
            }
        }
        scrollHost = scrollHost.parentElement;
    }
    if (canScrollY(panel)) return panel;
    return null;
}

/**
 * First match wins. Inpaint/text-node/generic-scroll fall through when
 * they have no overflow host. Portal dropdowns keep native inertia.
 */
export function resolveCanvasWheelSession(
    target: HTMLElement,
    doc: Document,
): CanvasWheelSession {
    const modelDropdownRaw = (target.closest('.custom-scrollbar') || target.closest('.rh-scroll-minimal')) as HTMLElement | null;
    const genVersionGallery = target.closest('[data-gen-version-gallery]') as HTMLElement | null;
    const inpaintCropPanel = target.closest('[data-inpaint-crop-panel]') as HTMLElement | null;
    const textNodeBody = target.closest('[data-text-node-body]') as HTMLElement | null;
    const textScroll = textNodeBody?.querySelector(
        '[data-scrollable="true"]:not(textarea)',
    ) as HTMLElement | null;
    const tableEditor = target.closest('[data-table-editor-scroll]') as HTMLElement | null;
    const tableCell = target.closest('[data-table-editor-textarea]') as HTMLElement | null;
    const scrollableElement = target.closest(
        '.overflow-y-auto, .overflow-auto, .custom-scrollbar, [data-scrollable="true"]',
    ) as HTMLElement | null;
    const isInVideoFramesArea =
        target.closest('.video-input-container .grid') !== null ||
        target.closest('.grid.overflow-y-auto') !== null ||
        target.closest('.grid.custom-scrollbar') !== null;
    const framesContainer = isInVideoFramesArea
        ? target.closest('.grid.overflow-y-auto, .grid.custom-scrollbar') as HTMLElement | null
        : null;

    return decideCanvasWheelSession({
        portalDropdown: !!target.closest('[data-gen-node-portal-dropdown]'),
        splitModal: !!(
            target.closest('[data-free-split-modal], [data-grid-split-modal]') ||
            doc.querySelector('[data-free-split-modal], [data-grid-split-modal]')
        ),
        modelDropdown: modelDropdownRaw && isModelDropdownScroller(modelDropdownRaw) ? modelDropdownRaw : null,
        modelSelectArea: !!target.closest('[data-model-select-area]'),
        genGallery: !!genVersionGallery,
        genGalleryScrollHost: genVersionGallery?.querySelector('[data-gen-version-gallery-scroll]') ?? null,
        inpaintScroll: inpaintCropPanel ? findInpaintScrollHost(target, inpaintCropPanel) : null,
        textNodeScroll: textScroll && canScrollY(textScroll) ? textScroll : null,
        tableEditor: tableEditor && tableCell && canScrollY(tableCell) ? tableCell : tableEditor,
        genericScrollY:
            scrollableElement && overflowYAllowsScroll(scrollableElement) && canScrollY(scrollableElement)
                ? scrollableElement
                : null,
        videoFramesScroll: framesContainer,
        videoFramesBlock: !!target.closest(
            '.grid.overflow-y-auto, .grid.custom-scrollbar, .video-frames-grid, .video-input-container .grid',
        ),
    });
}

export function nextOverflowScroll(current: number, size: number, client: number, delta: number): number {
    const max = size - client;
    return Math.max(0, Math.min(max, current + delta));
}

export function galleryWheelAxis(deltaX: number, deltaY: number): 'x' | 'y' {
    return Math.abs(deltaX) > Math.abs(deltaY) ? 'x' : 'y';
}
