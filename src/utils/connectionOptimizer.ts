/**
 * 连接线优化器
 * 针对"多线"场景（大量连接）的性能优化
 * 优化连接线的计算和渲染策略
 */

import type { Connection, CanvasNode } from '../types';
import { buildCubicBezierPathD } from './connectionPathConfig';

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface ConnectionData {
    conn: Connection;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathD: string;
    midX: number;
    midY: number;
    isVisible: boolean;
    isRelatedToSelected: boolean;
}

/**
 * 连接线计算缓存
 */
class ConnectionCache {
    private cache: Map<string, ConnectionData> = new Map();
    private lastViewHash: string = '';
    private lastNodesHash: string = '';

    /**
     * 检查视图是否变化
     */
    isViewChanged(view: ViewState, tolerance: number = 1): boolean {
        const hash = `${Math.floor(view.x / tolerance)},${Math.floor(view.y / tolerance)},${view.zoom.toFixed(2)}`;
        if (hash !== this.lastViewHash) {
            this.lastViewHash = hash;
            return true;
        }
        return false;
    }

    /**
     * 检查节点是否变化
     */
    isNodesChanged(nodes: Array<Pick<CanvasNode, 'id' | 'x' | 'y'>>): boolean {
        // 简单的哈希：节点数量 + 前几个节点的位置
        const hash = nodes
            .slice(0, 10)
            .map(n => `${n.id}:${Math.floor(n.x)},${Math.floor(n.y)}`)
            .join('|');
        if (hash !== this.lastNodesHash) {
            this.lastNodesHash = hash;
            return true;
        }
        return false;
    }

    /**
     * 获取缓存的连接数据
     */
    get(connId: string): ConnectionData | undefined {
        return this.cache.get(connId);
    }

    /**
     * 设置缓存的连接数据
     */
    set(connId: string, data: ConnectionData) {
        this.cache.set(connId, data);
    }

    /**
     * 清除缓存
     */
    clear() {
        this.cache.clear();
        this.lastViewHash = '';
        this.lastNodesHash = '';
    }

    /**
     * 清除特定连接的缓存
     */
    clearConnection(connId: string) {
        this.cache.delete(connId);
    }
}

const connectionCache = new ConnectionCache();

/**
 * 检查连接线是否在视口内（优化版本）
 * 使用更宽松的边界检查，减少计算量
 */
function isConnectionInViewportOptimized(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    viewportWidth: number,
    viewportHeight: number,
    padding: number = 100 // 视口外填充区域
): boolean {
    const minX = Math.min(startX, endX);
    const maxX = Math.max(startX, endX);
    const minY = Math.min(startY, endY);
    const maxY = Math.max(startY, endY);

    // 快速 AABB 检测
    return (
        maxX >= -padding &&
        minX <= viewportWidth + padding &&
        maxY >= -padding &&
        minY <= viewportHeight + padding
    );
}

/**
 * 批量计算连接线数据（优化版本）
 * 使用缓存和批量处理减少计算量
 */
export function computeConnectionsOptimized(
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    selectedNodeIds: Set<string>,
    useCache: boolean = true
): ConnectionData[] {
    const result: ConnectionData[] = [];

    // 检查是否需要清除缓存
    if (!useCache || connectionCache.isViewChanged(view, 10)) {
        // 视图变化较大时，清除缓存
        if (!useCache) {
            connectionCache.clear();
        }
    }

    for (const conn of connections) {
        const fromNode = nodesMap.get(conn.from);
        const toNode = nodesMap.get(conn.to);
        if (!fromNode || !toNode) continue;

        // 尝试使用缓存
        if (useCache) {
            const cached = connectionCache.get(conn.id);
            if (cached) {
                // 检查节点位置是否变化
                const nodeChanged = 
                    cached.startX !== (fromNode.x + fromNode.width) * view.zoom + view.x ||
                    cached.endX !== toNode.x * view.zoom + view.x;
                
                if (!nodeChanged) {
                    // 只更新选中状态
                    cached.isRelatedToSelected = 
                        selectedNodeIds.has(conn.from) || selectedNodeIds.has(conn.to);
                    result.push(cached);
                    continue;
                }
            }
        }

        // 计算屏幕坐标
        const startX = (fromNode.x + fromNode.width) * view.zoom + view.x;
        const startY = (fromNode.y + fromNode.height / 2) * view.zoom + view.y;
        const endX = toNode.x * view.zoom + view.x;
        const endY = (toNode.y + toNode.height / 2) * view.zoom + view.y;

        // 视口剔除（使用优化版本）
        const isVisible = isConnectionInViewportOptimized(
            startX, startY, endX, endY,
            viewportWidth, viewportHeight,
            200 // 较大的填充区域，减少重新计算
        );

        if (!isVisible) {
            // 不可见的连接不缓存
            continue;
        }

        // 计算贝塞尔曲线（0.45 / min 80）
        const pathD = buildCubicBezierPathD(startX, startY, endX, endY);

        // 是否与选中节点相关
        const isRelatedToSelected = 
            selectedNodeIds.has(conn.from) || selectedNodeIds.has(conn.to);

        // 中点
        const midX = (startX + endX) / 2;
        const midY = (startY + endY) / 2;

        const data: ConnectionData = {
            conn,
            startX,
            startY,
            endX,
            endY,
            pathD,
            midX,
            midY,
            isVisible: true,
            isRelatedToSelected,
        };

        // 缓存结果
        if (useCache) {
            connectionCache.set(conn.id, data);
        }

        result.push(data);
    }

    // 将选中的连接放到最后渲染
    result.sort((a, b) => {
        if (a.isRelatedToSelected && !b.isRelatedToSelected) return 1;
        if (!a.isRelatedToSelected && b.isRelatedToSelected) return -1;
        return 0;
    });

    return result;
}

/**
 * 清除连接线缓存
 */
export function clearConnectionCache() {
    connectionCache.clear();
}

/**
 * 清除特定连接的缓存
 */
export function clearConnectionCacheForNode(nodeId: string) {
    // 这里需要知道哪些连接关联到这个节点
    // 简化实现：清除所有缓存
    connectionCache.clear();
}
