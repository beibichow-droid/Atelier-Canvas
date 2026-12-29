/**
 * 密集图连线档位 — 视口裁剪后挂载。
 * 框选停住与普通浏览一样保留曲线，不再按选区减半。
 * 拖动起手冻结已挂载集合，不把背景线整批提成 SVG；单节点触达线仍会补挂。
 */
import type { Connection } from '../types';

export type ConnectionRenderTier = 'detail';

export interface MountedConnectionPlan {
    connection: Connection;
    tier: ConnectionRenderTier;
}

/** 历史阈值：框选不再按它减半，密集模式判断仍沿用。 */
export const BOX_SELECT_CONNECTION_HALVE_THRESHOLD = 28;

export interface DenseConnectionMountContext {
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    connectingNodeIds: Set<string>;
    /** 拖动中的节点 ID；单节点拖动会补挂该节点触达线，但不把背景稀疏线整批提升 */
    activeDragNodeIds?: ReadonlySet<string>;
    /**
     * 拖动起手冻结的已挂载连线 id。
     * 有值时保留该集合 + 必显/组内线 + 单节点触达线，避免按下瞬间把背景隐藏线整批提成 SVG。
     */
    freezeMountedIds?: ReadonlySet<string>;
    /** 密集远距概览：只保留必显/选中线，其余不挂 */
    denseOverview?: boolean;
    /** 展开打组内互连：密集档位一律保留（组内拓扑必须可见，不打稀疏/减半） */
    intraGroupConnectionIds?: ReadonlySet<string>;
    /** 连线全显：跳过稀疏/减半，全部挂载（视觉由 Canvas2D 承担） */
    fullDisplay?: boolean;
    /** 生成中流光边：密集档位强制全挂载，避免半显稀疏把「上游→生成中节点」连线裁掉 */
    taskActiveConnectionIds?: ReadonlySet<string>;
}

/** 展开打组内互连：无论密集档位一律保留，避免打组后组内连线被稀疏/概览隐藏 */
function isIntraGroupMountConnection(
    conn: Connection,
    ctx: DenseConnectionMountContext,
): boolean {
    return ctx.intraGroupConnectionIds?.has(conn.id) ?? false;
}

function mustAlwaysMountConnection(
    conn: Connection,
    ctx: DenseConnectionMountContext,
): boolean {
    if (ctx.selectedConnectionId === conn.id) return true;
    if (ctx.connectingNodeIds.has(conn.from) || ctx.connectingNodeIds.has(conn.to)) return true;
    // 生成中流光边必挂：半显稀疏下未选中节点的入/出边可能被裁掉，导致「任务进行中连线消失」
    if (ctx.taskActiveConnectionIds?.has(conn.id)) return true;
    return false;
}

/** 单节点拖动必须能看见自身触达线；框选组拖不把隐藏线整批提升。 */
function isDragRelatedConnection(
    conn: Connection,
    ctx: DenseConnectionMountContext,
): boolean {
    const dragged = ctx.activeDragNodeIds;
    if (!dragged || dragged.size === 0) return false;
    if (dragged.size > 1) return false;
    return dragged.has(conn.from) || dragged.has(conn.to);
}

export function applyDenseConnectionMountPlan(
    connections: Connection[],
    ctx?: DenseConnectionMountContext,
): MountedConnectionPlan[] {
    const toPlan = (list: Connection[]): MountedConnectionPlan[] =>
        list.map((connection) => ({ connection, tier: 'detail' as const }));

    // 用户「连线全显」：不稀疏、不减半；视口裁剪与命中仍走现有挂载链路
    if (ctx?.fullDisplay) {
        return toPlan(connections);
    }

    // 拖动期冻结背景挂载集，但单节点触达线必须可见（否则 CSS 会把非关联线藏掉，看起来像没连线）。
    const freeze = ctx?.freezeMountedIds;
    const dragging = (ctx?.activeDragNodeIds?.size ?? 0) > 0;
    if (dragging && freeze && ctx) {
        return toPlan(connections.filter((conn) =>
            freeze.has(conn.id)
            || isIntraGroupMountConnection(conn, ctx)
            || mustAlwaysMountConnection(conn, ctx)
            || isDragRelatedConnection(conn, ctx),
        ));
    }

    // 远距概览、普通浏览、框选停住都保留视口里的曲线。
    // 框选减半会把选区里的关系线抽掉，和 OSS 不一致。
    return toPlan(connections);
}

export function isDenseConnectionMode(
    selectedNodeCount: number,
    visibleConnectionCount: number,
): boolean {
    if (visibleConnectionCount < BOX_SELECT_CONNECTION_HALVE_THRESHOLD) {
        return false;
    }
    return selectedNodeCount >= 2 || visibleConnectionCount >= BOX_SELECT_CONNECTION_HALVE_THRESHOLD;
}
