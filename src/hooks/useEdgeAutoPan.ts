/**
 * useEdgeAutoPan - 画布边缘自动漫游 Hook
 * 
 * 当拖拽节点或连线时，鼠标靠近屏幕边缘会自动平移画布
 * 实现"跟随鼠标自动卷动"的效果
 */

import { useEffect, useRef } from 'react';
import type { ViewState } from '../types';
import {
    computeEdgeAutoPanDelta,
    shouldActivateEdgeAutoPan,
} from '../app/canvasInteraction/canvasEdgeAutoPan';

interface UseEdgeAutoPanProps {
    isDragging: boolean;
    connectingSource: string | null;
    isPanning?: boolean; // 【新增】画布拖动状态
    view: ViewState;
    setView: React.Dispatch<React.SetStateAction<ViewState>>;
    /**
     * 直写平移回调（可选）：提供后每帧调用 onPanDelta(dx, dy) 而非 setView。
     * 用于拖动/连线期间让画布边缘自动漫游走 viewRef+DOM 热路径（与平移同纪律），
     * 避免拖动期每帧 React 整树 commit；由调用方（App）负责写 viewRef/DOM/panFrame。
     */
    onPanDelta?: (dx: number, dy: number) => void;
    enabled?: boolean; // 是否启用自动漫游
}

/** 画布边缘自动漫游 Hook */
export function useEdgeAutoPan({
    isDragging,
    connectingSource,
    isPanning = false, // 【新增】默认值为 false
    view,
    setView,
    onPanDelta,
    enabled = true,
}: UseEdgeAutoPanProps) {
    const animationFrameRef = useRef<number | null>(null);
    const mousePositionRef = useRef<{ x: number; y: number } | null>(null);
    const isActiveRef = useRef(false);
    
    useEffect(() => {
        if (!enabled) return;
        
        // 【修复】画布拖动时不触发自动漫游，避免冲突
        const shouldActivate = shouldActivateEdgeAutoPan({
            isDragging,
            connectingSource,
            isPanning,
        });
        isActiveRef.current = shouldActivate;
        
        if (!shouldActivate) {
            // 停止自动漫游
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
            return;
        }
        
        // 监听全局鼠标移动
        const handleMouseMove = (e: MouseEvent) => {
            mousePositionRef.current = {
                x: e.clientX,
                y: e.clientY
            };
        };
        
        window.addEventListener('mousemove', handleMouseMove, { passive: true });
        
        // 自动漫游循环
        const autoPanLoop = () => {
            if (!isActiveRef.current || !mousePositionRef.current) {
                animationFrameRef.current = null;
                return;
            }
            
            const delta = computeEdgeAutoPanDelta({
                mouseX: mousePositionRef.current.x,
                mouseY: mousePositionRef.current.y,
                windowWidth: window.innerWidth,
                windowHeight: window.innerHeight,
            });
            if (delta) {
                if (onPanDelta) {
                    // 直写热路径（viewRef+DOM+panFrame），避免拖动期每帧 React 整树 commit。
                    // view 变化会由拖动 delta 补偿（useCanvasEvents 按 view 位移修正节点世界坐标）。
                    onPanDelta(delta.x, delta.y);
                } else {
                    setView(prev => ({
                        ...prev,
                        x: prev.x + delta.x,
                        y: prev.y + delta.y
                    }));
                }
            }
            
            // 继续下一帧
            animationFrameRef.current = requestAnimationFrame(autoPanLoop);
        };
        
        // 启动自动漫游循环
        animationFrameRef.current = requestAnimationFrame(autoPanLoop);
        
        // 清理函数
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
        };
    }, [isDragging, connectingSource, isPanning, enabled, setView, onPanDelta]);
    
    // 返回当前状态（可选，用于调试）
    return {
        isActive: isActiveRef.current,
    };
}
