/**
 * Shift 多选批量连接：正向源筛选、视觉包围盒与正/反向方向判断（共享逻辑）
 */
import type { CanvasNode } from '../types';
import { getNodeSizeCache } from '../hooks/useEdgeSystem';

/** 可作为「正向批量连接」源端的节点类型 */
const BATCH_FORWARD_SOURCE_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'text-node',
]);

export function isBatchForwardConnectNode(node: CanvasNode): boolean {
    if (!BATCH_FORWARD_SOURCE_TYPES.has(node.type)) return false;
    if (node.type === 'input-image') {
        return !!(node.content && String(node.content).length > 0);
    }
    return true;
}

export function getNodeVisualBounds(node: CanvasNode): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const cached = getNodeSizeCache(node.id);
    if (cached && cached.width >= 10 && cached.height >= 10) {
        return cached;
    }
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    return { x: node.x, y: node.y, width: w, height: h };
}

export type BatchSelectionBounds = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    centerX: number;
    centerY: number;
    bounds: { x: number; y: number; width: number; height: number };
};

export function computeBatchSelectionBounds(nodes: CanvasNode[]): BatchSelectionBounds | null {
    if (nodes.length === 0) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    nodes.forEach((node) => {
        const b = getNodeVisualBounds(node);
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.width);
        maxY = Math.max(maxY, b.y + b.height);
    });

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;

    const width = maxX - minX;
    const height = maxY - minY;
    return {
        minX,
        minY,
        maxX,
        maxY,
        centerX: (minX + maxX) / 2,
        centerY: (minY + maxY) / 2,
        bounds: { x: minX, y: minY, width, height },
    };
}

export function shouldUseReverseBatchConnection(
    mouseWorldX: number,
    selectedNodes: CanvasNode[],
): boolean {
    const bounds = computeBatchSelectionBounds(selectedNodes);
    if (!bounds) return false;
    return mouseWorldX < bounds.centerX;
}

export function filterBatchForwardSourceNodes(nodes: CanvasNode[]): CanvasNode[] {
    return nodes.filter(isBatchForwardConnectNode);
}
