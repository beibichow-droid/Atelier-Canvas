/**
 * 画布性能优化 Hook
 * 
 * 功能：
 * 1. 监控画布缩放级别，动态调整图片质量
 * 2. 检测拖动/缩放状态，降低渲染质量
 * 3. 批量预加载可见区域的缩略图
 * 4. 自动清理不可见节点的高清图片缓存
 */

import { useEffect, useRef, useCallback } from 'react';
import { batchPreloadThumbnails } from '../utils/imageOptimizer';
import type { CanvasNode } from '../types';

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface UseCanvasPerformanceOptions {
    nodes: CanvasNode[];
    view: ViewState;
    isInteracting: boolean; // 是否正在交互（拖动/缩放）
    canvasWidth: number;
    canvasHeight: number;
}

export function useCanvasPerformance({
    nodes,
    view,
    isInteracting,
    canvasWidth,
    canvasHeight,
}: UseCanvasPerformanceOptions) {
    const lastZoomRef = useRef(view.zoom);
    const preloadTimerRef = useRef<number>();
    
    /**
     * 计算可见区域内的节点
     */
    const getVisibleNodes = useCallback(() => {
        const viewportLeft = -view.x / view.zoom;
        const viewportTop = -view.y / view.zoom;
        const viewportRight = viewportLeft + canvasWidth / view.zoom;
        const viewportBottom = viewportTop + canvasHeight / view.zoom;
        
        // 添加一些边距，提前加载即将进入视口的节点
        const margin = 200;
        
        return nodes.filter(node => {
            const nodeRight = node.x + node.width;
            const nodeBottom = node.y + node.height;
            
            return !(
                node.x > viewportRight + margin ||
                nodeRight < viewportLeft - margin ||
                node.y > viewportBottom + margin ||
                nodeBottom < viewportTop - margin
            );
        });
    }, [nodes, view, canvasWidth, canvasHeight]);
    
    /**
     * 预加载可见区域的图片缩略图
     */
    const preloadVisibleThumbnails = useCallback(() => {
        const visibleNodes = getVisibleNodes();
        
        // 只处理图片节点
        const imageNodes = visibleNodes.filter(node => 
            node.type === 'input-image' && 
            node.content && 
            node.content.startsWith('data:image')
        );
        
        if (imageNodes.length === 0) return;
        
        // 批量预加载
        const items = imageNodes.map(node => ({
            nodeId: node.id,
            dataUrl: node.content!,
        }));
        
        batchPreloadThumbnails(items).catch(err => {
            console.warn('Failed to preload thumbnails:', err);
        });
    }, [getVisibleNodes]);
    
    /**
     * 监听缩放变化，触发预加载
     */
    useEffect(() => {
        const zoomChanged = Math.abs(view.zoom - lastZoomRef.current) > 0.1;
        
        if (zoomChanged && !isInteracting) {
            lastZoomRef.current = view.zoom;
            
            // 延迟预加载，避免在缩放动画期间执行
            if (preloadTimerRef.current) {
                clearTimeout(preloadTimerRef.current);
            }
            
            preloadTimerRef.current = window.setTimeout(() => {
                preloadVisibleThumbnails();
            }, 500);
        }
        
        return () => {
            if (preloadTimerRef.current) {
                clearTimeout(preloadTimerRef.current);
            }
        };
    }, [view.zoom, isInteracting, preloadVisibleThumbnails]);
    
    /**
     * 初始加载时预加载可见区域
     */
    useEffect(() => {
        const timer = setTimeout(() => {
            preloadVisibleThumbnails();
        }, 1000);
        
        return () => clearTimeout(timer);
    }, []); // 只在组件挂载时执行一次
    
    /**
     * 获取当前推荐的渲染质量
     */
    const getRenderQuality = useCallback((): 'low' | 'medium' | 'high' => {
        if (isInteracting) return 'low'; // 交互时使用低质量
        if (view.zoom < 0.3) return 'low';
        if (view.zoom < 0.8) return 'medium';
        return 'high';
    }, [view.zoom, isInteracting]);
    
    /**
     * 不再在每次渲染时同步跑一遍 getVisibleNodes()：它是对全部节点的 O(N) 过滤 + 数组分配，
     * 而唯一调用方（App）只使用副作用（预加载 / 质量档位），不读取 visibleNodes。
     * 视口裁剪由 useVisibleNodes 负责，这里保留 getVisibleNodes 仅供预加载内部使用。
     */
    return {
        renderQuality: getRenderQuality(),
        preloadVisibleThumbnails,
    };
}
