import React, { memo, useCallback, useEffect, useRef } from 'react';
import {
    clampCanvasGridDotSize,
    clampCanvasGridSpacing,
} from '../../config/canvasGrid';
import {
    computeCanvasGridOpacity,
    getCanvasGridDotCssColor,
    registerCanvasGridPanApplier,
} from '../../utils/canvasGridWorld';
import {
    getLatestCanvasView,
    subscribeCanvasView,
    subscribeCanvasZoomChrome,
} from '../../utils/canvasDragState';
import {
    isCanvasWindowResizing,
    subscribeCanvasWindowResizeRelease,
} from '../../utils/canvasWindowResize';
import type { ViewState } from '../../types';

interface CanvasWorldGridProps {
    showGrid: boolean;
    isDark: boolean;
    /** 空闲期 React 提交的 view；交互期以 getLatestCanvasView / 订阅为准 */
    zoom: number;
    viewX: number;
    viewY: number;
    /** 保留签名兼容；SVG 视口层方案不再用于几何裁剪 */
    viewportWidth?: number;
    viewportHeight?: number;
    gridSpacing: number;
    gridDotSize: number;
}

type GridPaintCache = {
    screenSpacing: number;
    screenDotRadius: number;
    color: string;
    visible: boolean;
    /** <g> 合成位移缓存：纯平移逐帧变化，settle 重复 paint 时命中跳过 */
    transform: string;
};

function createPaintCache(): GridPaintCache {
    return {
        screenSpacing: -1,
        screenDotRadius: -1,
        color: '',
        visible: false,
        transform: '',
    };
}

function positiveModulo(value: number, size: number): number {
    return ((value % size) + size) % size;
}

/**
 * 与 React Flow Background dots 一致的 SVG 点阵（视口层世界锁）：
 * - pattern 永远固定在原点，圆点随视图平移完全由 <g> 的 CSS transform 承担；
 *   transform 走合成器（g 带 will-change: transform，独立图层），
 *   纯平移期间零 paint、零 pattern 重铺 —— 旧实现每帧写 pattern x/y 会触发
 *   整块填充失效重铺（GPU paint 活），高刷鼠标下每帧最多 16 次。
 * - pattern x/y 不再随视图变化；pattern 尺寸/patternTransform/圆点半径仍按 zoom 重写。
 * - rect 外扩一个 tile（x/y = -screenSpacing，尺寸 = 实测视口 + 2*tile），
 *   保证 g 位移后视口边缘不露空；svg contain:strict 裁掉多余部分。
 */
function applyGridPaint(
    svg: SVGSVGElement,
    group: SVGGElement,
    rect: SVGRectElement,
    pattern: SVGPatternElement,
    circle: SVGCircleElement,
    view: ViewState,
    spacing: number,
    dotSize: number,
    isDark: boolean,
    showGrid: boolean,
    cache: GridPaintCache,
    forceGeometry: boolean,
    cachedViewportW?: number,
    cachedViewportH?: number,
): void {
    if (!showGrid) {
        svg.style.visibility = 'hidden';
        svg.style.opacity = '0';
        cache.visible = false;
        return;
    }

    const z = Math.max(view.zoom, 0.0001);
    const opacity = computeCanvasGridOpacity(z);
    if (opacity <= 0) {
        svg.style.visibility = 'hidden';
        svg.style.opacity = '0';
        cache.visible = false;
        return;
    }

    const screenSpacing = spacing * z;
    const screenDotRadius = dotSize * z;
    const color = getCanvasGridDotCssColor(isDark, opacity);

    // 始终写回可见性：关闭时若曾卸载 SVG，cache 可能仍为 true，
    // 再次开启后跳过写入会一直卡在初始 hidden。
    svg.style.visibility = 'visible';
    svg.style.opacity = '1';
    cache.visible = true;

    const spacingChanged = cache.screenSpacing !== screenSpacing;
    if (spacingChanged) {
        pattern.setAttribute('width', `${screenSpacing}`);
        pattern.setAttribute('height', `${screenSpacing}`);
        const halfCellOffset = screenSpacing / 2;
        pattern.setAttribute(
            'patternTransform',
            `translate(-${halfCellOffset},-${halfCellOffset})`,
        );
        cache.screenSpacing = screenSpacing;
    }

    // 缩放（tile 尺寸变）或视口尺寸变（面板开合 / 窗口缩放，ResizeObserver 置位）时重铺 rect 外扩几何。
    // 【性能】热路径禁用 svg.clientWidth / clientHeight：读它会强制同步 layout（「强制重排」），
    // 若画布子树有待定样式失效（canvas-panning 切换 / 视口 transform），一次可把该帧拖到 15ms+。
    // 视口尺寸由 ResizeObserver 缓存，首次未就绪才回退一次 clientWidth。
    if (spacingChanged || forceGeometry) {
        const vw =
            (cachedViewportW != null && cachedViewportW > 0)
                ? cachedViewportW
                : svg.clientWidth || 0;
        const vh =
            (cachedViewportH != null && cachedViewportH > 0)
                ? cachedViewportH
                : svg.clientHeight || 0;
        rect.setAttribute('x', `${-screenSpacing}`);
        rect.setAttribute('y', `${-screenSpacing}`);
        rect.setAttribute('width', `${vw + screenSpacing * 2}`);
        rect.setAttribute('height', `${vh + screenSpacing * 2}`);
    }

    if (cache.screenDotRadius !== screenDotRadius) {
        circle.setAttribute('cx', `${screenDotRadius}`);
        circle.setAttribute('cy', `${screenDotRadius}`);
        circle.setAttribute('r', `${screenDotRadius}`);
        cache.screenDotRadius = screenDotRadius;
    }

    if (cache.color !== color) {
        circle.setAttribute('fill', color);
        cache.color = color;
    }

    const modX = positiveModulo(view.x, screenSpacing);
    const modY = positiveModulo(view.y, screenSpacing);
    const transform = `translate(${modX}px, ${modY}px)`;
    if (cache.transform !== transform) {
        group.style.transform = transform;
        cache.transform = transform;
    }
}

/** 纯平移只写 <g> 合成位移；pattern 静态，不触碰任何 pattern 属性。 */
function applyGridPanPosition(
    group: SVGGElement,
    view: ViewState,
    showGrid: boolean,
    cache: GridPaintCache,
): void {
    if (!showGrid || !cache.visible || cache.screenSpacing <= 0) return;
    const modX = positiveModulo(view.x, cache.screenSpacing);
    const modY = positiveModulo(view.y, cache.screenSpacing);
    const transform = `translate(${modX}px, ${modY}px)`;
    if (cache.transform !== transform) {
        group.style.transform = transform;
        cache.transform = transform;
    }
}

const CanvasWorldGridComponent: React.FC<CanvasWorldGridProps> = ({
    showGrid,
    isDark,
    zoom,
    viewX,
    viewY,
    gridSpacing,
    gridDotSize,
}) => {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const groupRef = useRef<SVGGElement | null>(null);
    const rectRef = useRef<SVGRectElement | null>(null);
    const patternRef = useRef<SVGPatternElement | null>(null);
    const circleRef = useRef<SVGCircleElement | null>(null);
    const paintCacheRef = useRef<GridPaintCache>(createPaintCache());
    /** 视口尺寸变化置位：下一次 paint 重写 rect 外扩几何 */
    const resizeDirtyRef = useRef(true);
    const resizeRafRef = useRef<number | null>(null);
    /** ResizeObserver 缓存的视口尺寸：热路径 paint 用它替代 svg.clientWidth（避免强制重排） */
    const viewportSizeRef = useRef<{ w: number; h: number } | null>(null);
    const spacing = clampCanvasGridSpacing(gridSpacing);
    const dotSize = clampCanvasGridDotSize(gridDotSize);

    const spacingRef = useRef(spacing);
    const dotSizeRef = useRef(dotSize);
    const isDarkRef = useRef(isDark);
    const showGridRef = useRef(showGrid);
    spacingRef.current = spacing;
    dotSizeRef.current = dotSize;
    isDarkRef.current = isDark;
    showGridRef.current = showGrid;

    const paintFromLatest = useCallback(() => {
        const svg = svgRef.current;
        const group = groupRef.current;
        const rect = rectRef.current;
        const pattern = patternRef.current;
        const circle = circleRef.current;
        if (!svg || !group || !rect || !pattern || !circle) return;
        applyGridPaint(
            svg,
            group,
            rect,
            pattern,
            circle,
            getLatestCanvasView(),
            spacingRef.current,
            dotSizeRef.current,
            isDarkRef.current,
            showGridRef.current,
            paintCacheRef.current,
            resizeDirtyRef.current,
            viewportSizeRef.current?.w,
            viewportSizeRef.current?.h,
        );
        resizeDirtyRef.current = false;
    }, []);

    // 缩放 / settle：subscribeCanvasView 全量 paint（pattern 尺寸 + rect 几何 + 合成位移）
    useEffect(() => {
        paintFromLatest();
        const unsubZoomChrome = subscribeCanvasZoomChrome((nextView) => {
            const svg = svgRef.current;
            const group = groupRef.current;
            const rect = rectRef.current;
            const pattern = patternRef.current;
            const circle = circleRef.current;
            if (!svg || !group || !rect || !pattern || !circle) return;
            applyGridPaint(
                svg,
                group,
                rect,
                pattern,
                circle,
                nextView,
                spacingRef.current,
                dotSizeRef.current,
                isDarkRef.current,
                showGridRef.current,
                paintCacheRef.current,
                resizeDirtyRef.current,
                viewportSizeRef.current?.w,
                viewportSizeRef.current?.h,
            );
            resizeDirtyRef.current = false;
        });
        const unsubView = subscribeCanvasView((nextView) => {
            const svg = svgRef.current;
            const group = groupRef.current;
            const rect = rectRef.current;
            const pattern = patternRef.current;
            const circle = circleRef.current;
            if (!svg || !group || !rect || !pattern || !circle) return;
            applyGridPaint(
                svg,
                group,
                rect,
                pattern,
                circle,
                nextView,
                spacingRef.current,
                dotSizeRef.current,
                isDarkRef.current,
                showGridRef.current,
                paintCacheRef.current,
                resizeDirtyRef.current,
                viewportSizeRef.current?.w,
                viewportSizeRef.current?.h,
            );
            resizeDirtyRef.current = false;
        });
        return () => {
            unsubZoomChrome();
            unsubView();
        };
    }, [paintFromLatest]);

    // 视口尺寸变化（面板开合 / 窗口缩放）：缓存尺寸 + 重测 rect 外扩几何，rAF 合帧
    useEffect(() => {
        const svg = svgRef.current;
        if (!svg) return;
        const ro = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry?.contentRect) {
                viewportSizeRef.current = {
                    w: entry.contentRect.width,
                    h: entry.contentRect.height,
                };
            }
            resizeDirtyRef.current = true;
            // 拉窗口时观察器每帧都来。几何先记着，等尺寸安静后再铺一次。
            if (isCanvasWindowResizing()) return;
            if (resizeRafRef.current != null) return;
            resizeRafRef.current = requestAnimationFrame(() => {
                resizeRafRef.current = null;
                paintFromLatest();
            });
        });
        ro.observe(svg);
        const unsubscribeRelease = subscribeCanvasWindowResizeRelease(() => {
            if (!resizeDirtyRef.current) return;
            if (resizeRafRef.current != null) {
                cancelAnimationFrame(resizeRafRef.current);
                resizeRafRef.current = null;
            }
            paintFromLatest();
        });
        return () => {
            unsubscribeRelease();
            ro.disconnect();
            if (resizeRafRef.current != null) {
                cancelAnimationFrame(resizeRafRef.current);
                resizeRafRef.current = null;
            }
        };
    }, [paintFromLatest]);

    // 平移热路径：mousemove 同步直写 <g> 合成位移（不走 React / pan-frame 广播）
    useEffect(() => {
        registerCanvasGridPanApplier((x, y) => {
            const group = groupRef.current;
            if (!group) return;
            applyGridPanPosition(
                group,
                { x, y, zoom: 1 },
                showGridRef.current,
                paintCacheRef.current,
            );
        });
        return () => registerCanvasGridPanApplier(null);
    }, []);

    useEffect(() => {
        paintFromLatest();
        // zoom/viewX/viewY 仅作为 React settle 信号；几何以 latest view 为准。
    }, [showGrid, isDark, zoom, viewX, viewY, spacing, dotSize, paintFromLatest]);

    // 始终挂载 SVG，由 applyGridPaint 控制显隐；避免开关时卸载导致 cache 与 DOM 不同步
    return (
        <svg
            ref={svgRef}
            className="pointer-events-none absolute inset-0"
            data-canvas-world-grid="true"
            data-canvas-grid-layer="svg-viewport"
            aria-hidden
            style={{
                width: '100%',
                height: '100%',
                zIndex: 0,
                contain: 'strict',
                visibility: 'hidden',
                opacity: 0,
            }}
        >
            <defs>
                <pattern
                    ref={patternRef}
                    id="canvas-world-grid-pattern"
                    patternUnits="userSpaceOnUse"
                    width="20"
                    height="20"
                >
                    <circle ref={circleRef} cx="0.5" cy="0.5" r="0.5" />
                </pattern>
            </defs>
            {/* 位移层：pattern 静态，世界锁定全部由该合成变换承担 */}
            <g ref={groupRef} style={{ willChange: 'transform' }}>
                <rect
                    ref={rectRef}
                    x="0"
                    y="0"
                    width="100%"
                    height="100%"
                    fill="url(#canvas-world-grid-pattern)"
                />
            </g>
        </svg>
    );
};

const arePropsEqual = (prev: CanvasWorldGridProps, next: CanvasWorldGridProps): boolean =>
    prev.showGrid === next.showGrid &&
    prev.isDark === next.isDark &&
    prev.zoom === next.zoom &&
    prev.viewX === next.viewX &&
    prev.viewY === next.viewY &&
    prev.gridSpacing === next.gridSpacing &&
    prev.gridDotSize === next.gridDotSize;

export const CanvasWorldGrid = memo(CanvasWorldGridComponent, arePropsEqual);

export default CanvasWorldGrid;
