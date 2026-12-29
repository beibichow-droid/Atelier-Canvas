/**
 * Zero-Render Canvas Hook
 * 
 * 完全绕过React渲染管线的画布交互系统
 * - 使用直接DOM操作进行平移/缩放
 * - 仅在交互结束时同步到React状态
 * - 保证60FPS流畅体验
 */

import { useRef, useCallback, useEffect } from 'react';
import { formatViewportTransform, syncCanvasLockedUiScaleVar } from '../utils/viewportTransform';
import { CANVAS_CONFIG } from '../config/canvas';

export interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface UseZeroRenderCanvasOptions {
    /** 画布容器ref */
    containerRef: React.RefObject<HTMLDivElement>;
    /** 画布内容层ref（将被直接操作transform） */
    contentRef: React.RefObject<HTMLDivElement>;
    /** 初始视图状态 */
    initialView?: ViewState;
    /** 最小缩放 */
    minZoom?: number;
    /** 最大缩放 */
    maxZoom?: number;
    /** 交互结束时的回调（用于同步到React state） */
    onViewCommit?: (view: ViewState) => void;
    /** 视图变化时的回调（用于更新连接线等需要实时同步的元素） */
    onViewChange?: (view: ViewState) => void;
    /** 【分组功能】是否正在拖动分组的ref */
    isDraggingGroupRef?: React.RefObject<boolean>;
    /** 【缩放锁定】是否锁定缩放 */
    isZoomLocked?: boolean;
    /** 是否启用本 Hook 的平移（默认 false，由 useCanvasEvents 统一处理平移，避免双系统导致松手时画布跳动） */
    enablePan?: boolean;
    /** 是否启用本 Hook 的滚轮缩放（默认 false，由 useCanvasZoom 统一处理，避免双监听导致 Mac 快速缩放回弹） */
    enableWheelZoom?: boolean;
}

interface ZeroRenderState {
    view: ViewState;
    isPanning: boolean;
    lastMouse: { x: number; y: number };
    rafId: number | null;
}

export const useZeroRenderCanvas = ({
    containerRef,
    contentRef,
    initialView = { x: 0, y: 0, zoom: 1 },
    minZoom = CANVAS_CONFIG.MIN_ZOOM,
    maxZoom = CANVAS_CONFIG.MAX_ZOOM,
    onViewCommit,
    onViewChange,
    isDraggingGroupRef,
    isZoomLocked = false,
    enablePan = false,
    enableWheelZoom = false,
}: UseZeroRenderCanvasOptions) => {
    // 所有状态存储在ref中，完全绕过React
    const stateRef = useRef<ZeroRenderState>({
        view: { ...initialView },
        isPanning: false,
        lastMouse: { x: 0, y: 0 },
        rafId: null,
    });

    // 暴露给外部的viewRef（只读）
    const viewRef = useRef<ViewState>({ ...initialView });

    // 直接操作DOM的transform
    const applyTransform = useCallback(() => {
        const content = contentRef.current;
        if (!content) return;

        const formatted = formatViewportTransform(stateRef.current.view);
        content.style.transform = formatted.transform;
        syncCanvasLockedUiScaleVar(content, formatted.zoom);
        
        // 更新暴露的viewRef
        viewRef.current = { ...stateRef.current.view };
        
        // 通知外部（用于更新连接线等）
        onViewChange?.(stateRef.current.view);
        
        stateRef.current.rafId = null;
    }, [contentRef, onViewChange]);

    // 调度RAF更新
    const scheduleUpdate = useCallback(() => {
        if (stateRef.current.rafId === null) {
            stateRef.current.rafId = requestAnimationFrame(applyTransform);
        }
    }, [applyTransform]);

    // 鼠标按下 - 开始拖动
    const handleMouseDown = useCallback((e: MouseEvent) => {
        // 【分组功能】如果正在拖动分组，不要开始画布拖动
        if (isDraggingGroupRef?.current) {
            return;
        }
        
        // 检查是否应该开始拖动
        const target = e.target as HTMLElement;
        
        // 排除输入元素和节点
        if (target.closest('input, textarea, select, button, [contenteditable="true"], .node-wrapper, .connector')) {
            return;
        }

        // Ctrl/Meta+左键用于框选，不触发画布拖动
        if ((e.ctrlKey || e.metaKey) && e.button === 0) {
            return;
        }
        
        // Alt+左键用于分组框选，不触发画布拖动
        if (e.altKey && e.button === 0) {
            return;
        }

        // 左键或中键
        if (e.button === 0 || e.button === 1) {
            stateRef.current.isPanning = true;
            stateRef.current.lastMouse = { x: e.clientX, y: e.clientY };
            
            if (containerRef.current) {
                containerRef.current.style.cursor = 'default';
            }
            
            e.preventDefault();
        }
    }, [containerRef, isDraggingGroupRef]);

    // 鼠标移动 - 直接DOM操作
    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!stateRef.current.isPanning) return;

        const dx = e.clientX - stateRef.current.lastMouse.x;
        const dy = e.clientY - stateRef.current.lastMouse.y;

        // 忽略微小移动
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

        // 直接修改状态，不触发React
        stateRef.current.view.x += dx;
        stateRef.current.view.y += dy;
        stateRef.current.lastMouse = { x: e.clientX, y: e.clientY };

        // 通过RAF批量更新DOM
        scheduleUpdate();
    }, [scheduleUpdate]);

    // 鼠标释放 - 提交状态到React
    const handleMouseUp = useCallback(() => {
        if (stateRef.current.isPanning) {
            stateRef.current.isPanning = false;
            
            // 恢复cursor为默认指针
            if (containerRef.current) {
                containerRef.current.style.cursor = 'default';
            }

            // 提交最终状态到React（仅此时触发渲染）
            onViewCommit?.({ ...stateRef.current.view });
        }
    }, [containerRef, onViewCommit]);

    // 滚轮缩放 - 直接DOM操作（锁定时的垂直平移由 useCanvasZoom 统一处理，避免双监听叠加）
    const handleWheel = useCallback((e: WheelEvent) => {
        if (isZoomLocked) {
            return;
        }
        
        // 检查是否在可滚动的输入元素内（如 textarea），如果是则允许正常滚动
        const target = e.target as HTMLElement;
        if (target.tagName === 'TEXTAREA' || 
            target.tagName === 'INPUT' || 
            target.closest('[data-scrollable="true"]') ||
            target.classList.contains('custom-scrollbar') ||
            target.closest('.custom-scrollbar')) {
            // 不阻止默认行为，允许元素内部滚动（contentEditable 在带 custom-scrollbar 的父级内时 target 不含该类名）
            return;
        }
        
        e.preventDefault();

        const container = containerRef.current;
        if (!container) return;

        const { view } = stateRef.current;
        const factor = e.deltaY > 0 ? 0.92 : 1.08;
        const newZoom = Math.max(minZoom, Math.min(maxZoom, view.zoom * factor));

        if (newZoom === view.zoom) return;

        // 以鼠标位置为中心缩放
        const rect = container.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        // 计算新的偏移量（保持鼠标位置对应的世界坐标不变）
        const scale = newZoom / view.zoom;
        stateRef.current.view = {
            x: mouseX - (mouseX - view.x) * scale,
            y: mouseY - (mouseY - view.y) * scale,
            zoom: newZoom,
        };

        // 【与旧版一致】仅 scheduleUpdate，不在滚轮时直接调用 onViewChange
        // onViewChange 由 applyTransform 在同一帧内调用（先更新 DOM 再通知），连接线与端点同帧更新，避免缩放时跳动
        scheduleUpdate();
    }, [containerRef, minZoom, maxZoom, scheduleUpdate, isZoomLocked]);

    // 【修复】缩放结束防抖：在缩放停止后延迟提交状态
    const zoomCommitTimeoutRef = useRef<number | null>(null);
    const commitZoomView = useCallback(() => {
        if (zoomCommitTimeoutRef.current !== null) {
            clearTimeout(zoomCommitTimeoutRef.current);
        }
        zoomCommitTimeoutRef.current = window.setTimeout(() => {
            // 缩放结束后提交最终状态
            onViewCommit?.(stateRef.current.view);
            zoomCommitTimeoutRef.current = null;
        }, 150); // 150ms后提交（缩放停止后）
    }, [onViewCommit]);

    // 绑定事件监听（enablePan=false 时不注册平移，由 useCanvasEvents 统一处理，避免松手时双 setView 导致画布跳动）
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        container.style.cursor = 'default';

        if (enablePan) {
            container.addEventListener('mousedown', handleMouseDown, { capture: true });
            window.addEventListener('mousemove', handleMouseMove, { passive: true });
            window.addEventListener('mouseup', handleMouseUp);
        }
        
        // 滚轮缩放由 useCanvasZoom 统一处理；此处仅在显式 enableWheelZoom 时注册，避免双监听 stale commit 回弹
        const wrappedWheelHandler = enableWheelZoom
            ? (e: WheelEvent) => {
                  if (isZoomLocked) return;
                  handleWheel(e);
                  commitZoomView();
              }
            : null;

        if (wrappedWheelHandler) {
            container.addEventListener('wheel', wrappedWheelHandler, { passive: false });
        }

        return () => {
            if (enablePan) {
                container.removeEventListener('mousedown', handleMouseDown, { capture: true });
                window.removeEventListener('mousemove', handleMouseMove);
                window.removeEventListener('mouseup', handleMouseUp);
            }
            if (wrappedWheelHandler) {
                container.removeEventListener('wheel', wrappedWheelHandler);
            }
            if (stateRef.current.rafId) {
                cancelAnimationFrame(stateRef.current.rafId);
            }
            if (zoomCommitTimeoutRef.current !== null) {
                clearTimeout(zoomCommitTimeoutRef.current);
            }
        };
    }, [containerRef, enablePan, enableWheelZoom, handleMouseDown, handleMouseMove, handleMouseUp, handleWheel, commitZoomView, isZoomLocked]);

    // 外部设置view（例如：重置视图、加载保存的状态）
    const setView = useCallback((newView: ViewState) => {
        stateRef.current.view = { ...newView };
        scheduleUpdate();
    }, [scheduleUpdate]);

    // 同步外部view变化到内部状态
    const syncFromExternal = useCallback((externalView: ViewState) => {
        // 仅在非拖动状态下同步，避免冲突
        if (!stateRef.current.isPanning) {
            stateRef.current.view = { ...externalView };
            // 不需要scheduleUpdate，因为外部已经渲染了
        }
    }, []);

    // 获取当前是否正在拖动
    const getIsPanning = useCallback(() => stateRef.current.isPanning, []);

    return {
        viewRef,
        setView,
        syncFromExternal,
        getIsPanning,
        // 暴露内部状态ref供高级用途
        _stateRef: stateRef,
    };
};

export default useZeroRenderCanvas;
