/**
 * useVisibleNodes - 在Canvas父层计算可见节点
 * 使用世界坐标 + overscan 进行culling，避免每个节点单独判断
 * 
 * 集成分级渲染：
 * - 默认全局低画质：按距离分级为 low（高/中环带半径为 0）
 * - 重节点、极小缩放预览/图入等仍单独处理
 * - 极小缩放：可收合大图 / AI 绘画与视频预览减轻负载
 * - 生成中节点与普通媒体同一套裁剪/档位，不强制挂载、不锁 high
 * 
 * 性能优化：
 * - 纯函数式 useMemo，不包含 setState
 * - 视窗外节点不挂载（不渲染）；仅 forceInclude（拖拽/选中等）可保留屏外节点
 * - 根据距离视口中心的距离分配渲染质量
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CanvasNode } from '../types';
import type { RenderQuality } from './useViewportZones';
import { getTinyZoomThreshold, getOverscanBuffer } from '../config/performanceFeatures';
import { getStrictWorldViewport, getWorldViewportByScreenMargin } from '../utils/ossThumbViewport';
import { canvasNodeIntersectsWorldCullBand, canvasNodeResistsOffscreenCull, setCanvasOffscreenCullActive } from '../utils/canvasViewportMountPolicy';
import { isNodeGeneratingVisualActive } from '../utils/canvasNodeGeneratingVisual';
import { shouldMountCanvasNodeFromWorkerResult } from '../utils/canvasVisibilityGeometry';
import { useVisibleNodesWorker } from './useVisibleNodesWorker';
import type { FrameBudgetPressure } from '../utils/frameBudgetScheduler';
import { reuseNodeArray, shouldCullCanvasOffscreen } from '../app/canvasNodes/canvasVisibilityHysteresis';
import { isCanvasLocalCacheMode, isCanvasOssDisplayMode } from '../utils/canvasStorageMode';
import { retainVisibleNodesIdentity, visibleNodesQualitySignature } from './visibleNodesIdentity';

/** 大项目阈值：媒体密集画布在 96 节点起启用 Worker，覆盖约 120 个大图节点场景。 */
const WORKER_NODE_THRESHOLD = 96;

/**
 * 视窗外默认不挂载。
 * 不再对 custom-agent 全局常驻：屏外 Agent 同样裁掉，选中/编辑仍由 forceInclude 保留。
 * （旧逻辑「屏外 Agent 也挂载」会在大项目把可见数虚高几十个，拖垮 FPS。）
 */
const ALWAYS_KEEP_TYPES = new Set<string>([]);

/** 分镜图表、预览等重节点类型：始终按 high 渲染，避免远距离时黑块/空白；custom-agent 含折叠/常用提示词库应用按钮，30+节点时须 high 否则点击失效 */
const HEAVY_NODE_TYPES = new Set<string>([
    'preview', 'gen-image', 'gen-video', 'custom-agent', 'storyboard-chart-node',
    'video-input', 'input-image', 'rh-app', 'rh-comfy', 'jimeng-super-resolution', 'topaz-upscale',
    'fal-rembg', 'motion-control', 'virtual-try-on', 'video-relight'
]);

/** 极小缩放下与「普通节点收合」一致：预览/图片输入/AI 绘画/AI 视频改为 low，由节点内轻量壳替代大图与媒体，减轻 GPU 与缩放卡顿 */
const TINY_ZOOM_SIMPLIFY_IMAGE_NODE_TYPES = new Set<string>([
    'preview',
    'input-image',
    'gen-image',
    'gen-video',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'motion-control',
    'virtual-try-on',
    'video-relight',
]);

const HEAVY_RENDER_LIMIT_NODE_TYPES = new Set<string>([
    'input-image',
    'preview',
    'gen-image',
    'gen-video',
]);
const HEAVY_RENDER_LIMIT_VISIBLE_COUNT = 60;
/** 默认屏内可完整渲染的媒体上限（1080p～略超 2.5MP 门槛时） */
const HEAVY_RENDER_LIMIT_MAX_MEDIA = 36;
const HEAVY_RENDER_LIMIT_ZOOM = 0.65;
const HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS = 2_500_000;

/** 大视口（全屏 2K/4K）下调完整媒体壳上限；选中仍由 forceInclude 豁免 */
function getHeavyRenderMaxMedia(viewportPixels: number): number {
    if (viewportPixels >= 8_000_000) return 24; // ~4K
    if (viewportPixels >= 5_000_000) return 28; // ~3K / 超宽 1440p
    if (viewportPixels >= HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS) return 32;
    return HEAVY_RENDER_LIMIT_MAX_MEDIA;
}

/** 中等缩放（&lt;50%）下媒体节点也降为 low，减轻多节点 FPS */
const MODERATE_ZOOM_SIMPLIFY_THRESHOLD = 0.5;

/** 极小缩放（&lt;25%）：几乎所有节点类型都降为 low（含生成中，由轻壳/stub 承担） */
const TINY_ZOOM_ALL_LOW_THRESHOLD = 0.25;

export type { RenderQuality };

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface UseVisibleNodesParams {
    nodes: CanvasNode[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    overscan?: number; // 视口外缓冲区（世界坐标）
    /** 屏宽倍数环带挂载（≥1 时启用，1=严格视口，1.75≈1～2屏预载） */
    preloadMarginScreens?: number;
    /** 强制包含的节点ID（如正在拖拽或调整大小的节点） */
    forceIncludeNodeIds?: Set<string>;
    // 【性能优化】是否正在拖动画布（拖动时降低渲染质量）
    isPanning?: boolean;
    /** 性能预设变更等： bump 后强制重算可见集与 overscan 上限 */
    performanceEpoch?: number;
    /** 连线总数：用于高密度图提前启用视口裁剪 */
    connectionCount?: number;
    /**
     * 帧预算压力等级：来自 frameBudgetScheduler 的实测帧时间分档
     *  - 'idle'    : 默认行为
     *  - 'tight'   : medium 节点降为 low；未强制保留的远距离节点强制 low
     *  - 'critical': 未强制保留的节点一律 low
     */
    pressureLevel?: FrameBudgetPressure;
}

interface VisibleNodesResult {
    visibleNodes: CanvasNode[];
    visibleNodeIds: Set<string>;
    nodeQualityMap: Map<string, RenderQuality>; // 新增：节点质量映射
    isTinyZoom: boolean; // 新增：是否为极小缩放
}

// 性能优化：预计算的常量
const MIN_NODE_INFO_KEYS = ['id', 'x', 'y', 'width', 'height', 'type'] as const;

/** worker 就绪后，主线程同步裁剪循环的结果被 worker 结果覆盖，用稳定空值短路以免重复跑 O(N) 循环 */
const EMPTY_SYNC_RESULT: VisibleNodesResult = {
    visibleNodes: [],
    visibleNodeIds: new Set<string>(),
    nodeQualityMap: new Map<string, RenderQuality>(),
    isTinyZoom: false,
};

/**
 * 计算视口的世界坐标边界（纯函数）
 */
const getWorldViewport = (
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    overscan: number
): { worldLeft: number; worldTop: number; worldRight: number; worldBottom: number } => {
    // 屏幕坐标 (0, 0) 对应的世界坐标
    const worldLeft = -view.x / view.zoom - overscan;
    const worldTop = -view.y / view.zoom - overscan;
    // 屏幕坐标 (viewportWidth, viewportHeight) 对应的世界坐标
    const worldRight = (viewportWidth - view.x) / view.zoom + overscan;
    const worldBottom = (viewportHeight - view.y) / view.zoom + overscan;
    
    return { worldLeft, worldTop, worldRight, worldBottom };
};

/**
 * 根据节点到视口中心的距离分配渲染质量
 */
const getRenderQualityByDistance = (
    nodeCenterX: number,
    nodeCenterY: number,
    viewportCenterX: number,
    viewportCenterY: number,
    highQualityRadius: number,
    mediumQualityRadius: number
): RenderQuality => {
    const dx = nodeCenterX - viewportCenterX;
    const dy = nodeCenterY - viewportCenterY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance <= highQualityRadius) return 'high';
    if (distance <= mediumQualityRadius) return 'medium';
    return 'low';
};

/**
 * 视口裁剪后的 overscan：大项目(100+节点)时激进裁剪，中小项目保持缓冲区避免平移黑块
 * 原逻辑固定返回 base，导致大项目屏外节点过多影响性能
 */
const getEffectiveOverscan = (nodeCount: number, baseOverscan: number): number => {
    // 大项目：激进裁剪，减少屏外节点
    if (nodeCount > 150) return Math.max(30, baseOverscan * 0.3);
    if (nodeCount > 100) return Math.max(40, baseOverscan * 0.5);
    // 中型项目：适度缓冲
    if (nodeCount > 50) return Math.max(50, baseOverscan * 0.7);
    // 小项目：保持原有缓冲区
    return baseOverscan;
};

function limitHeavyRenderableNodes(
    visibleNodes: CanvasNode[],
    visibleNodeIds: Set<string>,
    nodeQualityMap: Map<string, RenderQuality>,
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    forceIncludeNodeIds: Set<string>,
    cullOffscreen = true,
): { visibleNodes: CanvasNode[]; visibleNodeIds: Set<string>; nodeQualityMap: Map<string, RenderQuality> } {
    const viewportPixels = viewportWidth * viewportHeight;
    if (
        visibleNodes.length <= HEAVY_RENDER_LIMIT_VISIBLE_COUNT ||
        ((view.zoom || 1) >= HEAVY_RENDER_LIMIT_ZOOM && viewportPixels <= HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS)
    ) {
        return { visibleNodes, visibleNodeIds, nodeQualityMap };
    }

    let heavyCount = 0;
    const limitedNodes: CanvasNode[] = [];
    const limitedIds = new Set<string>();
    const limitedQualityMap = new Map<string, RenderQuality>();
    const z = view.zoom > 0 ? view.zoom : 1;
    const maxMedia = getHeavyRenderMaxMedia(viewportPixels);

    for (const node of visibleNodes) {
        const forced = forceIncludeNodeIds.has(node.id);
        const isLimitedHeavy = HEAVY_RENDER_LIMIT_NODE_TYPES.has(node.type) && !forced;
        const w = node.width ?? 260;
        const h = node.height ?? 200;
        const sx = node.x * z + view.x;
        const sy = node.y * z + view.y;
        const inViewport =
            sx + w * z >= 0 &&
            sx <= viewportWidth &&
            sy + h * z >= 0 &&
            sy <= viewportHeight;
        if (isLimitedHeavy && heavyCount >= maxMedia) {
            if (!inViewport && cullOffscreen) continue;
            // 屏内节点继续挂载，但媒体内容只保留轻壳。小画布不裁时屏外也只降档。
            limitedQualityMap.set(node.id, 'low');
            limitedNodes.push(node);
            limitedIds.add(node.id);
            continue;
        }
        if (isLimitedHeavy) {
            heavyCount++;
        }
        limitedNodes.push(node);
        limitedIds.add(node.id);
        limitedQualityMap.set(node.id, nodeQualityMap.get(node.id) ?? 'low');
    }

    return { visibleNodes: limitedNodes, visibleNodeIds: limitedIds, nodeQualityMap: limitedQualityMap };
}

/**
 * useVisibleNodes Hook
 * 在父组件层面计算可见节点，避免每个节点组件单独计算
 * 
 * 性能优化：
 * - 纯函数式useMemo，不包含任何setState调用
 * - 视口相交才挂载；屏外默认卸载（forceInclude 除外）
 * - 使用视口计算中心与分级渲染半径
 */
export const useVisibleNodes = ({
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    overscan, // 如果传入则使用，否则使用配置文件中的默认值
    preloadMarginScreens,
    forceIncludeNodeIds = new Set<string>(),
    isPanning = false,
    performanceEpoch = 0,
    connectionCount = 0,
    pressureLevel = 'idle',
}: UseVisibleNodesParams): VisibleNodesResult => {
    // 稳定 nodeQualityMap / visibleNodeIds 引用：成员与档位未变时返回同一对象，进度补丁不能打穿 Layer。
    const prevCacheRef = useRef<{
        nodeQualityMap: Map<string, RenderQuality>;
        visibleNodeIds: Set<string>;
        visibleNodes: CanvasNode[];
        signature: string;
    } | null>(null);

    // 【大项目优化】Worker 通路：节点数 >= WORKER_NODE_THRESHOLD 时启用
    // 注意：worker 与同步版常量已对齐；ready=false 时此 hook 透明降级到同步版
    // 【Overscan 单次收缩】最终 overscan 在这里一次性算好（App 显式传值时直接采用，
    // 否则按节点数收缩默认缓冲），同步版与 worker 共用同一值，不再各自二次收缩。
    const effectiveOverscan =
        overscan !== undefined
            ? overscan
            : getEffectiveOverscan(nodes.length, getOverscanBuffer());
    const cullOffscreen = shouldCullCanvasOffscreen(nodes.length, {
        connectionCount,
        ossMode: isCanvasOssDisplayMode(),
        localCacheMode: isCanvasLocalCacheMode(),
    });
    useLayoutEffect(() => {
        setCanvasOffscreenCullActive(cullOffscreen);
    }, [cullOffscreen]);
    const workerOutput = useVisibleNodesWorker({
        nodes,
        view,
        viewportWidth,
        viewportHeight,
        overscan: effectiveOverscan,
        preloadMarginScreens,
        forceIncludeNodeIds,
        workerThreshold: cullOffscreen ? WORKER_NODE_THRESHOLD : Number.POSITIVE_INFINITY,
        performanceEpoch,
        isPanning,
        // 【阈值对齐】下发与同步版一致的 tinyZoom 阈值，worker 不再用硬编码 0.15
        tinyZoomThreshold: getTinyZoomThreshold(),
    });

    // 性能优化：使用useMemo进行纯函数式计算，无副作用
    const workerReady = workerOutput.ready;
    const syncResult = useMemo<VisibleNodesResult>(() => {
        // 【大项目优化】worker 已就绪：主线程不再重复跑全量裁剪循环（结果会被 worker 结果覆盖）。
        // 仅在 worker 未就绪（首帧 / 创建失败降级）时走同步裁剪。
        if (workerReady) return EMPTY_SYNC_RESULT;

        // 视口尚未测量：不裁剪，避免首帧或异常尺寸下节点集为空
        if (viewportWidth <= 0 || viewportHeight <= 0) {
            const allIds = new Set(nodes.map(n => n.id));
            const defaultQualityMap = new Map<string, RenderQuality>();
            nodes.forEach(n => defaultQualityMap.set(n.id, 'low'));
            const signature = 'unmeasured:' + visibleNodesQualitySignature(defaultQualityMap);
            const identity = retainVisibleNodesIdentity(prevCacheRef.current, allIds, defaultQualityMap, signature);
            const reusedNodes = reuseNodeArray(prevCacheRef.current?.visibleNodes, nodes);
            prevCacheRef.current = { ...identity, visibleNodes: reusedNodes };
            return {
                visibleNodes: reusedNodes,
                visibleNodeIds: identity.visibleNodeIds,
                nodeQualityMap: identity.nodeQualityMap,
                isTinyZoom: view.zoom <= getTinyZoomThreshold(),
            };
        }

        const tinyZoomThreshold = getTinyZoomThreshold();
        const defaultOverscan = getOverscanBuffer();
        const baseOverscan = overscan !== undefined ? overscan : defaultOverscan;
        // 【Overscan 单次收缩】节点呈现层已按节点数传入 getDynamicOverscan 结果时，
        // 不再套第二层 getEffectiveOverscan —— 两套阈值叠加会把 150+ 节点项目的
        // 静止 overscan 压到 30-36 世界 px（≈9-11 屏 px），settle 后边缘节点必然 pop-in。
        // 仅未显式传 overscan（走默认 getOverscanBuffer）时才做节点数收缩。
        const effectiveOverscan =
            overscan !== undefined
                ? baseOverscan
                : getEffectiveOverscan(nodes.length, baseOverscan);
        
        const nodesLength = nodes.length;
        const isTinyZoom = view.zoom <= tinyZoomThreshold;
        const isModerateZoom = view.zoom < MODERATE_ZOOM_SIMPLIFY_THRESHOLD;
        // 【大项目优化】极小缩放时能看到更多节点，反而要收紧 overscan 减少渲染数量
        // 原逻辑乘以 2 会在 zoom=0.2 时让渲染范围极大
        const finalOverscan = isTinyZoom ? Math.min(effectiveOverscan, 80) : effectiveOverscan;
        
        const useScreenMarginMount = preloadMarginScreens != null && preloadMarginScreens >= 1;

        let worldLeft: number;
        let worldTop: number;
        let worldRight: number;
        let worldBottom: number;
        let strictLeft: number;
        let strictTop: number;
        let strictRight: number;
        let strictBottom: number;

        if (useScreenMarginMount) {
            const band = getWorldViewportByScreenMargin(
                view,
                viewportWidth,
                viewportHeight,
                preloadMarginScreens
            );
            worldLeft = band.worldLeft;
            worldTop = band.worldTop;
            worldRight = band.worldRight;
            worldBottom = band.worldBottom;
            const strict = getStrictWorldViewport(view, viewportWidth, viewportHeight);
            strictLeft = strict.worldLeft;
            strictTop = strict.worldTop;
            strictRight = strict.worldRight;
            strictBottom = strict.worldBottom;
        } else {
            const legacy = getWorldViewport(view, viewportWidth, viewportHeight, finalOverscan);
            worldLeft = legacy.worldLeft;
            worldTop = legacy.worldTop;
            worldRight = legacy.worldRight;
            worldBottom = legacy.worldBottom;
            strictLeft = worldLeft;
            strictTop = worldTop;
            strictRight = worldRight;
            strictBottom = worldBottom;
        }

        // 视口中心（世界坐标）用于分级渲染
        const viewportCenterX = (worldLeft + worldRight) / 2;
        const viewportCenterY = (worldTop + worldBottom) / 2;
        const viewportDiagonal = Math.sqrt(
            Math.pow(worldRight - worldLeft, 2) + Math.pow(worldBottom - worldTop, 2)
        );
        // 【全局低渲染质量】高/中质量环带半径为 0：按距离分级时一律为 low；
        // 重节点、极小缩放预览/图入等仍由下方逻辑保持必要档位。
        const highQualityRatio = 0;
        const mediumQualityRatio = 0;
        
        const highQualityRadius = viewportDiagonal * highQualityRatio;
        const mediumQualityRadius = viewportDiagonal * mediumQualityRatio;
        
        const visibleNodes: CanvasNode[] = [];
        const visibleNodeIds = new Set<string>();
        const nodeQualityMap = new Map<string, RenderQuality>();

        for (let i = 0; i < nodesLength; i++) {
            const node = nodes[i];
            const nodeId = node.id;
            
            if (visibleNodeIds.has(nodeId)) continue;

            const forced = forceIncludeNodeIds.has(nodeId);
            const keepAlways = ALWAYS_KEEP_TYPES.has(node.type);
            const resistCull = canvasNodeResistsOffscreenCull(
                node,
                isNodeGeneratingVisualActive(nodeId),
            );

            const w = node.width ?? 260;
            const h = node.height ?? 200;
            const intersects = canvasNodeIntersectsWorldCullBand(node, {
                left: worldLeft,
                top: worldTop,
                right: worldRight,
                bottom: worldBottom,
            });
            const intersectsStrict =
                node.x + w >= strictLeft &&
                node.x <= strictRight &&
                node.y + h >= strictTop &&
                node.y <= strictBottom;

            const shouldMount = !cullOffscreen || intersects || forced || keepAlways || resistCull;

            if (!shouldMount) continue;

            visibleNodes.push(node);
            visibleNodeIds.add(nodeId);

            // 【帧率优化】按距离分配渲染质量；极小缩放时预览/图入/AI 绘画/视频强制 low 以收合媒体
            const qualityByDistance = getRenderQualityByDistance(
                node.x + (node.width ?? 0) / 2,
                node.y + (node.height ?? 0) / 2,
                viewportCenterX,
                viewportCenterY,
                highQualityRadius,
                mediumQualityRadius
            );
            const keepMounted = forced || keepAlways || resistCull;
            const offViewportLow = useScreenMarginMount
                ? intersects &&
                  !intersectsStrict &&
                  !keepMounted
                : !intersects && !keepMounted;
            const simplifyImageAtZoom =
                TINY_ZOOM_SIMPLIFY_IMAGE_NODE_TYPES.has(node.type) &&
                (isTinyZoom || isModerateZoom);
            // 【20%缩放优化】极小缩放时所有未强制保留的节点一律 low，不区分类型
            const tinyZoomAllLow = !keepMounted && view.zoom <= TINY_ZOOM_ALL_LOW_THRESHOLD;
            // 【帧预算】根据实测压力档强制降级
            //   tight   ：medium 等同 low（仍允许严格视口内节点保留 high，由距离/重节点策略决定）
            //   critical：所有未强制保留的节点一律 low
            const pressureForceLow =
                !keepMounted && (
                    pressureLevel === 'critical' ||
                    (pressureLevel === 'tight' && qualityByDistance !== 'high')
                );
            const finalQuality: RenderQuality = offViewportLow
                ? 'low'
                : tinyZoomAllLow
                  ? 'low'
                  : pressureForceLow
                    ? 'low'
                    : simplifyImageAtZoom
                      ? 'low'
                      : qualityByDistance;
            nodeQualityMap.set(nodeId, finalQuality);
        }

        const limited = limitHeavyRenderableNodes(
            visibleNodes,
            visibleNodeIds,
            nodeQualityMap,
            view,
            viewportWidth,
            viewportHeight,
            forceIncludeNodeIds,
            cullOffscreen,
        );

        // 可见集身份：成员未变复用 Set，档位未变复用 Map。进度补丁不得换 Layer 的 visibleNodeIds。
        const signature = visibleNodesQualitySignature(limited.nodeQualityMap);
        const identity = retainVisibleNodesIdentity(
            prevCacheRef.current,
            limited.visibleNodeIds,
            limited.nodeQualityMap,
            signature,
        );
        const reusedNodes = reuseNodeArray(prevCacheRef.current?.visibleNodes, limited.visibleNodes);
        prevCacheRef.current = { ...identity, visibleNodes: reusedNodes };

        return {
            visibleNodes: reusedNodes,
            visibleNodeIds: identity.visibleNodeIds,
            nodeQualityMap: identity.nodeQualityMap,
            isTinyZoom,
        };
    }, [nodes, view.x, view.y, view.zoom, viewportWidth, viewportHeight, overscan, preloadMarginScreens, forceIncludeNodeIds, performanceEpoch, pressureLevel, workerReady, cullOffscreen]);

    // 【大项目优化】Worker 就绪后用 worker 的 ids/quality 覆盖同步版结果。
    // 重媒体节点上限（limitHeavyRenderableNodes）已下沉到 worker 内完成。
    // 主线程映射 ids 时顺手做严格视口兜底：异步结果可以暂时多挂 overscan 节点，
    // 但绝不能漏掉当前屏幕内节点。这样 Worker 延迟、旧结果或 forceInclude 尚未往返时，
    // 小地图/连线已有节点而主画布空白的状态也不会出现。
    return useMemo<VisibleNodesResult>(() => {
        if (!workerOutput.ready) return syncResult;

        const workerIds = workerOutput.visibleNodeIds;
        const visibleNodes: CanvasNode[] = [];
        const resolvedVisibleIds = new Set<string>();
        for (const n of nodes) {
            if (resolvedVisibleIds.has(n.id)) continue;
            if (!shouldMountCanvasNodeFromWorkerResult(
                n,
                workerIds,
                forceIncludeNodeIds,
                view,
                viewportWidth,
                viewportHeight,
            )) continue;
            resolvedVisibleIds.add(n.id);
            visibleNodes.push(n);
        }

        // 【帧预算】对 worker 输出再做一遍压力降级：worker 不感知 pressureLevel，
        // 在主线程后处理一次比把状态推进 worker 简单且不引入通信开销。
        let mergedQualityMap: Map<string, RenderQuality> = workerOutput.nodeQualityMap;
        if (pressureLevel !== 'idle') {
            const downgraded = new Map<string, RenderQuality>();
            for (const node of visibleNodes) {
                const q = workerOutput.nodeQualityMap.get(node.id) ?? 'low';
                const forced = forceIncludeNodeIds.has(node.id)
                    || canvasNodeResistsOffscreenCull(node, isNodeGeneratingVisualActive(node.id));
                if (forced) {
                    downgraded.set(node.id, q);
                    continue;
                }
                if (pressureLevel === 'critical') {
                    downgraded.set(node.id, 'low');
                } else if (pressureLevel === 'tight' && q === 'medium') {
                    downgraded.set(node.id, 'low');
                } else {
                    downgraded.set(node.id, q);
                }
            }
            mergedQualityMap = downgraded;
        } else if (visibleNodes.some((node) => !mergedQualityMap.has(node.id))) {
            // Worker 结果尚未包含的严格视口/强制节点先挂轻壳；下一份结果会补齐质量。
            mergedQualityMap = new Map(mergedQualityMap);
            for (const node of visibleNodes) {
                if (!mergedQualityMap.has(node.id)) mergedQualityMap.set(node.id, 'low');
            }
        }

        // 可见集身份与同步版同一套规则：进度补丁不能换 Set/Map 引用。
        const signature = visibleNodesQualitySignature(mergedQualityMap);
        const identity = retainVisibleNodesIdentity(
            prevCacheRef.current,
            resolvedVisibleIds,
            mergedQualityMap,
            signature,
        );
        const reusedNodes = reuseNodeArray(prevCacheRef.current?.visibleNodes, visibleNodes);
        prevCacheRef.current = { ...identity, visibleNodes: reusedNodes };

        return {
            visibleNodes: reusedNodes,
            visibleNodeIds: identity.visibleNodeIds,
            nodeQualityMap: identity.nodeQualityMap,
            isTinyZoom: workerOutput.isTinyZoom,
        };
    }, [
        workerOutput,
        syncResult,
        nodes,
        pressureLevel,
        forceIncludeNodeIds,
        view.x,
        view.y,
        view.zoom,
        viewportWidth,
        viewportHeight,
    ]);
};

export default useVisibleNodes;
