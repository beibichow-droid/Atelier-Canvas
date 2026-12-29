/**
 * useSpatialIndex - 空间索引 Hook
 * 
 * 功能：
 * 1. 自动维护节点的空间索引
 * 2. 提供快速的视口查询
 * 3. 优化框选性能
 */

import { useEffect, useCallback, useRef } from 'react';
import { spatialIndex, type BoundingBox } from '../utils/spatialIndex';
import type { CanvasNode } from '../types';

interface UseSpatialIndexOptions {
    nodes: CanvasNode[];
    enabled?: boolean;
}

interface UseSpatialIndexResult {
    /** 查询视口内的节点 ID */
    queryViewport: (viewportBounds: BoundingBox) => string[];
    /** 查询与给定边界相交的节点 ID */
    queryBounds: (bounds: BoundingBox) => string[];
    /** 查询包含给定点的节点 ID */
    queryPoint: (x: number, y: number) => string[];
    /** 更新单个节点的位置 */
    updateNodePosition: (id: string, x: number, y: number, width: number, height: number) => void;
    /** 获取索引统计 */
    getStats: () => { nodes: number; cells: number; avgNodesPerCell: number };
}

export function useSpatialIndex({
    nodes,
    enabled = true,
}: UseSpatialIndexOptions): UseSpatialIndexResult {
    const initializedRef = useRef(false);
    const nodeCountRef = useRef(0);
    
    // 初始化/更新索引
    useEffect(() => {
        if (!enabled) {
            spatialIndex.clear();
            initializedRef.current = false;
            return;
        }
        
        // 检查是否需要重建索引
        const needsRebuild = !initializedRef.current || 
            Math.abs(nodes.length - nodeCountRef.current) > 10; // 节点数量变化超过10个时重建
        
        if (needsRebuild) {
            // 重建索引
            spatialIndex.clear();
            spatialIndex.insertBatch(
                nodes.map(node => ({
                    id: node.id,
                    bounds: {
                        x: node.x,
                        y: node.y,
                        width: node.width,
                        height: node.height,
                    },
                }))
            );
            initializedRef.current = true;
            nodeCountRef.current = nodes.length;
        } else {
            // 增量更新 - 只更新现有节点位置
            nodes.forEach(node => {
                spatialIndex.update(node.id, {
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                });
            });
            
            nodeCountRef.current = nodes.length;
        }
    }, [nodes, enabled]);
    
    // 清理
    useEffect(() => {
        return () => {
            // 组件卸载时不清理索引，因为可能被其他组件使用
        };
    }, []);
    
    // 查询视口内的节点
    const queryViewport = useCallback((viewportBounds: BoundingBox): string[] => {
        if (!enabled) return nodes.map(n => n.id);
        return spatialIndex.query(viewportBounds);
    }, [enabled, nodes]);
    
    // 查询与给定边界相交的节点
    const queryBounds = useCallback((bounds: BoundingBox): string[] => {
        if (!enabled) {
            return nodes.filter(node => {
                return !(
                    node.x + node.width < bounds.x ||
                    node.x > bounds.x + bounds.width ||
                    node.y + node.height < bounds.y ||
                    node.y > bounds.y + bounds.height
                );
            }).map(n => n.id);
        }
        return spatialIndex.query(bounds);
    }, [enabled, nodes]);
    
    // 查询包含给定点的节点
    const queryPoint = useCallback((x: number, y: number): string[] => {
        if (!enabled) {
            return nodes.filter(node => {
                return x >= node.x && x <= node.x + node.width &&
                       y >= node.y && y <= node.y + node.height;
            }).map(n => n.id);
        }
        return spatialIndex.queryPoint(x, y);
    }, [enabled, nodes]);
    
    // 更新单个节点位置
    const updateNodePosition = useCallback((
        id: string, 
        x: number, 
        y: number, 
        width: number, 
        height: number
    ): void => {
        if (!enabled) return;
        spatialIndex.update(id, { x, y, width, height });
    }, [enabled]);
    
    // 获取统计
    const getStats = useCallback(() => {
        return spatialIndex.getStats();
    }, []);
    
    return {
        queryViewport,
        queryBounds,
        queryPoint,
        updateNodePosition,
        getStats,
    };
}

export default useSpatialIndex;
