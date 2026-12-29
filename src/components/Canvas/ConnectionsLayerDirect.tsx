import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
    getConnectionLineStrokeLive,
    subscribeConnectionLineStrokeLive,
} from '../../utils/connectionLineStrokeLive';
import type { CanvasNode, Connection } from '../../types';
import { getNodeSizeCache, clearConnectionDomCache, isGroupEdgeDragActive } from '../../hooks/useEdgeSystem';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import {
    buildConnectionPathD,
    buildConnectionPathGeom,
    buildNodeIncomingConnectionCounts,
    buildNodeOutgoingConnectionCounts,
    buildNodeOutgoingDistinctTargetCounts,
    getConnectionEndpointGapWorld,
} from '../../utils/connectionPathConfig';
import { getConnectionVirtualEndpoint } from '../../utils/groupIntraConnectionDisplay';
import {
    getCanvasPanning,
    getCanvasZooming,
    isCanvasViewInteracting,
    getActiveNodeDragIds,
    getCanvasStackDragging,
} from '../../utils/canvasDragState';
import { useTaskActiveConnectionIds } from '../../hooks/useTaskActiveConnectionIds';
import { createCanvasNodeIndex } from '../../app/nodeServices/canvasNodeIndex';
import type { ConnectionRenderTier } from '../../utils/connectionDensitySimplify';
import type { GenerationConnectionFlowMode } from '../../utils/generationConnectionFlowMode';
import { connectionLineStrokeColor } from '../../utils/connectionLineColor';
import { CONNECTION_FLOW_DEFAULTS, CONNECTION_FLOW_HOVER_DELAY_MS, CONNECTION_FLOW_MAX_ACTIVE, type ConnectionFlowSettings } from '../../utils/connectionFlowAppearance';
import { ConnectionFlowHighlight, updateConnectionFlowGradient } from './ConnectionFlowHighlight';

/**
 * Direct-DOM ConnectionsLayer
 * 
 * 这个组件只负责渲染SVG结构，实际的路径更新由useEdgeSystem通过setAttribute完成。
 * 不使用React state来更新路径，实现零渲染更新。
 */

interface ConnectionsLayerProps {
    connections: Connection[];
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    viewportWidth: number;
    viewportHeight: number;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    // 【新增】选中的连接线ID
    selectedConnectionId: string | null;
    // 【新增】选中连接线的回调
    onSelectConnection: (connectionId: string | null) => void;
    isDark: boolean;
    isPanning: boolean;
    onDeleteConnection: (connectionId: string) => void;
    svgRef?: React.RefObject<SVGSVGElement>;
    /** 收纳夹端点：连线连到收纳夹左右两侧 */
    collectionEndpoints?: CollectionEndpoints;
    /** 展开组内互连 id：保留节点真实端口，不走组框虚拟端点 */
    intraGroupConnectionIds?: ReadonlySet<string>;
    /** 关闭时不渲染 SVG 流光动画 */
    enableGenerationConnectionFlow?: boolean;
    /** 功能菜单流光：默认渐变 / 关闭 */
    generationConnectionFlowMode?: GenerationConnectionFlowMode;
    connectionFlowSettings?: Readonly<ConnectionFlowSettings>;
    /** 主线粗细（世界 px），默认 2 */
    connectionLineStrokeWidth?: number;
    /** 相对内置 idle 不透明度（%），默认 100 */
    connectionLineOpacityPercent?: number;
    /** 当前主题连线基色（#rrggbb）；idle/active/selected 自动派生 */
    connectionLineColor?: string;
    /** 预计算布局签名（可选，用于 memo） */
    connectionLayoutSignature?: string;
    connectionRenderTierById?: Map<string, ConnectionRenderTier>;
    isDenseMode?: boolean;
    /** 静态（非交互）连线 id 集：命中检测仍渲染 hit path，视觉描边交给 StaticConnectionsCanvas */
    staticConnectionIds?: ReadonlySet<string>;
    /** 框选内部等需要固定使用直线几何的连线 */
    forceStraightConnectionIds?: ReadonlySet<string>;
    /** 连线全显：新挂载连线跳过淡入，避免大批量 SVG 从 opacity 0 闪一帧 */
    skipConnectionMountFade?: boolean;
    /** 连线命中热区（屏幕 px），默认 16 */
    connectionHitWidth?: number;
}

/**
 * 连线和节点共用世界坐标变换，不再按 zoom 额外淡出。
 * 缩到 15% 时线条自然缩放，但关系仍完整可见。
 */
/** 默认 edge-path 为 1 个世界像素（设置项基准）；实际绘制按 qiaodomayi LOD 用 2 / 2.5 / 3。交互热区为 20。 */
const CONNECTION_STROKE = {
    main: 1,
    mainHighlight: 1,
    bg: 2,
    connecting: 1,
    flowGlow: 2.6666666667,
    flow: 1.3333333333,
    hit: 20,
} as const;

export const CONNECTION_STROKE_WIDTH_DEFAULT = CONNECTION_STROKE.main;
export const CONNECTION_STROKE_WIDTH_LEGACY_DEFAULT = 0.75;
/** 上一版默认线宽；本地若仍存此值则迁到 1px。 */
export const CONNECTION_STROKE_WIDTH_PREVIOUS_DEFAULT = 2;
/** 短暂改成 2.5 的默认值；本地若已被写成 2.5 则迁回 1px。 */
export const CONNECTION_STROKE_WIDTH_WIDE_DEFAULT = 2.5;
/** qiaodomayi L1e：zoom < 0.5 → 2，< 1 → 2.5，否则 3。 */
export function getQiaodoumayiLodStrokeWidth(zoom: number): number {
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    if (z < 0.5) return 2;
    if (z < 1) return 2.5;
    return 3;
}

/** 流光已有 12 条可见播放预算；只在远距总览关闭，常用 67% 缩放仍可辨认。 */
export const QIAODOUMAYI_EDGE_LOD_NODE_COUNT = 50;
export const QIAODOUMAYI_EDGE_GRADIENT_OFF_ZOOM = 0.35;
export const QIAODOUMAYI_EDGE_TRANSITION_OFF_ZOOM = 0.65;

export function shouldDisableQiaodoumayiEdgeGradient(_nodeCount: number, zoom: number): boolean {
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return z < QIAODOUMAYI_EDGE_GRADIENT_OFF_ZOOM;
}

export function shouldDisableQiaodoumayiEdgeTransition(nodeCount: number, zoom: number): boolean {
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return nodeCount > QIAODOUMAYI_EDGE_LOD_NODE_COUNT || z < QIAODOUMAYI_EDGE_TRANSITION_OFF_ZOOM;
}

/** 缩放签名只跟 LOD 档位走：1.0→1.4 不重挂整层 SVG。 */
export function getQiaodoumayiEdgeLodKey(nodeCount: number, zoom: number): string {
    return [
        getQiaodoumayiLodStrokeWidth(zoom),
        shouldDisableQiaodoumayiEdgeGradient(nodeCount, zoom) ? 1 : 0,
        shouldDisableQiaodoumayiEdgeTransition(nodeCount, zoom) ? 1 : 0,
    ].join(':');
}

/** 命中热区始终保留：右键/点选/双击删线依赖它。qiaodomayi 低 LOD 会关掉，这里不跟。 */
export function shouldRenderQiaodoumayiEdgeHitPath(_nodeCount: number, _zoom: number): boolean {
    return true;
}

export const CONNECTION_LINE_STROKE_MIN = 0.25;
export const CONNECTION_LINE_STROKE_MAX = 6;
export const CONNECTION_LINE_STROKE_STEP = 0.01;
export const CONNECTION_LINE_OPACITY_MIN = 5;
export const CONNECTION_LINE_OPACITY_MAX = 100;

export type ConnectionStrokeWidths = {
    main: number;
    mainHighlight: number;
    bg: number;
    connecting: number;
    flow: number;
    flowGlow: number;
    hit: number;
};

export function clampConnectionLineStrokeWidth(v: number): number {
    if (!Number.isFinite(v)) return CONNECTION_STROKE_WIDTH_DEFAULT;
    return Math.min(CONNECTION_LINE_STROKE_MAX, Math.max(CONNECTION_LINE_STROKE_MIN, v));
}

export function formatConnectionLineStrokeLabel(v: number): string {
    const rounded = Math.round(clampConnectionLineStrokeWidth(v) * 100) / 100;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2)}px`;
}

export function applyConnectionStrokeToDom(main: number, isDark = true) {
    const widths = buildConnectionStrokeWidths(clampConnectionLineStrokeWidth(main));
    const glow = isDark ? 2.5 * (widths.flowGlow / CONNECTION_STROKE.flowGlow) : widths.flowGlow;
    const apply = (selector: string, width: number) => {
        document.querySelectorAll(selector).forEach((node) => {
            if (node instanceof SVGElement) node.setAttribute('stroke-width', String(width));
        });
    };
    apply('path.edge-main', widths.main);
    apply('path.edge-bg', widths.bg);
    apply('path.edge-flow', widths.flow);
    apply('path.edge-flow-glow', glow);
    apply('path.edge-hit-path', widths.hit);
    apply('.connecting-line > path', widths.connecting);
}

export function clampConnectionLineOpacityPercent(v: number): number {
    if (!Number.isFinite(v)) return CONNECTION_LINE_OPACITY_MAX;
    return Math.min(
        CONNECTION_LINE_OPACITY_MAX,
        Math.max(CONNECTION_LINE_OPACITY_MIN, Math.round(v)),
    );
}

export function buildConnectionStrokeWidths(main: number, hitWidth: number = CONNECTION_STROKE.hit): ConnectionStrokeWidths {
    const scale = main / CONNECTION_STROKE_WIDTH_DEFAULT;
    return {
        main,
        mainHighlight: CONNECTION_STROKE.mainHighlight * scale,
        bg: CONNECTION_STROKE.bg * scale,
        connecting: CONNECTION_STROKE.connecting * scale,
        flow: CONNECTION_STROKE.flow * scale,
        flowGlow: CONNECTION_STROKE.flowGlow * scale,
        hit: Number.isFinite(hitWidth) ? hitWidth : CONNECTION_STROKE.hit,
    };
}

export function getConnectionOpacityScale(percent: number): number {
    return clampConnectionLineOpacityPercent(percent) / 100;
}

const CONNECTION_IDLE_GROUP_OPACITY_DARK = 1;
const CONNECTION_IDLE_GROUP_OPACITY_LIGHT = 1;

export function getConnectionIdleGroupOpacity(isDark: boolean, opacityPercent: number): number {
    const scale = getConnectionOpacityScale(opacityPercent);
    return (isDark ? CONNECTION_IDLE_GROUP_OPACITY_DARK : CONNECTION_IDLE_GROUP_OPACITY_LIGHT) * scale;
}
/** 拖线预览：qiaodomayi `--xy-connectionline-stroke-default` */
const CONNECTION_PREVIEW_STROKE_DARK = '#b1b1b7';
const CONNECTION_PREVIEW_STROKE_LIGHT = '#71717a';

export type QiaodoumayiEdgeStrokeState = 'idle' | 'active' | 'selected';

export function getQiaodoumayiEdgeStrokeColor(
    isDark: boolean,
    state: QiaodoumayiEdgeStrokeState,
    baseHex?: string,
): string {
    return connectionLineStrokeColor(isDark, state, baseHex);
}

/** keeps edge opacity stable across zoom levels; the world transform supplies the visual LOD. */
export const getConnectionZoomOpacityFactor = (_zoom: number): number => 1;

const stableFadeDelayMs = (id: string): number => {
    // 0..160ms：给大量连线一个轻量错峰，避免同帧动画/重绘尖峰
    let h = 0;
    for (let i = 0; i < id.length; i++) {
        h = (h * 31 + id.charCodeAt(i)) | 0;
    }
    const v = Math.abs(h) % 161;
    return v;
};

/** 仅含连线端点几何 + 收纳夹虚拟端点（不含 content / progress / history） */
export function getVisibleConnectionsLayoutSignature(
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): string {
    const parts: string[] = [];
    for (const c of connections) {
        const f = nodesMap.get(c.from);
        const t = nodesMap.get(c.to);
        if (!f || !t) continue;
        const fw = f.width ?? 260;
        const fh = f.height ?? 200;
        const tw = t.width ?? 260;
        const th = t.height ?? 200;
        let seg = `${c.id}:${f.x},${f.y},${fw},${fh}->${t.x},${t.y},${tw},${th}`;
        const fromEp = getConnectionVirtualEndpoint(c, c.from, collectionEndpoints, intraGroupConnectionIds, 'output');
        const toEp = getConnectionVirtualEndpoint(c, c.to, collectionEndpoints, intraGroupConnectionIds, 'input');
        if (fromEp) seg += `;os:${fromEp.x},${fromEp.y}`;
        if (toEp) seg += `;ie:${toEp.x},${toEp.y}`;
        parts.push(seg);
    }
    return parts.join('|');
}

/** 轻量 53-bit 字符串哈希（cyrb53 变体），替代大字符串拼接做 memo 指纹 */
function cyrb53(str: string, seed = 0): number {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** id 集合 → 53-bit 哈希。集合插入序不同只会导致「多渲染一次」，不会漏渲染（碰撞概率 53bit 可忽略）。 */
function hashIdSet(set: ReadonlySet<string> | undefined, salt: number): number {
    if (!set || set.size === 0) return 0;
    let h = salt;
    for (const id of set) {
        h = Math.imul(h ^ cyrb53(id), 2654435761);
    }
    return h >>> 0;
}

/** Map<id, tier> → 53-bit 哈希 */
function hashTierMap(map: Map<string, ConnectionRenderTier> | undefined, salt: number): number {
    if (!map || map.size === 0) return 0;
    let h = salt;
    for (const [id, tier] of map) {
        h = Math.imul(h ^ cyrb53(id + ':' + tier), 2654435761);
    }
    return h >>> 0;
}

/** 几何 + 边/节点选中 + zoom + 密度档位（不含流光态；流光由 useGlobalGeneratingVersion 在组件内部驱动） */
export function getConnectionsRenderSignature(props: ConnectionsLayerProps): string {
    // App 侧已传 connectionLayoutSignature（几何不变时引用稳定），此时不再为签名重建 O(V) nodesMap。
    const geom =
        props.connectionLayoutSignature ??
        (() => {
            const nodesMap = new Map<string, CanvasNode>();
            props.nodes.forEach((n) => nodesMap.set(n.id, n));
            return getVisibleConnectionsLayoutSignature(
                props.connections,
                nodesMap,
                props.collectionEndpoints,
                props.intraGroupConnectionIds,
            );
        })();
    const sw = props.connectionLineStrokeWidth ?? CONNECTION_STROKE_WIDTH_DEFAULT;
    const op = props.connectionLineOpacityPercent ?? CONNECTION_LINE_OPACITY_MAX;
    const flowOn = props.enableGenerationConnectionFlow !== false ? 1 : 0;
    const flowMode = props.generationConnectionFlowMode ?? 'default';
    const skipFadeSig = props.skipConnectionMountFade ? 1 : 0;
    return [
        geom,
        `#n${props.connections.length}`,
        `#zlod${getQiaodoumayiEdgeLodKey(props.nodes.length, props.view.zoom)}`,
        `#d${props.isDark ? 1 : 0}`,
        // isPanning 已从签名中移除：平移期间连线路径由 useEdgeSystem 直写 DOM，
        // 动画隐藏由 CSS visibility:hidden 处理，不需要 React 重渲染。
        `#selected-edge:${props.selectedConnectionId ?? ''}`,
        `#selected-nodes:${hashIdSet(props.selectedNodeIds, 0x9e3779b9)}`,
        `#static:${hashIdSet(props.staticConnectionIds, 0x85ebca6b)}`,
        `#straight:${hashIdSet(props.forceStraightConnectionIds, 0xc2b2ae35)}`,
        `#skipFade${skipFadeSig}`,
        `#dense${props.isDenseMode ? 1 : 0}`,
        `#tier${hashTierMap(props.connectionRenderTierById, 0x27d4eb2f)}`,
        `#sw${sw}`,
        `#hit${props.connectionHitWidth ?? ''}`,
        `#op${op}`,
        `#color${props.connectionLineColor ?? ''}`,
        `#flow${flowOn}`,
        `#flowMode${flowMode}`,
        `#flowStyle${props.connectionFlowSettings?.startColor}:${props.connectionFlowSettings?.endColor}:${props.connectionFlowSettings?.speed}`,
    ].join('\n');
}

const areConnectionsLayerPropsEqual = (
    prev: ConnectionsLayerProps,
    next: ConnectionsLayerProps,
): boolean => getConnectionsRenderSignature(prev) === getConnectionsRenderSignature(next);

// 端点（输入圆点/输出+号）按需求不做任何视觉反馈，旧实现的 querySelectorAll 全文档清理为纯空转，
// 在 100+ 节点工程下每次签名变化都会走一遍三次 DOM 全表扫描，已整体移除。

// 计算初始路径（仅用于首次渲染）- 使用与useEdgeSystem一致的坐标计算
// 多线同口时起点、终点均对齐端点，不做垂直错开
const buildConnectionOffsets = (connections: Connection[]) => {
    const offsets = new Map<string, { startOffsetY: number; endOffsetY: number }>();
    for (const conn of connections) {
        offsets.set(conn.id, { startOffsetY: 0, endOffsetY: 0 });
    }
    return offsets;
};

/** 将 path d 写入连接组内所有 <path>（含动态挂载的 edge-bg / edge-flow） */
function syncConnectionGroupPathD(group: SVGGElement, pathD: string): void {
    group.querySelectorAll('path').forEach((p) => {
        p.setAttribute('d', pathD);
    });
}

/**
 * 结束连接线挂载淡入：交互期 CSS 会 animation:none，松手后若仍带 connection-mount-fade-in
 * 浏览器会从 opacity:0 重播淡入 → 肉眼像「选中后透明度闪一下」。
 */
export function finalizeConnectionMountAnimations(root: ParentNode = document): void {
    root.querySelectorAll('.connection-group.connection-mount-fade-in').forEach((el) => {
        el.setAttribute('data-conn-intro-done', '1');
        el.classList.remove('connection-mount-fade-in');
    });
}

/** 选中升层 / 已结束 intro：不要重播 connection-mount-fade-in（否则会从 opacity 0 闪一下） */
export function shouldSkipConnectionMountFade(params: {
    introDone: boolean;
    isHighlight: boolean;
    isVisualPromotion: boolean;
    skipAlways?: boolean;
    isStaticVisual?: boolean;
}): boolean {
    return (
        params.skipAlways === true ||
        params.isStaticVisual === true ||
        params.introDone ||
        params.isHighlight ||
        params.isVisualPromotion
    );
}

export const calculateInitialPath = (
    fromNode: CanvasNode,
    toNode: CanvasNode,
    startOffsetY: number = 0,
    endOffsetY: number = 0,
    overrideStartWorld?: { x: number; y: number },
    overrideEndWorld?: { x: number; y: number },
    zoom: number = 1,
    connectionCount: number = 0,
    targetIncomingCount: number = 1,
    sourceOutgoingCount: number = 1,
    sourceDistinctOutgoingTargets: number = 1,
    fromNodeId?: string,
    toNodeId?: string,
    forceStraightLine?: boolean,
): {
    pathD: string;
    midX: number;
    midY: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
} => {
    let startX, startY, endX, endY;

    if (overrideStartWorld) {
        startX = overrideStartWorld.x;
        startY = overrideStartWorld.y + startOffsetY;
    } else {
        const fromCache = getNodeSizeCache(fromNode.id);
        if (fromCache) {
            startX = fromCache.x + fromCache.width;
            startY = fromCache.y + fromCache.height / 2 + startOffsetY;
        } else {
            startX = fromNode.x + fromNode.width;
            startY = fromNode.y + fromNode.height / 2 + startOffsetY;
        }
    }

    if (overrideEndWorld) {
        endX = overrideEndWorld.x;
        endY = overrideEndWorld.y + endOffsetY;
    } else {
        const toCache = getNodeSizeCache(toNode.id);
        if (toCache) {
            endX = toCache.x;
            endY = toCache.y + toCache.height / 2 + endOffsetY;
        } else {
            endX = toNode.x;
            endY = toNode.y + toNode.height / 2 + endOffsetY;
        }
    }

    const endpointGapWorld = getConnectionEndpointGapWorld(zoom);
    startX += endpointGapWorld;
    endX -= endpointGapWorld;
    
    const geom = buildConnectionPathGeom(startX, startY, endX, endY, {
        zoom,
        connectionCount,
        targetIncomingCount,
        sourceOutgoingCount,
        sourceDistinctOutgoingTargets,
        fromNodeId,
        toNodeId,
        forceStraightLine,
    });
    
    return {
        pathD: geom.pathD,
        midX: (startX + endX) / 2,
        midY: (startY + endY) / 2,
        x0: geom.x0,
        y0: geom.y0,
        x1: geom.x1,
        y1: geom.y1,
        x2: geom.x2,
        y2: geom.y2,
        x3: geom.x3,
        y3: geom.y3,
    };
};

// 单条连接线组件 - 只渲染结构，路径由Direct-DOM更新
const ConnectionLine = memo<{
    connection: Connection;
    fromNode: CanvasNode;
    toNode: CanvasNode;
    view: { x: number; y: number; zoom: number };
    startOffsetY: number;
    endOffsetY: number;
    isSelected: boolean;
    /** 端点节点被选中时提亮关联连接线 */
    isRelatedToSelected: boolean;
    isTaskActiveOnThisEdge: boolean;
    isFlowActive: boolean;
    isDark: boolean;
    isPanning: boolean;
    onDelete: () => void;
    onSelect: () => void;
    /** 收纳夹端点：from 用 output（右侧），to 用 input（左侧） */
    overrideStartWorld?: { x: number; y: number };
    overrideEndWorld?: { x: number; y: number };
    connectionCount: number;
    targetIncomingCount: number;
    sourceOutgoingCount: number;
    sourceDistinctOutgoingTargets: number;
    strokeWidths: ConnectionStrokeWidths;
    opacityPercent: number;
    connectionLineColor?: string;
    enableGenerationConnectionFlow: boolean;
    connectionFlowSettings: Readonly<ConnectionFlowSettings>;
    /** false = 静态连线：只渲染透明 hit path（视觉描边由 StaticConnectionsCanvas 承担） */
    renderVisual?: boolean;
    forceStraightLine?: boolean;
    skipMountFadeAlways?: boolean;
    /** false = 不挂 20px 命中热区（LOD / 远距） */
    showHitPath?: boolean;
}>(({ connection, fromNode, toNode, view, startOffsetY, endOffsetY, isSelected, isRelatedToSelected, isTaskActiveOnThisEdge, isFlowActive, isDark, isPanning, onDelete, onSelect, overrideStartWorld, overrideEndWorld, connectionCount, targetIncomingCount, sourceOutgoingCount, sourceDistinctOutgoingTargets, strokeWidths, opacityPercent, connectionLineColor, enableGenerationConnectionFlow, connectionFlowSettings, renderVisual = true, forceStraightLine, skipMountFadeAlways, showHitPath = true }) => {
    const { pathD, x0, y0, x3, y3 } = React.useMemo(
        () => calculateInitialPath(fromNode, toNode, startOffsetY, endOffsetY, overrideStartWorld, overrideEndWorld, view.zoom, connectionCount, targetIncomingCount, sourceOutgoingCount, sourceDistinctOutgoingTargets, fromNode.id, toNode.id, forceStraightLine),
        [
            fromNode.id,
            fromNode.x,
            fromNode.y,
            fromNode.width,
            fromNode.height,
            toNode.id,
            toNode.x,
            toNode.y,
            toNode.width,
            toNode.height,
            startOffsetY,
            endOffsetY,
            overrideStartWorld?.x,
            overrideStartWorld?.y,
            overrideEndWorld?.x,
            overrideEndWorld?.y,
            view.zoom,
            connectionCount,
            targetIncomingCount,
            sourceOutgoingCount,
            sourceDistinctOutgoingTargets,
            fromNode.id,
            toNode.id,
            forceStraightLine,
        ]
    );

    // 端点选中与静态层保持全亮，切到 SVG 拖动时不降亮；hover 仍用半透明描边。
    const [hovered, setHovered] = useState(false);
    const [hoverSweepActive, setHoverSweepActive] = useState(false);
    useEffect(() => {
        if (!enableGenerationConnectionFlow || !hovered) {
            setHoverSweepActive(false);
            return;
        }
        const timer = window.setTimeout(() => setHoverSweepActive(true), CONNECTION_FLOW_HOVER_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [enableGenerationConnectionFlow, hovered]);
    const isSoftActive = hovered || isRelatedToSelected;
    const shouldHighlight = isSelected || isSoftActive;
    const edgeStrokeState: QiaodoumayiEdgeStrokeState = isSelected || isRelatedToSelected ? 'selected' : hovered ? 'active' : 'idle';
    const shouldShowEnergyFlow = enableGenerationConnectionFlow && (isFlowActive || (hovered && hoverSweepActive));
    const zoomFade = getConnectionZoomOpacityFactor(view.zoom);
    const baseGroupOpacity = shouldHighlight
        ? 1
        : getConnectionIdleGroupOpacity(isDark, opacityPercent);
    const showVisualStroke = renderVisual || hovered || isSelected || shouldShowEnergyFlow;

    const groupRef = useRef<SVGGElement>(null);
    const [introDone, setIntroDone] = useState(false);
    const wasRenderVisualRef = useRef(renderVisual);
    const hasMountedRef = useRef(false);
    const isVisualPromotion = hasMountedRef.current && renderVisual && !wasRenderVisualRef.current;
    wasRenderVisualRef.current = renderVisual;
    hasMountedRef.current = true;
    const skipMountFade = shouldSkipConnectionMountFade({
        introDone,
        isHighlight: shouldHighlight,
        isVisualPromotion,
        skipAlways: skipMountFadeAlways,
        isStaticVisual: !renderVisual,
    });

    useLayoutEffect(() => {
        const g = groupRef.current;
        const completeIntro = () => {
            if (g) {
                g.setAttribute('data-conn-intro-done', '1');
                g.classList.remove('connection-mount-fade-in');
            }
            setIntroDone(true);
        };

        if (skipMountFade) {
            completeIntro();
            return;
        }
        if (!g || g.getAttribute('data-conn-intro-done') === '1') {
            setIntroDone(true);
            return;
        }

        const panningOrZooming = getCanvasPanning() || getCanvasZooming();
        // 节点拖 / 框选升层重挂：立刻收口，避免松手从 opacity 0 闪一下。
        // 平移/缩放冻裁切：新线多在松手后进树，等手势结束再淡入。
        if (
            document.body.classList.contains('canvas-node-dragging')
            || (isCanvasViewInteracting() && !panningOrZooming)
        ) {
            completeIntro();
            return;
        }

        let timer = 0;
        let raf = 0;
        const startFadeTimer = () => {
            timer = window.setTimeout(
                completeIntro,
                stableFadeDelayMs(connection.id) + 220 + 32,
            );
        };
        const waitUntilIdle = () => {
            if (getCanvasPanning() || getCanvasZooming()) {
                raf = window.requestAnimationFrame(waitUntilIdle);
                return;
            }
            startFadeTimer();
        };
        waitUntilIdle();
        return () => {
            if (raf) window.cancelAnimationFrame(raf);
            window.clearTimeout(timer);
        };
    }, [connection.id, skipMountFade]);

    // 路径 d 仅由本 effect（空闲）与 updateEdgesDOM / updateEdgesForGroupDrag（平移/缩放/拖节点）写入。
    // 勿在 JSX 上挂 d={pathD}：平移结束或拖节点时父组件重渲染会把 d 写回 React state 里的旧坐标，
    // 与 DOM 直驱的新坐标叠加 →「平移后再拖节点出现两根线」。
    useLayoutEffect(() => {
        if (getCanvasPanning() || getCanvasZooming() || isCanvasViewInteracting() || getCanvasStackDragging()) {
            return;
        }
        // 组拖 / 多节点拖动由 updateEdgesForGroupDrag 独占写 path；此处若用 React 旧 x/y 覆盖会断线。
        // 但 Canvas2D → SVG 刚提升的框选内部线没有 d，允许只补一次起点直线路径，
        // 随后仍由组拖缓存的 transform / 绝对端点独占更新。
        if (isGroupEdgeDragActive()) {
            const group = groupRef.current;
            if (
                forceStraightLine &&
                group &&
                Array.from(group.querySelectorAll('path.edge-main')).some(
                    (path) => !path.getAttribute('d'),
                )
            ) {
                syncConnectionGroupPathD(group, pathD);
            }
            return;
        }
        if (getActiveNodeDragIds().size > 0) {
            return;
        }
        const group = groupRef.current;
        if (!group) return;
        const fromCache = overrideStartWorld ? undefined : getNodeSizeCache(fromNode.id);
        const toCache = overrideEndWorld ? undefined : getNodeSizeCache(toNode.id);
        const cacheDiffers =
            (fromCache != null && (fromCache.x !== fromNode.x || fromCache.y !== fromNode.y || fromCache.width !== fromNode.width || fromCache.height !== fromNode.height)) ||
            (toCache != null && (toCache.x !== toNode.x || toCache.y !== toNode.y || toCache.width !== toNode.width || toCache.height !== toNode.height));
        const livePathD = cacheDiffers
            ? calculateInitialPath(
                fromNode,
                toNode,
                startOffsetY,
                endOffsetY,
                overrideStartWorld,
                overrideEndWorld,
                view.zoom,
                connectionCount,
                targetIncomingCount,
                sourceOutgoingCount,
                sourceDistinctOutgoingTargets,
                fromNode.id,
                toNode.id,
                forceStraightLine,
            ).pathD
            : pathD;
        syncConnectionGroupPathD(group, livePathD);
    }, [
        pathD,
        shouldHighlight,
        shouldShowEnergyFlow,
        connection.id,
        fromNode.id,
        fromNode.x,
        fromNode.y,
        fromNode.width,
        fromNode.height,
        toNode.id,
        toNode.x,
        toNode.y,
        toNode.width,
        toNode.height,
        startOffsetY,
        endOffsetY,
        overrideStartWorld?.x,
        overrideStartWorld?.y,
        overrideEndWorld?.x,
        overrideEndWorld?.y,
        view.zoom,
        connectionCount,
        targetIncomingCount,
        sourceOutgoingCount,
        sourceDistinctOutgoingTargets,
        forceStraightLine,
    ]);
    
    return (
        <g 
            ref={groupRef}
            data-connection-id={connection.id}
            className={skipMountFade ? 'connection-group' : 'connection-group connection-mount-fade-in'}
            data-conn-intro-done={skipMountFade ? '1' : undefined}
            data-conn-highlight={shouldHighlight ? 'true' : undefined}
            data-energy={shouldShowEnergyFlow ? 'true' : undefined}
            style={{
                ['--conn-idle-stroke' as any]: getQiaodoumayiEdgeStrokeColor(isDark, 'idle', connectionLineColor),
                ['--conn-idle-opacity' as any]: String(getConnectionIdleGroupOpacity(isDark, opacityPercent) * zoomFade),
                ['--conn-target-opacity' as any]: String(baseGroupOpacity * zoomFade),
                ['--conn-fade-delay' as any]: `${stableFadeDelayMs(connection.id)}ms`,
                opacity: 'var(--conn-target-opacity)' as any,
            }}
        >
            {/* pointer-events: stroke keeps hit testing even when the path is excluded from painting. */}
            {showHitPath && (
            <path 
                className="edge-hit-path"
                stroke="transparent" 
                visibility="hidden"
                strokeWidth={strokeWidths.hit}
                fill="none"
                strokeLinecap="round"
                style={{ pointerEvents: isPanning ? 'none' : 'stroke', cursor: isPanning ? 'default' : 'pointer' }}
                onMouseEnter={() => {
                    if (!isPanning) setHovered(true);
                }}
                onMouseLeave={() => setHovered(false)}
                onMouseDown={(e) => {
                    // 不 stopPropagation：让画布 mousedown 进入待定平移，连线上拖动也能拖动画布
                    (e.currentTarget as SVGPathElement).dataset.edgePointerX = String(e.clientX);
                    (e.currentTarget as SVGPathElement).dataset.edgePointerY = String(e.clientY);
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    // 拖动超过阈值时由画布接管平移；此处仅保留「单击选中连线」
                    const el = e.currentTarget as SVGPathElement;
                    const sx = Number(el.dataset.edgePointerX ?? e.clientX);
                    const sy = Number(el.dataset.edgePointerY ?? e.clientY);
                    const dx = e.clientX - sx;
                    const dy = e.clientY - sy;
                    if (dx * dx + dy * dy >= 16) return;
                    if (getCanvasPanning() || isCanvasViewInteracting()) return;
                    onSelect();
                }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onDelete();
                }}
                onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDelete();
                }}
            />
            )}
            
            {/* 主 path 始终保留在 DOM：Canvas2D 静态态只隐藏描边。
              * 框选组拖提升为 SVG 时无需临时挂载新 path，可直接显隐并复用已有 d，避免起手空帧。 */}
            <path
                className="edge-main"
                stroke={
                    shouldShowEnergyFlow
                        ? `${connectionFlowSettings.startColor}50`
                        : getQiaodoumayiEdgeStrokeColor(isDark, edgeStrokeState, connectionLineColor)
                }
                strokeWidth={strokeWidths.main}
                fill="none"
                strokeLinecap="round"
                /* 不给 stroke 加过渡：松手时 .canvas-interacting 卸掉会让所有线跑 150ms 渐变。 */
                style={{
                    pointerEvents: 'none',
                    visibility: showVisualStroke ? 'visible' : 'hidden',
                }}
            />

            {shouldShowEnergyFlow && <ConnectionFlowHighlight id={`edge-${connection.id}`} pathD={pathD}
                fromX={x0} fromY={y0} toX={x3} toY={y3} zoom={view.zoom}
                strokeWidth={strokeWidths.main} isDark={isDark} settings={connectionFlowSettings}
                priority={isSelected ? 3 : hovered ? 2 : isTaskActiveOnThisEdge ? 1 : 0} />}
        </g>
    );
});

ConnectionLine.displayName = 'ConnectionLine';

// 正在连接的预览线（默认灰线）
const ConnectingLine = memo<{
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    isDark: boolean;
    isReverse?: boolean;
    groupRef?: React.RefObject<SVGGElement>;
    /** 画布缩放，用于缩小时淡化预览线（与 ConnectionLine 一致） */
    zoom?: number;
    strokeWidth?: number;
    opacityPercent?: number;
}>(({ fromX, fromY, toX, toY, isDark, isReverse, groupRef, zoom = 1, strokeWidth, opacityPercent = CONNECTION_LINE_OPACITY_MAX }) => {
    const pathD = buildConnectionPathD(fromX, fromY, toX, toY, { isReverse, zoom, connectionCount: 0 });
    const strokeColor = isDark ? CONNECTION_PREVIEW_STROKE_DARK : CONNECTION_PREVIEW_STROKE_LIGHT;
    const zoomFade = getConnectionZoomOpacityFactor(zoom);
    const lineOpacity = zoomFade * getConnectionOpacityScale(opacityPercent);
    const strokeWidths = buildConnectionStrokeWidths(
        strokeWidth != null ? strokeWidth : CONNECTION_STROKE_WIDTH_DEFAULT,
    );
    const connectingStroke = strokeWidths.connecting;

    return (
        <g
            className="connecting-line"
            ref={groupRef}
            data-is-reverse={isReverse ? 'true' : 'false'}
            style={{ opacity: lineOpacity, transition: shouldDisableQiaodoumayiEdgeTransition(0, zoom) ? undefined : 'opacity 0.22s ease' }}
        >
            <path
                d={pathD}
                stroke={strokeColor}
                strokeWidth={connectingStroke}
                fill="none"
                strokeLinecap="butt"
            />
        </g>
    );
});

ConnectingLine.displayName = 'ConnectingLine';

/**
 * 拉线预览：挂载后不再随 React 重渲染更新 path（避免 1K/2K 下 mousePos 滞后覆盖 DOM 直驱导致线端左跳）。
 * 线端坐标仅由 updateConnectingLineDOM + groupRef / data-multi-connecting-line 在 mousemove 中更新。
 */
const ConnectingLinePreview = memo<{
    fromX: number;
    fromY: number;
    isDark: boolean;
    isReverse?: boolean;
    groupRef?: React.RefObject<SVGGElement>;
    /** 多选批量拉线：供 updateConnectingLineDOM 通过 data 属性定位对应预览线 */
    lineId?: string;
    zoom?: number;
    strokeWidth?: number;
    opacityPercent?: number;
    enableConnectionFlow?: boolean;
    connectionFlowSettings?: Readonly<ConnectionFlowSettings>;
}>(
    ({
        fromX,
        fromY,
        isDark,
        isReverse,
        groupRef,
        lineId,
        zoom = 1,
        strokeWidth,
        opacityPercent = CONNECTION_LINE_OPACITY_MAX,
        enableConnectionFlow = true,
        connectionFlowSettings = CONNECTION_FLOW_DEFAULTS,
    }) => {
        // 保持 d 的 React 属性不变；设置/主题更新不能覆盖鼠标直写的当前端点。
        const pathD = useRef(buildConnectionPathD(fromX, fromY, fromX, fromY, { isReverse })).current;
        const localGroupRef = useRef<SVGGElement>(null);
        const actualGroupRef = groupRef ?? localGroupRef;
        const strokeColor = enableConnectionFlow ? `${connectionFlowSettings.startColor}50`
            : isDark ? CONNECTION_PREVIEW_STROKE_DARK : CONNECTION_PREVIEW_STROKE_LIGHT;
        const zoomFade = getConnectionZoomOpacityFactor(zoom);
        const lineOpacity = zoomFade * getConnectionOpacityScale(opacityPercent);
        const strokeWidths = buildConnectionStrokeWidths(
            strokeWidth != null ? strokeWidth : CONNECTION_STROKE_WIDTH_DEFAULT,
        );
        const connectingStroke = strokeWidths.connecting;
        useLayoutEffect(() => {
            const group = actualGroupRef.current;
            if (!group) return;
            connectingLineDomCache.delete(group);
            const latest = connectingLineGeometry.get(group);
            if (latest) {
                updateConnectingLineDOM(group, latest.fromX, latest.fromY, latest.toX, latest.toY);
                return;
            }
            const currentD = group.querySelector('.edge-preview-main')?.getAttribute('d');
            if (currentD) group.querySelectorAll('path').forEach(path => path.setAttribute('d', currentD));
        }, [actualGroupRef, enableConnectionFlow, connectionFlowSettings]);

        return (
            <g
                className="connecting-line"
                ref={actualGroupRef}
                data-multi-connecting-line={lineId}
                data-is-reverse={isReverse ? 'true' : 'false'}
                data-view-zoom={String(zoom)}
                style={{ opacity: lineOpacity, transition: shouldDisableQiaodoumayiEdgeTransition(0, zoom) ? undefined : 'opacity 0.22s ease' }}
            >
                <path
                    className="edge-preview-main"
                    d={pathD}
                    stroke={strokeColor}
                    strokeWidth={connectingStroke}
                    fill="none"
                    strokeLinecap="butt"
                    strokeLinejoin="round"
                />
                {enableConnectionFlow && <ConnectionFlowHighlight id={`preview-${isReverse ? 'in' : 'out'}-${lineId ?? 'single'}`}
                    pathD={pathD} fromX={fromX} fromY={fromY} toX={fromX} toY={fromY} zoom={zoom}
                    strokeWidth={connectingStroke} isDark={isDark} settings={connectionFlowSettings} priority={100} />}
            </g>
        );
    },
    (prev, next) => prev.isDark === next.isDark && prev.strokeWidth === next.strokeWidth
        && prev.opacityPercent === next.opacityPercent && prev.enableConnectionFlow === next.enableConnectionFlow
        && prev.connectionFlowSettings === next.connectionFlowSettings,
);

ConnectingLinePreview.displayName = 'ConnectingLinePreview';

// 主组件
const ConnectionsLayerComponent: React.FC<ConnectionsLayerProps> = ({
    connections,
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    selectedNodeId,
    selectedNodeIds,
    selectedConnectionId,
    onSelectConnection,
    isDark,
    isPanning,
    onDeleteConnection,
    svgRef,
    collectionEndpoints,
    intraGroupConnectionIds,
    enableGenerationConnectionFlow = true,
    generationConnectionFlowMode = 'default',
    connectionFlowSettings = CONNECTION_FLOW_DEFAULTS,
    connectionLineStrokeWidth = CONNECTION_STROKE_WIDTH_DEFAULT,
    connectionLineOpacityPercent = CONNECTION_LINE_OPACITY_MAX,
    connectionLineColor,
    staticConnectionIds,
    forceStraightConnectionIds,
    skipConnectionMountFade = false,
    connectionHitWidth,
}) => {
    const edgeGradientOff = shouldDisableQiaodoumayiEdgeGradient(nodes.length, view.zoom);
    const showHitPath = shouldRenderQiaodoumayiEdgeHitPath(nodes.length, view.zoom);
    const flowVisualEnabled = enableGenerationConnectionFlow && generationConnectionFlowMode !== 'off' && !edgeGradientOff;
    const strokeWidths = React.useMemo(() => {
        const visual = clampConnectionLineStrokeWidth(connectionLineStrokeWidth);
        const hit = connectionHitWidth ?? CONNECTION_STROKE.hit;
        const base = buildConnectionStrokeWidths(visual, hit);
        // 多线时收窄透明热区，减轻 SVG 描边合成（仍可点选）
        if (connections.length >= 28) {
            return { ...base, hit: Math.min(base.hit, 10) };
        }
        return base;
    }, [connectionHitWidth, connectionLineStrokeWidth, connections.length, view.zoom]);
    const isDarkRef = useRef(isDark);
    isDarkRef.current = isDark;
    useEffect(() => {
        const applyLive = () => {
            const live = getConnectionLineStrokeLive();
            if (live == null) return;
            applyConnectionStrokeToDom(live, isDarkRef.current);
        };
        applyLive();
        return subscribeConnectionLineStrokeLive(applyLive);
    }, []);
    const opacityPercent = clampConnectionLineOpacityPercent(connectionLineOpacityPercent);
    const internalSvgRef = useRef<SVGSVGElement>(null);
    const actualSvgRef = svgRef || internalSvgRef;
    
    const nodesMap = React.useMemo(() => createCanvasNodeIndex(nodes).byId, [nodes]);

    const connectionOffsets = React.useMemo(() => buildConnectionOffsets(connections), [connections]);
    const connectionCount = connections.length;
    const incomingCountByNodeId = React.useMemo(
        () => buildNodeIncomingConnectionCounts(connections),
        [connections],
    );
    const distinctOutgoingTargetsByNodeId = React.useMemo(
        () => buildNodeOutgoingDistinctTargetCounts(connections),
        [connections],
    );
    const outgoingCountByNodeId = React.useMemo(
        () => buildNodeOutgoingConnectionCounts(connections),
        [connections],
    );

    // 流光边由 taskRuntimeStore 的全局「生成中」版本驱动：任务起/止只重算这里，不再回 App 根 render。
    const taskActiveConnectionIds = useTaskActiveConnectionIds(
        connections,
        nodesMap,
        flowVisualEnabled,
    );
    const activeFlowIds = React.useMemo(() => {
        if (!flowVisualEnabled) return new Set<string>();
        const priority = (conn: Connection) => conn.id === selectedConnectionId ? 3
            : selectedNodeIds.has(conn.from) || selectedNodeIds.has(conn.to)
                || conn.from === selectedNodeId || conn.to === selectedNodeId ? 2
            : taskActiveConnectionIds.has(conn.id) ? 1 : 0;
        return new Set(connections.filter(conn => priority(conn) > 0)
            .sort((a, b) => priority(b) - priority(a)).slice(0, CONNECTION_FLOW_MAX_ACTIVE).map(conn => conn.id));
    }, [connections, flowVisualEnabled, selectedConnectionId, selectedNodeId, selectedNodeIds, taskActiveConnectionIds]);

    const connectionsRenderSignature = React.useMemo(
        () =>
            getConnectionsRenderSignature({
                connections,
                nodes,
                view,
                viewportWidth,
                viewportHeight,
                selectedNodeId,
                selectedNodeIds,
                selectedConnectionId,
                onSelectConnection,
                isDark,
                // isPanning 仍传入以满足类型要求，但签名函数内部不再读取：
                // 平移不改变连线几何，动画隐藏由 CSS visibility:hidden 处理。
                isPanning: false, // 占位，签名不使用
                onDeleteConnection,
                svgRef: actualSvgRef,
                collectionEndpoints,
                intraGroupConnectionIds,
                enableGenerationConnectionFlow: flowVisualEnabled,
                generationConnectionFlowMode,
                connectionFlowSettings,
                connectionLineStrokeWidth,
                connectionLineOpacityPercent,
                connectionLineColor,
                staticConnectionIds,
                forceStraightConnectionIds,
                skipConnectionMountFade,
            }),
        [
            connections,
            nodes,
            view,
            viewportWidth,
            viewportHeight,
            selectedNodeId,
            selectedNodeIds,
            selectedConnectionId,
            onSelectConnection,
            isDark,
            // isPanning 已从签名依赖中移除（平移不触发连线重渲染）
            onDeleteConnection,
            actualSvgRef,
            collectionEndpoints,
            intraGroupConnectionIds,
            enableGenerationConnectionFlow,
            generationConnectionFlowMode,
            connectionFlowSettings,
            edgeGradientOff,
            connectionLineStrokeWidth,
            connectionLineOpacityPercent,
            connectionLineColor,
            staticConnectionIds,
            forceStraightConnectionIds,
            skipConnectionMountFade,
        ],
    );
    const prevConnectionsRenderSignatureRef = useRef(connectionsRenderSignature);
    useLayoutEffect(() => {
        if (prevConnectionsRenderSignatureRef.current !== connectionsRenderSignature) {
            clearConnectionDomCache();
            prevConnectionsRenderSignatureRef.current = connectionsRenderSignature;
        }
    }, [connectionsRenderSignature]);

    // 稳定化回调引用：避免内联箭头函数每次渲染创建新引用导致
    // ConnectionLine（React.memo）的浅比较失效 → 全量子组件重渲染。
    // 仅当 onDeleteConnection / onSelectConnection / connections 变化时才重建。
    const stableDeleteHandlers = React.useMemo(() => {
        const map = new Map<string, () => void>();
        for (const conn of connections) {
            map.set(conn.id, () => onDeleteConnection(conn.id));
        }
        return map;
    }, [onDeleteConnection, connections]);

    const stableSelectHandlers = React.useMemo(() => {
        const map = new Map<string, () => void>();
        for (const conn of connections) {
            map.set(conn.id, () => onSelectConnection(conn.id));
        }
        return map;
    }, [onSelectConnection, connections]);

    return (
        <>
            {connections
                .filter(conn => nodesMap.get(conn.from) && nodesMap.get(conn.to))
                .map((conn, index) => {
                const fromNode = nodesMap.get(conn.from)!;
                const toNode = nodesMap.get(conn.to)!;
                const offsets = connectionOffsets.get(conn.id) || { startOffsetY: 0, endOffsetY: 0 };
                const overrideStartWorld = getConnectionVirtualEndpoint(
                    conn,
                    conn.from,
                    collectionEndpoints,
                    intraGroupConnectionIds,
                    'output',
                );
                const overrideEndWorld = getConnectionVirtualEndpoint(
                    conn,
                    conn.to,
                    collectionEndpoints,
                    intraGroupConnectionIds,
                    'input',
                );
                
                const isSelected = selectedConnectionId === conn.id;
                const isRelatedToSelected =
                    selectedNodeId === conn.from ||
                    selectedNodeId === conn.to ||
                    selectedNodeIds.has(conn.from) ||
                    selectedNodeIds.has(conn.to);

                const isTaskActiveOnThisEdge = taskActiveConnectionIds.has(conn.id);
                const isStaticConnection = staticConnectionIds?.has(conn.id) ?? false;
                const isIntraGroupConnection = intraGroupConnectionIds?.has(conn.id) ?? false;
                
                return (
                    <ConnectionLine
                        key={conn.id || `conn-${conn.from}-${conn.to}-${index}`}
                        connection={conn}
                        fromNode={fromNode}
                        toNode={toNode}
                        view={view}
                        startOffsetY={offsets.startOffsetY}
                        endOffsetY={offsets.endOffsetY}
                        isSelected={isSelected}
                        isRelatedToSelected={isRelatedToSelected}
                        isTaskActiveOnThisEdge={isTaskActiveOnThisEdge}
                        isFlowActive={activeFlowIds.has(conn.id)}
                        renderVisual={!isStaticConnection || isIntraGroupConnection}
                        isDark={isDark}
                        isPanning={isPanning}
                        onDelete={stableDeleteHandlers.get(conn.id) ?? (() => {})}
                        onSelect={stableSelectHandlers.get(conn.id) ?? (() => {})}
                        overrideStartWorld={overrideStartWorld}
                        overrideEndWorld={overrideEndWorld}
                        connectionCount={connectionCount}
                        targetIncomingCount={incomingCountByNodeId.get(conn.to) ?? 1}
                        sourceOutgoingCount={outgoingCountByNodeId.get(conn.from) ?? 1}
                        sourceDistinctOutgoingTargets={distinctOutgoingTargetsByNodeId.get(conn.from) ?? 1}
                        strokeWidths={strokeWidths}
                        opacityPercent={opacityPercent}
                        connectionLineColor={connectionLineColor}
                        enableGenerationConnectionFlow={flowVisualEnabled}
                        connectionFlowSettings={connectionFlowSettings}
                        forceStraightLine={forceStraightConnectionIds?.has(conn.id)}
                        skipMountFadeAlways={skipConnectionMountFade}
                        showHitPath={showHitPath}
                    />
                );
            })}
        </>
    );
};

export const ConnectionsLayer = memo(ConnectionsLayerComponent, areConnectionsLayerPropsEqual);
export { ConnectingLine, ConnectingLinePreview };

// 直接更新连接线DOM的工具函数（保持向后兼容）
const connectingLineDomCache = new WeakMap<SVGGElement, {
    paths: SVGPathElement[]; circle: SVGCircleElement | null; gradient: SVGLinearGradientElement | null;
}>();
const connectingLineGeometry = new WeakMap<SVGGElement, { fromX: number; fromY: number; toX: number; toY: number }>();

function connectingLineDomParts(groupEl: SVGGElement) {
    const cached = connectingLineDomCache.get(groupEl);
    if (cached && cached.paths.every((path) => path.isConnected)) return cached;
    const next = {
        paths: Array.from(groupEl.querySelectorAll('path')),
        circle: groupEl.querySelector('circle'),
        gradient: groupEl.querySelector<SVGLinearGradientElement>('[data-connection-flow-gradient]'),
    };
    connectingLineDomCache.set(groupEl, next);
    return next;
}

export const updateConnectingLineDOM = (
    groupEl: SVGGElement | null,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number
) => {
    if (!groupEl) return;
    connectingLineGeometry.set(groupEl, { fromX, fromY, toX, toY });
    
    const isReverse = groupEl.dataset.isReverse === 'true';
    const zoom = Number(groupEl.dataset.viewZoom);
    const connectionCount = Number(groupEl.dataset.connectionCount);
    const pathD = buildConnectionPathD(fromX, fromY, toX, toY, {
        isReverse,
        zoom: Number.isFinite(zoom) ? zoom : 1,
        connectionCount: Number.isFinite(connectionCount) ? connectionCount : 0,
    });
    
    const { paths, circle, gradient } = connectingLineDomParts(groupEl);
    for (const path of paths) path.setAttribute('d', pathD);
    if (gradient) updateConnectionFlowGradient(gradient, fromX, fromY, toX, toY, Number.isFinite(zoom) ? zoom : 1);
    
    if (circle) {
        circle.setAttribute('cx', String(toX));
        circle.setAttribute('cy', String(toY));
    }
};

export default ConnectionsLayer;
