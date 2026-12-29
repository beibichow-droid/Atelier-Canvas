import { useRef, useCallback, useEffect } from 'react';
import type { Connection } from '../types';
import { pathStringCache } from '../utils/objectPool'; // 【第三阶段优化】路径缓存
import {
    buildConnectionPathD,
    buildCubicBezierPathD,
    buildStraightLinePathD,
    buildNodeIncomingConnectionCounts,
    buildNodeOutgoingConnectionCounts,
    buildNodeOutgoingDistinctTargetCounts,
    getConnectionEndpointGapWorld,
    resolveConnectionForceStraightLine,
    shouldSkipConnectionUpdateDuringNodeDrag,
} from '../utils/connectionPathConfig';
import { getAppliedCanvasRenderScale } from '../utils/canvasRenderScale';
import { getActiveNodeDragIds } from '../utils/canvasDragState';
import { getCanvasNodeDragLivePosition } from '../utils/canvasNodeDragLive';
import { getConnectionVirtualEndpoint } from '../utils/groupIntraConnectionDisplay';

/**
 * Direct-DOM Linker Pattern for Edge/Connection rendering
 * 
 * This system bypasses React's render cycle entirely for performance.
 * All edge updates are done via direct DOM manipulation using setAttribute.
 * 
 * 【第三阶段优化】Canvas降级：200+连接线时使用Canvas批量绘制
 */

// 【第三阶段优化】Canvas降级阈值
const CANVAS_FALLBACK_THRESHOLD = 200; // 从300降到200

interface EdgeSystemConfig {
    svgContainerRef: React.RefObject<SVGSVGElement>;
    connectionsRef: React.RefObject<Connection[]>;
    viewRef: React.RefObject<{ x: number; y: number; zoom: number }>;
    isDark: boolean;
    // 【第三阶段优化】Canvas容器引用
    canvasContainerRef?: React.RefObject<HTMLCanvasElement>;
}

interface NodeRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

// 全局缓存Maps
const nodeElementsMap = new Map<string, HTMLElement>();
const nodeSizeCache = new Map<string, { x: number; y: number; width: number; height: number }>();
/**
 * 【内存】nodeSizeCache 卸载只摘 DOM 引用、不删条目，长会话内随累计节点数单调增长。
 * 加上限 + LRU：只保留最近使用过的节点尺寸（视口外对端连线锚点只依赖最近一批）。
 */
const MAX_NODE_SIZE_CACHE = 3000;
const nodeSizeCacheOrder: string[] = [];

function setNodeSizeCache(nodeId: string, rect: { x: number; y: number; width: number; height: number }): void {
    if (!nodeSizeCache.has(nodeId)) {
        nodeSizeCacheOrder.push(nodeId);
    }
    nodeSizeCache.set(nodeId, rect);
    while (nodeSizeCacheOrder.length > MAX_NODE_SIZE_CACHE) {
        const oldest = nodeSizeCacheOrder.shift();
        if (oldest) nodeSizeCache.delete(oldest);
    }
}
/**
 * 连接 id → <g data-connection-id> 缓存。
 *
 * 只缓存 group 引用，path 的 d 每帧用 group.querySelectorAll('path') 实时枚举后写入，
 * 避免 React 增删 edge-bg/edge-flow 或替换子节点后，缓存的 path 数组仍指向已卸载元素（双线鬼影）。
 *
 * group 被卸载时 isConnected=false，下次 updateEdgesDOM 会重查并重建缓存项。
 */
interface ConnectionDomCacheEntry {
    group: SVGGElement;
}
const connectionDomCache = new Map<string, ConnectionDomCacheEntry>();

/** 平移结束 / 连线层重挂载后清空，避免缓存的 <g> 与 React 新 path 脱节 */
export function clearConnectionDomCache(): void {
    connectionDomCache.clear();
}

let dragVisibilityConnectionRef: Connection[] | null = null;
let dragVisibilityNodeIdsKey = '';

/**
 * 拖动期保留当前节点关联线，隐藏其余已挂载 SVG group。
 * 标记只在拖动集合或可见连线集合变化时更新，不进入每帧路径刷新热路径。
 */
export function markDragRelatedConnectionGroups(
    draggedNodeIds: Iterable<string>,
    connections: Connection[],
    svgContainer: SVGSVGElement | null,
): void {
    if (!svgContainer) return;
    const dragged = new Set(draggedNodeIds);
    const nodeIdsKey = [...dragged].sort().join(',');
    if (dragVisibilityConnectionRef === connections && dragVisibilityNodeIdsKey === nodeIdsKey) return;

    dragVisibilityConnectionRef = connections;
    dragVisibilityNodeIdsKey = nodeIdsKey;
    for (const connection of connections) {
        const group = resolveConnectionGroup(connection.id, svgContainer);
        if (!group) continue;
        group.dataset.dragRelated =
            dragged.has(connection.from) || dragged.has(connection.to) ? 'true' : 'false';
    }
}

/** 拖动结束后移除 SVG 连线可见性标记。 */
export function clearDragRelatedConnectionGroups(svgContainer: SVGSVGElement | null): void {
    dragVisibilityConnectionRef = null;
    dragVisibilityNodeIdsKey = '';
    svgContainer?.querySelectorAll<SVGGElement>('[data-drag-related]').forEach((group) => {
        delete group.dataset.dragRelated;
    });
}

/** 会话级内存回收 / 内存压力降级时清空连接线路径 LRU */
export function clearPathCache(): void {
    pathStringCache.clear();
}

/** 将 pathD 写入连线 group 的所有 <path> 子元素 */
function writePathDToConnectionGroup(group: SVGGElement, pathD: string): void {
    group.querySelectorAll('path').forEach((pathEl) => {
        pathEl.setAttribute('d', pathD);
    });
}
const connectionAdjacencyMap = new Map<string, Set<string>>();
const connectionByIdMap = new Map<string, Connection>();
let adjacencyIndexedConnectionsRef: Connection[] | null = null;

interface ConnectionMetrics {
    incomingCountByNodeId: Map<string, number>;
    outgoingCountByNodeId: Map<string, number>;
    distinctOutgoingTargetsByNodeId: Map<string, number>;
}

let cachedMetricsConnectionsRef: Connection[] | null = null;
let cachedConnectionMetrics: ConnectionMetrics | null = null;

function getConnectionMetrics(connections: Connection[]): ConnectionMetrics {
    if (cachedMetricsConnectionsRef === connections && cachedConnectionMetrics) {
        return cachedConnectionMetrics;
    }
    cachedMetricsConnectionsRef = connections;
    cachedConnectionMetrics = {
        incomingCountByNodeId: buildNodeIncomingConnectionCounts(connections),
        outgoingCountByNodeId: buildNodeOutgoingConnectionCounts(connections),
        distinctOutgoingTargetsByNodeId: buildNodeOutgoingDistinctTargetCounts(connections),
    };
    return cachedConnectionMetrics;
}

const rebuildConnectionAdjacency = (connections: Connection[]) => {
    connectionAdjacencyMap.clear();
    connectionByIdMap.clear();
    for (const conn of connections) {
        connectionByIdMap.set(conn.id, conn);
        let fromSet = connectionAdjacencyMap.get(conn.from);
        if (!fromSet) {
            fromSet = new Set();
            connectionAdjacencyMap.set(conn.from, fromSet);
        }
        fromSet.add(conn.id);
        let toSet = connectionAdjacencyMap.get(conn.to);
        if (!toSet) {
            toSet = new Set();
            connectionAdjacencyMap.set(conn.to, toSet);
        }
        toSet.add(conn.id);
    }
    adjacencyIndexedConnectionsRef = connections;
};

const ensureConnectionAdjacency = (connections: Connection[]) => {
    if (adjacencyIndexedConnectionsRef !== connections) {
        rebuildConnectionAdjacency(connections);
    }
};

// Debug: 临时导出缓存供调试使用
if (typeof window !== 'undefined') {
    (window as any).debugNodeCache = nodeSizeCache;
}

/**
 * 从transform字符串中提取x, y坐标
 * 【性能优化】使用DOMMatrix API替代正则表达式，避免重复解析
 */
const parseTransformCoords = (element: HTMLElement): { x: number; y: number } => {
    try {
        // 使用DOMMatrix API解析transform，比正则表达式更高效
        const matrix = new DOMMatrix(element.style.transform || 'matrix(1, 0, 0, 1, 0, 0)');
        return { x: matrix.e, y: matrix.f };
    } catch {
        // 降级方案：使用正则表达式
        const transform = element.style.transform;
        const match = transform?.match(/translate3d\(([^,]+)px,\s*([^,]+)px/);
        return {
            x: match ? parseFloat(match[1]) : 0,
            y: match ? parseFloat(match[2]) : 0
        };
    }
};

/** 节点 layout 宽高（世界 CSS 像素）；拖拽/连线锚点优先用 offset，避免 rect/zoom 少除 renderScale */
function readNodeWorldSizeFromElement(
    el: HTMLElement | null | undefined,
    fallback?: { width?: number; height?: number },
): { width: number; height: number } {
    const fbW = fallback?.width;
    const fbH = fallback?.height;
    const fw = fbW && fbW >= 10 ? fbW : 260;
    const fh = fbH && fbH >= 10 ? fbH : 260;
    // 【起手优化】缓存已有合法尺寸时直接使用，不再读 offsetWidth/offsetHeight。
    // 拖动首帧 beginGroupEdgeDrag 会对每个相连节点同步一次尺寸，逐个读 DOM 会强制整页 layout，
    // 上游连接线多的节点（视频/绘画）拖动时表现为「起手顿一下」。缓存由 ResizeObserver / register 路径维护，
    // 尺寸只在节点实际变化时更新，拖动期间不会变，缓存优先安全。
    if (fbW && fbW >= 10 && fbH && fbH >= 10) {
        return { width: fbW, height: fbH };
    }
    if (!el) return { width: fw, height: fh };
    return {
        width: el.offsetWidth >= 10 ? el.offsetWidth : fw,
        height: el.offsetHeight >= 10 ? el.offsetHeight : fh,
    };
}

/**
 * 注册节点DOM元素到全局Map
 *
 * 性能注意：本函数被每个 CanvasNodeWrapper mount effect 调用，N 个节点 = N 次同步调用。
 * 之前会在这里调 getBoundingClientRect()，触发 N 次强制 layout，是火焰图里
 * "registerNodeElement → 重新计算样式 6.9ms" 的来源。
 * 现在只把 element 存进 Map，**尺寸不再在这里读**：
 *   - 节点初始尺寸交给后续 ResizeObserver / updateNodeSizeCache 路径填充
 *   - updateEdgesDOM 命中 nodeSizeCache 缺失时用兜底 260×260（只第一帧偏一点点，
 *     ResizeObserver 立刻会回填准确值）
 * @param zoom 兼容签名保留；本函数已不依赖 zoom
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const registerNodeElement = (nodeId: string, element: HTMLElement | null, _zoom: number = 1) => {
    if (element) {
        nodeElementsMap.set(nodeId, element);
        // 尺寸不再在 register 时同步读 DOM，避免 N 节点同时 mount 触发 N 次强制 layout。
        // updateNodePositionCache 会负责世界坐标 x/y；尺寸由 ResizeObserver 路径补。
    } else {
        // 仅摘 DOM 引用；保留 nodeSizeCache，供视窗外对端节点的连线锚点继续可用
        nodeElementsMap.delete(nodeId);
    }
};

/**
 * 注销节点DOM元素。
 * 注意：不删除 nodeSizeCache——视口裁剪卸载节点后，连线仍可能挂载，
 * 若清缓存会导致拖动快照失败、线停在旧坐标（与节点脱开）。
 */
export const unregisterNodeElement = (nodeId: string) => {
    nodeElementsMap.delete(nodeId);
};

/** React 节点几何回退（视窗外未挂载/无 DOM 时用） */
export type NodeLayoutFallback = { x: number; y: number; width: number; height: number };
type NodeLayoutFallbackGetter = (nodeId: string) => NodeLayoutFallback | null | undefined;
let nodeLayoutFallbackGetter: NodeLayoutFallbackGetter | null = null;

/** 由 App 注入 nodesRef/nodesMap，供连线在对端节点未挂载时仍能取到 x/y/w/h */
export function setNodeLayoutFallbackGetter(getter: NodeLayoutFallbackGetter | null): void {
    nodeLayoutFallbackGetter = getter;
}

function readNodeLayoutFallback(nodeId: string): NodeLayoutFallback | null {
    if (!nodeLayoutFallbackGetter) return null;
    try {
        const fb = nodeLayoutFallbackGetter(nodeId);
        if (!fb) return null;
        if (!Number.isFinite(fb.x) || !Number.isFinite(fb.y)) return null;
        return {
            x: fb.x,
            y: fb.y,
            width: fb.width > 0 ? fb.width : 260,
            height: fb.height > 0 ? fb.height : 260,
        };
    } catch {
        return null;
    }
}

/** 优先 cache → DOM → React fallback，并写回 cache */
function ensureNodeSizeCache(nodeId: string): NodeRect | null {
    const cached = nodeSizeCache.get(nodeId);
    if (cached) return cached;
    const el =
        nodeElementsMap.get(nodeId) ||
        (document.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null);
    if (el) {
        const coords = parseTransformCoords(el);
        const size = readNodeWorldSizeFromElement(el);
        const rect = { x: coords.x, y: coords.y, width: size.width, height: size.height };
        setNodeSizeCache(nodeId, rect);
        return rect;
    }
    const fb = readNodeLayoutFallback(nodeId);
    if (fb) {
        setNodeSizeCache(nodeId, fb);
        return fb;
    }
    return null;
}

export interface SyncNodeViewportOpacityOptions {
    /** true：当前视口内节点统一半透明显示，过渡关闭以避免与 RAF 打架 */
    panningDim: boolean;
    forceVisibleIds?: ReadonlySet<string>;
}

/**
 * 按屏幕矩形（与 CanvasNodeWrapper 中 isNodeInViewport 一致）批量更新已注册节点壳的不透明度。
 * 节点仍挂载，仅视觉隐藏，避免「卸载再加载」；平移中由 useCanvasEvents 的 RAF 调用。
 * 平移降亮（panningDim）：根元素保持 opacity=1，对 [data-node-viewport-dim-target] 子树写半透明，
 * 与节点内不透明衬垫配合，避免下层 SVG 连线透过节点体。
 */
export function syncNodeElementsViewportOpacity(
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
    nodes: ReadonlyArray<{ id: string; x: number; y: number; width?: number; height?: number }>,
    options: SyncNodeViewportOpacityOptions
): void {
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    const z = view.zoom > 0 ? view.zoom : 1;
    const force = options.forceVisibleIds;
    const panDim = options.panningDim;
    const outOpacity = 0;

    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const el = nodeElementsMap.get(node.id);
        if (!el) continue;

        const w = node.width ?? 260;
        const h = node.height ?? 200;
        const sx = node.x * z + view.x;
        const sy = node.y * z + view.y;
        const sw = w * z;
        const sh = h * z;

        const intersects =
            sx + sw >= 0 &&
            sx <= viewportWidth &&
            sy + sh >= 0 &&
            sy <= viewportHeight;

        const forced = force?.has(node.id) ?? false;
        const inView = intersects || forced;

        // 平移结束：清掉 RAF 写入的内联样式，交回 React（避免 AI 绘画 OSS 图闪一下）
        if (!panDim) {
            el.style.removeProperty('opacity');
            el.style.removeProperty('transition');
            el.style.removeProperty('pointer-events');
            continue;
        }

        if (!inView) {
            el.style.transition = 'none';
            el.style.opacity = String(outOpacity);
            el.style.pointerEvents = 'none';
            continue;
        }

        el.style.transition = 'none';
        el.style.opacity = '1';
        el.style.removeProperty('pointer-events');
    }
}

/**
 * 更新节点尺寸缓存
 *
 * 双入口：
 *   - ResizeObserver 回调（节点尺寸变化时）
 *   - CanvasNodeWrapper register effect（首次挂载时用 React state 中的 node.width/height
 *     直接灌进来，避免在 register 时同步读 DOM 触发强制 layout）
 *
 * 不存在条目时直接建：register 时位置缓存已由 updateNodePositionCache 单独写入，
 * 这里走"没有则建"路径只会在尺寸 effect 先于位置 effect 时触发，给个 0,0 兜底，
 * 紧随其后的 updateNodePositionCache 会立刻覆写正确世界坐标。
 */
export const updateNodeSizeCache = (nodeId: string, width: number, height: number) => {
    const cached = nodeSizeCache.get(nodeId);
    if (cached) {
        cached.width = width;
        cached.height = height;
    } else {
        setNodeSizeCache(nodeId, { x: 0, y: 0, width, height });
    }
};

/**
 * 更新节点位置缓存（由拖拽处理调用）
 */
export const updateNodePositionCache = (nodeId: string, x: number, y: number) => {
    const cached = nodeSizeCache.get(nodeId);
    if (cached) {
        cached.x = x;
        cached.y = y;
    } else {
        setNodeSizeCache(nodeId, { x, y, width: 260, height: 260 });
    }
};

/**
 * 获取节点尺寸缓存
 */
export const getNodeSizeCache = (nodeId: string): { x: number; y: number; width: number; height: number } | null => {
    return nodeSizeCache.get(nodeId) || null;
};

/**
 * 清空所有节点缓存，强制重新从DOM获取坐标
 */
export const clearAllNodeCaches = () => {
    nodeSizeCache.clear();
};

/**
 * 计算贝塞尔曲线路径
 * 【第三阶段优化】使用路径缓存减少重复计算
 */
export type ConnectionPathOptions = {
    /** 显式 false 强制贝塞尔（交互结束收尾用） */
    forceStraightLine?: boolean;
    /** fan-in / fan-out 统计用完整连线表；省略则用本次刷新的 connections */
    allConnections?: Connection[];
    /**
     * 组拖会话缓存因视口裁剪缺失时：允许通用 path 回写这些连线
     *（忽略 session skip，避免断线闪烁）
     */
    allowDuringGroupEdgeDrag?: boolean;
};

const calculateConnectionPath = (
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    _zoom: number,
    _connectionCount: number,
    targetIncomingCount: number,
    sourceDistinctOutgoingTargets: number,
    forceStraightLine: boolean,
): string => {
    const useLine = forceStraightLine;
    const cacheKey = `${useLine ? 'l' : 'b'}:z${Math.round(_zoom * 1000)}:${Math.round(startX * 1000)},${Math.round(startY * 1000)},${Math.round(endX * 1000)},${Math.round(endY * 1000)}`;

    const cached = pathStringCache.get(cacheKey);
    if (cached) {
        return cached;
    }

    const pathD = buildConnectionPathD(startX, startY, endX, endY, {
        targetIncomingCount,
        sourceDistinctOutgoingTargets,
        forceStraightLine: useLine,
    });
    pathStringCache.set(cacheKey, pathD);

    return pathD;
};

/**
 * 收纳夹端点：连线连到收纳夹时使用的世界坐标
 * output = 收纳夹右侧（输出端），input = 收纳夹左侧（输入端）
 */
export type CollectionEndpoints = Map<string, { output: { x: number; y: number }; input: { x: number; y: number } }>;

/**
 * 核心：直接更新所有连接线的DOM
 * 不触发任何React状态更新
 * 同一目标口（to+inputType）或同一源的多条线会做垂直偏移，避免重叠成一条
 * @param overrideZoom - 可选的缩放值，用于解决缩放时的状态延迟问题
 * @param overrideNodeId - 可选的节点ID，用于覆盖其位置计算
 * @param overridePos - 覆盖节点的精确位置，避免依赖getBoundingClientRect
 * @param collectionEndpoints - 收纳夹内节点的虚拟端点（output=右侧，input=左侧），连线连到收纳夹两侧
 */
export const updateEdgesDOM = (
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    overrideZoom?: number,
    overrideNodeId?: string,
    overridePos?: { x: number; y: number },
    collectionEndpoints?: CollectionEndpoints,
    pathOptions?: ConnectionPathOptions,
    intraGroupConnectionIds?: ReadonlySet<string>,
    onlyConnectionIds?: ReadonlySet<string>,
) => {
    if (!svgContainer || connections.length === 0) return;

    // ComfyUI 风格：路径 d 使用世界坐标，平移/缩放只由 SVG 层 transform 处理
    // 这里保留参数签名以兼容现有调用，但不再把 view.x/view.y/view.zoom 参与路径计算。
    const effectiveZoom = overrideZoom ?? view.zoom;
    const connectionCount = connections.length;
    const metricsConnections = pathOptions?.allConnections ?? connections;
    const {
        incomingCountByNodeId,
        outgoingCountByNodeId,
        distinctOutgoingTargetsByNodeId,
    } = getConnectionMetrics(metricsConnections);

    // 不在缩放变化时清空 nodeSizeCache：缓存内 x/y 来自节点自身 translate（世界坐标），
    // width/height 来自 getBoundingClientRect()/zoom（亦为世界尺寸）。缩放时屏幕 rect 与 zoom 同比变化，
    // 公式 (x+w)*zoom+view 仍成立。整表清空会导致滚轮缩放每一帧对所有连线节点强制 layout，拖动画布卡顿。

    for (const conn of connections) {
        // 定向刷新：仅几何变化的节点相连边（折叠/展开单节点时避免全量重排所有路径）
        if (onlyConnectionIds && !onlyConnectionIds.has(conn.id)) continue;
        if (shouldSkipConnectionUpdateDuringNodeDrag(conn)) {
            continue;
        }
        // 组拖会话由 updateEdgesForGroupDrag 独占写 path，避免与绝对坐标跟手互相覆盖造成断线；
        // 缓存缺失回退时 allowDuringGroupEdgeDrag 可放行通用 path。
        if (
            groupEdgeDragSession &&
            !pathOptions?.allowDuringGroupEdgeDrag &&
            (groupEdgeDragSession.internalConnIds.has(conn.id) ||
                groupEdgeDragSession.boundaryConnIds.has(conn.id))
        ) {
            continue;
        }

        // 获取源节点位置 - 收纳夹内节点使用虚拟端点（右侧 output）
        const fromEndpointOutput = getConnectionVirtualEndpoint(
            conn,
            conn.from,
            collectionEndpoints,
            intraGroupConnectionIds,
            'output',
        );
        let fromRect = nodeSizeCache.get(conn.from);
        if (fromEndpointOutput) {
            fromRect = {
                x: fromEndpointOutput.x - 1,
                y: fromEndpointOutput.y - 0.5,
                width: 1,
                height: 1
            };
        } else if (overrideNodeId === conn.from && overridePos) {
            const cachedSize = nodeSizeCache.get(conn.from);
            const fromEl = nodeElementsMap.get(conn.from);
            const size = readNodeWorldSizeFromElement(fromEl, cachedSize ?? undefined);
            fromRect = {
                x: overridePos.x,
                y: overridePos.y,
                width: size.width,
                height: size.height
            };
            setNodeSizeCache(conn.from, fromRect);
        } else if (!fromRect) {
            // DOM → React fallback（视窗外对端已卸载时仍要算得动端点）
            fromRect = ensureNodeSizeCache(conn.from) ?? undefined;
        }

        // 获取目标节点位置 - 收纳夹内节点使用虚拟端点（左侧 input）
        const toEndpointInput = getConnectionVirtualEndpoint(
            conn,
            conn.to,
            collectionEndpoints,
            intraGroupConnectionIds,
            'input',
        );
        let toRect = nodeSizeCache.get(conn.to);
        if (toEndpointInput) {
            toRect = {
                x: toEndpointInput.x,
                y: toEndpointInput.y - 0.5,
                width: 1,
                height: 1
            };
        } else if (overrideNodeId === conn.to && overridePos) {
            const cachedSize = nodeSizeCache.get(conn.to);
            const toEl = nodeElementsMap.get(conn.to);
            const size = readNodeWorldSizeFromElement(toEl, cachedSize ?? undefined);
            toRect = {
                x: overridePos.x,
                y: overridePos.y,
                width: size.width,
                height: size.height
            };
            setNodeSizeCache(conn.to, toRect);
        } else if (!toRect) {
            toRect = ensureNodeSizeCache(conn.to) ?? undefined;
        }

        if (!fromRect || !toRect) continue;

        // 多线同口时起点、终点均对齐端点，不做垂直错开（用户需求：多线连接 Agent 时也对齐端点）
        const toOffsetY = 0;
        const fromOffsetY = 0;

        // 计算屏幕坐标：
        // 已存在的连线不要依赖端口 DOM（尤其是输出侧 `.connector-right` 的“+”悬浮跟随），
        // 否则在 pan/缩放/悬停后 `+` 的 transform 会把连线锚点带偏。
        // 因而统一使用“节点边界”为锚点（output: 右侧边界中心，input: 左侧边界中心）。
        const endpointGapWorld = getConnectionEndpointGapWorld(effectiveZoom);
        const startX = (fromEndpointOutput
            ? fromEndpointOutput.x
            : (fromRect.x + fromRect.width)) + endpointGapWorld;
        const startY = fromEndpointOutput
            ? fromEndpointOutput.y + fromOffsetY
            : (fromRect.y + fromRect.height / 2) + fromOffsetY;

        const endX = (toEndpointInput
            ? toEndpointInput.x
            : toRect.x) - endpointGapWorld;
        const endY = toEndpointInput
            ? toEndpointInput.y + toOffsetY
            : (toRect.y + toRect.height / 2) + toOffsetY;

        // 计算路径（默认贝塞尔；单节点大扇入等场景可临时直线）
        const targetIncomingCount = incomingCountByNodeId.get(conn.to) ?? 1;
        const sourceOutgoingCount = outgoingCountByNodeId.get(conn.from) ?? 1;
        const sourceDistinctOutgoingTargets = distinctOutgoingTargetsByNodeId.get(conn.from) ?? 1;
        const forceStraightLine = resolveConnectionForceStraightLine(
            targetIncomingCount,
            sourceOutgoingCount,
            pathOptions,
            conn,
        );
        const pathD = calculateConnectionPath(
            startX,
            startY,
            endX,
            endY,
            effectiveZoom,
            connectionCount,
            targetIncomingCount,
            sourceDistinctOutgoingTargets,
            forceStraightLine,
        );

        let domEntry = connectionDomCache.get(conn.id);
        if (domEntry && !domEntry.group.isConnected) {
            // group 已被 React 卸载（如重连或删连接），缓存失效
            connectionDomCache.delete(conn.id);
            domEntry = undefined;
        }
        if (!domEntry) {
            const group = svgContainer.querySelector(
                `[data-connection-id="${conn.id}"]`
            ) as SVGGElement | null;
            if (group) {
                domEntry = { group };
                connectionDomCache.set(conn.id, domEntry);
            }
        }

        if (domEntry) {
            // 每帧从 <g> 实时枚举 path，避免：
            // 1) 缓存 paths 数组在 React 复用/替换子节点后仍指向已卸载元素（edge-bg 留在旧坐标 = 双线）
            // 2) childElementCount 与 path 数不一致（含 <defs>）导致漏刷新
            writePathDToConnectionGroup(domEntry.group, pathD);
        } else {
            const group = svgContainer.querySelector(
                `[data-connection-id="${conn.id}"]`
            ) as SVGGElement | null;
            if (group) {
                writePathDToConnectionGroup(group, pathD);
            }
        }
    }
};

/** 节点拖动结束后恢复默认路径；框选内部线可显式保持直线 */
export function restoreCurvedConnectionPaths(
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    collectionEndpoints?: CollectionEndpoints,
    affectedNodeIds?: Iterable<string>,
    intraGroupConnectionIds?: ReadonlySet<string>,
    forceStraightConnectionIds?: ReadonlySet<string>,
): void {
    const affectedIds = affectedNodeIds ? new Set(affectedNodeIds) : null;
    const pathsToRestore = affectedIds && affectedIds.size > 0
        ? connections.filter((conn) => affectedIds.has(conn.from) || affectedIds.has(conn.to))
        : connections;
    if (pathsToRestore.length === 0) return;
    const straight = pathsToRestore.filter(
        (conn) => forceStraightConnectionIds?.has(conn.id),
    );
    const straightIds = new Set(straight.map((conn) => conn.id));
    const curved = straight.length > 0
        ? pathsToRestore.filter((conn) => !straightIds.has(conn.id))
        : pathsToRestore;
    if (curved.length > 0) {
        updateEdgesDOM(
            curved,
            view,
            svgContainer,
            undefined,
            undefined,
            undefined,
            collectionEndpoints,
            // 普通节点拖动仍按原设计在松手时恢复贝塞尔。
            { forceStraightLine: false, allConnections: connections },
            intraGroupConnectionIds,
        );
    }
    if (straight.length > 0) {
        updateEdgesDOM(
            straight,
            view,
            svgContainer,
            undefined,
            undefined,
            undefined,
            collectionEndpoints,
            { forceStraightLine: true, allConnections: connections },
            intraGroupConnectionIds,
        );
    }
}

/**
 * 批量更新指定节点相关的连接线
 */
export const updateEdgesForNode = (
    nodeId: string,
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    collectionEndpoints?: CollectionEndpoints,
    overridePos?: { x: number; y: number },
    intraGroupConnectionIds?: ReadonlySet<string>,
) => {
    updateEdgesForNodes(
        [nodeId],
        connections,
        view,
        svgContainer,
        collectionEndpoints,
        nodeId,
        overridePos,
        intraGroupConnectionIds,
    );
};

/**
 * 批量刷新多个移动节点关联的唯一连线。
 *
 * 下游跟随或多点拖动时，相邻节点会共享内部连线；合并后每条线每帧只写一次，
 * 同时避免每个节点分别重建一次全量 fan-in / fan-out 统计。
 */
export const updateEdgesForNodes = (
    nodeIds: Iterable<string>,
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    collectionEndpoints?: CollectionEndpoints,
    overrideNodeId?: string,
    overridePos?: { x: number; y: number },
    intraGroupConnectionIds?: ReadonlySet<string>,
) => {
    ensureConnectionAdjacency(connections);
    const relatedConnectionIds = new Set<string>();
    for (const nodeId of nodeIds) {
        connectionAdjacencyMap.get(nodeId)?.forEach((connectionId) => {
            relatedConnectionIds.add(connectionId);
        });
    }
    if (relatedConnectionIds.size === 0) return;

    const relatedConnections: Connection[] = [];
    relatedConnectionIds.forEach((connectionId) => {
        const connection = connectionByIdMap.get(connectionId);
        if (connection) relatedConnections.push(connection);
    });
    if (relatedConnections.length === 0) return;

    updateEdgesDOM(
        relatedConnections,
        view,
        svgContainer,
        undefined,
        overrideNodeId,
        overridePos,
        collectionEndpoints,
        {
            allConnections: connections,
            // 框选/多节点组拖才临时直线；单节点高连接度保持贝塞尔。
            forceStraightLine: getActiveNodeDragIds().size > 1 ? true : undefined,
        },
        intraGroupConnectionIds,
    );
};

/** 组拖连线端点快照：零 layout 读取；端点为节点边界（未含 gap），跟手时补 gap 写绝对贝塞尔 */
interface GroupEdgeDragCache {
    connId: string;
    group: SVGGElement;
    /** 缓存 path 子节点，避免每帧 querySelectorAll */
    pathEls: SVGPathElement[];
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    fromInDrag: boolean;
    toInDrag: boolean;
    /** 两端都在拖动集合：形状不变，热路径只写 CSS translate */
    isInternal: boolean;
}

/**
 * 框选/多节点组拖连线轻量更新：
 * - 组内线（两端同移）：热路径 CSS translate，不改 path（避免双重位移）
 * - 边界线（一端在组外）：每帧写绝对坐标；远距/大量时降级直线
 * - 与拖动集合无关的连线：跳过
 * - 起手前用 DOM/live 同步 nodeSizeCache，再按快照写一帧边界 path，避免缓存坐标与节点壳脱节
 */
interface GroupEdgeDragSession {
    draggedNodeIds: Set<string>;
    internalConnIds: Set<string>;
    boundaryConnIds: Set<string>;
    edgeCaches: GroupEdgeDragCache[];
    cachedConnIds: Set<string>;
    /** 多节点组拖时，内部线与边界线都强制直线 */
    forceStraightAffected: boolean;
    /** 边界线是否强制直线（仅多节点组拖） */
    forceStraightBoundary: boolean;
    svgContainer: SVGSVGElement;
    connections: Connection[];
    /** 已并入会话的连接 id 集合：增量去重，避免每帧 new Set(connections.map) 全量重建 */
    connectionIdSet: Set<string>;
    /** id → Connection 快速映射：补挂载只遍历受影响集合，不再全量扫 connections */
    connectionById: Map<string, Connection>;
    collectionEndpoints?: CollectionEndpoints;
    intraGroupConnectionIds?: ReadonlySet<string>;
    lastDelta: { x: number; y: number };
    /** 上一帧合并过的 connections 数组引用：引用未变则跳过全量扫描（拖动中数组稳定 → 每帧零遍历） */
    lastConnectionsSource: Connection[] | null;
}

let groupEdgeDragSession: GroupEdgeDragSession | null = null;

export type BeginGroupEdgeDragOptions = {
    zoom?: number;
    /** 拖动起点世界坐标；与 DOM translate / delta 同源，优先写入 cache 再快照端点 */
    startPositions?: Map<string, { x: number; y: number }>;
};

/**
 * 拖动会话起手：把触达节点的位置/尺寸缓存对齐到 DOM（或显式起点），
 * 避免 captureConnectionEndpoints 读到滞后的 React x/y 或旧 width，造成整段拖动「线与节点断开」。
 */
function syncNodeRectCacheForEdgeDrag(
    nodeId: string,
    preferredPos?: { x: number; y: number },
): void {
    const el =
        nodeElementsMap.get(nodeId) ||
        (document.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null);
    if (el && !nodeElementsMap.has(nodeId)) {
        nodeElementsMap.set(nodeId, el);
    }
    const cached = nodeSizeCache.get(nodeId);
    const fallback = readNodeLayoutFallback(nodeId);
    const live = getCanvasNodeDragLivePosition(nodeId);
    let x: number | null = null;
    let y: number | null = null;
    if (preferredPos && Number.isFinite(preferredPos.x) && Number.isFinite(preferredPos.y)) {
        x = preferredPos.x;
        y = preferredPos.y;
    } else if (live && Number.isFinite(live.x) && Number.isFinite(live.y)) {
        x = live.x;
        y = live.y;
    } else if (el) {
        const coords = parseTransformCoords(el);
        x = coords.x;
        y = coords.y;
    } else if (cached) {
        x = cached.x;
        y = cached.y;
    } else if (fallback) {
        x = fallback.x;
        y = fallback.y;
    }
    if (x == null || y == null) return;
    const size = el
        ? readNodeWorldSizeFromElement(el, cached ?? fallback ?? undefined)
        : {
              width: cached?.width ?? fallback?.width ?? 260,
              height: cached?.height ?? fallback?.height ?? 260,
          };
    setNodeSizeCache(nodeId, { x, y, width: size.width, height: size.height });
}

function collectAffectedNodeIdsForEdgeDrag(
    connections: Connection[],
    affectedConnIds: Set<string>,
): Set<string> {
    const nodeIds = new Set<string>();
    for (const conn of connections) {
        if (!affectedConnIds.has(conn.id)) continue;
        nodeIds.add(conn.from);
        nodeIds.add(conn.to);
    }
    return nodeIds;
}

function writeGroupEdgeDragCachePaths(
    caches: GroupEdgeDragCache[],
    delta: { x: number; y: number },
    zoom: number,
    forceStraightInternal: boolean,
    forceStraight: boolean,
    svgContainer: SVGSVGElement,
): void {
    const { x: dx, y: dy } = delta;
    const translate = `translate(${dx}px, ${dy}px)`;
    for (const cache of caches) {
        const group = rebindGroupEdgeCacheGroup(cache, svgContainer);
        if (!group) continue;
        if (cache.isInternal) {
            if (forceStraightInternal) {
                if (cache.pathEls.length === 0 || cache.pathEls.some((el) => !el.isConnected)) {
                    cache.pathEls = resolveCachedPathEls(group);
                }
                writeCachedPathsD(
                    cache.pathEls,
                    buildGroupDragPathD(
                        cache.startX,
                        cache.startY,
                        cache.endX,
                        cache.endY,
                        zoom,
                        true,
                    ),
                );
            }
            group.style.transform = dx === 0 && dy === 0 ? '' : translate;
            continue;
        }
        let { startX, startY, endX, endY } = cache;
        if (cache.fromInDrag) {
            startX += dx;
            startY += dy;
        }
        if (cache.toInDrag) {
            endX += dx;
            endY += dy;
        }
        group.style.transform = '';
        if (cache.pathEls.length === 0 || cache.pathEls.some((el) => !el.isConnected)) {
            cache.pathEls = resolveCachedPathEls(group);
        }
        writeCachedPathsD(
            cache.pathEls,
            buildGroupDragPathD(startX, startY, endX, endY, zoom, forceStraight),
        );
    }
}

/** 拖动中途才挂载到 SVG 的触达线：按当前几何反推 t0 快照后并入会话 */
function adoptMissingGroupEdgeCaches(
    session: GroupEdgeDragSession,
    delta: { x: number; y: number },
): void {
    // 【起手优化】只遍历「受影响连接」（internal+boundary 集合，通常远小于全部连接），
    // 不再每帧全量扫 session.connections。正常拖动无新挂载时 edgeCaches 已齐，零开销。
    if (session.edgeCaches.length >= session.internalConnIds.size + session.boundaryConnIds.size) {
        return;
    }
    const cachedIds = session.cachedConnIds;
    const missing: Connection[] = [];
    for (const connId of session.internalConnIds) {
        if (cachedIds.has(connId)) continue;
        const conn = session.connectionById.get(connId);
        if (conn) missing.push(conn);
    }
    for (const connId of session.boundaryConnIds) {
        if (cachedIds.has(connId)) continue;
        const conn = session.connectionById.get(connId);
        if (conn) missing.push(conn);
    }
    if (missing.length === 0) return;

    const nodeIds = collectAffectedNodeIdsForEdgeDrag(
        missing,
        new Set(missing.map((c) => c.id)),
    );
    nodeIds.forEach((nodeId) => syncNodeRectCacheForEdgeDrag(nodeId));

    const { x: dx, y: dy } = delta;
    for (const conn of missing) {
        const group = resolveConnectionGroup(conn.id, session.svgContainer);
        const endpoints = captureConnectionEndpoints(
            conn,
            session.collectionEndpoints,
            session.intraGroupConnectionIds,
        );
        if (!group || !endpoints) continue;
        group.style.transform = '';
        const fromInDrag = session.draggedNodeIds.has(conn.from);
        const toInDrag = session.draggedNodeIds.has(conn.to);
        session.edgeCaches.push({
            connId: conn.id,
            group,
            pathEls: resolveCachedPathEls(group),
            startX: fromInDrag ? endpoints.startX - dx : endpoints.startX,
            startY: fromInDrag ? endpoints.startY - dy : endpoints.startY,
            endX: toInDrag ? endpoints.endX - dx : endpoints.endX,
            endY: toInDrag ? endpoints.endY - dy : endpoints.endY,
            fromInDrag,
            toInDrag,
            isInternal: fromInDrag && toInDrag,
        });
        cachedIds.add(conn.id);
    }
}

/** 组拖会话是否进行中（供 updateEdgesDOM / React path effect 避让，防止覆盖/双重位移） */
export function isGroupEdgeDragActive(): boolean {
    return groupEdgeDragSession !== null;
}

function buildGroupDragPathD(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    zoom: number,
    forceStraight: boolean,
): string {
    const gap = getConnectionEndpointGapWorld(zoom);
    const sx = startX + gap;
    const ey = endY;
    const ex = endX - gap;
    const sy = startY;
    if (forceStraight) {
        return buildStraightLinePathD(sx, sy, ex, ey);
    }
    return buildCubicBezierPathD(sx, sy, ex, ey, false);
}

const lastWrittenPathD = new WeakMap<SVGPathElement, string>();

function writeCachedPathsD(pathEls: SVGPathElement[], pathD: string): void {
    for (let i = 0; i < pathEls.length; i++) {
        const el = pathEls[i];
        // 用内存记上次 d，避免 getAttribute 在拖动热路径上强制读 SVG
        if (lastWrittenPathD.get(el) === pathD) continue;
        lastWrittenPathD.set(el, pathD);
        el.setAttribute('d', pathD);
    }
}

function resolveCachedPathEls(group: SVGGElement): SVGPathElement[] {
    // 【组拖减负】拖动期间只跟随主线条 edge-main：bg/flow 装饰层已被
    // body.canvas-node-dragging 的 CSS visibility:hidden 隐藏，无需逐帧重写。
    // 每帧只写 1 条 path（原 3-4 条），SVG 重绘开销降至 1/3；松手后 updateEdgesDOM 全量恢复。
    const mainEls = Array.from(group.querySelectorAll('path.edge-main')) as SVGPathElement[];
    if (mainEls.length > 0) return mainEls;
    return Array.from(group.querySelectorAll('path')).filter(
        (p) =>
            !p.classList.contains('edge-hit-path') &&
            !p.classList.contains('edge-flow-glow') &&
            !p.classList.contains('edge-flow'),
    );
}

function resolveNodeRectForEdge(
    conn: Connection,
    nodeId: string,
    collectionEndpoints: CollectionEndpoints | undefined,
    side: 'from' | 'to',
    intraGroupConnectionIds?: ReadonlySet<string>,
    overrideNodeId?: string,
    overridePos?: { x: number; y: number },
): { x: number; y: number; width: number; height: number } | null {
    const endpoint = getConnectionVirtualEndpoint(
        conn,
        nodeId,
        collectionEndpoints,
        intraGroupConnectionIds,
        side === 'from' ? 'output' : 'input',
    );
    if (endpoint) {
        if (side === 'from') {
            return {
                x: endpoint.x - 1,
                y: endpoint.y - 0.5,
                width: 1,
                height: 1,
            };
        }
        return {
            x: endpoint.x,
            y: endpoint.y - 0.5,
            width: 1,
            height: 1,
        };
    }
    if (overrideNodeId === nodeId && overridePos) {
        const cachedSize = nodeSizeCache.get(nodeId);
        const el = nodeElementsMap.get(nodeId);
        const fb = readNodeLayoutFallback(nodeId);
        const size = readNodeWorldSizeFromElement(el, cachedSize ?? fb ?? undefined);
        return { x: overridePos.x, y: overridePos.y, width: size.width, height: size.height };
    }
    // cache → DOM → React fallback（视窗外对端卸载后仍要能快照端点）
    return ensureNodeSizeCache(nodeId);
}

function captureConnectionEndpoints(
    conn: Connection,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): { startX: number; startY: number; endX: number; endY: number } | null {
    const fromEndpointOutput = getConnectionVirtualEndpoint(
        conn,
        conn.from,
        collectionEndpoints,
        intraGroupConnectionIds,
        'output',
    );
    const toEndpointInput = getConnectionVirtualEndpoint(
        conn,
        conn.to,
        collectionEndpoints,
        intraGroupConnectionIds,
        'input',
    );
    const fromRect = resolveNodeRectForEdge(conn, conn.from, collectionEndpoints, 'from', intraGroupConnectionIds);
    const toRect = resolveNodeRectForEdge(conn, conn.to, collectionEndpoints, 'to', intraGroupConnectionIds);
    if (!fromRect || !toRect) return null;

    const startX = fromEndpointOutput ? fromEndpointOutput.x : fromRect.x + fromRect.width;
    const startY = fromEndpointOutput ? fromEndpointOutput.y : fromRect.y + fromRect.height / 2;
    const endX = toEndpointInput ? toEndpointInput.x : toRect.x;
    const endY = toEndpointInput ? toEndpointInput.y : toRect.y + toRect.height / 2;
    return { startX, startY, endX, endY };
}

function resolveConnectionGroup(
    connId: string,
    svgContainer: SVGSVGElement,
): SVGGElement | null {
    let domEntry = connectionDomCache.get(connId);
    if (domEntry && !domEntry.group.isConnected) {
        connectionDomCache.delete(connId);
        domEntry = undefined;
    }
    if (!domEntry) {
        const group = svgContainer.querySelector(
            `[data-connection-id="${connId}"]`,
        ) as SVGGElement | null;
        if (group) {
            domEntry = { group };
            connectionDomCache.set(connId, domEntry);
        }
    }
    return domEntry?.group ?? null;
}

function buildGroupEdgeCaches(
    connections: Connection[],
    draggedNodeIds: Set<string>,
    affectedConnIds: Set<string>,
    svgContainer: SVGSVGElement,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): GroupEdgeDragCache[] {
    const caches: GroupEdgeDragCache[] = [];
    for (const conn of connections) {
        if (!affectedConnIds.has(conn.id)) continue;
        const group = resolveConnectionGroup(conn.id, svgContainer);
        const endpoints = captureConnectionEndpoints(conn, collectionEndpoints, intraGroupConnectionIds);
        if (!group || !endpoints) continue;
        group.style.transform = '';
        const fromInDrag = draggedNodeIds.has(conn.from);
        const toInDrag = draggedNodeIds.has(conn.to);
        caches.push({
            connId: conn.id,
            group,
            pathEls: resolveCachedPathEls(group),
            ...endpoints,
            fromInDrag,
            toInDrag,
            isInternal: fromInDrag && toInDrag,
        });
    }
    return caches;
}

function classifyGroupDragConnections(
    draggedNodeIds: Set<string>,
    connections: Connection[],
): Pick<GroupEdgeDragSession, 'internalConnIds' | 'boundaryConnIds'> {
    const internalConnIds = new Set<string>();
    const boundaryConnIds = new Set<string>();
    ensureConnectionAdjacency(connections);
    const relatedIds = new Set<string>();
    for (const id of draggedNodeIds) {
        connectionAdjacencyMap.get(id)?.forEach((connId) => relatedIds.add(connId));
    }
    for (const connId of relatedIds) {
        const conn = connectionByIdMap.get(connId)!;
        const fromIn = draggedNodeIds.has(conn.from);
        const toIn = draggedNodeIds.has(conn.to);
        if (fromIn && toIn) {
            internalConnIds.add(conn.id);
        } else if (fromIn || toIn) {
            boundaryConnIds.add(conn.id);
        }
    }
    return { internalConnIds, boundaryConnIds };
}

function rebindGroupEdgeCacheGroup(
    cache: GroupEdgeDragCache,
    svgContainer: SVGSVGElement,
): SVGGElement | null {
    if (cache.group.isConnected) return cache.group;
    const group = resolveConnectionGroup(cache.connId, svgContainer);
    if (!group) return null;
    group.style.transform = '';
    cache.group = group;
    cache.pathEls = resolveCachedPathEls(group);
    return group;
}

export function beginGroupEdgeDrag(
    draggedNodeIds: Iterable<string>,
    connections: Connection[],
    svgContainer?: SVGSVGElement | null,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
    options?: BeginGroupEdgeDragOptions,
): void {
    const ids = draggedNodeIds instanceof Set ? draggedNodeIds : new Set(draggedNodeIds);
    if (ids.size === 0 || !svgContainer) {
        groupEdgeDragSession = null;
        return;
    }
    const { internalConnIds, boundaryConnIds } = classifyGroupDragConnections(ids, connections);
    const affectedConnIds = new Set<string>([...internalConnIds, ...boundaryConnIds]);
    const affectedConnections = Array.from(affectedConnIds, (id) => connectionByIdMap.get(id)!);
    const startPositions = options?.startPositions;
    const affectedNodeIds = collectAffectedNodeIdsForEdgeDrag(affectedConnections, affectedConnIds);
    // 先把拖动集合与对端节点 cache 对齐到 DOM/起点，再快照；否则整段拖动都会带着固定间隙
    affectedNodeIds.forEach((nodeId) => {
        syncNodeRectCacheForEdgeDrag(nodeId, startPositions?.get(nodeId));
    });

    const edgeCaches = buildGroupEdgeCaches(
        affectedConnections,
        ids,
        affectedConnIds,
        svgContainer,
        collectionEndpoints,
        intraGroupConnectionIds,
    );

    const zoom = options?.zoom ?? 1;
    const forceStraightAffected = ids.size > 1;
    const forceStraightBoundary = forceStraightAffected;

    groupEdgeDragSession = {
        draggedNodeIds: ids,
        internalConnIds,
        boundaryConnIds,
        edgeCaches,
        cachedConnIds: new Set(edgeCaches.map((cache) => cache.connId)),
        forceStraightAffected,
        forceStraightBoundary,
        svgContainer,
        // 中途补挂连线只改会话副本，不能 push 到 React 文档的 connections 数组。
        connections: connections.slice(),
        connectionIdSet: new Set(connections.map((c) => c.id)),
        connectionById: (() => {
            const m = new Map<string, Connection>();
            for (const c of connections) m.set(c.id, c);
            return m;
        })(),
        collectionEndpoints,
        intraGroupConnectionIds,
        lastDelta: { x: 0, y: 0 },
        lastConnectionsSource: connections,
    };

    // 起手按对齐后的快照写一帧：修正已脱节的 path，且与后续 delta 跟手同一套端点
    writeGroupEdgeDragCachePaths(
        edgeCaches,
        { x: 0, y: 0 },
        zoom,
        forceStraightAffected,
        forceStraightBoundary,
        svgContainer,
    );
}

export function finalizeGroupEdgeDrag(
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
): void {
    const session = groupEdgeDragSession;
    groupEdgeDragSession = null;
    if (!session || !svgContainer) return;

    for (const cache of session.edgeCaches) {
        const group = rebindGroupEdgeCacheGroup(cache, svgContainer);
        if (group) group.style.transform = '';
    }

    const affected: Connection[] = [];
    for (const conn of connections) {
        if (session.internalConnIds.has(conn.id) || session.boundaryConnIds.has(conn.id)) {
            affected.push(conn);
        }
    }
    if (affected.length > 0) {
        updateEdgesDOM(
            affected,
            view,
            svgContainer,
            undefined,
            undefined,
            undefined,
            collectionEndpoints,
            undefined,
            intraGroupConnectionIds,
        );
    }
}

export function updateEdgesForGroupDrag(
    connections: Connection[],
    view: { x: number; y: number; zoom: number },
    svgContainer: SVGSVGElement | null,
    delta: { x: number; y: number },
    collectionEndpoints?: CollectionEndpoints,
): void {
    if (!svgContainer || !groupEdgeDragSession) return;
    const session = groupEdgeDragSession;
    // 【起手优化】连接数组引用未变（正常拖动中 connectionsRef/visibleConnections 稳定）：
    // 整帧跳过合并扫描，每帧零遍历。引用变化（强制挂载触达线）才增量合并新增连接。
    if (connections && connections !== session.lastConnectionsSource) {
        session.lastConnectionsSource = connections;
        const idSet = session.connectionIdSet;
        const byId = session.connectionById;
        for (const conn of connections) {
            if (idSet.has(conn.id)) continue;
            idSet.add(conn.id);
            session.connections.push(conn);
            byId.set(conn.id, conn);
            // 新连接立即补分类（原逻辑在 adopt 全量循环里做，这里增量完成）
            const fromIn = session.draggedNodeIds.has(conn.from);
            const toIn = session.draggedNodeIds.has(conn.to);
            if (fromIn && toIn) session.internalConnIds.add(conn.id);
            else if (fromIn || toIn) session.boundaryConnIds.add(conn.id);
        }
    }
    if (collectionEndpoints) {
        session.collectionEndpoints = collectionEndpoints;
    }
    session.lastDelta = delta;
    // 只补「受影响但未缓存」的触达线（内部已按 affected 集合增量扫描，无新增时零开销）
    adoptMissingGroupEdgeCaches(session, delta);

    const cachedIds = session.cachedConnIds;
    if (session.edgeCaches.length > 0) {
        writeGroupEdgeDragCachePaths(
            session.edgeCaches,
            delta,
            view.zoom,
            session.forceStraightAffected,
            session.forceStraightBoundary,
            svgContainer,
        );
        // 缓存健全：无未缓存的相关连接时直接返回，跳过兜底扫描
        if (session.internalConnIds.size + session.boundaryConnIds.size === cachedIds.size) {
            return;
        }
    } else if (delta.x === 0 && delta.y === 0) {
        return;
    }

    // 兜底：仅「受影响但未缓存」的连接（视口裁剪导致缓存空/缺时），用通用 path 补画防闪断线。
    // 只遍历 affected 集合（通常远小于全部连接），不再每帧 filter 全量 connections。
    const uncachedNeeded: Connection[] = [];
    for (const connId of session.internalConnIds) {
        if (cachedIds.has(connId)) continue;
        const conn = session.connectionById.get(connId);
        if (conn) uncachedNeeded.push(conn);
    }
    for (const connId of session.boundaryConnIds) {
        if (cachedIds.has(connId)) continue;
        const conn = session.connectionById.get(connId);
        if (conn) uncachedNeeded.push(conn);
    }
    if (uncachedNeeded.length > 0) {
        updateEdgesDOM(
            uncachedNeeded,
            view,
            svgContainer,
            undefined,
            undefined,
            undefined,
            session.collectionEndpoints,
            {
                allowDuringGroupEdgeDrag: true,
                allConnections: session.connections,
                forceStraightLine: session.forceStraightAffected || session.forceStraightBoundary ? true : undefined,
            },
            session.intraGroupConnectionIds,
        );
    }
}

/**
 * useEdgeSystem Hook
 * 提供边缘系统的React集成
 */
export const useEdgeSystem = ({
    svgContainerRef,
    connectionsRef,
    viewRef,
    isDark
}: EdgeSystemConfig) => {
    // RAF ID用于防抖
    const rafIdRef = useRef<number | null>(null);

    /**
     * 请求更新所有边缘（使用RAF防抖）
     */
    const requestEdgeUpdate = useCallback(() => {
        if (rafIdRef.current) {
            cancelAnimationFrame(rafIdRef.current);
        }
        rafIdRef.current = requestAnimationFrame(() => {
            const connections = connectionsRef.current || [];
            const view = viewRef.current || { x: 0, y: 0, zoom: 1 };
            updateEdgesDOM(connections, view, svgContainerRef.current);
            rafIdRef.current = null;
        });
    }, [svgContainerRef, connectionsRef, viewRef]);

    /**
     * 立即更新所有边缘（不使用RAF，用于关键路径）
     */
    const updateEdgesImmediate = useCallback(() => {
        const connections = connectionsRef.current || [];
        const view = viewRef.current || { x: 0, y: 0, zoom: 1 };
        updateEdgesDOM(connections, view, svgContainerRef.current);
    }, [svgContainerRef, connectionsRef, viewRef]);

    /**
     * 更新单个节点相关的边缘
     */
    const updateEdgesForNodeId = useCallback((nodeId: string) => {
        const connections = connectionsRef.current || [];
        const view = viewRef.current || { x: 0, y: 0, zoom: 1 };
        updateEdgesForNode(nodeId, connections, view, svgContainerRef.current);
    }, [svgContainerRef, connectionsRef, viewRef]);

    // 清理RAF
    useEffect(() => {
        return () => {
            if (rafIdRef.current) {
                cancelAnimationFrame(rafIdRef.current);
            }
        };
    }, []);

    return {
        requestEdgeUpdate,
        updateEdgesImmediate,
        updateEdgesForNodeId,
        // 导出静态函数供外部直接调用
        registerNodeElement,
        unregisterNodeElement,
        updateNodeSizeCache,
        updateNodePositionCache
    };
};

export default useEdgeSystem;
