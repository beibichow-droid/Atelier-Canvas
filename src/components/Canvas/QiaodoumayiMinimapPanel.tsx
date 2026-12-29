/**
 * Atelier 画布小地图面板
 * 几何 / 弹簧 / 指针语义与画布视口同步；画布写入走本项目的 view + onViewChange。
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CanvasNode, ViewState } from '../../types';
import { getPinColor, parseColorPins } from '../../utils/canvasColorPins';
import { useCanvasPinFilteredGroupId } from '../../stores/canvasPinStore';
import {
    getLatestCanvasView,
    subscribeCanvasView,
    subscribeCanvasViewPanFrame,
} from '../../utils/canvasDragState';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export const QIAODOUMAYI_MINIMAP_WIDTH = 200;
export const QIAODOUMAYI_MINIMAP_HEIGHT = 150;

const COLOR_HIGHLIGHT = 'rgba(59, 130, 246, 0.9)';
const COLOR_DEFAULT = 'rgba(90,90,99,0.5)';
const STROKE_HIGHLIGHT = 'rgba(59, 130, 246, 0.6)';
const STROKE_DEFAULT = 'rgba(255,255,255,0.6)';
const HL_CLASS = 'minimap-node-highlight';
const SPRING = { stiffness: 120, damping: 18, mass: 1 };

type Bounds = { x: number; y: number; width: number; height: number };
type Geo = { scale: number; offsetX: number; offsetY: number; bounds: Bounds };

function contentBounds(nodes: CanvasNode[]): Bounds {
    if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
        const w = n.width && n.width > 0 ? n.width : 200;
        const h = n.height && n.height > 0 ? n.height : 120;
        const x = Number.isFinite(n.x) ? n.x : 0;
        const y = Number.isFinite(n.y) ? n.y : 0;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + w);
        maxY = Math.max(maxY, y + h);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function readView(view: ViewState): ViewState {
    const z = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
    return { x: view.x, y: view.y, zoom: z };
}

/** xyflow MiniMap viewBox：内容 ∪ 视口，再按 offsetScale=5 留边，铺进 200×150 */
const MINIMAP_OFFSET_SCALE = 5;

function unionWithViewport(bounds: Bounds, view: ViewState, canvasW: number, canvasH: number): Bounds {
    const { x: tx, y: ty, zoom } = readView(view);
    const vx = -tx / zoom;
    const vy = -ty / zoom;
    const vw = canvasW / zoom;
    const vh = canvasH / zoom;
    if (bounds.width === 0 || bounds.height === 0) return { x: vx, y: vy, width: vw, height: vh };
    const x = Math.min(bounds.x, vx);
    const y = Math.min(bounds.y, vy);
    return {
        x,
        y,
        width: Math.max(bounds.x + bounds.width, vx + vw) - x,
        height: Math.max(bounds.y + bounds.height, vy + vh) - y,
    };
}

function computeGeometry(bounds: Bounds, view: ViewState, canvasW: number, canvasH: number): Geo {
    const box = unionWithViewport(bounds, view, canvasW, canvasH);
    if (box.width === 0 || box.height === 0) {
        return { scale: 1, offsetX: 0, offsetY: 0, bounds: { x: 0, y: 0, width: QIAODOUMAYI_MINIMAP_WIDTH, height: QIAODOUMAYI_MINIMAP_HEIGHT } };
    }
    const viewScale = Math.max(box.width / QIAODOUMAYI_MINIMAP_WIDTH, box.height / QIAODOUMAYI_MINIMAP_HEIGHT);
    const viewWidth = viewScale * QIAODOUMAYI_MINIMAP_WIDTH;
    const viewHeight = viewScale * QIAODOUMAYI_MINIMAP_HEIGHT;
    const pad = MINIMAP_OFFSET_SCALE * viewScale;
    const x = box.x - (viewWidth - box.width) / 2 - pad;
    const y = box.y - (viewHeight - box.height) / 2 - pad;
    const width = viewWidth + pad * 2;
    const height = viewHeight + pad * 2;
    const scale = Math.min(QIAODOUMAYI_MINIMAP_WIDTH / width, QIAODOUMAYI_MINIMAP_HEIGHT / height);
    return {
        scale,
        offsetX: -x * scale + (QIAODOUMAYI_MINIMAP_WIDTH - width * scale) / 2,
        offsetY: -y * scale + (QIAODOUMAYI_MINIMAP_HEIGHT - height * scale) / 2,
        bounds: { x, y, width, height },
    };
}

function viewportBox(geo: Geo, view: ViewState, canvasW: number, canvasH: number) {
    const { x: tx, y: ty, zoom } = readView(view);
    return {
        x: (-tx / zoom) * geo.scale + geo.offsetX,
        y: (-ty / zoom) * geo.scale + geo.offsetY,
        w: (canvasW / zoom) * geo.scale,
        h: (canvasH / zoom) * geo.scale,
    };
}

function applyViewBox(svg: SVGSVGElement | null, bounds: Bounds) {
    if (!svg) return;
    const w = Math.max(bounds.width, 1);
    const h = Math.max(bounds.height, 1);
    svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${w} ${h}`);
}

function applyViewportEl(
    el: HTMLElement | null,
    box: { x: number; y: number; w: number; h: number },
) {
    if (!el) return;
    el.style.transform = `translate(${box.x}px, ${box.y}px)`;
    el.style.width = `${Math.max(box.w, 1)}px`;
    el.style.height = `${Math.max(box.h, 1)}px`;
}

interface Spring1D {
    pos: number;
    vel: number;
    target: number;
}

function springJump(s: Spring1D, value: number) {
    s.pos = value;
    s.target = value;
    s.vel = 0;
}

function springSet(s: Spring1D, value: number) {
    s.target = value;
}

function springStep(s: Spring1D, dt: number) {
    const acc = (SPRING.stiffness * (s.target - s.pos) - SPRING.damping * s.vel) / SPRING.mass;
    s.vel += acc * dt;
    s.pos += s.vel * dt;
}

export interface QiaodoumayiMinimapPanelProps {
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    nodes: CanvasNode[];
    onViewChange: (view: ViewState) => void;
    onViewDragStart?: () => void;
    onViewDragEnd?: () => void;
    highlightedNodeId?: string | null;
    /** 选中节点：蓝色填充并脉冲 */
    selectedIds?: ReadonlySet<string>;
    isDark?: boolean;
    children?: React.ReactNode;
}

export function QiaodoumayiMinimapPanel({
    view,
    viewportWidth,
    viewportHeight,
    nodes,
    onViewChange,
    onViewDragStart,
    onViewDragEnd,
    highlightedNodeId = null,
    selectedIds,
    isDark = true,
    children,
}: QiaodoumayiMinimapPanelProps) {
    useUiLanguage();
    const surfaceRef = useRef<HTMLDivElement>(null);
    const svgRef = useRef<SVGSVGElement>(null);
    const viewportElRef = useRef<HTMLDivElement>(null);
    const bounds = useMemo(() => contentBounds(nodes), [nodes]);
    const boundsRef = useRef(bounds);
    boundsRef.current = bounds;

    const viewRef = useRef(readView(view));
    const canvasSizeRef = useRef({ w: viewportWidth, h: viewportHeight });
    canvasSizeRef.current = { w: viewportWidth, h: viewportHeight };
    const onViewChangeRef = useRef(onViewChange);
    onViewChangeRef.current = onViewChange;
    const onDragStartRef = useRef(onViewDragStart);
    onDragStartRef.current = onViewDragStart;
    const onDragEndRef = useRef(onViewDragEnd);
    onDragEndRef.current = onViewDragEnd;

    const geoRef = useRef<Geo>(computeGeometry(bounds, viewRef.current, viewportWidth, viewportHeight));
    const draggingRef = useRef(false);
    const suppressRef = useRef(false);
    const programmaticRef = useRef(false);
    const suppressTimerRef = useRef<number | null>(null);
    const dragStartRef = useRef({ x: 0, y: 0 });
    const viewStartRef = useRef({ x: 0, y: 0, zoom: 1 });
    const rectStartRef = useRef({ x: 0, y: 0 });

    const springXRef = useRef<Spring1D>({ pos: view.x, vel: 0, target: view.x });
    const springYRef = useRef<Spring1D>({ pos: view.y, vel: 0, target: view.y });
    const springRafRef = useRef<number | null>(null);
    const lastSpringTsRef = useRef(0);

    const pinGroupId = useCanvasPinFilteredGroupId();
    const pinFilter = useMemo(() => {
        if (!pinGroupId) return null;
        const color = getPinColor(pinGroupId);
        if (!color) return null;
        const ids = new Set<string>();
        for (const item of nodes) {
            if (parseColorPins(item).includes(pinGroupId)) ids.add(item.id);
        }
        if (!ids.size) return null;
        return { ids, hex: color.hex };
    }, [pinGroupId, nodes]);

    const shapeRendering = 'geometricPrecision';

    const paintChrome = useCallback((nextView: ViewState, geo = geoRef.current) => {
        applyViewBox(svgRef.current, geo.bounds);
        applyViewportEl(
            viewportElRef.current,
            viewportBox(geo, nextView, canvasSizeRef.current.w, canvasSizeRef.current.h),
        );
    }, []);

    const syncFromCanvas = useCallback((nextView: ViewState) => {
        if (draggingRef.current) return;
        const latest = readView(nextView);
        viewRef.current = latest;
        const geo = computeGeometry(
            boundsRef.current,
            latest,
            canvasSizeRef.current.w,
            canvasSizeRef.current.h,
        );
        geoRef.current = geo;
        paintChrome(latest, geo);
        if (programmaticRef.current) {
            programmaticRef.current = false;
            return;
        }
        springJump(springXRef.current, latest.x);
        springJump(springYRef.current, latest.y);
    }, [paintChrome]);

    const flushCanvas = useCallback((next: ViewState) => {
        programmaticRef.current = true;
        viewRef.current = next;
        onViewChangeRef.current(next);
    }, []);

    const tickSpring = useCallback((ts: number) => {
        springRafRef.current = null;
        if (!suppressRef.current) return;
        const last = lastSpringTsRef.current || ts;
        const dt = Math.min(0.032, Math.max(0.008, (ts - last) / 1000));
        lastSpringTsRef.current = ts;
        springStep(springXRef.current, dt);
        springStep(springYRef.current, dt);
        flushCanvas({
            x: springXRef.current.pos,
            y: springYRef.current.pos,
            zoom: viewRef.current.zoom,
        });
        const settled =
            Math.abs(springXRef.current.pos - springXRef.current.target) < 0.25 &&
            Math.abs(springYRef.current.pos - springYRef.current.target) < 0.25 &&
            Math.abs(springXRef.current.vel) < 6 &&
            Math.abs(springYRef.current.vel) < 6;
        if (!settled && suppressRef.current) {
            springRafRef.current = window.requestAnimationFrame(tickSpring);
        }
    }, [flushCanvas]);

    const requestSpringFlush = useCallback(() => {
        if (springRafRef.current != null) return;
        springRafRef.current = window.requestAnimationFrame(tickSpring);
    }, [tickSpring]);

    const armSuppress = useCallback((ms = 300) => {
        suppressRef.current = true;
        if (suppressTimerRef.current != null) window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = window.setTimeout(() => {
            suppressRef.current = false;
            suppressTimerRef.current = null;
        }, ms);
    }, []);

    useEffect(() => {
        syncFromCanvas(getLatestCanvasView());
        const unsubPan = subscribeCanvasViewPanFrame((next) => {
            if (draggingRef.current) return;
            syncFromCanvas(next);
        });
        const unsubView = subscribeCanvasView((next) => {
            if (draggingRef.current) return;
            syncFromCanvas(next);
        });
        return () => {
            unsubPan();
            unsubView();
            if (springRafRef.current != null) window.cancelAnimationFrame(springRafRef.current);
            if (suppressTimerRef.current != null) window.clearTimeout(suppressTimerRef.current);
        };
    }, [syncFromCanvas]);

    useEffect(() => {
        if (draggingRef.current) return;
        syncFromCanvas(viewRef.current);
    }, [bounds, viewportWidth, viewportHeight, syncFromCanvas]);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        const { scale, offsetX, offsetY } = geoRef.current;
        const v = viewRef.current;
        const rect = e.currentTarget.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const box = viewportBox(geoRef.current, v, canvasSizeRef.current.w, canvasSizeRef.current.h);
        if (mx >= box.x && mx <= box.x + box.w && my >= box.y && my <= box.y + box.h) {
            draggingRef.current = true;
            suppressRef.current = true;
            if (suppressTimerRef.current != null) {
                window.clearTimeout(suppressTimerRef.current);
                suppressTimerRef.current = null;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            dragStartRef.current = { x: e.clientX, y: e.clientY };
            viewStartRef.current = { x: v.x, y: v.y, zoom: v.zoom };
            rectStartRef.current = { x: box.x, y: box.y };
            onDragStartRef.current?.();
            return;
        }
        armSuppress(300);
        const cx = (mx - offsetX) / scale;
        const cy = (my - offsetY) / scale;
        springSet(springXRef.current, canvasSizeRef.current.w / 2 - cx * v.zoom);
        springSet(springYRef.current, canvasSizeRef.current.h / 2 - cy * v.zoom);
        lastSpringTsRef.current = performance.now();
        requestSpringFlush();
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!draggingRef.current) return;
        const { scale } = geoRef.current;
        const { zoom: vz } = viewStartRef.current;
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        applyViewportEl(viewportElRef.current, {
            x: rectStartRef.current.x + dx,
            y: rectStartRef.current.y + dy,
            w: (canvasSizeRef.current.w / vz) * scale,
            h: (canvasSizeRef.current.h / vz) * scale,
        });
        springSet(springXRef.current, viewStartRef.current.x - (dx / scale) * vz);
        springSet(springYRef.current, viewStartRef.current.y - (dy / scale) * vz);
        lastSpringTsRef.current = performance.now();
        requestSpringFlush();
    };

    const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!draggingRef.current) return;
        if (e.type === 'pointerleave' && e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
        draggingRef.current = false;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
        onDragEndRef.current?.();
        armSuppress(300);
        lastSpringTsRef.current = performance.now();
        requestSpringFlush();
    };

    const picked = (n: CanvasNode) =>
        (highlightedNodeId != null && n.id === highlightedNodeId) || !!selectedIds?.has(n.id);
    const nodeFill = (n: CanvasNode) => {
        if (picked(n)) return `var(--studio-design-accent, ${COLOR_HIGHLIGHT})`;
        if (pinFilter?.ids.has(n.id)) return pinFilter.hex;
        return `var(--design-line, ${COLOR_DEFAULT})`;
    };
    const nodeStroke = (n: CanvasNode) => {
        if (picked(n)) return `var(--studio-design-accent, ${STROKE_HIGHLIGHT})`;
        if (pinFilter?.ids.has(n.id)) return pinFilter.hex;
        return STROKE_DEFAULT;
    };
    const nodeClass = (n: CanvasNode) =>
        `minimap-node-transition${picked(n) ? ` ${HL_CLASS}` : ''}`;

    const initialGeo = geoRef.current;
    const initialBox = viewportBox(initialGeo, viewRef.current, viewportWidth, viewportHeight);

    return (
        <div
            ref={surfaceRef}
            className="relative mb-1 h-[150px] w-[200px] select-none touch-none"
            role="button"
            aria-label={tUi("画布导航")}
            aria-roledescription="可拖拽的小地图"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerLeave={endDrag}
            onPointerCancel={endDrag}
        >
            <div
                className={`canvas-minimap-surface pointer-events-none absolute inset-0 overflow-hidden border ${
                    isDark ? 'border-white/10' : 'border-zinc-300/80'
                }`}
                style={{
                    borderRadius: 8,
                    background: `var(--design-surface, ${isDark ? 'rgba(24,24,27,0.92)' : 'rgba(244,244,245,0.94)'})`,
                    borderColor: 'var(--design-line)',
                }}
            >
                <svg
                    ref={svgRef}
                    className="block h-full w-full"
                    width={QIAODOUMAYI_MINIMAP_WIDTH}
                    height={QIAODOUMAYI_MINIMAP_HEIGHT}
                    viewBox={`${initialGeo.bounds.x} ${initialGeo.bounds.y} ${Math.max(initialGeo.bounds.width, 1)} ${Math.max(initialGeo.bounds.height, 1)}`}
                    preserveAspectRatio="xMidYMid meet"
                    data-canvas-minimap-nodes="true"
                >
                    {nodes.map((n) => {
                        const w = n.width && n.width > 0 ? n.width : 200;
                        const h = n.height && n.height > 0 ? n.height : 120;
                        if (!n) return null;
                        return (
                            <rect
                                key={n.id}
                                className={nodeClass(n)}
                                x={n.x}
                                y={n.y}
                                width={w}
                                height={h}
                                rx={4}
                                ry={4}
                                fill={nodeFill(n)}
                                stroke={nodeStroke(n)}
                                strokeWidth={1}
                                shapeRendering={shapeRendering}
                            />
                        );
                    })}
                </svg>
                <div
                    ref={viewportElRef}
                    data-canvas-minimap-viewport="true"
                    className="absolute left-0 top-0 pointer-events-none"
                    style={{
                        transform: `translate(${initialBox.x}px, ${initialBox.y}px)`,
                        width: Math.max(initialBox.w, 1),
                        height: Math.max(initialBox.h, 1),
                        border: 'none',
                        background: 'transparent',
                        boxShadow: '0 0 0 9999px rgba(0,0,0,0.28)',
                    }}
                />
            </div>
            <div className="absolute inset-0 z-10 cursor-grab active:cursor-grabbing" />
            {children}
        </div>
    );
}
