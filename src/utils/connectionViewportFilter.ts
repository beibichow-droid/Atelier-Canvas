/**
 * 连线视口挂载：任一端点 bbox 与视口相交才挂；选中/拉线/拖节点白名单除外。
 * 两端都在屏外、只是贝塞尔穿过空画布的线卸树，避免扇形灰线占 SVG。
 */
import type { CanvasNode, Connection } from '../types';
import type { CollectionEndpoints } from '../hooks/useEdgeSystem';
import { getConnectionVirtualEndpoint } from './groupIntraConnectionDisplay';

/**
 * 连线挂载缓冲（屏倍数）。两端有一端靠近当前窗就挂，灰线不会在窗边断掉。
 */
export const CONNECTION_LINE_VIEWPORT_BUFFER_SCREENS = 1;
/** 在最小缩放仍显示关系线；0 表示不按正常缩放级别隐藏。 */
export const CONNECTION_ZOOM_HIDE_THRESHOLD = 0;

export interface WorldRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export interface ConnectionViewportMountContext {
    view: { x: number; y: number; zoom: number };
    viewportWidth: number;
    viewportHeight: number;
    nodesMap: Map<string, CanvasNode>;
    collectionEndpoints?: CollectionEndpoints;
    intraGroupConnectionIds?: ReadonlySet<string>;
    selectedConnectionId: string | null;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    connectingNodeIds: Set<string>;
    /** 拖动中的节点：触达连线强制挂载，避免对端在视窗外时被裁掉导致拖动断线 */
    activeDragNodeIds?: ReadonlySet<string>;
    /** 与节点同一门槛：节点数不超过 100 时不裁线。 */
    cullOffscreen?: boolean;
}

export function shouldHideConnectionsAtZoom(zoom: number): boolean {
    return Number.isFinite(zoom) && zoom < CONNECTION_ZOOM_HIDE_THRESHOLD;
}

export function getBufferedWorldViewport(
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
    bufferScreens = CONNECTION_LINE_VIEWPORT_BUFFER_SCREENS,
): WorldRect {
    const zoom = view.zoom || 1;
    const worldWidth = viewportWidth / zoom;
    const worldHeight = viewportHeight / zoom;
    const worldLeft = -view.x / zoom;
    const worldTop = -view.y / zoom;
    const padX = worldWidth * bufferScreens;
    const padY = worldHeight * bufferScreens;
    return {
        left: worldLeft - padX,
        top: worldTop - padY,
        right: worldLeft + worldWidth + padX,
        bottom: worldTop + worldHeight + padY,
    };
}

function rectsIntersect(a: WorldRect, b: WorldRect): boolean {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** qiaodomayi 边 bbox：两端矩形并集；退化横/竖线补 1px。 */
export function unionWorldRects(a: WorldRect, b: WorldRect): WorldRect {
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    const right = Math.max(a.right, b.right);
    const bottom = Math.max(a.bottom, b.bottom);
    return {
        left,
        top,
        right: right === left ? right + 1 : right,
        bottom: bottom === top ? bottom + 1 : bottom,
    };
}

function getNodeWorldRect(node: CanvasNode): WorldRect {
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    return { left: node.x, top: node.y, right: node.x + w, bottom: node.y + h };
}

function getConnectionEndpointRects(
    conn: Connection,
    nodesMap: Map<string, CanvasNode>,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): { from: WorldRect; to: WorldRect } | null {
    const fromNode = nodesMap.get(conn.from);
    const toNode = nodesMap.get(conn.to);
    if (!fromNode || !toNode) return null;

    let from = getNodeWorldRect(fromNode);
    let to = getNodeWorldRect(toNode);

    const fromEp = getConnectionVirtualEndpoint(conn, conn.from, collectionEndpoints, intraGroupConnectionIds, 'output');
    const toEp = getConnectionVirtualEndpoint(conn, conn.to, collectionEndpoints, intraGroupConnectionIds, 'input');
    if (fromEp) {
        const { x, y } = fromEp;
        from = { left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 };
    }
    if (toEp) {
        const { x, y } = toEp;
        to = { left: x - 12, top: y - 12, right: x + 12, bottom: y + 12 };
    }
    return { from, to };
}

export function isConnectionInBufferedViewport(
    conn: Connection,
    viewport: WorldRect,
    nodesMap: Map<string, CanvasNode>,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): boolean {
    const rects = getConnectionEndpointRects(conn, nodesMap, collectionEndpoints, intraGroupConnectionIds);
    if (!rects) return false;
    return rectsIntersect(viewport, rects.from) || rectsIntersect(viewport, rects.to);
}

export function shouldMountConnectionForViewport(
    conn: Connection,
    ctx: ConnectionViewportMountContext,
): boolean {
    const { from, to } = conn;

    if (ctx.selectedConnectionId === conn.id) return true;
    if (ctx.selectedNodeId === from || ctx.selectedNodeId === to) return true;
    if (ctx.selectedNodeIds.has(from) || ctx.selectedNodeIds.has(to)) return true;
    if (ctx.connectingNodeIds.has(from) || ctx.connectingNodeIds.has(to)) return true;
    const dragged = ctx.activeDragNodeIds;
    if (dragged && dragged.size > 0 && (dragged.has(from) || dragged.has(to))) {
        return true;
    }

    if (shouldHideConnectionsAtZoom(ctx.view.zoom)) {
        return false;
    }

    if (ctx.cullOffscreen === false) return true;

    if (ctx.viewportWidth <= 0 || ctx.viewportHeight <= 0) {
        return true;
    }

    const buffered = getBufferedWorldViewport(
        ctx.view,
        ctx.viewportWidth,
        ctx.viewportHeight,
        CONNECTION_LINE_VIEWPORT_BUFFER_SCREENS,
    );
    return isConnectionInBufferedViewport(conn, buffered, ctx.nodesMap, ctx.collectionEndpoints, ctx.intraGroupConnectionIds);
}
