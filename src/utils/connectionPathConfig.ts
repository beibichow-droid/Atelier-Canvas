/**
 * 连接线几何 — 静止态默认 cubic 贝塞尔（半显/全显同一套曲率，半显只稀疏挂载）；
 * 框选/多节点组拖的触达线使用直线；
 * 单节点拖动保持贝塞尔（Direct-DOM 只刷触达边，不再按度数切直线）。
 */

import { getActiveNodeDragIds } from './canvasDragState';

/** 框选/多节点组拖：触达线超过此数量时边界线改直线（>3 即 4 根及以上） */
export const NODE_FAN_STRAIGHT_LINE_THRESHOLD = 3;

/** 框选/多节点组拖触达线改直线阈值，与扇入/扇出阈值同一口径 */
export const NODE_DRAG_STRAIGHT_LINE_THRESHOLD = NODE_FAN_STRAIGHT_LINE_THRESHOLD;

/** 按产品需求保留固定屏幕空隙；除以 zoom 后在任意缩放下观感一致。 */
export const CONNECTION_ENDPOINT_GAP_SCREEN_PX = 4;

/** React Flow 正向边：两个控制点位于起终点的横向中点。 */
export const CONNECTION_BEZIER_TENSION = 0.5;
export const CONNECTION_BEZIER_MIN_OFFSET = 0;
const CONNECTION_REVERSE_CURVATURE = 0.25;

export function getCubicBezierControlOffset(deltaX: number): number {
    if (!Number.isFinite(deltaX)) return 0;
    if (deltaX >= 0) {
        return Math.max(deltaX * CONNECTION_BEZIER_TENSION, CONNECTION_BEZIER_MIN_OFFSET);
    }
    return CONNECTION_REVERSE_CURVATURE * 25 * Math.sqrt(-deltaX);
}

export function getConnectionEndpointGapWorld(zoom: number): number {
    const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return CONNECTION_ENDPOINT_GAP_SCREEN_PX / safeZoom;
}

/** @deprecated 使用 NODE_FAN_STRAIGHT_LINE_THRESHOLD */
export const NODE_FAN_IN_STRAIGHT_LINE_THRESHOLD = NODE_FAN_STRAIGHT_LINE_THRESHOLD;

export function buildNodeIncomingConnectionCounts(connections: { to: string }[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const conn of connections) {
        counts.set(conn.to, (counts.get(conn.to) ?? 0) + 1);
    }
    return counts;
}

export function buildNodeOutgoingConnectionCounts(connections: { from: string }[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const conn of connections) {
        counts.set(conn.from, (counts.get(conn.from) ?? 0) + 1);
    }
    return counts;
}

/** 源节点连向的不同下游节点数（单目标多连线不计入 fan-out 直线） */
export function buildNodeOutgoingDistinctTargetCounts(connections: { from: string; to: string }[]): Map<string, number> {
    const targetSets = new Map<string, Set<string>>();
    for (const conn of connections) {
        let targets = targetSets.get(conn.from);
        if (!targets) {
            targets = new Set<string>();
            targetSets.set(conn.from, targets);
        }
        targets.add(conn.to);
    }
    const counts = new Map<string, number>();
    targetSets.forEach((targets, from) => {
        counts.set(from, targets.size);
    });
    return counts;
}

export function shouldUseStraightLineForFanCount(connectionCount: number): boolean {
    return Number.isFinite(connectionCount) && connectionCount > NODE_FAN_STRAIGHT_LINE_THRESHOLD;
}

/** @deprecated 使用 shouldUseStraightLineForFanCount */
export function shouldUseStraightLineForFanIn(targetIncomingCount: number): boolean {
    return shouldUseStraightLineForFanCount(targetIncomingCount);
}

/** @deprecated 使用 buildConnectionPathD({ forceStraightLine }) */
export function shouldUseConnectionLinePathForEdge(
    _targetIncomingCount?: number,
    _sourceDistinctOutgoingTargets?: number,
    forceStraightLine?: boolean,
): boolean {
    return forceStraightLine === true;
}

/** @deprecated 使用 buildConnectionPathD({ forceStraightLine }) */
export function shouldUseConnectionLinePath(
    _zoom?: number,
    _connectionCount?: number,
    _targetIncomingCount?: number,
    _sourceDistinctOutgoingTargets?: number,
    forceStraightLine?: boolean,
): boolean {
    return forceStraightLine === true;
}

/** 是否对该连线使用直线几何 */
export function resolveConnectionForceStraightLine(
    _targetIncomingCount: number,
    _sourceOutgoingCount: number,
    pathOptions?: { forceStraightLine?: boolean },
    conn?: { from: string; to: string },
): boolean {
    if (pathOptions?.forceStraightLine === false) return false;
    if (pathOptions?.forceStraightLine === true) return true;
    if (!conn) return false;
    const dragged = getActiveNodeDragIds();
    if (dragged.size === 0) return false;
    if (!dragged.has(conn.from) && !dragged.has(conn.to)) return false;

    // 框选/多节点组拖：全部触达线降级为直线。
    // useEdgeSystem 的组拖热路径使用同一几何，避免 React 与 DOM 直写互相覆盖。
    if (dragged.size > 1) return true;

    // 单节点拖动保持贝塞尔：触达边由 Direct-DOM 按度数线性更新，常数已经足够小。
    return false;
}

/** 拖动期是否应跳过刷新该连线（未触达任何正在拖动的节点） */
export function shouldSkipConnectionUpdateDuringNodeDrag(conn: { from: string; to: string }): boolean {
    const dragged = getActiveNodeDragIds();
    if (dragged.size === 0) return false;
    // 以拖动节点 ID 为准；本地缓存拖动不设 canvas-interacting，仍须跳过非关联线
    return !dragged.has(conn.from) && !dragged.has(conn.to);
}

export function buildStraightLinePathD(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
): string {
    return `M ${startX} ${startY} L ${endX} ${endY}`;
}

export function buildCubicBezierPathD(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    isReverse = false,
): string {
    const cpOffset = getCubicBezierControlOffset(endX - startX);
    if (isReverse) {
        return `M ${startX} ${startY} C ${startX - cpOffset} ${startY}, ${endX + cpOffset} ${endY}, ${endX} ${endY}`;
    }
    return `M ${startX} ${startY} C ${startX + cpOffset} ${startY}, ${endX - cpOffset} ${endY}, ${endX} ${endY}`;
}

export type ConnectionPathBuildOptions = {
    isReverse?: boolean;
    zoom?: number;
    connectionCount?: number;
    targetIncomingCount?: number;
    sourceOutgoingCount?: number;
    sourceDistinctOutgoingTargets?: number;
    fromNodeId?: string;
    toNodeId?: string;
    /** 显式 true/false 覆盖；省略时由 resolveConnectionForceStraightLine 决定 */
    forceStraightLine?: boolean;
};

/** 世界坐标三次贝塞尔（直线退化为控制点贴齐端点），供 Canvas2D 命中检测与 pathD 同源。 */
export type ConnectionPathGeom = {
    pathD: string;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
};

export function buildConnectionPathGeom(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    options?: ConnectionPathBuildOptions,
): ConnectionPathGeom {
    void options?.zoom;
    void options?.connectionCount;
    void options?.sourceDistinctOutgoingTargets;
    const conn =
        options?.fromNodeId && options?.toNodeId
            ? { from: options.fromNodeId, to: options.toNodeId }
            : undefined;
    const useStraight =
        options?.forceStraightLine ??
        resolveConnectionForceStraightLine(
            options?.targetIncomingCount ?? 1,
            options?.sourceOutgoingCount ?? 1,
            { forceStraightLine: options?.forceStraightLine },
            conn,
        );
    if (useStraight) {
        return {
            pathD: buildStraightLinePathD(startX, startY, endX, endY),
            x0: startX,
            y0: startY,
            x1: startX,
            y1: startY,
            x2: endX,
            y2: endY,
            x3: endX,
            y3: endY,
        };
    }
    const isReverse = options?.isReverse ?? false;
    const cpOffset = getCubicBezierControlOffset(endX - startX);
    const x1 = isReverse ? startX - cpOffset : startX + cpOffset;
    const x2 = isReverse ? endX + cpOffset : endX - cpOffset;
    return {
        pathD: buildCubicBezierPathD(startX, startY, endX, endY, isReverse),
        x0: startX,
        y0: startY,
        x1,
        y1: startY,
        x2,
        y2: endY,
        x3: endX,
        y3: endY,
    };
}

export function buildConnectionPathD(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    options?: ConnectionPathBuildOptions,
): string {
    return buildConnectionPathGeom(startX, startY, endX, endY, options).pathD;
}
