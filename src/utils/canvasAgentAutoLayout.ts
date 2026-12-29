/**
 * Chat Agent 批量创建节点时的自动排版（参考图左列、生成图右列、同行对齐）
 */
import { AGENT_GEN_ROW_CAPACITY, ELEMENT_X_GAP, ELEMENT_Y_GAP } from './canvasAgentTaskShape';

export type CanvasAgentLayoutColumn = 'source' | 'gen' | 'default';

export type CanvasAgentAutoLayoutState = {
    initialized: boolean;
    anchorX: number;
    anchorY: number;
    /** 下一张 Agent 生成节点的横向起点。生成任务按提交顺序从左到右排布。 */
    nextGenX: number;
    /** 当前行第一张的 x，换行时回到这里。 */
    rowStartX: number;
    /** 当前行已放几张。满 5 张后换行。 */
    gensInRow: number;
    /** 当前行最高的卡片高度，换行时下一行从它下面开始。 */
    rowHeight: number;
    /** 上一张生成卡片，用来判断下一张能否接着往右排。 */
    lastGenNodeId?: string;
    /** resolveCanvasAgentAutoPosition already counted this card in gensInRow. */
    pendingCounted?: boolean;
    columnCounts: Record<CanvasAgentLayoutColumn, number>;
};

export type CanvasAgentLayoutAnchorNode = {
    id?: string;
    type?: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
};

/** Each card's title row sits above the card, so vertical clearance must include it. */
export const CANVAS_AGENT_NODE_TITLE_SPACE = 40;

export function resolveCanvasAgentCollisionAwarePosition(opts: {
    preferred: { x: number; y: number };
    nodeWidth: number;
    nodeHeight: number;
    anchor?: CanvasAgentLayoutAnchorNode | null;
    nodes?: CanvasAgentLayoutAnchorNode[] | null;
    keepRightOfAnchor?: boolean;
}): { x: number; y: number } {
    const occupied = opts.nodes ?? [];
    const padding = ELEMENT_X_GAP;
    const paddingY = ELEMENT_X_GAP + CANVAS_AGENT_NODE_TITLE_SPACE;
    const sizeOf = (node: CanvasAgentLayoutAnchorNode) => ({
        width: typeof node.width === 'number' && node.width > 0 ? node.width : 220,
        height: typeof node.height === 'number' && node.height > 0 ? node.height : 220,
    });
    const blocker = (candidate: { x: number; y: number }) => occupied.find((node) => {
        const { width, height } = sizeOf(node);
        return (
            candidate.x < node.x + width + padding &&
            candidate.x + opts.nodeWidth + padding > node.x &&
            candidate.y < node.y + height + paddingY &&
            candidate.y + opts.nodeHeight + paddingY > node.y
        );
    });
    const overlaps = (candidate: { x: number; y: number }) => !!blocker(candidate);
    if (!overlaps(opts.preferred)) return opts.preferred;

    const anchor = opts.anchor;
    if (anchor && opts.keepRightOfAnchor) {
        // Keep the downstream column beside its source; use the nearest clear vertical position.
        const ranges: Array<[number, number]> = [];
        for (const node of occupied) {
            const { width, height } = sizeOf(node);
            if (opts.preferred.x >= node.x + width + padding ||
                opts.preferred.x + opts.nodeWidth + padding <= node.x) continue;
            ranges.push([node.y - opts.nodeHeight - paddingY, node.y + height + paddingY]);
        }
        ranges.sort((a, b) => a[0] - b[0]);
        const merged: Array<[number, number]> = [];
        for (const range of ranges) {
            const previous = merged[merged.length - 1];
            if (previous && range[0] < previous[1]) previous[1] = Math.max(previous[1], range[1]);
            else merged.push(range);
        }
        const blocked = merged.find(([top, bottom]) => opts.preferred.y > top && opts.preferred.y < bottom);
        return blocked ? { x: opts.preferred.x,
            y: opts.preferred.y - blocked[0] < blocked[1] - opts.preferred.y ? blocked[0] : blocked[1] }
            : opts.preferred;
    }
    if (anchor) {
        const anchorHeight = sizeOf(anchor).height;
        for (let row = 1; row <= 8; row += 1) {
            const candidate = {
                x: anchor.x,
                y: anchor.y + anchorHeight + ELEMENT_Y_GAP + (row - 1) * (opts.nodeHeight + ELEMENT_Y_GAP),
            };
            if (!overlaps(candidate)) return candidate;
        }
    }
    // Slide right past whatever is in the way, row by row, so a new card never lands on another.
    for (let row = 0; row <= 12; row += 1) {
        const candidate = { x: opts.preferred.x, y: opts.preferred.y + row * (opts.nodeHeight + ELEMENT_Y_GAP) };
        for (let step = 0; step < 24; step += 1) {
            const hit = blocker(candidate);
            if (!hit) return candidate;
            candidate.x = hit.x + sizeOf(hit).width + padding;
        }
    }
    return opts.preferred;
}

const SOURCE_LANE_GAP = ELEMENT_X_GAP;
const AGENT_MEDIA_NODE_TYPES = new Set(['input-image', 'preview', 'gen-image', 'gen-video']);

/**
 * Agent 的 width/height 是画布显示尺寸，不是生成分辨率。
 * 模型偶尔会把 1920×1080、1024×1024 等输出像素误填到节点尺寸，导致节点覆盖半张画布。
 * 这里保留宽高比，但把媒体节点限制在适合画布浏览的范围内。
 */
export function resolveCanvasAgentCreatedNodeSize(opts: {
    type: string;
    defaultWidth: number;
    defaultHeight: number;
    requestedWidth?: number;
    requestedHeight?: number;
}): { width: number; height: number } {
    const requestedWidth = Number(opts.requestedWidth);
    const requestedHeight = Number(opts.requestedHeight);
    const hasWidth = Number.isFinite(requestedWidth) && requestedWidth > 0;
    const hasHeight = Number.isFinite(requestedHeight) && requestedHeight > 0;
    if (!AGENT_MEDIA_NODE_TYPES.has(opts.type) || (!hasWidth && !hasHeight)) {
        return {
            width: hasWidth ? requestedWidth : opts.defaultWidth,
            height: hasHeight ? requestedHeight : opts.defaultHeight,
        };
    }

    const rawWidth = hasWidth ? requestedWidth : opts.defaultWidth;
    const rawHeight = hasHeight ? requestedHeight : opts.defaultHeight;
    const ratio = Math.max(0.4, Math.min(2.5, rawWidth / Math.max(1, rawHeight)));
    const maxLongEdge = opts.type === 'gen-video' ? 480 : 360;
    const minShortEdge = 160;
    let width: number;
    let height: number;
    if (ratio >= 1) {
        width = Math.min(maxLongEdge, Math.max(opts.defaultWidth, rawWidth));
        height = Math.max(minShortEdge, width / ratio);
        if (height > maxLongEdge) height = maxLongEdge;
    } else {
        height = Math.min(maxLongEdge, Math.max(opts.defaultHeight, rawHeight));
        width = Math.max(minShortEdge, height * ratio);
        if (width > maxLongEdge) width = maxLongEdge;
    }
    return { width: Math.round(width), height: Math.round(height) };
}

export function createCanvasAgentAutoLayoutState(): CanvasAgentAutoLayoutState {
    return {
        initialized: false,
        anchorX: 0,
        anchorY: 0,
        nextGenX: 0,
        rowStartX: 0,
        gensInRow: 0,
        rowHeight: 0,
        columnCounts: { source: 0, gen: 0, default: 0 },
    };
}

export function resetCanvasAgentAutoLayout(state: CanvasAgentAutoLayoutState): void {
    state.initialized = false;
    state.anchorX = 0;
    state.anchorY = 0;
    state.nextGenX = 0;
    state.rowStartX = 0;
    state.gensInRow = 0;
    state.rowHeight = 0;
    state.lastGenNodeId = undefined;
    state.columnCounts.source = 0;
    state.columnCounts.gen = 0;
    state.columnCounts.default = 0;
}

function getLayoutColumn(type: string): CanvasAgentLayoutColumn {
    if (type === 'input-image' || type === 'preview') return 'source';
    if (type === 'gen-image' || type === 'gen-video') return 'gen';
    return 'default';
}

/**
 * 分析/创建时优先贴着已有参考图排版，避免新节点落到视口中心造成相对参考图「偏移」。
 * anchor 取参考节点右缘中线：source 列在左、gen 列在右。
 */
export function resolveCanvasAgentLayoutAnchor(opts: {
    viewportCenter: { x: number; y: number };
    selectedNode?: CanvasAgentLayoutAnchorNode | null;
    nodes?: CanvasAgentLayoutAnchorNode[] | null;
}): { x: number; y: number } {
    const isMediaAnchor = (n: CanvasAgentLayoutAnchorNode | null | undefined) =>
        !!n &&
        (n.type === 'input-image' ||
            n.type === 'preview' ||
            n.type === 'gen-image' ||
            n.type === 'gen-video');

    let anchor = isMediaAnchor(opts.selectedNode) ? opts.selectedNode! : null;
    if (!anchor && opts.nodes?.length) {
        for (let i = opts.nodes.length - 1; i >= 0; i -= 1) {
            const n = opts.nodes[i];
            if (isMediaAnchor(n)) {
                anchor = n;
                break;
            }
        }
    }
    if (!anchor) return opts.viewportCenter;

    const width = typeof anchor.width === 'number' && anchor.width > 0 ? anchor.width : 220;
    const height = typeof anchor.height === 'number' && anchor.height > 0 ? anchor.height : 220;
    return {
        x: anchor.x + width + ELEMENT_X_GAP,
        y: anchor.y + height / 2,
    };
}

/** 批量系列相对源节点垂直居中时的起始 Y */
export function resolveCanvasAgentSeriesStartY(opts: {
    sourceY: number;
    sourceHeight: number;
    itemCount: number;
    columns: number;
    nodeHeight: number;
    gapY: number;
    explicitY?: number;
}): number {
    if (typeof opts.explicitY === 'number') return opts.explicitY;
    const columns = Math.max(1, opts.columns);
    const rows = Math.max(1, Math.ceil(Math.max(0, opts.itemCount) / columns));
    const stackHeight = rows * opts.nodeHeight + Math.max(0, rows - 1) * opts.gapY;
    const sourceHeight =
        typeof opts.sourceHeight === 'number' && opts.sourceHeight > 0 ? opts.sourceHeight : opts.nodeHeight;
    return opts.sourceY + (sourceHeight - stackHeight) / 2;
}

/** Next gen card starts after the rightmost existing gen, never on top of it. */
export function resolveCanvasAgentNextFreeGenX(opts: {
    preferredX: number;
    nodes?: CanvasAgentLayoutAnchorNode[] | null;
    gap?: number;
}): number {
    return resolveCanvasAgentNextFreeGenSlot({
        preferred: { x: opts.preferredX, y: 0 },
        nodes: opts.nodes,
        gapX: opts.gap,
    }).x;
}

function isGenCard(node: CanvasAgentLayoutAnchorNode): boolean {
    return node.type === 'gen-image' || node.type === 'gen-video';
}

export function collectCanvasAgentGenRow(
    nodes: CanvasAgentLayoutAnchorNode[] | null | undefined,
    rowY: number,
    rowHeight = 250,
): CanvasAgentLayoutAnchorNode[] {
    const band = Math.max(80, rowHeight * 0.6);
    return (nodes ?? [])
        .filter((node) => isGenCard(node) && Math.abs(node.y - rowY) < band)
        .sort((a, b) => a.x - b.x);
}

/** 一行满 5 张后，下一张落到该行第一张下方并继续多行宫格换行，而不是拉成一条无限横线。 */
export function resolveCanvasAgentNextFreeGenSlot(opts: {
    preferred: { x: number; y: number };
    nodeWidth?: number;
    nodeHeight?: number;
    nodes?: CanvasAgentLayoutAnchorNode[] | null;
    gapX?: number;
    gapY?: number;
    rowCapacity?: number;
}): { x: number; y: number } {
    const gapX = Number.isFinite(opts.gapX) ? Math.max(0, Number(opts.gapX)) : ELEMENT_X_GAP;
    const gapY = Number.isFinite(opts.gapY) ? Math.max(0, Number(opts.gapY)) : ELEMENT_Y_GAP;
    const cap = Math.max(1, Math.floor(Number(opts.rowCapacity) || AGENT_GEN_ROW_CAPACITY));
    const nodeWidth = Number(opts.nodeWidth) > 0 ? Number(opts.nodeWidth) : 250;
    const nodeHeight = Number(opts.nodeHeight) > 0 ? Number(opts.nodeHeight) : 250;
    const widthOf = (node: CanvasAgentLayoutAnchorNode) => (typeof node.width === 'number' && node.width > 0 ? node.width : nodeWidth);
    const heightOf = (node: CanvasAgentLayoutAnchorNode) => (typeof node.height === 'number' && node.height > 0 ? node.height : nodeHeight);
    const gens = (opts.nodes ?? []).filter(isGenCard);
    if (gens.length === 0) return opts.preferred;

    const splitHorizontalClusters = (row: CanvasAgentLayoutAnchorNode[]) => {
        if (row.length === 0) return [] as CanvasAgentLayoutAnchorNode[][];
        const maxBridge = Math.max(gapX * 3, nodeWidth * 1.5);
        const clusters: CanvasAgentLayoutAnchorNode[][] = [[row[0]]];
        for (let i = 1; i < row.length; i += 1) {
            const prev = row[i - 1];
            const cur = row[i];
            if (cur.x - (prev.x + widthOf(prev)) <= maxBridge) {
                clusters[clusters.length - 1].push(cur);
            } else {
                clusters.push([cur]);
            }
        }
        return clusters;
    };

    // 按水平邻近簇查找与 preferred 同属一个排布块的整行（不丢弃 preferred 左侧的同行卡片）
    const firstRow = collectCanvasAgentGenRow(gens, opts.preferred.y, nodeHeight);
    const firstClusters = splitHorizontalClusters(firstRow);
    const matchedCluster = firstClusters.find((cluster) => {
        const clusterLeft = cluster[0].x;
        const last = cluster[cluster.length - 1];
        const clusterRight = last.x + widthOf(last);
        return clusterRight + gapX * 2 + nodeWidth >= opts.preferred.x && clusterLeft - gapX <= opts.preferred.x + nodeWidth;
    });
    if (!matchedCluster) return opts.preferred;

    const gridStartX = matchedCluster[0].x;
    let cursorY = matchedCluster[0].y;
    for (let rowStep = 0; rowStep < 64; rowStep += 1) {
        const curRow = rowStep === 0
            ? matchedCluster
            : (splitHorizontalClusters(
                collectCanvasAgentGenRow(gens, cursorY, nodeHeight).filter((n) => n.x >= gridStartX - gapX),
            ).find((cluster) => Math.abs(cluster[0].x - gridStartX) <= Math.max(gapX * 2, nodeWidth)) ?? []);
        if (curRow.length === 0) {
            return { x: gridStartX, y: cursorY };
        }
        if (curRow.length < cap) {
            const last = curRow[curRow.length - 1];
            return { x: last.x + widthOf(last) + gapX, y: last.y };
        }
        const rowBottom = Math.max(...curRow.map((node) => node.y + heightOf(node)));
        cursorY = rowBottom + gapY;
    }
    return { x: gridStartX, y: cursorY };
}

/** After a gen card lands, the next one is `x + actualWidth + 32`, wrapping every 5. */
export function advanceCanvasAgentGenLayout(
    state: CanvasAgentAutoLayoutState,
    node: { id?: string; x: number; y: number; width?: number; height?: number },
): void {
    const width = typeof node.width === 'number' && node.width > 0 ? node.width : 250;
    const height = typeof node.height === 'number' && node.height > 0 ? node.height : 250;
    state.nextGenX = node.x + width + ELEMENT_X_GAP;
    state.anchorY = node.y;
    state.lastGenNodeId = node.id;
    const counted = state.pendingCounted === true;
    state.pendingCounted = false;
    if (!state.initialized || state.gensInRow <= 0) {
        state.rowStartX = node.x;
        state.gensInRow = 1;
        state.rowHeight = height;
        state.anchorX = node.x;
        state.initialized = true;
        return;
    }
    if (Math.abs(node.x - state.rowStartX) < 8) {
        state.gensInRow = 1;
        state.rowStartX = node.x;
        state.rowHeight = height;
        return;
    }
    if (!counted) state.gensInRow += 1;
    state.rowHeight = Math.max(state.rowHeight || 0, height);
}

/** True while the last agent card is still where the chain left it, so the next one continues to its right. */
export function canChainCanvasAgentGenLayout(
    state: CanvasAgentAutoLayoutState,
    nodes: CanvasAgentLayoutAnchorNode[] | null | undefined,
): boolean {
    if (!state.initialized || !state.lastGenNodeId) return false;
    const last = (nodes ?? []).find((node) => node.id === state.lastGenNodeId);
    if (!last) return false;
    const width = typeof last.width === 'number' && last.width > 0 ? last.width : 250;
    return Math.abs(last.x + width + ELEMENT_X_GAP - state.nextGenX) < 1 && Math.abs(last.y - state.anchorY) < 1;
}

export function resolveCanvasAgentAutoPosition(
    state: CanvasAgentAutoLayoutState,
    opts: {
        type: string;
        nodeWidth: number;
        nodeHeight: number;
        anchorX: number;
        anchorY: number;
        nodes?: CanvasAgentLayoutAnchorNode[] | null;
        explicitX?: number;
        explicitY?: number;
    },
): { x: number; y: number } {
    if (opts.explicitX != null && opts.explicitY != null) {
        return { x: opts.explicitX, y: opts.explicitY };
    }

    if (!state.initialized) {
        // anchorY 语义：列的垂直中线；首行顶边落在中线附近，避免整列相对参考图整体上/下偏
        const topY = opts.anchorY - opts.nodeHeight / 2;
        const slot = resolveCanvasAgentNextFreeGenSlot({
            preferred: { x: opts.anchorX, y: topY },
            nodeWidth: opts.nodeWidth,
            nodeHeight: opts.nodeHeight,
            nodes: opts.nodes,
        });
        const existingRow = collectCanvasAgentGenRow(opts.nodes, slot.y, opts.nodeHeight)
            .filter((node) => node.x <= slot.x + ELEMENT_X_GAP && slot.x - node.x <= (AGENT_GEN_ROW_CAPACITY + 1) * (Math.max(opts.nodeWidth, 250) + ELEMENT_X_GAP));
        state.anchorX = opts.anchorX;
        state.anchorY = slot.y;
        state.nextGenX = slot.x;
        state.rowStartX = existingRow[0]?.x ?? slot.x;
        state.gensInRow = existingRow.length >= AGENT_GEN_ROW_CAPACITY ? 0 : existingRow.length;
        state.rowHeight = existingRow.length
            ? Math.max(opts.nodeHeight, ...existingRow.map((n) => (typeof n.height === 'number' && n.height > 0 ? n.height : opts.nodeHeight)))
            : opts.nodeHeight;
        state.initialized = true;
    }

    const column = getLayoutColumn(opts.type);
    const row = state.columnCounts[column];
    state.columnCounts[column] += 1;

    let x = opts.explicitX;
    let y = opts.explicitY;
    if (x == null) {
        if (column === 'source') {
            x = state.anchorX - opts.nodeWidth - SOURCE_LANE_GAP;
        } else if (column === 'gen') {
            if (state.gensInRow >= AGENT_GEN_ROW_CAPACITY) {
                x = state.rowStartX || state.nextGenX;
                y = (y ?? state.anchorY) + Math.max(state.rowHeight || 0, opts.nodeHeight) + ELEMENT_Y_GAP;
                state.anchorY = y;
                state.gensInRow = 0;
                state.rowHeight = opts.nodeHeight;
                state.rowStartX = x;
            } else {
                x = state.nextGenX;
                state.rowHeight = Math.max(state.rowHeight || 0, opts.nodeHeight);
            }
            state.nextGenX = x + opts.nodeWidth + ELEMENT_X_GAP;
            state.gensInRow += 1;
            state.pendingCounted = true;
            if (state.gensInRow === 1) state.rowStartX = x;
        } else {
            x = state.anchorX;
        }
    }

    if (y == null) {
        y = column === 'gen' ? state.anchorY : state.anchorY + row * (opts.nodeHeight + ELEMENT_Y_GAP);
    }

    return { x, y };
}
