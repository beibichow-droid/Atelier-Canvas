// 画布滚轮缩放逻辑 Hook
// 提取复杂的滚轮事件处理和缩放逻辑
// 指数连续缩放 + DOM 单帧跟手；React 仅在 settle 后提交

import { useEffect, useRef, startTransition } from 'react';
import type { ViewState } from '../types';
import {
    getActiveNodeDragIds,
    getCanvasPanning,
    getCanvasZooming,
    holdCanvasGestureLite,
    isCanvasPanPending,
    setCanvasZooming,
    flushDeferredCanvasReactUpdatesIfIdle,
} from '../utils/canvasDragState';
import { canvasClientToInner, ensureCanvasClientGeometry, getCachedCanvasClientRect } from '../utils/canvasRenderScale';
import { formatViewportTransform, applyCanvasWorldViewTransform } from '../utils/viewportTransform';
import { CANVAS_CONFIG } from '../config/canvas';
import {
    resolveCanvasWheelCamera,
    resolveCanvasWheelZoomFrame,
    resolveCanvasZoomSettleMs,
    isMouseWheelNotch,
    nextSmoothWheelZoomStep,
} from '../app/canvasInteraction/canvasZoomPolicy';
import {
    canvasPlatformMac,
    canvasWheelGesture,
    getCanvasInteractionBindings,
} from '../app/canvasInteraction/canvasInteractionProfile';
import { CANVAS_ZOOM_PAN_HANDOFF_MS, CANVAS_ZOOM_VIEW_COMMIT_MS, isReactViewBehindViewRef } from '../app/canvasInteraction/canvasPanPolicy';
import {
    CANVAS_WHEEL_ZOOM_LATCH_MS,
    CANVAS_ZOOM_WHEEL_SESSION,
    nextOverflowScroll,
    resolveCanvasWheelSession,
} from '../app/canvasInteraction/canvasWheelSession';

interface UseCanvasZoomProps {
    canvasRef: React.RefObject<HTMLDivElement>;
    setView: React.Dispatch<React.SetStateAction<ViewState>>;
    viewRef: React.MutableRefObject<ViewState>;
    canvasContentRef?: React.RefObject<HTMLDivElement>;
    /** 每帧更新 transform 后同步背景网格、连线等（与平移 RAF 一致） */
    onViewFrame?: (view: ViewState) => void;
    isZoomLocked?: boolean;
    /** 节点数量：用于缩放结束 debounce 自适应 */
    nodeCount?: number;
    /** 画布 #canvas-bg 是否已挂载；条件卸载后须为 true 才会重新绑定 wheel */
    canvasMounted?: boolean;
}

function applyViewTransformToDom(
    view: ViewState,
    canvasContentRef?: React.RefObject<HTMLDivElement>,
): void {
    applyCanvasWorldViewTransform(canvasContentRef?.current, view);
}

function isNodeOrBodyGestureActive(): boolean {
    if (getActiveNodeDragIds().size > 0) return true;
    if (typeof document === 'undefined') return false;
    const body = document.body;
    return (
        body.classList.contains('canvas-interacting') ||
        body.classList.contains('canvas-node-dragging') ||
        body.classList.contains('canvas-box-select-group-dragging')
    );
}

type ZoomSyncController = {
    /** 取消待执行的 React settle（平移起手前调用） */
    cancelPending: () => void;
    /**
     * 手势起手打断缩放 settle：
     * - 清 debounce 定时器，避免 flush / settled / invalidate 与首帧撞车
     * - 仍用低优先级 setView 对齐 React（避免取消后 view 永久滞后）
     * - 不 flush deferred、不发 settled（松手路径收口）
     */
    interruptForGesture: () => void;
    /**
     * 空白/待定平移 pointerdown：只暂停 settle 重活，不 softCommit，
     * 避免与拖拽首帧抢渲染；若最终未进入平移，由 resume 收口。
     */
    pauseSettleForPointerDown: () => void;
    /** 待定平移取消（点击未拖）：低优先级对齐 React view */
    resumeAfterCancelledPan: () => void;
};

let zoomSyncController: ZoomSyncController | null = null;

/**
 * 平移真正起手前调用：清掉缩放 settle 定时器，避免 debounce 后的 setView / flush
 * 与平移首帧抢主线程（缩放后拖起手沉的主因）。
 */
export function cancelPendingZoomReactSync(): void {
    zoomSyncController?.cancelPending();
}

/**
 * 平移 / 拖节点 / 框选组拖起手：打断缩放 settle 重活，保留低优先级 view 对齐。
 */
export function interruptZoomSettleForGesture(): void {
    zoomSyncController?.interruptForGesture();
}

/**
 * 鼠标按下（待定平移）时提前暂停缩放收尾，避免与拖拽首帧抢渲染。
 */
export function pauseZoomSettleForPointerDown(): void {
    zoomSyncController?.pauseSettleForPointerDown();
}

/**
 * 待定平移未超过阈值就松开：补一次低优先级 view 对齐。
 */
export function resumeZoomSettleAfterCancelledPan(): void {
    zoomSyncController?.resumeAfterCancelledPan();
}

export function useCanvasZoom({
    canvasRef,
    setView,
    viewRef,
    canvasContentRef,
    onViewFrame,
    isZoomLocked = false,
    nodeCount = 0,
    canvasMounted = true,
}: UseCanvasZoomProps) {
    const onViewFrameRef = useRef(onViewFrame);
    onViewFrameRef.current = onViewFrame;

    const zoomSyncTimerRef = useRef<number | undefined>(undefined);
    const zoomEndRafRef = useRef<number | undefined>(undefined);
    const zoomSettleSideRafRef = useRef<number | undefined>(undefined);
    const zoomFrameSeqRef = useRef(0);
    const nodeCountRef = useRef(nodeCount);
    nodeCountRef.current = nodeCount;

    useEffect(() => {
        if (!canvasMounted) return;
        const canvasElement = canvasRef.current;
        if (!canvasElement) return;

        const zoomSettleHandoffTimerRef = { current: undefined as number | undefined };
        const cancelSettleSideEffects = () => {
            if (zoomSettleSideRafRef.current !== undefined) {
                cancelAnimationFrame(zoomSettleSideRafRef.current);
                zoomSettleSideRafRef.current = undefined;
            }
            if (zoomSettleHandoffTimerRef.current !== undefined) {
                window.clearTimeout(zoomSettleHandoffTimerRef.current);
                zoomSettleHandoffTimerRef.current = undefined;
            }
        };

        const readFormattedView = (): ViewState => {
            const formatted = formatViewportTransform(viewRef.current);
            const nextView: ViewState = {
                x: formatted.x,
                y: formatted.y,
                zoom: formatted.zoom,
            };
            viewRef.current = nextView;
            applyViewTransformToDom(nextView, canvasContentRef);
            return nextView;
        };

        /** 仅对齐 React view，不 flush / 不 settled / 不 invalidate */
        const isZoomPanHandoffBlocked = () =>
            getCanvasPanning() || isCanvasPanPending() || isNodeOrBodyGestureActive();

        const softCommitViewToReact = () => {
            if (isZoomPanHandoffBlocked()) return;
            const nextView = readFormattedView();
            if (zoomEndRafRef.current !== undefined) {
                cancelAnimationFrame(zoomEndRafRef.current);
                zoomEndRafRef.current = undefined;
            }
            if (getCanvasZooming()) {
                setCanvasZooming(false, { skipDeferredFlush: true, skipNotify: true });
            }
            startTransition(() => {
                if (isZoomPanHandoffBlocked()) return;
                // 节点松手可能已提交相同的视口，双 rAF 只补漏。
                setView(prev => isReactViewBehindViewRef(prev, nextView) ? nextView : prev);
            });
        };

        /** 拖节点起手不对齐 view；松手后等拖动 class 拆掉再低优先级对齐，避免 view 永久滞后。 */
        let releaseCommitCleanup: (() => void) | null = null;
        const commitViewAfterPointerRelease = () => {
            releaseCommitCleanup?.();
            let raf = 0;
            const onRelease = () => {
                window.removeEventListener('pointerup', onRelease, true);
                window.removeEventListener('pointercancel', onRelease, true);
                raf = requestAnimationFrame(() => {
                    raf = requestAnimationFrame(() => {
                        raf = 0;
                        releaseCommitCleanup = null;
                        softCommitViewToReact();
                    });
                });
            };
            window.addEventListener('pointerup', onRelease, true);
            window.addEventListener('pointercancel', onRelease, true);
            releaseCommitCleanup = () => {
                window.removeEventListener('pointerup', onRelease, true);
                window.removeEventListener('pointercancel', onRelease, true);
                if (raf) cancelAnimationFrame(raf);
                releaseCommitCleanup = null;
            };
        };

        /**
         * 缩放停止后的重侧效应：双 rAF 延后，给紧随其后的拖/平移首帧让路。
         * 若手势已接管则跳过（松手时 flushDeferredIfIdle 会收口）。
         */
        const scheduleZoomSettleSideEffects = (commitSeq: number) => {
            cancelSettleSideEffects();
            zoomSettleSideRafRef.current = requestAnimationFrame(() => {
                zoomSettleSideRafRef.current = requestAnimationFrame(() => {
                    zoomSettleSideRafRef.current = undefined;
                    if (commitSeq !== zoomFrameSeqRef.current) return;
                    if (isZoomPanHandoffBlocked()) return;

                    // qiaodomayi：缩放只写 viewport transform；可见集 / LOD / zoom class
                    // 停手且不再拖才提交。停轮后第一下拖必须仍是「只改 translate」。
                    zoomSettleHandoffTimerRef.current = window.setTimeout(() => {
                        zoomSettleHandoffTimerRef.current = undefined;
                        if (commitSeq !== zoomFrameSeqRef.current) return;
                        if (isZoomPanHandoffBlocked()) return;

                        holdCanvasGestureLite(CANVAS_ZOOM_PAN_HANDOFF_MS);
                        const formatted = formatViewportTransform(viewRef.current);
                        const nextView: ViewState = {
                            x: formatted.x,
                            y: formatted.y,
                            zoom: formatted.zoom,
                        };
                        viewRef.current = nextView;
                        if (getCanvasZooming()) {
                            setCanvasZooming(false, { skipDeferredFlush: true });
                        }
                        startTransition(() => {
                            if (isZoomPanHandoffBlocked()) return;
                            setView(nextView);
                        });

                        if (typeof window !== 'undefined') {
                            window.dispatchEvent(
                                new CustomEvent('canvasViewportSettled', { detail: { reason: 'zoom' } }),
                            );
                        }
                        flushDeferredCanvasReactUpdatesIfIdle();
                    }, CANVAS_ZOOM_VIEW_COMMIT_MS);
                });
            });
        };

        let zoomViewCommitEpoch = 0;

        const commitViewToReact = () => {
            zoomSyncTimerRef.current = undefined;

            // 平移 / 节点拖中不提交 settle 重活：由手势松手路径收口
            if (isZoomPanHandoffBlocked()) {
                // 仍关掉 zooming，避免标志卡住；skip flush/notify 避免与手势首帧撞车
                if (getCanvasZooming()) {
                    setCanvasZooming(false, { skipDeferredFlush: true, skipNotify: true });
                }
                softCommitViewToReact();
                return;
            }

            const commitSeq = zoomFrameSeqRef.current;
            // 停轮后继续标 zooming：800ms 内开拖则取消 setView / zoom class。
            // qiaodomayi 可见集也是停手防抖，拖起来只动一个 transform。
            if (zoomEndRafRef.current !== undefined) {
                cancelAnimationFrame(zoomEndRafRef.current);
                zoomEndRafRef.current = undefined;
            }
            scheduleZoomSettleSideEffects(commitSeq);
        };

        const scheduleReactSync = () => {
            if (zoomSyncTimerRef.current !== undefined) {
                window.clearTimeout(zoomSyncTimerRef.current);
            }
            const count = nodeCountRef.current;
            // 【性能优化】节点越多，等待越久再提交 React；上限收紧到 ~220ms，减轻「缩放后立刻拖」撞车窗口
            // 缩放期间完全靠 DOM transform 驱动，React 只在停止后同步一次
            const settleMs = resolveCanvasZoomSettleMs(count);
            zoomSyncTimerRef.current = window.setTimeout(commitViewToReact, settleMs);
        };

        /** pointerdown 暂停了 settle、但尚未进入平移时为 true；真正起手或 resume 后清掉 */
        let settlePausedForPointerDown = false;

        // 平移和节点拖动都要在记录起点前收完上一轮滚轮，避免缓动继续移动视口。
        const flushPendingWheel = () => {
            if (wheelRafId === undefined && smoothZoomDeltaY === 0) return;
            if (wheelRafId !== undefined) cancelAnimationFrame(wheelRafId);
            processWheelEvent(true);
        };

        zoomSyncController = {
            cancelPending: () => {
                zoomViewCommitEpoch += 1;
                if (zoomSyncTimerRef.current !== undefined) {
                    window.clearTimeout(zoomSyncTimerRef.current);
                    zoomSyncTimerRef.current = undefined;
                }
                cancelSettleSideEffects();
            },
            interruptForGesture: () => {
                flushPendingWheel();
                zoomViewCommitEpoch += 1;
                settlePausedForPointerDown = false;
                const hadPending =
                    zoomSyncTimerRef.current !== undefined ||
                    zoomSettleSideRafRef.current !== undefined ||
                    zoomSettleHandoffTimerRef.current !== undefined ||
                    getCanvasZooming();
                if (zoomSyncTimerRef.current !== undefined) {
                    window.clearTimeout(zoomSyncTimerRef.current);
                    zoomSyncTimerRef.current = undefined;
                }
                cancelSettleSideEffects();
                if (!hadPending) return;
                // 平移已接管：只关 zooming，view 由 pan mouseup 收口（避免起手 setView）
                if (getCanvasPanning()) {
                    if (getCanvasZooming()) {
                        setCanvasZooming(false, { skipDeferredFlush: true, skipNotify: true });
                    }
                    return;
                }
                // 拖节点等：起手若 setView，会在拖动首帧整批换渲染质量、重写连线（掉一帧 30~60ms）。
                // 只关 zooming，view 留到松手后再低优先级对齐。
                if (getCanvasZooming()) {
                    setCanvasZooming(false, { skipDeferredFlush: true, skipNotify: true });
                }
                commitViewAfterPointerRelease();
            },
            pauseSettleForPointerDown: () => {
                flushPendingWheel();
                zoomViewCommitEpoch += 1;
                const hadPending =
                    zoomSyncTimerRef.current !== undefined ||
                    zoomSettleSideRafRef.current !== undefined ||
                    zoomSettleHandoffTimerRef.current !== undefined ||
                    getCanvasZooming();
                if (zoomSyncTimerRef.current !== undefined) {
                    window.clearTimeout(zoomSyncTimerRef.current);
                    zoomSyncTimerRef.current = undefined;
                }
                cancelSettleSideEffects();
                // 只暂停、不 softCommit：留给拖拽首帧；未拖则 resume 再对齐
                if (hadPending) settlePausedForPointerDown = true;
            },
            resumeAfterCancelledPan: () => {
                if (!settlePausedForPointerDown) return;
                settlePausedForPointerDown = false;
                if (isZoomPanHandoffBlocked()) return;
                softCommitViewToReact();
            },
        };

        /**
         * 单路径 apply：在 wheel 的 rAF 里直接写 DOM + onViewFrame，
         * 去掉「wheel rAF → 再排 transform rAF」的一帧延迟（同步 applyViewport）。
         */
        const applyViewFrame = (nextView: ViewState, zooming: boolean) => {
            zoomFrameSeqRef.current += 1;
            if (zoomEndRafRef.current !== undefined) {
                cancelAnimationFrame(zoomEndRafRef.current);
                zoomEndRafRef.current = undefined;
            }
            cancelSettleSideEffects();
            // 新一轮缩放会自己 settle，松手待提交的旧 view 作废
            releaseCommitCleanup?.();
            viewRef.current = nextView;
            if (zooming) {
                setCanvasZooming(true);
            }
            if (onViewFrameRef.current) {
                onViewFrameRef.current(nextView);
            } else {
                applyViewTransformToDom(nextView, canvasContentRef);
            }
            scheduleReactSync();
        };

        // 同帧多次 wheel 合并到下一 rAF，对累计 deltaY 做一次 exp
        let pendingWheelDeltaX = 0;
        let pendingWheelDeltaY = 0;
        let pendingWheelMode: 'zoom' | 'pan' = 'zoom';
        let pendingZoomStep: 'atelier' | 'classic' = 'atelier';
        let pendingDeltaMode = 0;
        let pendingOriginX = 0;
        let pendingOriginY = 0;
        let wheelRafId: number | undefined = undefined;
        // 鼠标滚轮一格是 100px 的硬跳。缩放模式下分几帧缓出，触控板小增量仍当帧跟手。
        let smoothZoomDeltaY = 0;

        const processWheelEvent = (flush = false) => {
            wheelRafId = undefined;
            const deltaX = pendingWheelDeltaX;
            const mode = pendingWheelMode;
            const zoomStep = pendingZoomStep;
            const deltaMode = pendingDeltaMode;
            let deltaY = pendingWheelDeltaY;
            pendingWheelDeltaX = 0;
            pendingWheelDeltaY = 0;
            if (smoothZoomDeltaY !== 0) {
                // 抓着节点缩放只合并同帧输入，不在指针移动后继续围绕旧位置缓动。
                const step = flush || getActiveNodeDragIds().size > 0
                    ? smoothZoomDeltaY
                    : nextSmoothWheelZoomStep(smoothZoomDeltaY);
                smoothZoomDeltaY -= step;
                deltaY += step;
            }

            if (deltaX === 0 && deltaY === 0) return;

            const prev = viewRef.current;
            if (!getCanvasZooming()) setCanvasZooming(true);
            const frame = isZoomLocked
                ? resolveCanvasWheelZoomFrame({
                    view: prev,
                    deltaY,
                    isZoomLocked: true,
                    originX: pendingOriginX,
                    originY: pendingOriginY,
                    minZoom: CANVAS_CONFIG.MIN_ZOOM,
                    maxZoom: CANVAS_CONFIG.MAX_ZOOM,
                })
                : resolveCanvasWheelCamera({
                    view: prev,
                    deltaX,
                    deltaY,
                    mode,
                    zoomStep,
                    deltaMode,
                    originX: pendingOriginX,
                    originY: pendingOriginY,
                    minZoom: CANVAS_CONFIG.MIN_ZOOM,
                    maxZoom: CANVAS_CONFIG.MAX_ZOOM,
                });
            if (frame.type === 'sync-only') {
                // 撞到缩放上下限：剩余缓出量作废
                smoothZoomDeltaY = 0;
                scheduleReactSync();
                return;
            }
            applyViewFrame(frame.view, true);
            if (smoothZoomDeltaY !== 0 && wheelRafId === undefined) {
                wheelRafId = requestAnimationFrame(runWheelFrame);
            }
        };
        const runWheelFrame = () => processWheelEvent();

        // 同一次滚轮手势锁定为缩放（同浏览器 wheel latching）：缩放中光标滑过文字/滚动区不劫持，
        // 也免去每个 wheel 事件的 closest / 全文档 querySelector / scrollHeight 读取。
        let zoomLatchUntil = 0;
        const wheelHandler = (e: WheelEvent) => {
            const target = e.target as HTMLElement;
            const latched = e.timeStamp < zoomLatchUntil;
            const session = latched ? CANVAS_ZOOM_WHEEL_SESSION : resolveCanvasWheelSession(target, document);
            zoomLatchUntil = session.type === 'canvas-zoom' ? e.timeStamp + CANVAS_WHEEL_ZOOM_LATCH_MS : 0;
            if (session.type === 'ignore') return;
            if (session.type === 'hijack-block') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
            }
            if (session.type === 'hijack-y') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                session.el.scrollTop = nextOverflowScroll(
                    session.el.scrollTop,
                    session.el.scrollHeight,
                    session.el.clientHeight,
                    e.deltaY,
                );
                return;
            }
            if (session.type === 'hijack-table') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                const style = window.getComputedStyle(session.el);
                if (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflow === 'auto') {
                    session.el.scrollTop = nextOverflowScroll(
                        session.el.scrollTop,
                        session.el.scrollHeight,
                        session.el.clientHeight,
                        e.shiftKey ? 0 : e.deltaY,
                    );
                }
                const horizontalHost = session.el.closest<HTMLElement>('[data-table-editor-scroll]') || session.el;
                horizontalHost.scrollLeft = nextOverflowScroll(
                    horizontalHost.scrollLeft,
                    horizontalHost.scrollWidth,
                    horizontalHost.clientWidth,
                    e.shiftKey ? e.deltaY || e.deltaX : e.deltaX,
                );
                return;
            }
            if (session.type === 'hijack-gallery') {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                const scrollHost = session.scrollHost;
                if (scrollHost) {
                    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                    if (scrollHost.scrollHeight > scrollHost.clientHeight + 1) {
                        scrollHost.scrollTop = nextOverflowScroll(
                            scrollHost.scrollTop,
                            scrollHost.scrollHeight,
                            scrollHost.clientHeight,
                            delta,
                        );
                    } else if (scrollHost.scrollWidth > scrollHost.clientWidth + 1) {
                        scrollHost.scrollLeft = nextOverflowScroll(
                            scrollHost.scrollLeft,
                            scrollHost.scrollWidth,
                            scrollHost.clientWidth,
                            delta,
                        );
                    }
                }
                return;
            }

            try {
                if (e.cancelable) {
                    e.preventDefault();
                }
            } catch {}

            // 合并连续 wheel 到下一 rAF。缩放锁定仍只平移 Y，不读交互方案。
            if (isZoomLocked) {
                pendingWheelDeltaY += e.deltaY;
                pendingWheelMode = 'pan';
            } else {
                const gesture = canvasWheelGesture(getCanvasInteractionBindings(), {
                    ctrlKey: e.ctrlKey,
                    metaKey: e.metaKey,
                    shiftKey: e.shiftKey,
                    deltaX: e.deltaX,
                    deltaY: e.deltaY,
                    mac: canvasPlatformMac(),
                });
                if (
                    (pendingWheelDeltaX !== 0 || pendingWheelDeltaY !== 0 || smoothZoomDeltaY !== 0) &&
                    (pendingWheelMode !== gesture.mode || pendingZoomStep !== (gesture.zoomStep ?? 'atelier') || pendingDeltaMode !== e.deltaMode)
                ) {
                    if (wheelRafId !== undefined) cancelAnimationFrame(wheelRafId);
                    wheelRafId = undefined;
                    processWheelEvent(true);
                }
                pendingWheelMode = gesture.mode;
                pendingZoomStep = gesture.zoomStep ?? 'atelier';
                pendingDeltaMode = e.deltaMode;
                const unit = gesture.mode === 'pan' && e.deltaMode === 1 ? 20 : 1;
                pendingWheelDeltaX += gesture.deltaX * unit;
                if (
                    gesture.mode === 'zoom' &&
                    gesture.zoomStep !== 'classic' &&
                    isMouseWheelNotch(gesture.deltaY, e.deltaMode)
                ) {
                    // 反向滚动时丢掉还没走完的旧方向
                    if (smoothZoomDeltaY !== 0 && Math.sign(smoothZoomDeltaY) !== Math.sign(gesture.deltaY)) {
                        smoothZoomDeltaY = 0;
                    }
                    smoothZoomDeltaY += gesture.deltaY;
                } else {
                    pendingWheelDeltaY += gesture.deltaY * unit;
                }
            }
            // 原点必须在挂缩放标记之前算完。标记会把样式标脏，之后读布局会重算整棵画布。
            if (!isZoomLocked && pendingWheelMode === 'zoom') {
                const rect = getCanvasZooming()
                    ? getCachedCanvasClientRect(canvasElement)
                    : ensureCanvasClientGeometry(canvasElement);
                if (rect) {
                    const inner = canvasClientToInner(e.clientX, e.clientY, rect, canvasElement);
                    pendingOriginX = inner.x;
                    pendingOriginY = inner.y;
                }
            }
            if (!getCanvasZooming()) setCanvasZooming(true);

            if (wheelRafId === undefined) {
                wheelRafId = requestAnimationFrame(runWheelFrame);
            }
        };

        canvasElement.addEventListener('wheel', wheelHandler, { passive: false });
        return () => {
            zoomSyncController = null;
            canvasElement.removeEventListener('wheel', wheelHandler);
            if (wheelRafId !== undefined) {
                cancelAnimationFrame(wheelRafId);
                wheelRafId = undefined;
            }
            if (zoomSyncTimerRef.current !== undefined) {
                window.clearTimeout(zoomSyncTimerRef.current);
            }
            if (zoomEndRafRef.current !== undefined) {
                cancelAnimationFrame(zoomEndRafRef.current);
            }
            cancelSettleSideEffects();
            releaseCommitCleanup?.();
            setCanvasZooming(false);
        };
    }, [canvasRef, canvasContentRef, setView, viewRef, isZoomLocked, canvasMounted]);
}
