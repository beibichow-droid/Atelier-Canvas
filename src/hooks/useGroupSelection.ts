/**
 * @deprecated 画布已不再挂载本 Hook。
 * **成组**：请使用 **Ctrl/Cmd + 左键框选**，松手后自动 `createGroup`（见 `App.tsx` 的 `onBoxSelectComplete`）。
 * 文件保留仅供参考；请勿在 `App` 中重新 `import`。
 *
 * 历史行为：Alt + 左键拖拽框选后创建分组（绿框）。
 */

import { useCallback, useRef, useEffect } from 'react';
import type { CanvasNode, NodeGroup } from '../types';
import { getNodeIdsInCollapsedStorage } from '../utils/collectionGroupUtils';

interface UseGroupSelectionParams {
    canvasRef: React.RefObject<HTMLDivElement>;
    view: { x: number; y: number; zoom: number };
    nodes: CanvasNode[];
    groups: NodeGroup[];
    onGroupCreate: (nodeIds: string[]) => void;
}

export const useGroupSelection = ({
    canvasRef,
    view,
    nodes,
    groups,
    onGroupCreate,
}: UseGroupSelectionParams) => {
    const isAltSelectingRef = useRef(false);
    const selectionStartRef = useRef<{ x: number; y: number } | null>(null);
    const selectionBoxRef = useRef<HTMLDivElement | null>(null);
    
    /**
     * 计算框选范围内的节点
     */
    const getNodesInSelection = useCallback((
        startX: number,
        startY: number,
        endX: number,
        endY: number
    ): string[] => {
        const minX = Math.min(startX, endX);
        const maxX = Math.max(startX, endX);
        const minY = Math.min(startY, endY);
        const maxY = Math.max(startY, endY);
        
        // 转换为世界坐标
        const worldMinX = (minX - view.x) / view.zoom;
        const worldMaxX = (maxX - view.x) / view.zoom;
        const worldMinY = (minY - view.y) / view.zoom;
        const worldMaxY = (maxY - view.y) / view.zoom;

        const skipCollapsedStorage = getNodeIdsInCollapsedStorage(groups);

        return nodes
            .filter(node => {
                if (skipCollapsedStorage.has(node.id)) return false;
                // 检查节点是否与框选区域相交
                const nodeRight = node.x + node.width;
                const nodeBottom = node.y + node.height;
                
                return !(
                    nodeRight < worldMinX ||
                    node.x > worldMaxX ||
                    nodeBottom < worldMinY ||
                    node.y > worldMaxY
                );
            })
            .map(node => node.id);
    }, [nodes, view, groups]);
    
    /**
     * 创建或更新框选框 DOM
     */
    const updateSelectionBox = useCallback((
        startX: number,
        startY: number,
        endX: number,
        endY: number
    ) => {
        if (!canvasRef.current) return;
        
        if (!selectionBoxRef.current) {
            // 创建框选框元素
            const box = document.createElement('div');
            box.style.cssText = `
                position: fixed !important;
                border: 3px solid #22c55e !important;
                background-color: rgba(34, 197, 94, 0.2) !important;
                pointer-events: none !important;
                z-index: 2147483647 !important;
                box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.4), 0 0 20px rgba(34, 197, 94, 0.3) !important;
                display: block !important;
                visibility: visible !important;
                opacity: 1 !important;
                border-radius: 4px !important;
            `;
            box.className = 'alt-selection-box';
            box.setAttribute('data-selection-box', 'true');
            document.body.appendChild(box);
            selectionBoxRef.current = box;
        }
        
        const minX = Math.min(startX, endX);
        const minY = Math.min(startY, endY);
        const width = Math.abs(endX - startX);
        const height = Math.abs(endY - startY);
        
        // 获取画布的屏幕位置
        const canvasRect = canvasRef.current.getBoundingClientRect();
        
        selectionBoxRef.current.style.left = `${canvasRect.left + minX}px`;
        selectionBoxRef.current.style.top = `${canvasRect.top + minY}px`;
        selectionBoxRef.current.style.width = `${width}px`;
        selectionBoxRef.current.style.height = `${height}px`;
    }, [canvasRef]);
    
    /**
     * 移除框选框
     */
    const removeSelectionBox = useCallback(() => {
        if (selectionBoxRef.current) {
            // 从 body 中移除
            if (selectionBoxRef.current.parentNode) {
                selectionBoxRef.current.parentNode.removeChild(selectionBoxRef.current);
            }
            selectionBoxRef.current = null;
        }
    }, []);
    
    /**
     * 处理鼠标按下事件
     */
    const handleMouseDown = useCallback((e: MouseEvent) => {
        // 只处理 Alt + 左键
        if (!e.altKey || e.button !== 0) return;
        
        // 检查是否点击在画布上（不是节点或其他UI元素）
        const target = e.target as HTMLElement;
        if (target.closest('.node-wrapper') || 
            target.closest('.connector') ||
            target.closest('button') ||
            target.closest('input') ||
            target.closest('.group-toolbar')) {
            return;
        }
        
        e.preventDefault();
        e.stopPropagation();
        
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        
        isAltSelectingRef.current = true;
        selectionStartRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
        
        // 立即创建框选框
        updateSelectionBox(
            selectionStartRef.current.x,
            selectionStartRef.current.y,
            selectionStartRef.current.x,
            selectionStartRef.current.y
        );
    }, [canvasRef, updateSelectionBox]);
    
    /**
     * 处理鼠标移动事件
     */
    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!isAltSelectingRef.current || !selectionStartRef.current) return;
        
        e.preventDefault();
        e.stopPropagation();
        
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        
        const currentX = e.clientX - rect.left;
        const currentY = e.clientY - rect.top;
        
        updateSelectionBox(
            selectionStartRef.current.x,
            selectionStartRef.current.y,
            currentX,
            currentY
        );
    }, [canvasRef, updateSelectionBox]);
    
    /**
     * 处理鼠标释放事件
     */
    const handleMouseUp = useCallback((e: MouseEvent) => {
        if (!isAltSelectingRef.current || !selectionStartRef.current) return;
        
        e.preventDefault();
        e.stopPropagation();
        
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        
        const endX = e.clientX - rect.left;
        const endY = e.clientY - rect.top;
        
        // 计算框选的节点
        const selectedNodeIds = getNodesInSelection(
            selectionStartRef.current.x,
            selectionStartRef.current.y,
            endX,
            endY
        );
        
        // 如果选中了节点，创建分组
        if (selectedNodeIds.length > 0) {
            onGroupCreate(selectedNodeIds);
        }
        
        // 清理状态
        isAltSelectingRef.current = false;
        selectionStartRef.current = null;
        removeSelectionBox();
    }, [canvasRef, getNodesInSelection, onGroupCreate, removeSelectionBox]);
    
    /**
     * 注册全局事件监听器
     */
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        
        canvas.addEventListener('mousedown', handleMouseDown);
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        
        return () => {
            canvas.removeEventListener('mousedown', handleMouseDown);
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            removeSelectionBox();
        };
    }, [canvasRef, handleMouseDown, handleMouseMove, handleMouseUp, removeSelectionBox]);
    
    return {
        isAltSelecting: isAltSelectingRef.current,
    };
};
