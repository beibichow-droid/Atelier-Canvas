import {
    startTransition,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type MutableRefObject,
    type SetStateAction,
} from 'react';
import { CANVAS_CONFIG, getDefaultCanvasView } from '../config/canvas';
import type { ViewState } from '../types';
import { getIsChatOpen } from '../utils/chatPanelOpenStore';
import {
    getActiveNodeDragIds,
    getCanvasPanning,
    getCanvasViewportCullFreeze,
    getCanvasZooming,
    isCanvasPanPending,
    isCanvasViewInteracting,
    publishCanvasView,
    resetCanvasInteracting,
    setCanvasPanning,
    setCanvasZooming,
    subscribeCanvasPanning,
    subscribeCanvasViewInteracting,
    subscribeCanvasZooming,
} from '../utils/canvasDragState';
import {
    resolveNodesVisibilityView,
    shouldSkipCanvasViewportCatchUp,
} from './canvasInteraction/canvasPanPolicy';
import { shouldApplyViewportInteractingClass } from '../utils/canvasStuckInteraction';
import {
    clearCanvasNodeDragLivePositions,
    hasCanvasNodeDragLivePositions,
} from '../utils/canvasNodeDragLive';
import {
    isCanvasWindowResizing,
    noteCanvasWindowResize,
    subscribeCanvasWindowResizeRelease,
    subscribeCanvasWindowResizeSettle,
} from '../utils/canvasWindowResize';
import { debounce } from '../utils/helpers';
import { getCanvasInnerViewportSize, invalidateCanvasInnerScale } from '../utils/canvasRenderScale';
import { applyCanvasWorldViewTransform, formatViewportTransform } from '../utils/viewportTransform';

export interface CanvasViewportSize {
    width: number;
    height: number;
}

export interface CanvasInteractionController {
    view: ViewState;
    setView: Dispatch<SetStateAction<ViewState>>;
    viewRef: MutableRefObject<ViewState>;
    canvasWorldRef: MutableRefObject<HTMLDivElement | null>;
    viewportSize: CanvasViewportSize;
    viewportResizeCommitRef: MutableRefObject<(size: CanvasViewportSize) => void>;
    canvasInteractionActive: boolean;
    canvasViewPanning: boolean;
    isViewportZooming: boolean;
    commitCanvasViewImmediate: (nextView: ViewState) => void;
    syncCanvasViewportFromRef: () => void;
    scheduleCanvasViewportCatchUp: () => void;
    reconcileCanvasViewportFromRef: () => void;
}

interface UseCanvasViewportProjectionOptions {
    view: ViewState;
    viewRef: MutableRefObject<ViewState>;
    viewportSize: CanvasViewportSize;
    chatWidth: number;
    isPanning: boolean;
    canvasViewPanning: boolean;
    isViewportZooming: boolean;
    commitCanvasViewImmediate: (nextView: ViewState) => void;
}

export interface CanvasViewportProjection {
    nodesVisibilityView: ViewState;
    canvasViewportFrozen: boolean;
    zoomViewSettling: boolean;
    canvasInnerViewport: CanvasViewportSize;
    handleViewportBarZoomChange: (newZoom: number) => void;
    isViewportTransforming: boolean;
}

export function normalizeCanvasView(view: ViewState): ViewState {
    const formatted = formatViewportTransform(view);
    return {
        x: formatted.x,
        y: formatted.y,
        zoom: formatted.zoom,
    };
}

export function areCanvasViewsEquivalent(
    left: ViewState,
    right: ViewState,
): boolean {
    return (
        Math.abs(left.x - right.x) <= 0.5 &&
        Math.abs(left.y - right.y) <= 0.5 &&
        Math.abs(left.zoom - right.zoom) <= 0.0001
    );
}

export function resolveCanvasViewportBarZoom(
    currentView: ViewState,
    requestedZoom: number,
    viewport: CanvasViewportSize,
): ViewState {
    const clamped = Math.min(
        CANVAS_CONFIG.MAX_ZOOM,
        Math.max(
            CANVAS_CONFIG.MIN_ZOOM,
            Number.isFinite(requestedZoom) ? requestedZoom : currentView.zoom,
        ),
    );
    if (Math.abs(currentView.zoom - clamped) < 0.0001) return currentView;
    const safeCurrentZoom = currentView.zoom > 0 ? currentView.zoom : 1;
    const worldCenterX = (viewport.width / 2 - currentView.x) / safeCurrentZoom;
    const worldCenterY = (viewport.height / 2 - currentView.y) / safeCurrentZoom;
    return {
        x: Math.round((viewport.width / 2 - worldCenterX * clamped) * 100) / 100,
        y: Math.round((viewport.height / 2 - worldCenterY * clamped) * 100) / 100,
        zoom: Math.round(clamped * 10000) / 10000,
    };
}

/** Derives the frozen culling viewport and viewport-bar zoom behavior. */
export function useCanvasViewportProjection({
    view,
    viewRef,
    viewportSize,
    chatWidth,
    isPanning,
    canvasViewPanning,
    isViewportZooming,
    commitCanvasViewImmediate,
}: UseCanvasViewportProjectionOptions): CanvasViewportProjection {
    const nodesVisibilityViewRef = useRef(view);
    const nodesVisibilityFrozenRef = useRef(false);
    const canvasPanningNow = getCanvasPanning();
    const canvasZoomingNow = getCanvasZooming();
    const cullFreeze = getCanvasViewportCullFreeze();
    const zoomViewSettling =
        !canvasZoomingNow && !areCanvasViewsEquivalent(view, viewRef.current);
    // 按下节点会提前关掉 zooming，沿用缩放前的可见集，避免在起拖帧跨画质档。
    const zoomHandoff = zoomViewSettling && view.zoom !== viewRef.current.zoom &&
        (nodesVisibilityFrozenRef.current || isViewportZooming || getActiveNodeDragIds().size > 0);
    const canvasViewportFrozen =
        !!cullFreeze || canvasPanningNow || canvasZoomingNow || zoomHandoff || isCanvasPanPending();

    if (!canvasViewportFrozen) {
        nodesVisibilityViewRef.current = viewRef.current;
        nodesVisibilityFrozenRef.current = false;
    } else if (!nodesVisibilityFrozenRef.current) {
        nodesVisibilityViewRef.current = cullFreeze ?? { ...(canvasZoomingNow || zoomHandoff ? view : viewRef.current) };
        nodesVisibilityFrozenRef.current = true;
    }
    // 缩放收尾期（停轮后约 800ms 内）可见集已冻结在缩放前；此时按下开拖会再拍一张实时快照，
    // 按下那一帧整批节点换画质档、整页样式重算（实测约 28ms）。已冻结就沿用，松手再统一更新。
    const nodesVisibilityView = canvasViewportFrozen && nodesVisibilityFrozenRef.current
        ? nodesVisibilityViewRef.current
        : resolveNodesVisibilityView({
            cullFreeze,
            frozen: canvasViewportFrozen,
            frozenView: nodesVisibilityViewRef.current,
            liveView: viewRef.current,
        });

    const chatCanvasInset = getIsChatOpen()
        ? Math.min(Math.max(0, chatWidth), Math.max(0, viewportSize.width - 1))
        : 0;
    const canvasInnerViewport = useMemo(
        () => getCanvasInnerViewportSize(
            Math.max(1, viewportSize.width - chatCanvasInset),
            viewportSize.height,
        ),
        [viewportSize.width, viewportSize.height, chatCanvasInset],
    );

    const handleViewportBarZoomChange = useCallback((newZoom: number) => {
        const currentView = viewRef.current;
        const nextView = resolveCanvasViewportBarZoom(
            currentView,
            newZoom,
            canvasInnerViewport,
        );
        if (nextView === currentView) return;
        commitCanvasViewImmediate(nextView);
    }, [canvasInnerViewport, commitCanvasViewImmediate, viewRef]);

    return {
        nodesVisibilityView,
        canvasViewportFrozen,
        zoomViewSettling,
        canvasInnerViewport,
        handleViewportBarZoomChange,
        isViewportTransforming: shouldApplyViewportInteractingClass({
            panning: isPanning,
            viewPanning: canvasViewPanning,
            zoomingState: isViewportZooming,
            zoomingRef: canvasZoomingNow,
        }),
    };
}

/**
 * Owns the canvas viewport's React state, hot-path ref and gesture lifecycle.
 * Keeping these rules together prevents App-level effects from accidentally
 * writing a stale React view back over the DOM transform used during pan/zoom.
 */
export function useCanvasInteractionController(): CanvasInteractionController {
    const [view, setView] = useState<ViewState>(() => getDefaultCanvasView());
    const viewRef = useRef<ViewState>(getDefaultCanvasView());
    const canvasWorldRef = useRef<HTMLDivElement>(null);

    const commitCanvasViewImmediate = useCallback((nextView: ViewState) => {
        const committedView = normalizeCanvasView(nextView);
        viewRef.current = committedView;
        publishCanvasView(committedView);
        applyCanvasWorldViewTransform(canvasWorldRef.current, committedView);
        setView(previous => areCanvasViewsEquivalent(previous, committedView) ? previous : committedView);
    }, []);

    /** Sync ref -> React/DOM without changing the active interaction state. */
    const syncCanvasViewportFromRef = useCallback(() => {
        commitCanvasViewImmediate(viewRef.current);
        invalidateCanvasInnerScale();
    }, [commitCanvasViewImmediate]);

    const canvasViewportCatchUpRafRef = useRef<number | null>(null);
    const scheduleCanvasViewportCatchUp = useCallback(() => {
        if (canvasViewportCatchUpRafRef.current != null) {
            cancelAnimationFrame(canvasViewportCatchUpRafRef.current);
        }
        canvasViewportCatchUpRafRef.current = requestAnimationFrame(() => {
            canvasViewportCatchUpRafRef.current = requestAnimationFrame(() => {
                canvasViewportCatchUpRafRef.current = null;
                if (shouldSkipCanvasViewportCatchUp({
                    panning: getCanvasPanning(),
                    zooming: getCanvasZooming(),
                    interacting: isCanvasViewInteracting(),
                    panPending: isCanvasPanPending(),
                    cullFrozen: !!getCanvasViewportCullFreeze(),
                })) return;
                const latest = normalizeCanvasView(viewRef.current);
                viewRef.current = latest;
                setView((previous) =>
                    areCanvasViewsEquivalent(previous, latest) ? previous : latest,
                );
                invalidateCanvasInnerScale();
            });
        });
    }, []);

    useEffect(() => () => {
        if (canvasViewportCatchUpRafRef.current != null) {
            cancelAnimationFrame(canvasViewportCatchUpRafRef.current);
            canvasViewportCatchUpRafRef.current = null;
        }
    }, []);

    const reconcileCanvasViewportFromRef = useCallback(() => {
        syncCanvasViewportFromRef();
        const body = typeof document !== 'undefined' ? document.body : null;
        const dragActive =
            getActiveNodeDragIds().size > 0 ||
            hasCanvasNodeDragLivePositions() ||
            !!body?.classList.contains('canvas-node-dragging') ||
            !!body?.classList.contains('canvas-box-select-group-dragging');
        if (dragActive) return;
        resetCanvasInteracting();
        setCanvasPanning(false);
        setCanvasZooming(false);
    }, [syncCanvasViewportFromRef]);

    const [canvasInteractionActive, setCanvasInteractionActive] = useState(
        () => isCanvasViewInteracting(),
    );
    // 缩放/拖拽起手整棵 AppCanvas 重渲染；走 transition 分片，不占掉手势首帧
    useEffect(
        () => subscribeCanvasViewInteracting((active) => {
            startTransition(() => setCanvasInteractionActive(active));
        }),
        [],
    );

    const [canvasViewPanning, setCanvasViewPanning] = useState(false);
    const canvasViewPanningRafRef = useRef<number | null>(null);
    useEffect(() => {
        const scheduleCanvasViewPanningFalse = () => {
            if (canvasViewPanningRafRef.current != null) return;
            const chain = (hops: number) => {
                canvasViewPanningRafRef.current = requestAnimationFrame(() => {
                    if (hops > 1) {
                        chain(hops - 1);
                        return;
                    }
                    canvasViewPanningRafRef.current = null;
                    setCanvasViewPanning(false);
                });
            };
            chain(2);
        };
        return subscribeCanvasPanning((panning) => {
            if (panning) {
                if (canvasViewPanningRafRef.current != null) {
                    cancelAnimationFrame(canvasViewPanningRafRef.current);
                    canvasViewPanningRafRef.current = null;
                }
                startTransition(() => setCanvasViewPanning(true));
                return;
            }
            scheduleCanvasViewPanningFalse();
        });
    }, []);
    useEffect(() => () => {
        if (canvasViewPanningRafRef.current != null) {
            cancelAnimationFrame(canvasViewPanningRafRef.current);
            canvasViewPanningRafRef.current = null;
        }
    }, []);

    const [isViewportZooming, setIsViewportZooming] = useState(false);
    useEffect(() => subscribeCanvasZooming((zooming) => {
        startTransition(() => setIsViewportZooming(zooming));
    }), []);

    const [viewportSize, setViewportSize] = useState<CanvasViewportSize>(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
    }));
    const viewportResizeCommitRef = useRef<(size: CanvasViewportSize) => void>(() => {});
    const debouncedSaveViewportSize = useMemo(
        () => debounce((size: CanvasViewportSize) => {
            try {
                localStorage.setItem('qiaodoumayi_viewport_size', JSON.stringify(size));
            } catch {}
        }, 500),
        [],
    );

    useEffect(() => {
        let primed = false;
        let pending: CanvasViewportSize | null = null;

        const commitViewportSize = (nextSize: CanvasViewportSize) => {
            startTransition(() => {
                setViewportSize((previous) =>
                    Math.abs(previous.width - nextSize.width) < 2 &&
                    Math.abs(previous.height - nextSize.height) < 2
                        ? previous
                        : nextSize,
                );
            });
            debouncedSaveViewportSize(nextSize);
        };

        const handleResize = () => {
            pending = { width: window.innerWidth, height: window.innerHeight };
            if (!primed) {
                primed = true;
                commitViewportSize(pending);
                viewportResizeCommitRef.current(pending);
                return;
            }
            // 拉边和最大化动画里先不提交视口。安静后再让可见性单独走一拍。
            noteCanvasWindowResize();
        };

        const unsubscribeSettle = subscribeCanvasWindowResizeSettle(() => {
            if (!pending) return;
            commitViewportSize(pending);
        });
        const unsubscribeRelease = subscribeCanvasWindowResizeRelease(() => {
            if (!pending || isCanvasWindowResizing()) return;
            viewportResizeCommitRef.current(pending);
        });

        handleResize();
        window.addEventListener('resize', handleResize);
        return () => {
            window.removeEventListener('resize', handleResize);
            unsubscribeSettle();
            unsubscribeRelease();
        };
    }, [debouncedSaveViewportSize]);

    useEffect(() => {
        const onWake = () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            // WebView2 可在连续滚轮时再次发 focus。活跃缩放由自己的 settle 收口，
            // 此处重置会反复翻转整层 class，并把任务更新提前冲进缩放帧。
            if (getCanvasZooming()) return;
            reconcileCanvasViewportFromRef();
        };
        document.addEventListener('visibilitychange', onWake);
        window.addEventListener('focus', onWake);
        return () => {
            document.removeEventListener('visibilitychange', onWake);
            window.removeEventListener('focus', onWake);
        };
    }, [reconcileCanvasViewportFromRef]);

    useEffect(() => {
        const onCanvasActivity = () => {
            if (shouldSkipCanvasViewportCatchUp({
                panning: getCanvasPanning(),
                zooming: getCanvasZooming(),
                interacting: isCanvasViewInteracting(),
                panPending: isCanvasPanPending(),
                cullFrozen: !!getCanvasViewportCullFreeze(),
            })) return;
            scheduleCanvasViewportCatchUp();
        };
        window.addEventListener('canvasActivity', onCanvasActivity);
        return () => window.removeEventListener('canvasActivity', onCanvasActivity);
    }, [scheduleCanvasViewportCatchUp]);

    useEffect(() => {
        const settlePointerMapping = () => {
            if (shouldSkipCanvasViewportCatchUp({
                panning: getCanvasPanning(),
                zooming: getCanvasZooming(),
                interacting: isCanvasViewInteracting(),
                panPending: isCanvasPanPending(),
                cullFrozen: !!getCanvasViewportCullFreeze(),
            })) return;
            const body = typeof document !== 'undefined' ? document.body : null;
            if (
                body?.classList.contains('canvas-node-dragging') ||
                body?.classList.contains('canvas-box-select-group-dragging') ||
                body?.classList.contains('canvas-interacting')
            ) {
                return;
            }
            scheduleCanvasViewportCatchUp();
            const dragLiveProtected =
                getActiveNodeDragIds().size > 0 ||
                hasCanvasNodeDragLivePositions() ||
                !!body?.classList.contains('canvas-node-dragging') ||
                !!body?.classList.contains('canvas-box-select-group-dragging');
            if (!dragLiveProtected) clearCanvasNodeDragLivePositions();
        };
        window.addEventListener('canvasViewportSettled', settlePointerMapping);
        window.addEventListener('canvasAgentTaskSettled', settlePointerMapping);
        return () => {
            window.removeEventListener('canvasViewportSettled', settlePointerMapping);
            window.removeEventListener('canvasAgentTaskSettled', settlePointerMapping);
        };
    }, [scheduleCanvasViewportCatchUp]);

    return {
        view,
        setView,
        viewRef,
        canvasWorldRef,
        viewportSize,
        viewportResizeCommitRef,
        canvasInteractionActive,
        canvasViewPanning,
        isViewportZooming,
        commitCanvasViewImmediate,
        syncCanvasViewportFromRef,
        scheduleCanvasViewportCatchUp,
        reconcileCanvasViewportFromRef,
    };
}
