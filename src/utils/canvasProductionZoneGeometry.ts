export type ProductionZoneBounds = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type ProductionZoneView = {
    x: number;
    y: number;
    zoom: number;
};

export type ProductionZoneNodeLike = {
    id: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
};

export type ProductionZoneElementLike = {
    isConnected?: boolean;
    getBoundingClientRect: () => Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;
};

/**
 * 生产框在连续缩放时必须保留亚像素坐标，否则每一帧 Math.round 都会造成阶梯式抖动。
 * 手势结束后再对齐物理像素，让 1px 虚线保持清晰。
 */
export function stabilizeProductionZoneScreenValue(
    value: number,
    options: { interacting: boolean; devicePixelRatio?: number },
): number {
    if (options.interacting) return Math.round(value * 1000) / 1000;
    const ratio = Math.max(1, Number(options.devicePixelRatio) || 1);
    return Math.round(value * ratio) / ratio;
}

/**
 * 合并已缓存节点的屏幕矩形。
 *
 * 热路径只遍历本次 Production Run 涉及的少量节点，不再逐帧扫描整张画布。
 */
export function computeProductionZoneElementBounds(
    elements: Iterable<ProductionZoneElementLike>,
): ProductionZoneBounds | null {
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let matched = 0;

    for (const element of elements) {
        if (element.isConnected === false) continue;
        const rect = element.getBoundingClientRect();
        if (
            !Number.isFinite(rect.left) ||
            !Number.isFinite(rect.top) ||
            !Number.isFinite(rect.right) ||
            !Number.isFinite(rect.bottom) ||
            rect.width <= 0 ||
            rect.height <= 0
        ) {
            continue;
        }
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
        matched += 1;
    }

    if (matched === 0) return null;
    return {
        left,
        top,
        width: Math.max(24, right - left),
        height: Math.max(24, bottom - top),
    };
}

/**
 * 用世界坐标 + 当前视口公式换算屏幕矩形。
 * 平移/缩放热路径只改 canvas-world transform，getBoundingClientRect 会落后一帧或被 contain:layout 干扰。
 */
export function computeProductionZoneScreenBounds(input: {
    containerRect: { left: number; top: number } | null;
    view: ProductionZoneView;
    nodes: readonly ProductionZoneNodeLike[];
    /** 可选节点索引；交互热路径传入后只遍历本次 Production Run 的节点。 */
    nodeById?: ReadonlyMap<string, ProductionZoneNodeLike>;
    nodeIds: Iterable<string>;
    livePosition?: (nodeId: string) => { x: number; y: number } | null | undefined;
}): ProductionZoneBounds | null {
    if (!input.containerRect) return null;
    const wanted = input.nodeIds instanceof Set
        ? input.nodeIds
        : new Set([...input.nodeIds].filter(Boolean));
    if (wanted.size === 0) return null;
    const zoom = input.view.zoom > 0 && Number.isFinite(input.view.zoom) ? input.view.zoom : 1;
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let matched = 0;

    const candidates: Iterable<ProductionZoneNodeLike> = input.nodeById
        ? (function* indexedCandidates() {
            for (const id of wanted) {
                const node = input.nodeById?.get(id);
                if (node) yield node;
            }
        }())
        : input.nodes;
    for (const node of candidates) {
        if (!input.nodeById && !wanted.has(node.id)) continue;
        const live = input.livePosition?.(node.id);
        const x = live?.x ?? node.x;
        const y = live?.y ?? node.y;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const width = Math.max(1, Number(node.width) || 1);
        const height = Math.max(1, Number(node.height) || 1);
        const screenLeft = input.containerRect.left + input.view.x + x * zoom;
        const screenTop = input.containerRect.top + input.view.y + y * zoom;
        const screenRight = screenLeft + width * zoom;
        const screenBottom = screenTop + height * zoom;
        left = Math.min(left, screenLeft);
        top = Math.min(top, screenTop);
        right = Math.max(right, screenRight);
        bottom = Math.max(bottom, screenBottom);
        matched += 1;
    }

    if (matched === 0) return null;
    return {
        left,
        top,
        width: Math.max(24, right - left),
        height: Math.max(24, bottom - top),
    };
}

export function shouldRenderProductionZoneOverlay(input: {
    projectId?: string | null;
    runProjectId?: string | null;
    nodeCount: number;
    matchedNodeCount: number;
}): boolean {
    if (input.nodeCount <= 0 || input.matchedNodeCount <= 0) return false;
    const runProject = String(input.runProjectId || '').trim();
    const canvasProject = String(input.projectId || '').trim();
    // 项目切换过程中 currentProjectId 可能短暂为空；这时也不能沿用旧项目的生产框。
    if (runProject !== canvasProject) return false;
    return true;
}
