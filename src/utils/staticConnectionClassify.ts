import type { Connection } from '../types';

export type StaticConnectionClassifyContext = {
    selectedConnectionId: string | null;
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
    boxSelectStraightConnectionIds: ReadonlySet<string>;
    draggedNodeIds?: ReadonlySet<string>;
    taskActiveConnectionIds: ReadonlySet<string>;
    /**
     * 展开打组内互连：必须留在 SVG。
     * 成组后会清掉框选，若仍下沉 Canvas2D，SVG 会把视觉藏掉，而 2D 层经常画不出来。
     */
    intraGroupConnectionIds?: ReadonlySet<string>;
};

function isSelectedEndpointConnection(
    conn: Connection,
    ctx: Pick<StaticConnectionClassifyContext, 'selectedNodeId' | 'selectedNodeIds'>,
): boolean {
    return (
        ctx.selectedNodeId === conn.from ||
        ctx.selectedNodeId === conn.to ||
        ctx.selectedNodeIds.has(conn.from) ||
        ctx.selectedNodeIds.has(conn.to)
    );
}

/** 该连线视觉是否应下沉到静态 Canvas2D（否则走 SVG） */
export function shouldRenderConnectionOnStaticCanvas(
    conn: Connection,
    ctx: StaticConnectionClassifyContext,
): boolean {
    if (ctx.intraGroupConnectionIds?.has(conn.id)) return false;
    if (conn.id === ctx.selectedConnectionId) return false;
    const dragged = ctx.draggedNodeIds;
    if (dragged && (dragged.has(conn.from) || dragged.has(conn.to))) return false;
    if (ctx.taskActiveConnectionIds.has(conn.id)) return false;
    return true;
}

/** 静态层高亮：框选内部线 + 选中节点的入/出线。选中端点不再升 SVG，避免拖画布闪线。 */
export function collectHighlightConnectionIds(
    connections: readonly Connection[],
    ctx: Pick<StaticConnectionClassifyContext, 'selectedNodeId' | 'selectedNodeIds' | 'boxSelectStraightConnectionIds'>,
): Set<string> {
    const ids = new Set(ctx.boxSelectStraightConnectionIds);
    if (!ctx.selectedNodeId && ctx.selectedNodeIds.size === 0) return ids;
    for (const conn of connections) {
        if (isSelectedEndpointConnection(conn, ctx)) ids.add(conn.id);
    }
    return ids;
}

export function collectStaticConnectionIds(
    connections: readonly Connection[],
    ctx: StaticConnectionClassifyContext,
    enabled: boolean,
): Set<string> {
    if (!enabled) return new Set();
    const ids = new Set<string>();
    for (const conn of connections) {
        if (shouldRenderConnectionOnStaticCanvas(conn, ctx)) {
            ids.add(conn.id);
        }
    }
    return ids;
}
