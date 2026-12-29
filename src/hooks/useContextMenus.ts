// 上下文菜单状态管理 Hook
// 合并所有右键菜单相关的状态

import { useState, useCallback } from 'react';
import type { CanvasNode, HistoryItem, ContextMenuState } from '../types';

interface FrameContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
    frame: { url: string; time: number } | null;
}

interface HistoryContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    worldX: number;
    worldY: number;
    item: HistoryItem | null;
}

interface SelectionContextMenuState {
    visible: boolean;
    x: number;
    y: number;
}

interface PreviewContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    item: { url: string; type: string; sourceNode?: CanvasNode; selectedUrls?: string[]; selectedIndices?: number[]; prompt?: string } | null;
}

interface InputImageContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
}

export function useContextMenus() {
    // 画布右键菜单
    const [contextMenu, setContextMenu] = useState<ContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0 
    });

    // 帧右键菜单
    const [frameContextMenu, setFrameContextMenu] = useState<FrameContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0, 
        nodeId: null, 
        frame: null 
    });

    // 历史记录右键菜单
    const [historyContextMenu, setHistoryContextMenu] = useState<HistoryContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0, 
        worldX: 0, 
        worldY: 0, 
        item: null 
    });

    // 选中节点右键菜单
    const [selectionContextMenu, setSelectionContextMenu] = useState<SelectionContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0 
    });

    // 预览窗口右键菜单
    const [previewContextMenu, setPreviewContextMenu] = useState<PreviewContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0, 
        item: null 
    });

    // 图片输入节点右键菜单
    const [inputImageContextMenu, setInputImageContextMenu] = useState<InputImageContextMenuState>({ 
        visible: false, 
        x: 0, 
        y: 0, 
        nodeId: null 
    });

    // 裁切/拆分操作进行中的节点 ID（用于在源节点上显示进度条）
    const [croppingNodeId, setCroppingNodeId] = useState<string | null>(null);

    // 关闭所有菜单
    const closeAllMenus = useCallback(() => {
        setContextMenu({ visible: false, x: 0, y: 0 });
        setFrameContextMenu({ visible: false, x: 0, y: 0, nodeId: null, frame: null });
        setHistoryContextMenu({ visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null });
        setSelectionContextMenu({ visible: false, x: 0, y: 0 });
        setPreviewContextMenu({ visible: false, x: 0, y: 0, item: null });
        setInputImageContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
    }, []);

    return {
        // 状态
        contextMenu,
        frameContextMenu,
        historyContextMenu,
        selectionContextMenu,
        previewContextMenu,
        inputImageContextMenu,
        
        // 设置器
        setContextMenu,
        setFrameContextMenu,
        setHistoryContextMenu,
        setSelectionContextMenu,
        setPreviewContextMenu,
        setInputImageContextMenu,
        croppingNodeId,
        setCroppingNodeId,
        
        // 工具函数
        closeAllMenus,
    };
}
