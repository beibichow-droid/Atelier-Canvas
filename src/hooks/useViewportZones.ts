/**
 * useViewportZones - 视口分区Hook
 * 将视口分为中心区域和周边区域，实现分级渲染
 * 
 * 中心区域：高质量渲染
 * 周边区域：降低画质，减少性能消耗
 */

import { useMemo } from 'react';
import type { CanvasNode, ViewState } from '../types';

export type RenderQuality = 'high' | 'medium' | 'low';

interface ViewportZone {
    centerX: number;
    centerY: number;
    highQualityRadius: number;
    mediumQualityRadius: number;
}

interface NodeWithQuality extends CanvasNode {
    renderQuality: RenderQuality;
    distanceFromCenter: number;
}

interface UseViewportZonesParams {
    nodes: CanvasNode[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
}

interface UseViewportZonesResult {
    nodesWithQuality: NodeWithQuality[];
    viewportZone: ViewportZone;
}

/**
 * 计算节点中心点到视口中心的距离（世界坐标）
 */
function getDistanceFromViewportCenter(
    node: CanvasNode,
    viewportCenterX: number,
    viewportCenterY: number
): number {
    const nodeCenterX = node.x + node.width / 2;
    const nodeCenterY = node.y + node.height / 2;
    
    const dx = nodeCenterX - viewportCenterX;
    const dy = nodeCenterY - viewportCenterY;
    
    return Math.sqrt(dx * dx + dy * dy);
}

/**
 * 根据距离确定渲染质量
 */
function getRenderQuality(
    distance: number,
    highQualityRadius: number,
    mediumQualityRadius: number
): RenderQuality {
    if (distance <= highQualityRadius) {
        return 'high';
    } else if (distance <= mediumQualityRadius) {
        return 'medium';
    } else {
        return 'low';
    }
}

/**
 * useViewportZones Hook
 * 为每个节点分配渲染质量等级
 */
export function useViewportZones({
    nodes,
    view,
    viewportWidth,
    viewportHeight,
}: UseViewportZonesParams): UseViewportZonesResult {
    
    return useMemo(() => {
        // 计算视口中心（世界坐标）
        const viewportCenterX = (-view.x + viewportWidth / 2) / view.zoom;
        const viewportCenterY = (-view.y + viewportHeight / 2) / view.zoom;
        
        // 定义质量区域半径（世界坐标）
        // 高质量区域：视口中心约60%的区域
        const highQualityRadius = Math.min(viewportWidth, viewportHeight) / view.zoom * 0.4;
        // 中等质量区域：视口中心约120%的区域
        const mediumQualityRadius = Math.min(viewportWidth, viewportHeight) / view.zoom * 0.8;
        
        const viewportZone: ViewportZone = {
            centerX: viewportCenterX,
            centerY: viewportCenterY,
            highQualityRadius,
            mediumQualityRadius,
        };
        
        // 为每个节点计算距离和质量等级
        const nodesWithQuality: NodeWithQuality[] = nodes.map(node => {
            const distance = getDistanceFromViewportCenter(
                node,
                viewportCenterX,
                viewportCenterY
            );
            
            const renderQuality = getRenderQuality(
                distance,
                highQualityRadius,
                mediumQualityRadius
            );
            
            return {
                ...node,
                renderQuality,
                distanceFromCenter: distance,
            };
        });
        
        return {
            nodesWithQuality,
            viewportZone,
        };
    }, [nodes, view.x, view.y, view.zoom, viewportWidth, viewportHeight]);
}

export default useViewportZones;
