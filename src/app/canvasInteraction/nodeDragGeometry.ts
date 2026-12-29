import type { ViewState } from '../../types';
import { canvasClientToWorld, type CanvasClientRect } from '../../utils/canvasRenderScale';
import { isCurrentNodeElement } from './canvasEventHitTest';

export type NodeDragPoint = { x: number; y: number };

/** Direct-DOM live drag. Do not round — drag tracks the pointer in world units. */
export function applyNodeDragLiveDom(el: HTMLElement, x: number, y: number): void {
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

export const MULTI_NODE_WILL_CHANGE_MAX = 6;
export const DOWNSTREAM_FOLLOW_WILL_CHANGE_MAX = 30;
export const NODE_DRAG_SNAP_INTERVAL_MS = 16;
/** 连线 SVG path 每帧光栅化是 WebView2 下拖文字节点掉帧主因，压到约 60Hz。 */
export const NODE_DRAG_EDGE_UPDATE_INTERVAL_MS = 16;

/** Subtract camera motion from pointer motion so nodes stay under the cursor during edge pan. */
export function viewCompensatedScreenDelta(
    clientX: number,
    clientY: number,
    dragStartClient: NodeDragPoint,
    dragStartView: NodeDragPoint | null,
    nowView: NodeDragPoint,
): NodeDragPoint {
    const viewDx = dragStartView ? nowView.x - dragStartView.x : 0;
    const viewDy = dragStartView ? nowView.y - dragStartView.y : 0;
    return {
        x: clientX - dragStartClient.x - viewDx,
        y: clientY - dragStartClient.y - viewDy,
    };
}

/** 缩放改变时，抓取点和当前指针必须分别用各自的视口换算。 */
export function zoomedNodeDragWorldDelta(
    start: NodeDragPoint,
    pointer: { clientX: number; clientY: number },
    startView: ViewState,
    view: ViewState,
    rect: CanvasClientRect,
    canvas: HTMLElement | null,
): { dx: number; dy: number } {
    const from = canvasClientToWorld(start.x, start.y, rect, startView, canvas);
    const to = canvasClientToWorld(pointer.clientX, pointer.clientY, rect, view, canvas);
    return { dx: to.x - from.x, dy: to.y - from.y };
}

export function mapPositionsByDelta(
    start: Map<string, NodeDragPoint>,
    dx: number,
    dy: number,
): Map<string, NodeDragPoint> {
    const next = new Map<string, NodeDragPoint>();
    start.forEach((pos, id) => next.set(id, { x: pos.x + dx, y: pos.y + dy }));
    return next;
}

/** After snap, chrome/edges follow the first snapped member, not the raw pointer delta. */
export function chromeDeltaFromSnappedPositions(
    start: Map<string, NodeDragPoint>,
    next: Map<string, NodeDragPoint>,
    fallbackDx: number,
    fallbackDy: number,
): NodeDragPoint {
    if (next.size === 0 || start.size === 0) return { x: fallbackDx, y: fallbackDy };
    const anchorId = next.keys().next().value as string;
    const startPos = start.get(anchorId);
    const endPos = next.get(anchorId);
    if (!startPos || !endPos) return { x: fallbackDx, y: fallbackDy };
    return { x: endPos.x - startPos.x, y: endPos.y - startPos.y };
}

export function followPositionsWithSnapOffset(params: {
    startPositions: Map<string, NodeDragPoint>;
    rootId: string;
    fallbackRoot: NodeDragPoint;
    deltaX: number;
    deltaY: number;
    snappedRoot: NodeDragPoint;
}): Map<string, NodeDragPoint> {
    const rootStart = params.startPositions.get(params.rootId);
    const expectedRootX = (rootStart?.x ?? params.fallbackRoot.x) + params.deltaX;
    const expectedRootY = (rootStart?.y ?? params.fallbackRoot.y) + params.deltaY;
    const offsetX = params.snappedRoot.x - expectedRootX;
    const offsetY = params.snappedRoot.y - expectedRootY;
    return mapPositionsByDelta(params.startPositions, params.deltaX + offsetX, params.deltaY + offsetY);
}

export function shouldSkipMultiNodeWillChange(count: number): boolean {
    return count > MULTI_NODE_WILL_CHANGE_MAX;
}

export function shouldSetDownstreamFollowWillChange(count: number): boolean {
    return count <= DOWNSTREAM_FOLLOW_WILL_CHANGE_MAX;
}

export function shouldRunNodeSnapThisFrame(lastAt: number, now: number): boolean {
    return now - lastAt >= NODE_DRAG_SNAP_INTERVAL_MS;
}

export function shouldDeferNodeDragEdgeUpdate(lastAt: number, now: number): boolean {
    return now - lastAt < NODE_DRAG_EDGE_UPDATE_INTERVAL_MS;
}

export function dragMarkKeyFromIds(ids: Iterable<string>): string {
    return [...ids].sort().join(',');
}

/** Multi-select uses the whole set; otherwise only the grabbed node. */
export function nodeDragVisibilityIds(
    selectedIds: ReadonlySet<string> | null | undefined,
    dragNodeId: string,
): Iterable<string> {
    if (selectedIds && selectedIds.size > 1 && selectedIds.has(dragNodeId)) {
        return selectedIds;
    }
    return [dragNodeId];
}

/** Prefer the first list when it has members (begin vs mark/update use opposite order). */
export function pickConnectionsPreferNonEmpty<T extends { length: number }>(
    preferred: T | null | undefined,
    fallback: T,
): T {
    return preferred?.length ? preferred : fallback;
}

/**
 * Frozen world-per-screen from drag start; otherwise the live screen→world fallback.
 * Equivalent to boxSelectClientDeltaToWorld(start, start+screenDelta, frozen).
 */
export function resolveMultiNodeWorldDelta(params: {
    frozenWorldPerScreenX?: number | null;
    frozenWorldPerScreenY?: number | null;
    screenDelta: NodeDragPoint;
    fallbackWorld: () => NodeDragPoint;
}): NodeDragPoint {
    if (params.frozenWorldPerScreenX != null && params.frozenWorldPerScreenY != null) {
        return {
            x: params.screenDelta.x * params.frozenWorldPerScreenX,
            y: params.screenDelta.y * params.frozenWorldPerScreenY,
        };
    }
    return params.fallbackWorld();
}

export function writeMultiNodeDragLiveDom(params: {
    pending: Map<string, NodeDragPoint>;
    elements: Map<string, HTMLElement>;
    skipWillChange: boolean;
    queryElement: (id: string) => HTMLElement | null;
}): void {
    params.pending.forEach((pos, nodeId) => {
        let el = params.elements.get(nodeId);
        if (!isCurrentNodeElement(el, nodeId)) {
            el = params.queryElement(nodeId) ?? undefined;
            if (el) {
                params.elements.set(nodeId, el);
                if (!params.skipWillChange) el.style.willChange = 'transform';
            }
        }
        if (el) applyNodeDragLiveDom(el, pos.x, pos.y);
    });
}

export function collectMultiNodeDragStartPositions(params: {
    ids: Iterable<string>;
    getNode: (id: string) => NodeDragPoint | undefined;
    getLive: (id: string) => NodeDragPoint | null | undefined;
    readDom: (id: string, fallback: NodeDragPoint) => NodeDragPoint;
}): Map<string, NodeDragPoint> {
    const positions = new Map<string, NodeDragPoint>();
    for (const id of params.ids) {
        const node = params.getNode(id);
        if (!node) continue;
        positions.set(id, params.getLive(id) ?? params.readDom(id, node));
    }
    return positions;
}

export function applyMultiNodeDragWillChange(
    elements: Iterable<HTMLElement>,
    skipWillChange: boolean,
): void {
    if (skipWillChange) return;
    for (const el of elements) el.style.willChange = 'transform';
}


