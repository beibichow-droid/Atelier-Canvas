/**
 * 画布相关常量配置
 */

import type { CanvasNode, ViewState } from '../types';
import { canvasViewCenteredOnWorld, getCanvasInnerViewportSize } from '../utils/canvasRenderScale';

/** 打开项目时参与包围盒计算的默认节点尺寸（与 centerViewToNode 等一致） */
export const PROJECT_OPEN_DEFAULT_NODE_WIDTH = 250;
export const PROJECT_OPEN_DEFAULT_NODE_HEIGHT = 250;

/**
 * 画布视口配置（对齐 qiaodomayi `$l` / `bl` / `J5`，引擎仍是自研无限世界，不是 React Flow）
 *
 * - 无限画布：不设 translateExtent，节点坐标与视口平移都无边界
 * - 主缩放 `bl`：0.15×–2×（滚轮 / 捏合 / 缩放滑条）
 * - 适配缩放 `J5`：0.7×–1.3×（fitView / 自动适配，避免单个小节点被放到 2×）
 */
export const CANVAS_CONFIG = {
    /** 节点可见性检测的缓冲区（世界坐标）- 静止时使用，实际由 performanceFeatures 速度预设限制 */
    OVERSCAN: 1000,
    
    /** 交互时的缓冲区（世界坐标）- 移动/缩放时使用 */
    OVERSCAN_INTERACTIVE: 300,

    /** qiaodomayi 未配置 translateExtent：视口可任意平移，节点可放到负坐标 */
    TRANSLATE_EXTENT: null,

    /** 主画布最小缩放（qiaodomayi `bl.min`） */
    MIN_ZOOM: 0.15,
    
    /** 主画布最大缩放（qiaodomayi `bl.max`） */
    MAX_ZOOM: 2,

    /** fitView / 自动适配下限（qiaodomayi `J5.min` / `IQe`） */
    FIT_VIEW_MIN_ZOOM: 0.7,

    /** fitView / 自动适配上限（qiaodomayi `J5.max` / `IQe`） */
    FIT_VIEW_MAX_ZOOM: 1.3,
    
    /** 默认缩放级别（画布初次进入 / 清空画布） */
    DEFAULT_ZOOM: 0.82,

    /** 默认视口位置 */
    DEFAULT_VIEW: { x: 0, y: 0, zoom: 0.82 } satisfies ViewState,

    /** 无保存视口时：节点数超过此值走预计算 1×，否则 fitView（qiaodomayi `MM`） */
    INITIAL_VIEWPORT_NODE_THRESHOLD: 50,

    /** 预计算初始视口左侧留白（qiaodomayi `k1e`） */
    INITIAL_VIEWPORT_PAD_X: 120,

    /** 预计算初始视口顶部留白（qiaodomayi `A1e`） */
    INITIAL_VIEWPORT_PAD_Y: 80,

    /** fitView 默认内边距比例（React Flow / qiaodomayi 默认 `padding: 0.1`） */
    FIT_VIEW_PADDING: 0.1,

    /** 资源库「应用到画布」时的默认缩放 */
    APPLY_AI_ROLE_TO_CANVAS_ZOOM: 0.56,
    
} as const;

export function clampCanvasZoom(zoom: number): number {
    return Math.min(CANVAS_CONFIG.MAX_ZOOM, Math.max(CANVAS_CONFIG.MIN_ZOOM, zoom));
}

export function clampFitViewZoom(zoom: number): number {
    return Math.min(
        CANVAS_CONFIG.FIT_VIEW_MAX_ZOOM,
        Math.max(CANVAS_CONFIG.FIT_VIEW_MIN_ZOOM, zoom),
    );
}

/** 画布初次进入、清空、无保存视口时的默认 view（返回副本，避免被意外改写） */
export function getDefaultCanvasView(): ViewState {
    const { x, y, zoom } = CANVAS_CONFIG.DEFAULT_VIEW;
    return { x, y, zoom };
}

/**
 * 缩放级别阈值（用于 CSS 类名判断）
 */
export const ZOOM_THRESHOLDS = {
    /** 极小缩放阈值 - 只显示节点轮廓（12%时变黑） */
    TINY: 0.12,
    
    /** 迷你缩放阈值 - 简化内容显示（禁用） */
    MINI: 0,
    
    /** 低缩放阈值 - 降低图片质量（禁用） */
    LOW: 0,
    
    /** 中等缩放阈值 - 正常显示（禁用） */
    MEDIUM: 0,
} as const;

/**
 * 性能优化配置
 */
export const PERFORMANCE_CONFIG = {
    /** 节点数量超过此值时启用性能模式 */
    PERF_MODE_THRESHOLD: 50,
    
    /** 防抖延迟（毫秒） */
    DEBOUNCE_DELAY: {
        STORAGE_SAVE: 1000,
        CHARACTER_SAVE: 500,
        /** 图片懒加载延迟 */
        IMAGE_LAZY_LOAD: 100,
    },
    
    /** 图片处理队列配置 */
    IMAGE_QUEUE: {
        /** 同时处理的最大图片数量 */
        MAX_CONCURRENT: 3,
        /** 视口外图片的处理优先级降低 */
        OFFSCREEN_DELAY: 200,
    },
    
    /** 内存管理配置 */
    MEMORY: {
        /** 内存缓存最大大小（MB） */
        MAX_CACHE_SIZE_MB: 50,
        /** 触发清理的阈值（MB） */
        CLEANUP_THRESHOLD_MB: 40,
        /** 最大缓存项目数 */
        MAX_CACHE_ITEMS: 100,
    },
} as const;

/**
 * 根据缩放级别获取 CSS 类名
 */
export function getZoomClassName(zoom: number): string {
    const classes: string[] = [];
    // 只在12%或更小时应用 zoom-tiny（变黑）
    if (zoom <= ZOOM_THRESHOLDS.TINY) classes.push('zoom-tiny');
    // 全局 OSS LOD tiny 档（须与 ossThumbLodUrl.OSS_THUMB_LOD_TINY_ZOOM=0.25 对齐）：
    // 不 import ossThumbLodUrl，避免与 canvasDragState ↔ canvas 成环。
    if (Number.isFinite(zoom) && zoom > 0 && zoom < 0.25) {
        classes.push('zoom-oss-lod-tiny');
    }
    return classes.join(' ');
}

/**
 * 根据节点数量与交互状态动态计算 overscan。
 * 
 * 核心原则：节点越多、视口越大，渲染压力越高，静止 overscan 要越收紧。
 * 交互（平移/拖拽）时主动收紧，停止后由 nodeRenderStage 计时器
 * 逐步把 renderQuality 从 low→medium→high，不需要靠大 overscan 预渲染。
 */
export function getDynamicOverscan(
    nodeCount: number,
    isInteracting: boolean = false
): number {
    if (isInteracting) {
        // 交互中：节点越多越激进
        if (nodeCount > 150) return 60;
        if (nodeCount > 80)  return 100;
        return CANVAS_CONFIG.OVERSCAN_INTERACTIVE; // 300
    }
    // 静止：这是大项目的主要杀手 —— 原 1000px 在 20% 缩放下等于视口的 5 倍
    if (nodeCount > 200) return 80;
    if (nodeCount > 150) return 120;
    if (nodeCount > 100) return 160;
    if (nodeCount > 50)  return 250;
    return 400; // 小项目可以适当宽松
}

/**
 * 判断是否应该启用性能模式
 */
export function shouldEnablePerfMode(nodeCount: number): boolean {
    return nodeCount >= PERFORMANCE_CONFIG.PERF_MODE_THRESHOLD;
}

export type NodeWorldBounds = {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};

export function getNodeWorldSize(node: Pick<CanvasNode, 'width' | 'height'>): { w: number; h: number } {
    return {
        w: node.width ?? PROJECT_OPEN_DEFAULT_NODE_WIDTH,
        h: node.height ?? PROJECT_OPEN_DEFAULT_NODE_HEIGHT,
    };
}

/** 可见节点包围盒；空列表返回 null。 */
export function getNodesWorldBounds(nodes: CanvasNode[]): NodeWorldBounds | null {
    if (!nodes.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
        const { w, h } = getNodeWorldSize(node);
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + w);
        maxY = Math.max(maxY, node.y + h);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    return { minX, minY, maxX, maxY };
}

/**
 * 把包围盒换算成视口（对齐 qiaodomayi / React Flow `getViewportForBounds`）：
 * zoom = min(vw / (w×(1+padding)), vh / (h×(1+padding)))，再夹到 min/max。
 */
export function getViewportForBounds(
    bounds: NodeWorldBounds,
    viewport: { width: number; height: number },
    options?: { minZoom?: number; maxZoom?: number; padding?: number },
): ViewState {
    const padding = options?.padding ?? CANVAS_CONFIG.FIT_VIEW_PADDING;
    const minZoom = options?.minZoom ?? CANVAS_CONFIG.MIN_ZOOM;
    const maxZoom = options?.maxZoom ?? CANVAS_CONFIG.MAX_ZOOM;
    const boxW = Math.max(1, bounds.maxX - bounds.minX);
    const boxH = Math.max(1, bounds.maxY - bounds.minY);
    const zoom = Math.min(
        maxZoom,
        Math.max(minZoom, Math.min(
            viewport.width / (boxW * (1 + padding)),
            viewport.height / (boxH * (1 + padding)),
        )),
    );
    return canvasViewCenteredOnWorld(
        (bounds.minX + bounds.maxX) / 2,
        (bounds.minY + bounds.maxY) / 2,
        zoom,
        viewport,
    );
}

/** ≤50 节点：fitView，缩放限制在 0.7×–1.3×。 */
export function getFitViewForNodes(
    nodes: CanvasNode[],
    viewport: { width: number; height: number },
    options?: { minZoom?: number; maxZoom?: number; padding?: number },
): ViewState | null {
    const bounds = getNodesWorldBounds(nodes);
    if (!bounds) return null;
    return getViewportForBounds(bounds, viewport, {
        minZoom: options?.minZoom ?? CANVAS_CONFIG.FIT_VIEW_MIN_ZOOM,
        maxZoom: options?.maxZoom ?? CANVAS_CONFIG.FIT_VIEW_MAX_ZOOM,
        padding: options?.padding ?? CANVAS_CONFIG.FIT_VIEW_PADDING,
    });
}

/**
 * 节点 >50：qiaodomayi `vq()`。zoom 固定 1×，把最靠上（同 y 则最靠左）的节点原点放到 (120, 80)。
 */
export function getPrecomputedInitialViewport(nodes: CanvasNode[]): ViewState | null {
    if (!nodes.length) return null;
    let minNode = nodes[0];
    for (const node of nodes) {
        if (node.y !== minNode.y) {
            if (node.y < minNode.y) minNode = node;
        } else if (node.x < minNode.x) {
            minNode = node;
        }
    }
    return {
        x: -minNode.x * CANVAS_CONFIG.DEFAULT_ZOOM + CANVAS_CONFIG.INITIAL_VIEWPORT_PAD_X,
        y: -minNode.y * CANVAS_CONFIG.DEFAULT_ZOOM + CANVAS_CONFIG.INITIAL_VIEWPORT_PAD_Y,
        zoom: CANVAS_CONFIG.DEFAULT_ZOOM,
    };
}

/**
 * 打开项目且没有保存视口时的回退（对齐 qiaodomayi `aQe` ②/③）：
 * 节点 ≤50 → fitView(0.7–1.3)；节点 >50 → `{x:-minX+120, y:-minY+80, zoom:1}`。
 */
export function getViewStateForProjectOpen(
    nodes: CanvasNode[],
    viewport: { width: number; height: number },
): ViewState {
    const vw = viewport.width;
    const vh = viewport.height;
    if (!nodes.length || vw <= 0 || vh <= 0) {
        const inner = getCanvasInnerViewportSize(Math.max(vw, 0), Math.max(vh, 0));
        return { x: inner.width / 2, y: inner.height / 2, zoom: CANVAS_CONFIG.DEFAULT_ZOOM };
    }
    if (nodes.length > CANVAS_CONFIG.INITIAL_VIEWPORT_NODE_THRESHOLD) {
        return getPrecomputedInitialViewport(nodes) ?? getDefaultCanvasView();
    }
    return getFitViewForNodes(nodes, viewport) ?? getDefaultCanvasView();
}

/** Agent 发送后把新任务卡留在可见画布（侧栏左侧）中心，能放下就保持当前缩放。 */
export function getFollowViewForNodes(
    nodes: CanvasNode[],
    viewport: { width: number; height: number },
    currentZoom = 1,
): ViewState | null {
    const bounds = getNodesWorldBounds(nodes);
    if (!bounds || viewport.width <= 0 || viewport.height <= 0) return null;
    const boxW = Math.max(1, bounds.maxX - bounds.minX);
    const boxH = Math.max(1, bounds.maxY - bounds.minY);
    const fitZoom = Math.min(
        viewport.width / (boxW * (1 + 0.24)),
        viewport.height / (boxH * (1 + 0.24)),
    );
    const keep = currentZoom > 0 ? currentZoom : CANVAS_CONFIG.DEFAULT_ZOOM;
    const zoom = Math.min(
        CANVAS_CONFIG.FIT_VIEW_MAX_ZOOM,
        Math.max(CANVAS_CONFIG.FIT_VIEW_MIN_ZOOM, Math.min(keep, fitZoom)),
    );
    return canvasViewCenteredOnWorld(
        (bounds.minX + bounds.maxX) / 2,
        (bounds.minY + bounds.maxY) / 2,
        zoom,
        viewport,
    );
}

/** 校验项目内保存的视口；非法则返回 null（打开时回退全览居中）。 */
export function normalizeSavedProjectView(view: unknown): ViewState | null {
    if (!view || typeof view !== 'object') return null;
    const v = view as Partial<ViewState>;
    const x = Number(v.x);
    const y = Number(v.y);
    const zoom = Number(v.zoom);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom) || zoom <= 0) {
        return null;
    }
    const clampedZoom = clampCanvasZoom(zoom);
    return { x, y, zoom: clampedZoom };
}

/**
 * 打开项目视口：优先恢复保存时的窗口剪裁（payload.view），
 * 无合法保存视口时回退 getViewStateForProjectOpen（fitView 0.7–1.3 或 1× 预计算）。
 */
export function resolveViewStateForProjectOpen(
    savedView: unknown,
    nodes: CanvasNode[],
    viewport: { width: number; height: number },
): ViewState {
    return normalizeSavedProjectView(savedView) ?? getViewStateForProjectOpen(nodes, viewport);
}
