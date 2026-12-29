import { useEffect, useMemo } from 'react';
import type {
    HTMLAttributes,
    MouseEventHandler,
    PointerEventHandler,
    ReactNode,
    Ref,
} from 'react';
import { CanvasBackground } from './CanvasBackground';
import { CanvasWorldGrid } from './CanvasWorldGrid';
import {
    observeCanvasInteractionSubtreeState,
    subscribeCanvasView,
    subscribeCanvasZoomChrome,
} from '../../utils/canvasDragState';
import { getZoomClassName } from '../../config/canvas';
import type { CanvasNode, ViewState } from '../../types';
import { isExpandedCompactResultNode } from '../../utils/compactGenVersions';
import { preloadCoreNodeChunks } from '../nodes/preloadNodeChunks';

const LIVE_ZOOM_CLASSES = ['zoom-tiny', 'zoom-oss-lod-tiny'] as const;

/**
 * 缩放跟手期间 React 不提交 view，className 里的档位停在起手那一档。
 * 从最小放大到最大时 zoom-oss-lod-tiny 会一直挂着，配合交互态把所有图片藏掉又放出来。
 * 这里每帧按实时缩放直接改 DOM；React 下次提交的类名与之一致。
 */
function syncLiveZoomClasses(view: ViewState): void {
    const el = document.getElementById('canvas-bg');
    if (!el) return;
    const active = new Set(getZoomClassName(view.zoom).split(' ').filter(Boolean));
    for (const cls of LIVE_ZOOM_CLASSES) {
        if (el.classList.contains(cls) !== active.has(cls)) el.classList.toggle(cls, active.has(cls));
    }
}

export interface CanvasStageVisualState {
    compactReferencePick: boolean;
    focusEditPick: boolean;
    referencePickActive: boolean;
    connectingWire: boolean;
    viewportTransforming: boolean;
    deferredCanvasPanning: boolean;
    localCacheMode: boolean;
    nodeDragging: boolean;
    canvasTextDragging: boolean;
    textCreateCursor: boolean;
    doodleBrushCursor: boolean;
    denseMediaOverview: boolean;
    denseMediaMicro: boolean;
    boxSelectMulti: boolean;
    zoomClassName: string;
}

export interface CanvasStageEventHandlers {
    onMouseDown: MouseEventHandler<HTMLDivElement>;
    onPointerDown: PointerEventHandler<HTMLDivElement>;
    onMouseMove: MouseEventHandler<HTMLDivElement>;
    onMouseUp: MouseEventHandler<HTMLDivElement>;
    onClick: MouseEventHandler<HTMLDivElement>;
    onMouseLeave: MouseEventHandler<HTMLDivElement>;
    onDoubleClick: MouseEventHandler<HTMLDivElement>;
    onContextMenu: MouseEventHandler<HTMLDivElement>;
}

export interface CanvasStageGridProps {
    showGrid: boolean;
    isDark: boolean;
    zoom: number;
    viewX: number;
    viewY: number;
    gridSpacing: number;
    gridDotSize: number;
}

export interface CanvasStageProps {
    nodes?: readonly CanvasNode[];
    suspended: boolean;
    interactionBlocked: boolean;
    containerRef: Ref<HTMLDivElement>;
    canvasRef: Ref<HTMLDivElement>;
    canvasWorldRef: Ref<HTMLDivElement>;
    isDark: boolean;
    isPanning: boolean;
    backgroundColor: string;
    showBgGlow?: boolean;
    visualState: CanvasStageVisualState;
    eventHandlers: CanvasStageEventHandlers;
    grid: CanvasStageGridProps;
    emptyState?: ReactNode;
    viewportOverlay?: ReactNode;
    referencePickBanner?: ReactNode;
    floatingControls?: ReactNode;
    worldChildren: ReactNode;
}

export function buildCanvasStageClassName(state: CanvasStageVisualState): string {
    const classes = ['absolute', 'inset-0', 'canvas-custom-cursor'];
    if (state.compactReferencePick) classes.push('canvas-compact-ref-pick');
    if (state.focusEditPick) classes.push('canvas-focus-edit-pick');
    if (state.referencePickActive) classes.push('canvas-reference-pick-active');
    if (state.connectingWire) classes.push('canvas-connecting-wire');
    if (state.viewportTransforming) classes.push('canvas-viewport-interacting');
    if (state.deferredCanvasPanning) {
        classes.push(state.localCacheMode ? 'canvas-local-panning' : 'canvas-panning');
    }
    if (state.nodeDragging) {
        classes.push(state.localCacheMode ? 'canvas-local-node-dragging' : 'canvas-node-dragging');
    }
    if (state.canvasTextDragging) classes.push('canvas-text-dragging');
    if (state.textCreateCursor) classes.push('canvas-text-create-cursor');
    if (state.doodleBrushCursor) classes.push('canvas-doodle-cursor');
    if (state.denseMediaOverview) classes.push('dense-media-overview');
    if (state.denseMediaMicro) classes.push('dense-media-micro');
    if (state.boxSelectMulti) classes.push('canvas-box-select-multi');
    if (state.zoomClassName) classes.push(state.zoomClassName);
    return classes.join(' ');
}

/**
 * Stable canvas surface boundary. The viewport-fixed background/grid remain
 * outside canvas-world while graph children share the DOM-driven transform.
 */
export function CanvasStage({
    nodes,
    suspended,
    interactionBlocked,
    containerRef,
    canvasRef,
    canvasWorldRef,
    isDark,
    isPanning,
    backgroundColor,
    showBgGlow = false,
    visualState,
    eventHandlers,
    grid,
    emptyState,
    viewportOverlay,
    referencePickBanner,
    floatingControls,
    worldChildren,
}: CanvasStageProps) {
    const compactResultsActive = useMemo(() => nodes?.some(isExpandedCompactResultNode) ?? false, [nodes]);
    useEffect(() => observeCanvasInteractionSubtreeState(document.body), []);
    // 进入画布（解除挂起）立即调度核心节点与提示词面板预热，避免启动期处于远景轻壳时从未预热
    useEffect(() => {
        if (!suspended) {
            preloadCoreNodeChunks();
        }
    }, [suspended]);
    useEffect(() => {
        const offZoom = subscribeCanvasZoomChrome(syncLiveZoomClasses);
        const offView = subscribeCanvasView(syncLiveZoomClasses);
        return () => {
            offZoom();
            offView();
        };
    }, []);

    const containerStyle: HTMLAttributes<HTMLDivElement>['style'] = interactionBlocked
        ? { pointerEvents: 'none' }
        : undefined;

    return (
        <div
            className="absolute inset-0 overflow-hidden transition-opacity duration-200"
            ref={containerRef}
            data-canvas-container="true"
            aria-hidden={suspended}
            style={containerStyle}
        >
            {!suspended && (
                <>
                    <CanvasBackground
                        isDark={isDark}
                        isPanning={isPanning}
                        backgroundColor={backgroundColor}
                        showBgGlow={showBgGlow}
                    />
                    {emptyState}
                    <div
                        ref={canvasRef}
                        id="canvas-bg"
                        data-compact-results-active={compactResultsActive ? 'true' : undefined}
                        className={buildCanvasStageClassName(visualState)}
                        style={{ touchAction: 'none' }}
                        {...eventHandlers}
                    >
                        {referencePickBanner}
                        {viewportOverlay}
                        <CanvasWorldGrid {...grid} />
                        <div
                            ref={canvasWorldRef}
                            className="canvas-world absolute inset-0"
                            style={{ zIndex: 1 }}
                        >
                            {worldChildren}
                            <div
                                id="canvas-pan-hit-shield"
                                className="canvas-pan-hit-shield"
                                aria-hidden="true"
                            />
                        </div>
                        <div
                            id="canvas-node-drag-hit-shield"
                            className="canvas-pan-hit-shield"
                            aria-hidden="true"
                        />
                        {floatingControls}
                    </div>
                </>
            )}
        </div>
    );
}
