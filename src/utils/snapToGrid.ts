/**
 * 画布节点吸附（qiaodomayi ve_snap 逻辑的二维版）
 *
 * 时间轴：8px 窗口内，把片段起点/终点拉到最近锚点（播放头 + 其它片段首尾）。
 * 画布：同一套「就近拉齐」——拖动节点的左/中/右、上/中/下，去咬其它节点的对应边；
 * 含贴齐（左边咬右边）。阈值外完全自由。引导线只画真正咬住的那一根。
 */

import type { CanvasNode } from '../types';
import { CANVAS_GRID_SPACING_DEFAULT, CANVAS_SNAP_GRID_SIZE } from '../config/canvasGrid';

/** @deprecated 视觉点阵默认 20px；格子吸附用 CANVAS_SNAP_GRID_SIZE（15） */
export const GRID_SIZE = CANVAS_GRID_SPACING_DEFAULT;

export type CanvasNodeSnapMode = {
    /** 节点边/中心就近咬合。默认 true，兼容旧调用 */
    snapToNodes?: boolean;
    /** qiaodomayi snapGrid：左上角对齐格子 */
    snapToCells?: boolean;
    /** 格子步长，默认 15 */
    cellSize?: number;
};

export function snapCoordToGrid(value: number, gridSize: number = CANVAS_SNAP_GRID_SIZE): number {
    const size = Number.isFinite(gridSize) && gridSize > 0 ? gridSize : CANVAS_SNAP_GRID_SIZE;
    return Math.round(value / size) * size;
}

export function snapPositionToGrid(
    x: number,
    y: number,
    gridSize: number = CANVAS_SNAP_GRID_SIZE,
): { x: number; y: number } {
    return {
        x: snapCoordToGrid(x, gridSize),
        y: snapCoordToGrid(y, gridSize),
    };
}

/** qiaodomayi TIMELINE_SNAP_PX */
export const SNAP_THRESHOLD_SCREEN_PX = 8;
/** qiaodomayi iA 下限：max(0.06s, 8/scale)，zoom=1 当 scale=100 → 世界最小 6px，放大后磁吸不发飘 */
export const SNAP_THRESHOLD_WORLD_MIN = 6;

export const SNAP_GUIDE_LINE = '#47AEFF';

/** 对齐辅助线 - 世界坐标 (x1,y1)-(x2,y2) */
export interface AlignmentGuide {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    orientation: 'horizontal' | 'vertical';
    /** 间距数字（qiaodomayi 画布缝宽）；尺寸标注不画 */
    label?: string;
    labelX?: number;
    labelY?: number;
    hideLine?: boolean;
}

interface SnapResult {
    x: number;
    y: number;
    guides: AlignmentGuide[];
}

interface NodeBounds {
    left: number;
    right: number;
    top: number;
    bottom: number;
    centerX: number;
    centerY: number;
}

function worldSnapThreshold(zoom: number): number {
    return Math.max(
        SNAP_THRESHOLD_WORLD_MIN,
        SNAP_THRESHOLD_SCREEN_PX / Math.max(zoom, 0.01),
    );
}

function getNodeBounds(x: number, y: number, width: number, height: number): NodeBounds {
    return {
        left: x,
        right: x + width,
        top: y,
        bottom: y + height,
        centerX: x + width / 2,
        centerY: y + height / 2,
    };
}

function axisAnchors(b: NodeBounds, axis: 'x' | 'y'): number[] {
    return axis === 'x' ? [b.left, b.centerX, b.right] : [b.top, b.centerY, b.bottom];
}

/**
 * qiaodomayi snapClipStartWithMeta：阈值内最近锚点；起点命中 → pos=锚点，终点命中 → pos=锚点-size。
 * 中心当作第三条边，对应画布对齐（时间轴没有中心，相当于 extraTimes）。
 */
function snapAxis(
    raw: number,
    size: number,
    anchors: number[],
    threshold: number,
): { pos: number; guide: number | null } {
    let bestPos = raw;
    let bestDist = threshold;
    let guide: number | null = null;
    const mid = raw + size / 2;
    const end = raw + size;

    for (const anchor of anchors) {
        const dStart = Math.abs(raw - anchor);
        if (dStart < bestDist) {
            bestDist = dStart;
            bestPos = anchor;
            guide = anchor;
        }
        const dEnd = Math.abs(end - anchor);
        if (dEnd < bestDist) {
            bestDist = dEnd;
            bestPos = anchor - size;
            guide = anchor;
        }
        const dMid = Math.abs(mid - anchor);
        if (dMid < bestDist) {
            bestDist = dMid;
            bestPos = anchor - size / 2;
            guide = anchor;
        }
    }

    return { pos: bestPos, guide };
}

/** qiaodomayi refineDragSnapVisual：钳位后边仍贴着锚点才画线 */
function axisTouches(pos: number, size: number, guide: number, threshold: number): boolean {
    return (
        Math.abs(pos - guide) <= threshold ||
        Math.abs(pos + size - guide) <= threshold ||
        Math.abs(pos + size / 2 - guide) <= threshold
    );
}

function matchingOthers(
    others: NodeBounds[],
    axis: 'x' | 'y',
    guide: number,
    threshold: number,
): NodeBounds[] {
    return others.filter((other) =>
        axisAnchors(other, axis).some((a) => Math.abs(a - guide) <= threshold),
    );
}

function gapOnAxis(
    a: NodeBounds,
    b: NodeBounds,
    along: 'x' | 'y',
): { start: number; end: number } | null {
    if (along === 'x') {
        if (a.right <= b.left) return { start: a.right, end: b.left };
        if (b.right <= a.left) return { start: b.right, end: a.left };
        return null;
    }
    if (a.bottom <= b.top) return { start: a.bottom, end: b.top };
    if (b.bottom <= a.top) return { start: b.bottom, end: a.top };
    return null;
}

function nearestGap(
    dragged: NodeBounds,
    others: NodeBounds[],
    along: 'x' | 'y',
): { start: number; end: number } | null {
    let best: { start: number; end: number } | null = null;
    let bestLen = Infinity;
    for (const other of others) {
        const gap = gapOnAxis(dragged, other, along);
        if (!gap) continue;
        const len = gap.end - gap.start;
        if (len < bestLen) {
            bestLen = len;
            best = gap;
        }
    }
    return best;
}

function withGapLabel(
    guide: AlignmentGuide,
    dragged: NodeBounds,
    matches: NodeBounds[],
    along: 'x' | 'y',
    linePos: number,
): AlignmentGuide {
    const gap = nearestGap(dragged, matches, along);
    if (!gap) return guide;
    const len = Math.round(gap.end - gap.start);
    if (len <= 0) return guide;
    const mid = (gap.start + gap.end) / 2;
    return {
        ...guide,
        label: String(len),
        labelX: along === 'x' ? mid : linePos,
        labelY: along === 'y' ? mid : linePos,
    };
}

function buildHitGuides(
    dragged: NodeBounds,
    otherNodes: CanvasNode[],
    guideX: number | null,
    guideY: number | null,
    threshold: number,
): AlignmentGuide[] {
    const guides: AlignmentGuide[] = [];
    const others = otherNodes.map((n) => getNodeBounds(n.x, n.y, n.width, n.height));

    if (guideX !== null) {
        const matches = matchingOthers(others, 'x', guideX, threshold);
        let y1 = dragged.top;
        let y2 = dragged.bottom;
        for (const other of matches) {
            y1 = Math.min(y1, other.top);
            y2 = Math.max(y2, other.bottom);
        }
        guides.push(
            withGapLabel(
                { x1: guideX, y1, x2: guideX, y2, orientation: 'vertical' },
                dragged,
                matches,
                'y',
                guideX,
            ),
        );
    }

    if (guideY !== null) {
        const matches = matchingOthers(others, 'y', guideY, threshold);
        let x1 = dragged.left;
        let x2 = dragged.right;
        for (const other of matches) {
            x1 = Math.min(x1, other.left);
            x2 = Math.max(x2, other.right);
        }
        guides.push(
            withGapLabel(
                { x1, y1: guideY, x2, y2: guideY, orientation: 'horizontal' },
                dragged,
                matches,
                'x',
                guideY,
            ),
        );
    }

    return guides;
}

/**
 * 单节点吸附：可先咬 qiaodomayi 15px 格子，再就近咬其它节点边/中心。
 */
export function snapSingleNode(
    rawX: number,
    rawY: number,
    nodeWidth: number,
    nodeHeight: number,
    otherNodes: CanvasNode[],
    view: { x: number; y: number; zoom: number },
    _gridSize: number = CANVAS_GRID_SPACING_DEFAULT,
    mode?: CanvasNodeSnapMode,
): SnapResult {
    void _gridSize;
    const snapToCells = mode?.snapToCells === true;
    const snapToNodes = mode?.snapToNodes !== false;
    const cellSize = mode?.cellSize && mode.cellSize > 0 ? mode.cellSize : CANVAS_SNAP_GRID_SIZE;
    let startX = rawX;
    let startY = rawY;
    if (snapToCells) {
        const cell = snapPositionToGrid(startX, startY, cellSize);
        startX = cell.x;
        startY = cell.y;
    }
    if (!snapToNodes) {
        return { x: startX, y: startY, guides: [] };
    }
    const threshold = worldSnapThreshold(view.zoom);
    const xAnchors: number[] = [];
    const yAnchors: number[] = [];
    for (const n of otherNodes) {
        const b = getNodeBounds(n.x, n.y, n.width, n.height);
        xAnchors.push(b.left, b.centerX, b.right);
        yAnchors.push(b.top, b.centerY, b.bottom);
    }

    const xHit = snapAxis(startX, nodeWidth, xAnchors, threshold);
    const yHit = snapAxis(startY, nodeHeight, yAnchors, threshold);
    const x = xHit.pos;
    const y = yHit.pos;
    const guideX =
        xHit.guide !== null && axisTouches(x, nodeWidth, xHit.guide, threshold) ? xHit.guide : null;
    const guideY =
        yHit.guide !== null && axisTouches(y, nodeHeight, yHit.guide, threshold) ? yHit.guide : null;

    return {
        x,
        y,
        guides: buildHitGuides(
            getNodeBounds(x, y, nodeWidth, nodeHeight),
            otherNodes,
            guideX,
            guideY,
            threshold,
        ),
    };
}

/**
 * 多节点选区吸附：把选区当一个片段，走同一套边对边逻辑。
 */
export function snapMultiNode(
    positions: Map<string, { x: number; y: number }>,
    nodeMap: Map<string, CanvasNode>,
    otherNodeIds: Set<string>,
    view: { x: number; y: number; zoom: number },
    gridSize: number = CANVAS_GRID_SPACING_DEFAULT,
    mode?: CanvasNodeSnapMode,
): { positions: Map<string, { x: number; y: number }>; guides: AlignmentGuide[] } {
    if (positions.size === 0) return { positions, guides: [] };

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [id, pos] of positions) {
        const n = nodeMap.get(id);
        if (!n) continue;
        minX = Math.min(minX, pos.x);
        minY = Math.min(minY, pos.y);
        maxX = Math.max(maxX, pos.x + n.width);
        maxY = Math.max(maxY, pos.y + n.height);
    }
    const selWidth = maxX - minX;
    const selHeight = maxY - minY;

    const otherNodes: CanvasNode[] = [];
    for (const id of otherNodeIds) {
        const n = nodeMap.get(id);
        if (n) otherNodes.push(n);
    }

    const result = snapSingleNode(minX, minY, selWidth, selHeight, otherNodes, view, gridSize, mode);
    const deltaX = result.x - minX;
    const deltaY = result.y - minY;

    const newPositions = new Map<string, { x: number; y: number }>();
    for (const [id, pos] of positions) {
        newPositions.set(id, { x: pos.x + deltaX, y: pos.y + deltaY });
    }
    return { positions: newPositions, guides: result.guides };
}
