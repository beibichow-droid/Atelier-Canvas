/**
 * 画布导航小窗（Minimap）
 * 轻量小窗 + 点击展开全屏导航（左侧鸟瞰图 / 右侧节点列表）。
 */

import React, {
    useMemo,
    useCallback,
    useRef,
    useState,
    useEffect,
    useLayoutEffect,
} from 'react';
import { createPortal } from 'react-dom';
import { useStudioSidebarTheme } from '../../app/studioShell/studioSidebarTheme';
import { studioDesignTheme } from '../../app/studioShell/studioDesignThemes';
import { asElementRef } from '../../utils/asElementRef';
import { ArrowUpRight, Maximize2, Minimize2, X, ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { ViewState } from '../../types';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import {
    getCanvasPanning,
    getCanvasZooming,
    getLatestCanvasView,
    isCanvasViewInteracting,
    subscribeCanvasPanning,
    subscribeCanvasView,
    subscribeCanvasViewPanFrame,
    subscribeCanvasMinimapPan,
    subscribeCanvasZoomChrome,
    subscribeCanvasZooming,
} from '../../utils/canvasDragState';
import {
    buildNavigatorNodeSections,
    buildNavigatorGalleryEntries,
    getCanvasNodeDisplayLabel,
    getCanvasNodeTypeTag,
    getCollapsedGroupDisplayLabel,
    getNavigatorMinimapNodes,
    getNavigatorStackGroupIdFromMinimapId,
    matchNavigatorNodeText,
    subsequenceMatch,
} from '../../utils/canvasMinimapUtils';
import { getMinimapNodeFillOutside } from '../../utils/denseMediaOverview';
import { createMinimapProjection, getMinimapContentBounds, minimapMaskPath } from '../../utils/canvasMinimapGeometry';
import { getPinColor, parseColorPins } from '../../utils/canvasColorPins';
import { useCanvasPinFilteredGroupId } from '../../stores/canvasPinStore';
import { CanvasNavigatorStatsBar } from './CanvasNavigatorStatsBar';
import { CanvasNavigatorNodeGallery, NavigatorNodeThumb } from './CanvasNavigatorNodeGallery';
import { CanvasNavigatorGroupGallery } from './CanvasNavigatorGroupGallery';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// 保留工具条宽度，按参考小地图 156:114 的比例取景。
const MINIMAP_WIDTH = 200;
const MINIMAP_HEIGHT = MINIMAP_WIDTH * 114 / 156;
const PADDING = 8;
const OVERLAY_PADDING = 28;
const CONTAINER_RADIUS = 10;
const MIN_NODE_RECT_SIZE = 2.5;
/** 视口框贴鸟瞰内缘时的粘滞带：缩放在阈值附近时避免左右/上下边在「贴边 ↔ 离边」间闪抖 */
const VIEWPORT_EDGE_STICK_PX = 1.25;

type MinimapViewportRect = { x: number; y: number; width: number; height: number };

function isPointInRect(
    px: number,
    py: number,
    rect: { x: number; y: number; width: number; height: number },
    pad = 4,
): boolean {
    return (
        px >= rect.x - pad &&
        px <= rect.x + rect.width + pad &&
        py >= rect.y - pad &&
        py <= rect.y + rect.height + pad
    );
}

/**
 * 像素对齐视口框。亚像素 SVG 描边在缩放时（尤其 30–50% 视口贴近鸟瞰内缘）
 * 会因抗锯齿在相邻像素间闪抖；小窗上 1px 步进不可见，取整更稳。
 */
function snapViewportRectForDom(
    rect: { x: number; y: number; width: number; height: number },
    prev?: { x: number; y: number; width: number; height: number } | null,
): MinimapViewportRect {
    let x = Math.round(rect.x);
    let y = Math.round(rect.y);
    let w = Math.max(1, Math.round(rect.width));
    let h = Math.max(1, Math.round(rect.height));
    // 原始值在 n.5 附近来回时，Math.round 会 1px 闪；贴近上一帧则粘住
    if (prev) {
        const stick = 0.6;
        if (Math.abs(x - prev.x) === 1 && Math.abs(rect.x - prev.x) < stick) x = prev.x;
        if (Math.abs(y - prev.y) === 1 && Math.abs(rect.y - prev.y) < stick) y = prev.y;
        if (Math.abs(w - prev.width) === 1 && Math.abs(rect.width - prev.width) < stick) {
            w = prev.width;
        }
        if (Math.abs(h - prev.height) === 1 && Math.abs(rect.height - prev.height) < stick) {
            h = prev.height;
        }
    }
    return { x, y, width: w, height: h };
}

function readPrevViewportRect(el: Element): MinimapViewportRect | null {
    const raw = (el as HTMLElement).dataset?.vpRect;
    if (!raw) return null;
    const parts = raw.split(',');
    if (parts.length !== 4) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const width = Number(parts[2]);
    const height = Number(parts[3]);
    if (![x, y, width, height].every(Number.isFinite)) return null;
    return { x, y, width, height };
}

function applyViewportRectDom(
    el: SVGRectElement | null,
    rect: { x: number; y: number; width: number; height: number },
    smooth = false,
): void {
    if (!el) return;
    const next = smooth
        ? {
            x: rect.x,
            y: rect.y,
            width: Math.max(1, rect.width),
            height: Math.max(1, rect.height),
        }
        : snapViewportRectForDom(rect, readPrevViewportRect(el));
    const key = smooth
        ? `${next.x.toFixed(2)},${next.y.toFixed(2)},${next.width.toFixed(2)},${next.height.toFixed(2)}`
        : `${next.x},${next.y},${next.width},${next.height}`;
    if (el.dataset.vpRect === key) return;
    el.dataset.vpRect = key;
    el.setAttribute('x', String(next.x));
    el.setAttribute('y', String(next.y));
    el.setAttribute('width', String(next.width));
    el.setAttribute('height', String(next.height));
}

interface MinimapProjection {
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
    worldW: number;
    worldH: number;
    toMinimapX: (worldX: number) => number;
    toMinimapY: (worldY: number) => number;
    toWorldX: (minimapX: number) => number;
    toWorldY: (minimapY: number) => number;
    width: number;
    height: number;
    scale: number;
    offsetX: number;
    offsetY: number;
}

/** 在已绘制的投影空间里算视口框，避免平移时每帧重算世界尺度导致色块与白框错位跳帧 */
function viewportRectFromProjection(
    projection: MinimapProjection,
    activeView: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    minSize = 4,
): MinimapViewportRect {
    const z = Number.isFinite(activeView.zoom) && activeView.zoom > 0 ? activeView.zoom : 1;
    const left = -activeView.x / z;
    const top = -activeView.y / z;
    const right = left + viewportWidth / z;
    const bottom = top + viewportHeight / z;
    const x1 = projection.toMinimapX(left);
    const y1 = projection.toMinimapY(top);
    const x2 = projection.toMinimapX(right);
    const y2 = projection.toMinimapY(bottom);
    return {
        x: x1,
        y: y1,
        width: Math.max(minSize, x2 - x1),
        height: Math.max(minSize, y2 - y1),
    };
}

/** 白框描边裁进导航窗内缘：真实视口可大于内容鸟瞰，但线不得画出窗外。
 * 贴边用粘滞带：30–50% 缩放时视口常贴着内缘，硬 Math.max/min 会在阈值两侧来回切，左/上边抖。 */
function clipViewportRectToMap(
    rect: MinimapViewportRect,
    mapWidth: number,
    mapHeight: number,
    padding: number,
): MinimapViewportRect {
    const left = padding;
    const top = padding;
    const right = mapWidth - padding;
    const bottom = mapHeight - padding;
    const stick = VIEWPORT_EDGE_STICK_PX;
    const rawX2 = rect.x + rect.width;
    const rawY2 = rect.y + rect.height;
    const x1 = rect.x <= left + stick ? left : rect.x;
    const y1 = rect.y <= top + stick ? top : rect.y;
    const x2 = rawX2 >= right - stick ? right : Math.min(right, rawX2);
    const y2 = rawY2 >= bottom - stick ? bottom : Math.min(bottom, rawY2);
    if (x2 - x1 < 1 || y2 - y1 < 1) {
        // 与鸟瞰无交集时贴满内缘，表示视口已完全离开当前内容
        return {
            x: left,
            y: top,
            width: Math.max(4, right - left),
            height: Math.max(4, bottom - top),
        };
    }
    return {
        x: x1,
        y: y1,
        width: Math.max(4, x2 - x1),
        height: Math.max(4, y2 - y1),
    };
}

function applyViewportFrameDom(
    el: SVGRectElement | null,
    trueRect: MinimapViewportRect,
    mapWidth: number,
    mapHeight: number,
    padding: number,
    smooth = false,
): void {
    applyViewportRectDom(el, clipViewportRectToMap(trueRect, mapWidth, mapHeight, padding), smooth);
}

function applyMinimapProjectionDom(
    canvas: HTMLCanvasElement | null,
    frame: SVGRectElement | null,
    mask: SVGPathElement | null,
    base: MinimapProjection,
    projection: MinimapProjection,
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
) {
    if (canvas) {
        const scale = projection.scale / base.scale;
        canvas.style.transform = `matrix(${scale},0,0,${scale},${projection.offsetX - base.offsetX * scale},${projection.offsetY - base.offsetY * scale})`;
    }
    const rect = viewportRectFromProjection(projection, view, viewportWidth, viewportHeight, 0);
    applyViewportRectDom(frame, rect, true);
    const path = minimapMaskPath(projection.width, projection.height, rect);
    if (mask?.getAttribute('d') !== path) mask?.setAttribute('d', path);
}

interface MinimapSvgProps {
    width: number;
    height: number;
    projection: MinimapProjection;
    nodes: CanvasNode[];
    viewportRect: MinimapViewportRect;
    viewportRectRef?: React.RefObject<SVGRectElement | null>;
    highlightedNodeId?: string | null;
    showViewport?: boolean;
    /** false：只画视口描边（色块由另一层绘制） */
    paintNodes?: boolean;
    isDark: boolean;
    padding?: number;
    canvasRef?: React.RefObject<HTMLCanvasElement>;
    maskRef?: React.RefObject<SVGPathElement>;
}

function paintMinimapNodes(
    target: HTMLCanvasElement,
    nodes: CanvasNode[],
    projection: MinimapProjection,
    width: number,
    height: number,
    padding: number,
    dpr: number,
    isDark: boolean,
    highlightedNodeId: string | null,
    nodeHighlightStroke: string,
    pinFilter: { ids: Set<string>; hex: string } | null,
    presetFill: string | undefined,
): void {
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { toMinimapX, toMinimapY } = projection;
    const seen = new Set<string>();
    let hiRect: { x: number; y: number; w: number; h: number } | null = null;

    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n || seen.has(n.id)) continue;
        seen.add(n.id);

        const nw = n.width || 200;
        const nh = n.height || 120;
        const x1 = toMinimapX(n.x);
        const y1 = toMinimapY(n.y);
        const x2 = toMinimapX(n.x + nw);
        const y2 = toMinimapY(n.y + nh);
        // 【幽灵色条剔除】折叠组卡片矩形整体在投影区外时（collapsedX/Y 明显偏离成员包围盒，
        // 或收纳卡固定尺寸偏大），旧 clamp 会把起点钳到内缘但宽度仍为整卡 → 地图边缘出现
        // 本不该有的色块条。完全在投影区外的矩形直接跳过。
        const leftEdge = Math.min(x1, x2);
        const rightEdge = Math.max(x1, x2);
        const topEdge = Math.min(y1, y2);
        const bottomEdge = Math.max(y1, y2);
        if (rightEdge <= padding || leftEdge >= width - padding || bottomEdge <= padding || topEdge >= height - padding) {
            continue;
        }
        const x = Math.max(padding, Math.min(width - padding, x1));
        const y = Math.max(padding, Math.min(height - padding, y1));
        const rw = Math.max(MIN_NODE_RECT_SIZE, Math.abs(x2 - x1));
        const rh = Math.max(MIN_NODE_RECT_SIZE, Math.abs(y2 - y1));

        ctx.fillStyle = pinFilter?.ids.has(n.id)
            ? pinFilter.hex
            : presetFill ?? getMinimapNodeFillOutside(n.type, isDark);
        ctx.fillRect(x, y, rw, rh);
        if (pinFilter?.ids.has(n.id)) {
            ctx.strokeStyle = pinFilter.hex;
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, rw - 1), Math.max(0, rh - 1));
        }
        if (highlightedNodeId && n.id === highlightedNodeId) {
            hiRect = { x, y, w: rw, h: rh };
        }
    }

    if (hiRect) {
        ctx.strokeStyle = nodeHighlightStroke;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
            hiRect.x + 0.75,
            hiRect.y + 0.75,
            Math.max(0, hiRect.w - 1.5),
            Math.max(0, hiRect.h - 1.5),
        );
    }
}

/**
 * 节点变化时绘制一次位图；紧凑态平移只变换整层，遮罩和描边由 DOM 同步。
 */
function MinimapSvg({
    width,
    height,
    projection,
    nodes,
    viewportRect,
    viewportRectRef,
    highlightedNodeId = null,
    showViewport = true,
    paintNodes = true,
    isDark,
    padding = PADDING,
    canvasRef: externalCanvasRef,
    maskRef,
}: MinimapSvgProps) {
    useUiLanguage();
    const ownCanvasRef = useRef<HTMLCanvasElement>(null);
    const canvasRef = externalCanvasRef ?? ownCanvasRef;
    const preset = studioDesignTheme(useStudioSidebarTheme().mode);
    const presetFill = preset ? `${preset.borderStrong}99` : undefined;
    const viewportStroke = maskRef
        ? (isDark ? 'rgba(255,255,255,0.5)' : 'rgba(82,82,91,0.6)')
        : `var(--studio-design-accent, ${isDark ? 'rgba(255,255,255,0.5)' : 'rgba(82,82,91,0.5)'})`;
    const nodeHighlightStroke = preset?.accent ?? (isDark ? 'rgba(250, 250, 250, 0.95)' : 'rgba(39, 39, 42, 0.85)');
    const filteredGroupId = useCanvasPinFilteredGroupId();
    const pinFilter = useMemo(() => {
        if (!filteredGroupId) return null;
        const color = getPinColor(filteredGroupId);
        if (!color) return null;
        const ids = new Set<string>();
        for (const item of nodes) {
            if (parseColorPins(item).includes(filteredGroupId)) ids.add(item.id);
        }
        if (!ids.size) return null;
        return { ids, hex: color.hex };
    }, [filteredGroupId, nodes]);

    useLayoutEffect(() => {
        if (!paintNodes || width <= 0 || height <= 0) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0
            ? Math.min(window.devicePixelRatio, 2)
            : 1;
        const bw = Math.max(1, Math.round(width * dpr));
        const bh = Math.max(1, Math.round(height * dpr));
        if (canvas.width !== bw) canvas.width = bw;
        if (canvas.height !== bh) canvas.height = bh;
        paintMinimapNodes(
            canvas,
            nodes,
            projection,
            width,
            height,
            padding,
            dpr,
            isDark,
            highlightedNodeId,
            nodeHighlightStroke,
            pinFilter,
            presetFill,
        );
    }, [
        nodes,
        projection,
        width,
        height,
        padding,
        isDark,
        paintNodes,
        highlightedNodeId,
        nodeHighlightStroke,
        pinFilter,
        presetFill,
    ]);

    // 视口框改为非受控：交互热路径 DOM 直写后，若再由 React 写 x/y 会来回覆盖 → 缩放抖动
    useLayoutEffect(() => {
        if (!showViewport || maskRef) return;
        if (getCanvasZooming() || getCanvasPanning()) return;
        applyViewportFrameDom(
            viewportRectRef?.current ?? null,
            viewportRect,
            width,
            height,
            padding,
        );
    }, [viewportRect, viewportRectRef, showViewport, width, height, padding, maskRef]);

    return (
        <>
            {paintNodes && (
                <canvas
                    ref={canvasRef}
                    data-canvas-minimap-nodes="true"
                    width={width}
                    height={height}
                    style={{
                        display: 'block',
                        width,
                        height,
                        pointerEvents: 'none',
                        transformOrigin: '0 0',
                    }}
                />
            )}
            {showViewport && (
                <svg
                    width={width}
                    height={height}
                    style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        display: 'block',
                        overflow: 'hidden',
                        pointerEvents: 'none',
                    }}
                >
                    {maskRef && <path ref={maskRef} fill={isDark ? 'rgba(24,24,27,0.4)' : 'rgba(244,244,245,0.4)'} fillRule="evenodd" />}
                    <rect
                        ref={asElementRef(viewportRectRef)}
                        data-canvas-minimap-viewport="true"
                        fill="none"
                        stroke={viewportStroke}
                        strokeWidth={1}
                    />
                </svg>
            )}
        </>
    );
}

interface CanvasMinimapProps {
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    nodes: CanvasNode[];
    connections?: Connection[];
    groups?: NodeGroup[];
    onViewChange: (view: ViewState) => void;
    /** 导航拖视口起手：外层应进入 pan 轻路径（勿每帧 setView） */
    onViewDragStart?: () => void;
    /** 导航拖视口松手：外层提交最终 view 并结束 pan */
    onViewDragEnd?: () => void;
    onNodeFocus?: (node: CanvasNode) => void;
    onGroupFocus?: (group: NodeGroup) => void;
    isDark?: boolean;
    className?: string;
    /**
     * 左下坞：与素材库视口条同容器时传入。
     * - minimap：叠在素材库上方
     * - stats：排在素材库左侧
     */
    dockAccessory?: React.ReactNode;
    /** 由外层 fixed 左下坞托管定位（不再 absolute 右下角） */
    docked?: boolean;
}

type CompactNavigatorMode = 'minimap' | 'stats';

export function CanvasMinimap({
    view,
    viewportWidth,
    viewportHeight,
    nodes,
    connections = [],
    groups = [],
    onViewChange,
    onViewDragStart,
    onViewDragEnd,
    onNodeFocus,
    onGroupFocus,
    isDark = true,
    className = '',
    dockAccessory,
    docked = false,
}: CanvasMinimapProps) {
    useUiLanguage();
    const containerRef = useRef<HTMLDivElement>(null);
    const minimapSurfaceRef = useRef<HTMLDivElement>(null);
    const dockBarRef = useRef<HTMLDivElement>(null);
    /** 左下坞时小窗宽度跟缩放条走，右缘对齐且不超出 */
    const [compactMapWidth, setCompactMapWidth] = useState(MINIMAP_WIDTH);
    const compactMapWidthRef = useRef(MINIMAP_WIDTH);
    compactMapWidthRef.current = compactMapWidth;
    const compactMapHeight = compactMapWidth * 114 / 156;
    const compactMapHeightRef = useRef(compactMapHeight);
    compactMapHeightRef.current = compactMapHeight;
    const compactCanvasRef = useRef<HTMLCanvasElement>(null);
    const compactMaskRef = useRef<SVGPathElement>(null);
    const compactViewProjectionRef = useRef<MinimapProjection | null>(null);
    const overlayMapRef = useRef<HTMLDivElement>(null);
    const overlayDialogRef = useRef<HTMLDialogElement>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
    const overlayMaskRef = useRef<SVGPathElement>(null);
    const overlayViewProjectionRef = useRef<MinimapProjection | null>(null);
    const viewportRectRef = useRef<SVGRectElement | null>(null);
    const overlayViewportRectRef = useRef<SVGRectElement | null>(null);
    const compactDragProjectionRef = useRef<MinimapProjection | null>(null);
    /** 与当前已绘制节点层对齐的投影；平移热路径只动视口，不重算 bounds */
    const compactProjectionLiveRef = useRef<MinimapProjection | null>(null);
    const overlayProjectionLiveRef = useRef<MinimapProjection | null>(null);

    const isDraggingRef = useRef(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const isExpandedRef = useRef(false);
    isExpandedRef.current = isExpanded;
    const [compactMode, setCompactMode] = useState<CompactNavigatorMode>('minimap');
    const [showNodeGallery, setShowNodeGallery] = useState(false);
    const [showGroupGallery, setShowGroupGallery] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
    const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null);
    const [overlayMapSize, setOverlayMapSize] = useState({ width: 640, height: 480 });
    /** 展开态 overlay 实际尺寸缓存：ResizeObserver 更新，pan-frame 热路径不再逐帧读 clientWidth */
    const overlayMapSizeRef = useRef(overlayMapSize);
    overlayMapSizeRef.current = overlayMapSize;
    const overlayGestureRef = useRef<{
        pointerId: number; clientX: number; clientY: number; view: ViewState;
        projection: MinimapProjection; node: CanvasNode | null; moved: boolean; worldX: number; worldY: number;
    } | null>(null);
    const overlayClickRef = useRef<typeof overlayGestureRef.current>(null);
    /** 拖动手势内缓存容器矩形，避免每帧 getBoundingClientRect 强迫 layout */
    const dragContainerRectRef = useRef<DOMRect | null>(null);
    const compactDragStartRef = useRef<{ clientX: number; clientY: number; view: ViewState } | null>(null);

    useLayoutEffect(() => {
        if (!docked) {
            setCompactMapWidth((prev) => (prev === MINIMAP_WIDTH ? prev : MINIMAP_WIDTH));
            return;
        }
        const el = dockBarRef.current;
        if (!el) return;
        const apply = () => {
            const next = el.getBoundingClientRect().width;
            if (next <= 0) return;
            setCompactMapWidth((prev) => (Math.abs(prev - next) < 0.5 ? prev : next));
        };
        apply();
        const observer = new ResizeObserver(apply);
        observer.observe(el);
        return () => observer.disconnect();
    }, [docked, compactMode]);

    const viewRef = useRef(view);
    // 拖动中 props.view 不会跟手更新；勿用滞后 props 覆盖 gesture 坐标
    if (!isDraggingRef.current && !getCanvasPanning() && !getCanvasZooming()) {
        viewRef.current = view;
    }
    const pendingViewRef = useRef<ViewState | null>(null);
    const viewCommitRafRef = useRef<number | null>(null);
    const minimapNodes = useMemo(
        () => getNavigatorMinimapNodes(nodes, groups),
        [nodes, groups],
    );
    const compactContentBounds = useMemo(() => getMinimapContentBounds(minimapNodes), [minimapNodes]);
    const compactContentBoundsRef = useRef(compactContentBounds);
    compactContentBoundsRef.current = compactContentBounds;
    const galleryEntryCount = useMemo(
        () => buildNavigatorGalleryEntries(nodes, groups).length,
        [nodes, groups],
    );
    const minimapNodesRef = useRef(minimapNodes);
    minimapNodesRef.current = minimapNodes;
    const viewportWidthRef = useRef(viewportWidth);
    viewportWidthRef.current = viewportWidth;
    const viewportHeightRef = useRef(viewportHeight);
    viewportHeightRef.current = viewportHeight;

    const [liveView, setLiveView] = useState<ViewState>(() => {
        const latest = getLatestCanvasView();
        // 打开项目后小窗首帧优先跟 props.view，避免短暂停在旧全览
        if (
            Number.isFinite(view.zoom) &&
            (Math.abs(view.x - latest.x) > 0.5 ||
                Math.abs(view.y - latest.y) > 0.5 ||
                Math.abs(view.zoom - latest.zoom) > 0.0001)
        ) {
            return { x: view.x, y: view.y, zoom: view.zoom };
        }
        return latest;
    });

    useLayoutEffect(() => {
        // 缩放/平移中 props.view 会经 startTransition 滞后到达；勿据此改 liveView，否则投影重算 + 框抖动
        if (getCanvasPanning() || getCanvasZooming() || isDraggingRef.current) return;
        setLiveView(view);
    }, [view.x, view.y, view.zoom]);

    const syncCompactViewport = useCallback((nextView: ViewState) => {
        const base = compactProjectionLiveRef.current;
        if (!base) return;
        const width = compactMapWidthRef.current, height = compactMapHeightRef.current;
        const projection = createMinimapProjection(
            compactContentBoundsRef.current, width, height, 5, nextView,
            viewportWidthRef.current, viewportHeightRef.current,
        );
        compactViewProjectionRef.current = projection;
        applyMinimapProjectionDom(compactCanvasRef.current, viewportRectRef.current, compactMaskRef.current,
            base, projection, nextView, viewportWidthRef.current, viewportHeightRef.current);
    }, []);

    const syncOverlayViewport = useCallback((nextView: ViewState) => {
        const base = overlayProjectionLiveRef.current;
        if (!base || !isExpandedRef.current) return;
        const { width, height } = overlayMapSizeRef.current;
        const projection = createMinimapProjection(compactContentBoundsRef.current, width, height, OVERLAY_PADDING,
            nextView, viewportWidthRef.current, viewportHeightRef.current);
        overlayViewProjectionRef.current = projection;
        applyMinimapProjectionDom(overlayCanvasRef.current, overlayViewportRectRef.current, overlayMaskRef.current,
            base, projection, nextView, viewportWidthRef.current, viewportHeightRef.current);
    }, []);

    useEffect(() => {
        // 与画布同帧更新位图变换、视口和遮罩；节点包围盒只在节点变化时计算。
        const applyInteractingViewport = (nextView: ViewState) => {
            viewRef.current = nextView;
            syncCompactViewport(nextView);
            syncOverlayViewport(nextView);
        };

        // 跟手帧只写 DOM。松手 flush 仍走 panFrame，生产区不在这条热路径上。
        const unsubMinimapPan = subscribeCanvasMinimapPan(applyInteractingViewport);
        const unsubZoomChrome = subscribeCanvasZoomChrome(applyInteractingViewport);
        const unsubPanFrame = subscribeCanvasViewPanFrame(applyInteractingViewport);

        const unsubView = subscribeCanvasView((nextView) => {
            // 平移帧已由 panFrame 处理；此处覆盖缩放 / 其他 interacting / 空闲 setState
            if (getCanvasPanning()) return;
            const interacting = getCanvasZooming() || isCanvasViewInteracting();
            if (interacting) {
                applyInteractingViewport(nextView);
                return;
            }
            setLiveView({ x: nextView.x, y: nextView.y, zoom: nextView.zoom });
        });

        const settleLiveView = () => {
            setLiveView(getLatestCanvasView());
        };

        const unsubPan = subscribeCanvasPanning((panning) => {
            if (!panning) settleLiveView();
        });
        const unsubZoom = subscribeCanvasZooming((zooming) => {
            if (!zooming) settleLiveView();
        });

        return () => {
            unsubMinimapPan();
            unsubZoomChrome();
            unsubPanFrame();
            unsubView();
            unsubPan();
            unsubZoom();
        };
    }, [syncCompactViewport, syncOverlayViewport]);

    const activeView = liveView;
    const compactProjection = useMemo(
        () => createMinimapProjection(compactContentBounds, compactMapWidth, compactMapHeight),
        [compactContentBounds, compactMapWidth, compactMapHeight],
    );

    const viewportRect = useMemo(
        () => viewportRectFromProjection(
            compactProjection,
            activeView,
            viewportWidth,
            viewportHeight,
        ),
        [compactProjection, activeView, viewportWidth, viewportHeight],
    );

    const scheduleViewChange = useCallback(
        (
            nextView: ViewState,
            immediate = false,
            _mapWidth = MINIMAP_WIDTH,
            _mapHeight = MINIMAP_HEIGHT,
            _padding = PADDING,
        ) => {
            pendingViewRef.current = nextView;
            viewRef.current = nextView;
            const vw = viewportWidthRef.current;
            const vh = viewportHeightRef.current;
            const dragging = isDraggingRef.current;
            syncCompactViewport(nextView);
            syncOverlayViewport(nextView);
            // 拖动中同步写主画布 transform（与画布平移一致），勿再套一层 rAF 延迟
            if (dragging || immediate) {
                if (viewCommitRafRef.current != null) {
                    window.cancelAnimationFrame(viewCommitRafRef.current);
                    viewCommitRafRef.current = null;
                }
                pendingViewRef.current = null;
                onViewChange(nextView);
                return;
            }
            if (viewCommitRafRef.current != null) return;
            viewCommitRafRef.current = window.requestAnimationFrame(() => {
                viewCommitRafRef.current = null;
                const pending = pendingViewRef.current;
                pendingViewRef.current = null;
                if (!pending) return;
                onViewChange(pending);
            });
        },
        [onViewChange, syncCompactViewport, syncOverlayViewport],
    );

    const beginMinimapViewDrag = useCallback(() => {
        if (isDraggingRef.current) return;
        isDraggingRef.current = true;
        onViewDragStart?.();
        // 不用 setState：避免拖动起手再渲染一次小窗/投影
        const surface = minimapSurfaceRef.current;
        if (surface) surface.style.cursor = 'grabbing';
        const overlay = overlayMapRef.current;
        if (overlay) overlay.style.cursor = 'grabbing';
    }, [onViewDragStart]);

    const endMinimapViewDrag = useCallback(() => {
        if (!isDraggingRef.current) return;
        isDraggingRef.current = false;
        dragContainerRectRef.current = null;
        compactDragStartRef.current = null;
        if (viewCommitRafRef.current != null) {
            window.cancelAnimationFrame(viewCommitRafRef.current);
            viewCommitRafRef.current = null;
        }
        const pending = pendingViewRef.current ?? viewRef.current;
        pendingViewRef.current = null;
        syncCompactViewport(pending);
        compactDragProjectionRef.current = null;
        onViewChange(pending);
        // 松手提交最终相机，节点位图继续复用。
        setLiveView({ x: pending.x, y: pending.y, zoom: pending.zoom });
        const surface = minimapSurfaceRef.current;
        if (surface) surface.style.cursor = '';
        const overlay = overlayMapRef.current;
        if (overlay) overlay.style.cursor = 'grab';
        onViewDragEnd?.();
    }, [onViewChange, onViewDragEnd, syncCompactViewport]);

    const onViewDragEndRef = useRef(onViewDragEnd);
    onViewDragEndRef.current = onViewDragEnd;
    useEffect(() => {
        return () => {
            if (viewCommitRafRef.current != null) {
                window.cancelAnimationFrame(viewCommitRafRef.current);
            }
            if (isDraggingRef.current) {
                isDraggingRef.current = false;
                onViewDragEndRef.current?.();
            }
        };
    }, []);

    useEffect(() => {
        if (!isExpanded) return;
        const el = overlayMapRef.current;
        if (!el) return;
        const update = () => {
            const w = el.clientWidth;
            const h = el.clientHeight;
            if (w > 0 && h > 0) {
                const nextSize = { width: w, height: h };
                overlayMapSizeRef.current = nextSize;
                setOverlayMapSize(nextSize);
            }
        };
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, [isExpanded, viewportWidth, viewportHeight]);

    const makePointerHandlers = useCallback(
        (
            getContainer: () => HTMLDivElement | null,
            projection: MinimapProjection,
        ) => {
            const handlePointerDown = (e: React.PointerEvent) => {
                if (e.button !== 0 || isDraggingRef.current) return;
                e.preventDefault();
                e.stopPropagation();
                const container = getContainer();
                if (!container) return;
                // Freeze this gesture's coordinate system. Recomputing the map
                // projection after every pan frame makes speed depend on pointer
                // event frequency and causes the familiar "runaway" drag.
                const currentProjection = compactViewProjectionRef.current ?? projection;
                compactDragProjectionRef.current = currentProjection;
                const rect = container.getBoundingClientRect();
                dragContainerRectRef.current = rect;
                beginMinimapViewDrag();
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;
                const wx = currentProjection.toWorldX(mx);
                const wy = currentProjection.toWorldY(my);
                const v = viewRef.current;
                const rectInMap = viewportRectFromProjection(currentProjection, v, viewportWidth, viewportHeight, 0);
                if (!isPointInRect(mx, my, rectInMap, 0)) {
                    scheduleViewChange({ ...v, x: viewportWidth / 2 - wx * v.zoom, y: viewportHeight / 2 - wy * v.zoom }, true);
                }
                compactDragStartRef.current = { clientX: e.clientX, clientY: e.clientY, view: viewRef.current };
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            };

            const handlePointerMove = (e: React.PointerEvent) => {
                if (!isDraggingRef.current) return;
                const container = getContainer();
                if (!container) return;
                const gestureProjection = compactDragProjectionRef.current ?? projection;
                const start = compactDragStartRef.current;
                if (!start) return;
                const v = start.view;
                scheduleViewChange(
                    {
                        ...v,
                        x: v.x - (e.clientX - start.clientX) / gestureProjection.scale * v.zoom,
                        y: v.y - (e.clientY - start.clientY) / gestureProjection.scale * v.zoom,
                    },
                    false,
                    gestureProjection.width,
                    gestureProjection.height,
                );
            };

            const handlePointerUp = (e: React.PointerEvent) => {
                if ((e.currentTarget as HTMLElement).hasPointerCapture?.(e.pointerId)) {
                    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
                }
                // 投影冻结交由 endMinimapViewDrag 在最终一帧用完后再清
                endMinimapViewDrag();
            };

            return { handlePointerDown, handlePointerMove, handlePointerUp };
        },
        [viewportWidth, viewportHeight, scheduleViewChange, beginMinimapViewDrag, endMinimapViewDrag],
    );

    const compactHandlers = makePointerHandlers(
        () => minimapSurfaceRef.current,
        compactProjection,
    );

    const panelBg = `var(--design-surface, ${isDark ? '#18181b' : '#f4f4f5'})`;
    const panelBorder = `var(--design-line, ${isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(63, 63, 70, 0.18)'})`;
    const navigatorShellClass = isDark
        ? 'border-zinc-700/50 bg-zinc-900/82 shadow-[0_24px_80px_rgba(0,0,0,0.55)]'
        : 'border-zinc-200/80 bg-white/88 shadow-[0_24px_80px_rgba(0,0,0,0.18)]';
    const navigatorMapClass = isDark ? 'bg-[#141416]/92' : 'bg-zinc-100/95';
    const navigatorAsideClass = isDark
        ? 'border-zinc-700/45 bg-[#1e1e22]/88'
        : 'border-zinc-200/80 bg-zinc-50/95';
    const navigatorControlBtnClass = isDark
        ? 'border-white/12 bg-black/50 text-zinc-200 backdrop-blur-md hover:bg-black/65'
        : 'border-zinc-300/80 bg-white/75 text-zinc-600 backdrop-blur-md hover:bg-white/95';

    const handleOpenExpanded = useCallback(() => {
        setIsExpanded(true);
    }, []);

    const handleExpandClick = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        handleOpenExpanded();
    }, [handleOpenExpanded]);

    const handleCloseExpanded = useCallback(() => {
        overlayGestureRef.current = null;
        overlayClickRef.current = null;
        endMinimapViewDrag();
        setIsExpanded(false);
        setSearchQuery('');
        setHighlightedNodeId(null);
    }, [endMinimapViewDrag]);

    useLayoutEffect(() => {
        if (!isExpanded) return;
        const previousFocus = document.activeElement as HTMLElement | null;
        overlayDialogRef.current?.focus({ preventScroll: true });
        return () => { if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
    }, [isExpanded]);

    const handleOpenStatsMode = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setCompactMode('stats');
        setShowNodeGallery(false);
        setShowGroupGallery(false);
    }, []);

    const handleBackToMinimap = useCallback(() => {
        setCompactMode('minimap');
        setShowNodeGallery(false);
        setShowGroupGallery(false);
    }, []);

    const handleToggleNodeGallery = useCallback(() => {
        setShowGroupGallery(false);
        setShowNodeGallery((prev) => !prev);
    }, []);

    const handleToggleGroupGallery = useCallback(() => {
        setShowNodeGallery(false);
        setShowGroupGallery((prev) => !prev);
    }, []);

    const handleCloseNodeGallery = useCallback(() => {
        setShowNodeGallery(false);
    }, []);

    const handleCloseGroupGallery = useCallback(() => {
        setShowGroupGallery(false);
    }, []);

    const navigatorGroupCount = useMemo(
        () => groups.filter((g) => g.nodeIds?.length).length,
        [groups],
    );

    useEffect(() => {
        const isEditableKeyboardTarget = (target: EventTarget | null): boolean => {
            if (!target || !(target instanceof HTMLElement)) return false;
            const tag = target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
            if (target.isContentEditable) return true;
            return Boolean(target.closest('[contenteditable="true"]'));
        };

        const onKeyDown = (e: KeyboardEvent) => {
            if (e.repeat || e.isComposing || e.keyCode === 229) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (document.body.dataset.director3dControl === '1') return;
            if (document.querySelector('[data-director3d-workbench]')) return;
            if (isEditableKeyboardTarget(e.target)) return;

            if (e.key === 'Escape') {
                if (isDraggingRef.current) endMinimapViewDrag();
                if (!isExpandedRef.current) return;
                e.preventDefault();
                handleCloseExpanded();
                return;
            }

            if (e.key === 't' || e.key === 'T') {
                e.preventDefault();
                e.stopPropagation();
                if (isExpandedRef.current) {
                    handleCloseExpanded();
                } else {
                    handleOpenExpanded();
                }
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleCloseExpanded, handleOpenExpanded, endMinimapViewDrag]);

    const nodeSectionsResult = useMemo(
        () => buildNavigatorNodeSections(nodes, groups),
        [nodes, groups],
    );

    const filteredList = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const matchNode = (n: CanvasNode) => matchNavigatorNodeText(n, q);
        const matchCollapsedSection = (section: (typeof nodeSectionsResult.groups)[number]) => {
            if (!q) return true;
            if (subsequenceMatch(section.name, q)) return true;
            return (section.collapsedMemberNodes ?? []).some(matchNode);
        };

        return {
            groups: nodeSectionsResult.groups
                .map((section) => ({
                    ...section,
                    nodes: section.isCollapsed ? [] : section.nodes.filter(matchNode),
                }))
                .filter((section) =>
                    section.isCollapsed ? matchCollapsedSection(section) : section.nodes.length > 0,
                ),
            ungroupedNodes: nodeSectionsResult.ungroupedNodes.filter(matchNode),
        };
    }, [nodeSectionsResult, searchQuery]);

    const toggleSection = useCallback((sectionId: string) => {
        setCollapsedSections((prev) => {
            const next = new Set(prev);
            if (next.has(sectionId)) next.delete(sectionId);
            else next.add(sectionId);
            return next;
        });
    }, []);

    const handleGroupItemClick = useCallback(
        (group: NodeGroup) => {
            setHighlightedNodeId(`__nav_stack__:${group.id}`);
            onGroupFocus?.(group);
            handleCloseExpanded();
        },
        [onGroupFocus, handleCloseExpanded],
    );

    const handleNodeItemClick = useCallback(
        (node: CanvasNode) => {
            setHighlightedNodeId(node.id);
            onNodeFocus?.(node);
            handleCloseExpanded();
        },
        [onNodeFocus, handleCloseExpanded],
    );

    const renderNodeListItem = (node: CanvasNode) => {
        const selected = highlightedNodeId === node.id;
        return (
            <button
                key={node.id}
                data-navigator-node-id={node.id}
                type="button"
                className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                    selected
                        ? isDark
                            ? 'bg-zinc-100/12 text-zinc-50 ring-1 ring-zinc-500/50'
                            : 'bg-zinc-900/8 text-zinc-900 ring-1 ring-zinc-400/60'
                        : isDark
                          ? 'text-zinc-200 hover:bg-zinc-800/80'
                          : 'text-zinc-700 hover:bg-zinc-100'
                }`}
                onClick={() => handleNodeItemClick(node)}
                title={getCanvasNodeDisplayLabel(node)}
            >
                <div
                    className={`h-8 w-8 shrink-0 overflow-hidden rounded-md ${
                        isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                    }`}
                >
                    <NavigatorNodeThumb node={node} className="h-full w-full" />
                </div>
                <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] leading-tight ${
                        isDark ? 'border-zinc-600 text-zinc-400' : 'border-zinc-300 text-zinc-500'
                    }`}
                >
                    {getCanvasNodeTypeTag(node)}
                </span>
                <span className="min-w-0 flex-1 truncate">{getCanvasNodeDisplayLabel(node)}</span>
            </button>
        );
    };

    const overlayMapWidth = overlayMapSize.width;
    const overlayMapHeight = overlayMapSize.height;
    const overlayProjection = useMemo(
        () => createMinimapProjection(compactContentBounds, overlayMapWidth, overlayMapHeight, OVERLAY_PADDING),
        [compactContentBounds, overlayMapWidth, overlayMapHeight],
    );
    const overlayViewport = viewportRectFromProjection(overlayProjection, activeView, viewportWidth, viewportHeight, 0);

    useLayoutEffect(() => {
        compactProjectionLiveRef.current = compactProjection;
        overlayProjectionLiveRef.current = overlayProjection;
        const nextView = getCanvasPanning() || getCanvasZooming() || isDraggingRef.current ? viewRef.current : activeView;
        syncCompactViewport(nextView);
        syncOverlayViewport(nextView);
    }, [compactProjection, overlayProjection, activeView, compactMode, isExpanded, viewportWidth, viewportHeight, syncCompactViewport, syncOverlayViewport]);

    const handleOverlayPointerDown = useCallback((e: React.PointerEvent) => {
        if (e.button !== 0 || overlayGestureRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        const projection = overlayViewProjectionRef.current ?? overlayProjection;
        const box = e.currentTarget.getBoundingClientRect();
        const worldX = projection.toWorldX(e.clientX - box.left);
        const worldY = projection.toWorldY(e.clientY - box.top);
        let node: CanvasNode | null = null;
        const items = minimapNodesRef.current;
        for (let i = items.length - 1; i >= 0; i--) {
            const item = items[i];
            if (isPointInRect(worldX, worldY, { x: item.x, y: item.y, width: item.width || 200, height: item.height || 120 }, 0)) {
                node = item;
                break;
            }
        }
        overlayClickRef.current = null;
        overlayGestureRef.current = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY,
            view: viewRef.current, projection, node, moved: false, worldX, worldY };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }, [overlayProjection]);

    const handleOverlayPointerMove = useCallback((e: React.PointerEvent) => {
        const gesture = overlayGestureRef.current;
        if (!gesture || gesture.pointerId !== e.pointerId) return;
        const dx = e.clientX - gesture.clientX, dy = e.clientY - gesture.clientY;
        if (!gesture.moved && Math.hypot(dx, dy) <= 4) return;
        if (!gesture.moved) {
            gesture.moved = true;
            beginMinimapViewDrag();
        }
        const { view: start, projection } = gesture;
        scheduleViewChange({ ...start, x: start.x - dx / projection.scale * start.zoom,
            y: start.y - dy / projection.scale * start.zoom });
    }, [beginMinimapViewDrag, scheduleViewChange]);

    const handleOverlayPointerUp = useCallback((e: React.PointerEvent) => {
        const gesture = overlayGestureRef.current;
        if (!gesture || gesture.pointerId !== e.pointerId) return;
        overlayGestureRef.current = null;
        overlayClickRef.current = !gesture.moved && e.type === 'pointerup' ? gesture : null;
        const target = e.currentTarget as HTMLElement;
        if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
        if (gesture.moved) endMinimapViewDrag();
    }, [endMinimapViewDrag]);

    const handleOverlayClick = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const gesture = overlayClickRef.current;
        overlayClickRef.current = null;
        if (!gesture) return;
        if (gesture.node) {
            const groupId = getNavigatorStackGroupIdFromMinimapId(gesture.node.id);
            const group = groupId ? groups.find(item => item.id === groupId) : null;
            if (group) handleGroupItemClick(group);
            else handleNodeItemClick(gesture.node);
            return;
        }
        const view = viewRef.current;
        scheduleViewChange({ ...view, x: viewportWidth / 2 - gesture.worldX * view.zoom,
            y: viewportHeight / 2 - gesture.worldY * view.zoom });
    }, [groups, handleGroupItemClick, handleNodeItemClick, scheduleViewChange, viewportWidth, viewportHeight]);

    const renderNavigatorControls = () => (
        <div className="flex shrink-0 items-center gap-1.5">
            <button
                type="button"
                className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${navigatorControlBtnClass}`}
                onClick={handleCloseExpanded}
                title={tUi("收起导航")}
                aria-label={tUi("收起导航")}
            >
                <Minimize2 size={14} />
            </button>
            <button
                type="button"
                className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${navigatorControlBtnClass}`}
                onClick={handleCloseExpanded}
                title={tUi("关闭")}
                aria-label={tUi("关闭导航")}
            >
                <X size={14} />
            </button>
        </div>
    );

    const overlayPortal =
        isExpanded && typeof document !== 'undefined'
            ? createPortal(
                  <dialog
                      ref={overlayDialogRef}
                      open
                      tabIndex={-1}
                      aria-modal="true"
                      aria-label={tUi("画布导航")}
                      className={`canvas-fullscreen-tool-modal fixed inset-0 z-[10050] m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 p-3 backdrop-blur-[18px] backdrop-saturate-125 sm:p-5 ${
                          isDark ? 'bg-black/45' : 'bg-black/30'
                      }`}
                      data-canvas-navigator-overlay="true"
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerMove={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onMouseMove={(e) => e.stopPropagation()}
                      onMouseUp={(e) => e.stopPropagation()}
                      onWheel={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) handleCloseExpanded(); }}
                      onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onKeyUp={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                          e.stopPropagation();
                          const editable = (e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]');
                          if (e.key === 'Escape' || (!editable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 't')) {
                              e.preventDefault(); handleCloseExpanded();
                          } else if (e.key === 'Tab') {
                              const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]'));
                              const first = items[0], last = items[items.length - 1];
                              if (e.shiftKey && (e.target === first || e.target === e.currentTarget)) {
                                  e.preventDefault(); last?.focus();
                              } else if (!e.shiftKey && e.target === last) {
                                  e.preventDefault(); first?.focus();
                              }
                          }
                      }}
                  >
                      <div
                          className="flex h-[min(92vh,860px)] w-[min(97vw,1520px)] min-h-0 items-stretch gap-4"
                          onMouseDown={(e) => e.stopPropagation()}
                          data-canvas-navigator-panel="true"
                      >
                          <div
                              className={`relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-[28px] border ${navigatorShellClass} ${navigatorMapClass}`}
                              style={{ backgroundColor: panelBg }}
                          >
                              <div
                                  ref={overlayMapRef}
                                  className="absolute inset-0 select-none touch-none overflow-hidden rounded-[28px]"
                                  style={{ cursor: 'grab' }}
                                  data-canvas-navigator-map="true"
                                  onPointerDown={handleOverlayPointerDown}
                                  onPointerMove={handleOverlayPointerMove}
                                  onPointerUp={handleOverlayPointerUp}
                                  onPointerCancel={handleOverlayPointerUp}
                                  onLostPointerCapture={handleOverlayPointerUp}
                                  onClick={handleOverlayClick}
                              >
                                  {overlayMapWidth > 0 && overlayMapHeight > 0 && (
                                      <MinimapSvg
                                          width={overlayMapWidth}
                                          height={overlayMapHeight}
                                          projection={overlayProjection}
                                          nodes={minimapNodes}
                                          viewportRect={overlayViewport}
                                          viewportRectRef={overlayViewportRectRef}
                                          highlightedNodeId={highlightedNodeId}
                                          canvasRef={overlayCanvasRef}
                                          maskRef={overlayMaskRef}
                                          isDark={isDark}
                                          padding={0}
                                      />
                                  )}
                              </div>
                          </div>
                          <aside
                              className={`flex h-full w-[min(228px,20vw)] min-w-[196px] shrink-0 flex-col overflow-hidden rounded-[28px] border backdrop-blur-xl ${navigatorShellClass} ${navigatorAsideClass}`}
                          >
                              <div className="shrink-0 px-4 pb-3 pt-4">
                                  <div className="mb-2.5 flex items-center justify-between gap-2">
                                      <h2
                                          className={`min-w-0 truncate text-sm font-semibold ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}
                                      >
                                          {tUi("节点列表")}</h2>
                                      {renderNavigatorControls()}
                                  </div>
                                  <div className="relative">
                                      <Search
                                          size={14}
                                          className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                                      />
                                      <input
                                          type="search"
                                          value={searchQuery}
                                          onChange={(e) => setSearchQuery(e.target.value)}
                                          placeholder={tUi("搜索节点...")}
                                          className={`w-full rounded-full border py-2 pl-9 pr-3 text-xs outline-none transition-colors ${
                                              isDark
                                                  ? 'border-zinc-700/80 bg-zinc-900/70 text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500'
                                                  : 'border-zinc-200 bg-white/90 text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
                                          }`}
                                      />
                                  </div>
                              </div>
                              <div className="min-h-0 flex-1 overflow-y-auto rh-scroll-minimal custom-scrollbar px-3 pb-3">
                                  {filteredList.groups.length === 0 && filteredList.ungroupedNodes.length === 0 ? (
                                      <p className={`px-2 py-6 text-center text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                          {tUi("无匹配节点")}</p>
                                  ) : (
                                      <>
                                          {filteredList.ungroupedNodes.length > 0 && (
                                              <div className="mb-2 space-y-0.5">
                                                  {filteredList.ungroupedNodes.map((node) => renderNodeListItem(node))}
                                              </div>
                                          )}
                                          {filteredList.groups.map((section) => {
                                              if (section.isCollapsed) {
                                                  const group = groups.find((g) => g.id === section.id);
                                                  if (!group) return null;
                                                  const selected =
                                                      highlightedNodeId === `__nav_stack__:${group.id}`;
                                                  const memberCount =
                                                      section.collapsedMemberCount ??
                                                      section.collapsedMemberNodes?.length ??
                                                      0;
                                                  const thumbNode = section.collapsedMemberNodes?.[0];
                                                  return (
                                                      <button
                                                          key={section.id}
                                                          type="button"
                                                          className={`mb-1 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                                                              selected
                                                                  ? isDark
                                                                      ? 'bg-zinc-100/12 text-zinc-50 ring-1 ring-zinc-500/50'
                                                                      : 'bg-zinc-900/8 text-zinc-900 ring-1 ring-zinc-400/60'
                                                                  : isDark
                                                                    ? 'text-zinc-200 hover:bg-zinc-800/80'
                                                                    : 'text-zinc-700 hover:bg-zinc-100'
                                                          }`}
                                                          onClick={() => handleGroupItemClick(group)}
                                                          title={getCollapsedGroupDisplayLabel(group)}
                                                      >
                                                          {thumbNode ? (
                                                              <div
                                                                  className={`h-8 w-8 shrink-0 overflow-hidden rounded-md ${
                                                                      isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                                                                  }`}
                                                              >
                                                                  <NavigatorNodeThumb
                                                                      node={thumbNode}
                                                                      className="h-full w-full"
                                                                  />
                                                              </div>
                                                          ) : null}
                                                          <span
                                                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] leading-tight ${
                                                                  isDark
                                                                      ? 'border-zinc-600 text-zinc-400'
                                                                      : 'border-zinc-300 text-zinc-500'
                                                              }`}
                                                          >
                                                              {tUi("折叠")}</span>
                                                          <span className="min-w-0 flex-1 truncate font-medium">
                                                              {getCollapsedGroupDisplayLabel(group)}
                                                          </span>
                                                          <span
                                                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
                                                                  isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-500'
                                                              }`}
                                                          >
                                                              {memberCount}
                                                          </span>
                                                      </button>
                                                  );
                                              }

                                              const collapsed = collapsedSections.has(section.id);
                                              return (
                                                  <div key={section.id} className="mb-1">
                                                      <button
                                                          type="button"
                                                          className={`flex w-full items-center gap-1.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                                                              isDark
                                                                  ? 'text-zinc-300 hover:bg-zinc-800/70'
                                                                  : 'text-zinc-600 hover:bg-zinc-100'
                                                          }`}
                                                          onClick={() => toggleSection(section.id)}
                                                      >
                                                          {collapsed ? (
                                                              <ChevronRight size={14} className="shrink-0 opacity-70" />
                                                          ) : (
                                                              <ChevronDown size={14} className="shrink-0 opacity-70" />
                                                          )}
                                                          <span className="min-w-0 flex-1 truncate font-medium">
                                                              {section.name}
                                                          </span>
                                                          <span
                                                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
                                                                  isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-500'
                                                              }`}
                                                          >
                                                              {section.nodes.length}
                                                          </span>
                                                      </button>
                                                      {!collapsed && (
                                                          <div
                                                              className="mb-1 ml-2 space-y-0.5 border-l pl-2"
                                                              style={{
                                                                  borderColor: isDark ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)',
                                                              }}
                                                          >
                                                              {section.nodes.map((node) => renderNodeListItem(node))}
                                                          </div>
                                                      )}
                                                  </div>
                                              );
                                          })}
                                      </>
                                  )}
                              </div>
                          </aside>
                      </div>
                  </dialog>,
                  document.body,
              )
            : null;

    const compactControlBtnClass = isDark
        ? 'border-zinc-600/80 bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800'
        : 'border-zinc-300/80 bg-white/90 text-zinc-600 hover:bg-zinc-50';
    const compactControlGroupClass =
        'absolute right-1.5 top-1.5 z-[1] flex items-center gap-1 opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto';

    return (
        <>
            <div
                ref={containerRef}
                className={`group flex select-none touch-none ${
                    docked
                        ? 'relative flex-col items-start gap-1.5'
                        : 'fixed bottom-3 right-3 z-[120] flex-col items-end gap-1.5'
                } ${className}`}
                data-canvas-minimap="true"
                data-canvas-minimap-dock={docked ? 'left' : 'right'}
                style={{ isolation: 'isolate' }}
            >
                {showGroupGallery && (
                    <CanvasNavigatorGroupGallery
                        nodes={nodes}
                        groups={groups}
                        isDark={isDark}
                        onClose={handleCloseGroupGallery}
                        onGroupFocus={onGroupFocus}
                    />
                )}
                {showNodeGallery && (
                    <CanvasNavigatorNodeGallery
                        nodes={nodes}
                        groups={groups}
                        isDark={isDark}
                        onClose={handleCloseNodeGallery}
                        onNodeFocus={onNodeFocus}
                        onGroupFocus={onGroupFocus}
                        hoverPreviewSide={docked ? 'right' : 'left'}
                    />
                )}

                <div
                    className={
                        docked && compactMode === 'stats'
                            ? 'grid grid-flow-col auto-cols-max items-center gap-x-2 h-4 leading-none'
                            : docked
                              ? 'flex w-max flex-col items-start gap-1.5'
                              : 'contents'
                    }
                >
                    {compactMode === 'stats' ? (
                        <CanvasNavigatorStatsBar
                            connectionCount={connections.length}
                            nodeCount={galleryEntryCount}
                            groupCount={navigatorGroupCount}
                            isDark={isDark}
                            variant={docked ? 'minimal' : 'default'}
                            nodeGalleryOpen={showNodeGallery}
                            groupGalleryOpen={showGroupGallery}
                            onNodeCountClick={handleToggleNodeGallery}
                            onGroupCountClick={handleToggleGroupGallery}
                            onBackToMinimap={handleBackToMinimap}
                        />
                    ) : (
                        <div
                            ref={minimapSurfaceRef}
                            className="canvas-minimap-surface relative cursor-grab overflow-hidden active:cursor-grabbing"
                            style={{
                                position: 'relative',
                                width: docked ? compactMapWidth : MINIMAP_WIDTH,
                                height: compactMapHeight,
                                boxSizing: 'border-box',
                                borderRadius: CONTAINER_RADIUS,
                                backgroundColor: panelBg,
                                boxShadow: `inset 0 0 0 1px ${panelBorder}`,
                                border: 'none',
                                overflow: 'hidden',
                                contain: 'layout paint',
                                WebkitTapHighlightColor: 'transparent',
                            }}
                            onPointerDown={compactHandlers.handlePointerDown}
                            onPointerMove={compactHandlers.handlePointerMove}
                            onPointerUp={compactHandlers.handlePointerUp}
                            onPointerCancel={compactHandlers.handlePointerUp}
                            onLostPointerCapture={compactHandlers.handlePointerUp}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                                const delta = { ArrowLeft: [-200, 0], ArrowRight: [200, 0], ArrowUp: [0, -200], ArrowDown: [0, 200] }[e.key];
                                if (!delta || e.target !== e.currentTarget) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const v = viewRef.current;
                                scheduleViewChange({ ...v, x: v.x - delta[0] * v.zoom, y: v.y - delta[1] * v.zoom });
                            }}
                            aria-label={tUi("画布导航")}
                            aria-roledescription="可拖拽的小地图"
                        >
                            <MinimapSvg
                                width={docked ? compactMapWidth : MINIMAP_WIDTH}
                                height={compactMapHeight}
                                projection={compactProjection}
                                nodes={minimapNodes}
                                viewportRect={viewportRect}
                                viewportRectRef={viewportRectRef}
                                canvasRef={compactCanvasRef}
                                maskRef={compactMaskRef}
                                padding={0}
                                isDark={isDark}
                            />
                            <div className={compactControlGroupClass}>
                                <button
                                    type="button"
                                    className={`flex h-6 w-6 items-center justify-center rounded-md border ${compactControlBtnClass}`}
                                    onClick={handleOpenStatsMode}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    aria-label={tUi("切换到统计导航")}
                                >
                                    <ArrowUpRight size={12} />
                                </button>
                                <button
                                    type="button"
                                    className={`flex h-6 w-6 items-center justify-center rounded-md border ${compactControlBtnClass}`}
                                    onClick={handleExpandClick}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    title={tUi("展开全屏导航 (T)")}
                                    aria-label={tUi("展开全屏导航")}
                                >
                                    <Maximize2 size={12} />
                                </button>
                            </div>
                        </div>
                    )}
                    {docked && dockAccessory ? (
                        <div ref={dockBarRef} className="w-max self-start">
                            {dockAccessory}
                        </div>
                    ) : null}
                </div>
            </div>
            {overlayPortal}
        </>
    );
}
