/**
 * Web Worker: 可见节点计算（与 useVisibleNodes 同步版行为对齐）
 *
 * 职责：
 * - 视口裁剪（双视口：严格视口 + 环带预载）
 * - 渲染质量分级（high / medium / low）
 * - 自适应 overscan（按节点数收紧）
 * - 极小/中等缩放分档（媒体节点降 low）
 * - 增量 diff（add/update/remove/unchanged）
 *
 * 与 hooks/useVisibleNodes.ts 的常量保持一致。
 */

type RenderQuality = 'low' | 'medium' | 'high';

interface Node {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    type: string;
    isGenerating?: boolean;
    resistOffscreenCull?: boolean;
}

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

interface DiffPayload {
    added: Node[];
    updated: Node[];
    removed: string[];
    /** unchanged 仅用于诊断，不参与计算 */
    unchanged?: string[];
}

interface CalculateMessage {
    type: 'calculate';
    requestId: number;
    nodes: Node[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    overscan: number;
    /** 屏宽倍数环带挂载（>=1 启用），未传或 <1 走 legacy 单视口 */
    preloadMarginScreens?: number;
    forceIncludeNodeIds?: string[];
    isPanning?: boolean;
    /** 极小缩放阈值：随消息下发，与主线程 getTinyZoomThreshold() 对齐，避免 0.15/0.25 漂移 */
    tinyZoomThreshold?: number;
}

interface CalculateIncrementalMessage {
    type: 'calculate-incremental';
    requestId: number;
    diff: DiffPayload;
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    overscan: number;
    preloadMarginScreens?: number;
    forceIncludeNodeIds?: string[];
    isPanning?: boolean;
    /** 极小缩放阈值：随消息下发，与主线程 getTinyZoomThreshold() 对齐 */
    tinyZoomThreshold?: number;
}

interface ResetMessage {
    type: 'reset';
}

type WorkerMessage = CalculateMessage | CalculateIncrementalMessage | ResetMessage;

interface WorkerResult {
    type: 'result';
    requestId: number;
    visibleNodeIds: string[];
    nodeQualityMap: Record<string, RenderQuality>;
    isTinyZoom: boolean;
}

// === 与 useVisibleNodes 同步版保持一致的常量 ===
/** 与 useVisibleNodes 同步：不再对 custom-agent 屏外常驻挂载 */
const ALWAYS_KEEP_TYPES = new Set<string>();
/** 与 canvasViewportMountPolicy.AGENT_VIEWPORT_CULL_EXTRA_WORLD_PX 对齐 */
const AGENT_VIEWPORT_CULL_EXTRA_WORLD_PX = 560;
const HEAVY_NODE_TYPES = new Set<string>([
    'preview', 'gen-image', 'gen-video', 'custom-agent', 'storyboard-chart-node',
    'video-input', 'input-image', 'rh-app', 'rh-comfy',
    'jimeng-super-resolution', 'topaz-upscale', 'fal-rembg', 'motion-control', 'virtual-try-on', 'video-relight',
]);
const TINY_ZOOM_SIMPLIFY_IMAGE_NODE_TYPES = new Set<string>([
    'preview', 'input-image', 'gen-image', 'gen-video', 'topaz-upscale', 'jimeng-super-resolution', 'fal-rembg', 'motion-control', 'virtual-try-on', 'video-relight',
]);
const MODERATE_ZOOM_SIMPLIFY_THRESHOLD = 0.5;
const TINY_ZOOM_ALL_LOW_THRESHOLD = 0.25;
const DEFAULT_TINY_ZOOM_THRESHOLD = 0.15;

// 节点快照（用于增量 diff）
const snapshot = new Map<string, Node>();

function applyDiff(diff: DiffPayload): Node[] {
    diff.updated.forEach(n => snapshot.set(n.id, n));
    diff.added.forEach(n => snapshot.set(n.id, n));
    diff.removed.forEach(id => snapshot.delete(id));
    return Array.from(snapshot.values());
}

function resetSnapshot(nodes: Node[]): void {
    snapshot.clear();
    for (const n of nodes) snapshot.set(n.id, n);
}

interface WorldRect { left: number; top: number; right: number; bottom: number }

function legacyWorldViewport(
    view: ViewState,
    vw: number,
    vh: number,
    overscan: number
): WorldRect {
    const z = view.zoom > 0 ? view.zoom : 1;
    return {
        left: -view.x / z - overscan,
        top: -view.y / z - overscan,
        right: (vw - view.x) / z + overscan,
        bottom: (vh - view.y) / z + overscan,
    };
}

function screenMarginViewport(
    view: ViewState,
    vw: number,
    vh: number,
    marginScreens: number
): WorldRect {
    const z = view.zoom > 0 ? view.zoom : 1;
    const sl = -view.x / z;
    const st = -view.y / z;
    const sr = (vw - view.x) / z;
    const sb = (vh - view.y) / z;
    const m = marginScreens > 0 ? marginScreens : 1;
    const padX = (vw * (m - 1)) / 2 / z;
    const padY = (vh * (m - 1)) / 2 / z;
    return { left: sl - padX, top: st - padY, right: sr + padX, bottom: sb + padY };
}

function strictWorldViewport(view: ViewState, vw: number, vh: number): WorldRect {
    return screenMarginViewport(view, vw, vh, 1);
}

function rectIntersects(
    nx: number, ny: number, nw: number, nh: number, r: WorldRect, extra = 0
): boolean {
    return nx + nw >= r.left - extra && nx <= r.right + extra && ny + nh >= r.top - extra && ny <= r.bottom + extra;
}

function distanceQuality(
    cx: number, cy: number,
    vx: number, vy: number,
    highR: number, midR: number
): RenderQuality {
    const dx = cx - vx;
    const dy = cy - vy;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= highR) return 'high';
    if (d <= midR) return 'medium';
    return 'low';
}

// === 与 useVisibleNodes.limitHeavyRenderableNodes 对齐：大项目重媒体节点上限（下沉到 worker，主线程不再重复算）===
const HEAVY_RENDER_LIMIT_NODE_TYPES = new Set<string>(['input-image', 'preview', 'gen-image', 'gen-video']);
const HEAVY_RENDER_LIMIT_VISIBLE_COUNT = 60;
const HEAVY_RENDER_LIMIT_MAX_MEDIA = 36;
const HEAVY_RENDER_LIMIT_ZOOM = 0.65;
const HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS = 2_500_000;

function getHeavyRenderMaxMedia(viewportPixels: number): number {
    if (viewportPixels >= 8_000_000) return 24; // ~4K
    if (viewportPixels >= 5_000_000) return 28; // ~3K / 超宽 1440p
    if (viewportPixels >= HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS) return 32;
    return HEAVY_RENDER_LIMIT_MAX_MEDIA;
}

/** 与 useVisibleNodes.limitHeavyRenderableNodes 语义一致，输入为 worker 的 Node[] + Record 质量表 */
function limitHeavyRenderableNodes(
    visibleNodes: Node[],
    nodeQualityMap: Record<string, RenderQuality>,
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    forceIncludeNodeIds: Set<string>
): { visibleNodeIds: string[]; nodeQualityMap: Record<string, RenderQuality> } {
    const viewportPixels = viewportWidth * viewportHeight;
    if (
        visibleNodes.length <= HEAVY_RENDER_LIMIT_VISIBLE_COUNT ||
        ((view.zoom || 1) >= HEAVY_RENDER_LIMIT_ZOOM && viewportPixels <= HEAVY_RENDER_LIMIT_VIEWPORT_PIXELS)
    ) {
        return { visibleNodeIds: visibleNodes.map((n) => n.id), nodeQualityMap };
    }

    let heavyCount = 0;
    const limitedIds: string[] = [];
    const limitedQualityMap: Record<string, RenderQuality> = {};
    const z = view.zoom > 0 ? view.zoom : 1;
    const maxMedia = getHeavyRenderMaxMedia(viewportPixels);

    for (const node of visibleNodes) {
        const forced = forceIncludeNodeIds.has(node.id);
        const isLimitedHeavy = HEAVY_RENDER_LIMIT_NODE_TYPES.has(node.type) && !forced;
        const w = node.width;
        const h = node.height;
        const sx = node.x * z + view.x;
        const sy = node.y * z + view.y;
        const inViewport =
            sx + w * z >= 0 &&
            sx <= viewportWidth &&
            sy + h * z >= 0 &&
            sy <= viewportHeight;
        if (isLimitedHeavy && heavyCount >= maxMedia) {
            if (!inViewport) continue;
            // 屏内节点继续挂载，但媒体内容只保留轻壳。
            limitedQualityMap[node.id] = 'low';
            limitedIds.push(node.id);
            continue;
        }
        if (isLimitedHeavy) heavyCount++;
        limitedIds.push(node.id);
        limitedQualityMap[node.id] = nodeQualityMap[node.id] ?? 'low';
    }

    return { visibleNodeIds: limitedIds, nodeQualityMap: limitedQualityMap };
}

function calculateVisibleNodes(
    nodes: Node[],
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    overscan: number,
    preloadMarginScreens: number | undefined,
    forceIncludeNodeIds: Set<string>,
    tinyZoomThreshold?: number
): WorkerResult {
    const visibleNodeIds: string[] = [];
    const nodeQualityMap: Record<string, RenderQuality> = {};
    const visibleNodesList: Node[] = [];
    // 【阈值对齐】主线程下发 getTinyZoomThreshold()；未下发（旧调用方）时回退硬编码默认
    const isTinyZoom = view.zoom <= (tinyZoomThreshold ?? DEFAULT_TINY_ZOOM_THRESHOLD);

    if (viewportWidth <= 0 || viewportHeight <= 0) {
        for (const n of nodes) {
            visibleNodeIds.push(n.id);
            nodeQualityMap[n.id] = 'low';
        }
        return { type: 'result', requestId: -1, visibleNodeIds, nodeQualityMap, isTinyZoom };
    }

    const baseOverscan = overscan;
    // 【Overscan 单次收缩】主线程 useVisibleNodes 已把最终 overscan 算好传入
    // （App 显式值时直接用；默认值时已按节点数收缩过），worker 不再二次收缩，
    // 避免与同步版双阈值叠加把大项目 overscan 压到 30-36 世界 px。
    const effectiveOverscan = baseOverscan;
    const isModerateZoom = view.zoom < MODERATE_ZOOM_SIMPLIFY_THRESHOLD;
    // 与同步版一致：极小缩放反而要收紧
    const finalOverscan = isTinyZoom ? Math.min(effectiveOverscan, 80) : effectiveOverscan;

    const useScreenMargin = preloadMarginScreens != null && preloadMarginScreens >= 1;
    let band: WorldRect;
    let strict: WorldRect;
    if (useScreenMargin) {
        band = screenMarginViewport(view, viewportWidth, viewportHeight, preloadMarginScreens!);
        strict = strictWorldViewport(view, viewportWidth, viewportHeight);
    } else {
        band = legacyWorldViewport(view, viewportWidth, viewportHeight, finalOverscan);
        strict = band;
    }

    const cx = (band.left + band.right) / 2;
    const cy = (band.top + band.bottom) / 2;
    const diag = Math.sqrt(
        (band.right - band.left) ** 2 + (band.bottom - band.top) ** 2
    );
    // 与同步版 ratio = 0 一致：默认全局 low，由白名单/距离/缩放档位再 override
    const highR = 0;
    const midR = 0;

    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const w = node.width ?? 260;
        const h = node.height ?? 200;
        const forced = forceIncludeNodeIds.has(node.id);
        const keepAlways = ALWAYS_KEEP_TYPES.has(node.type);
        const resistCull = Boolean(node.resistOffscreenCull);

        const intersects = rectIntersects(
            node.x, node.y, w, h, band,
            node.type === 'custom-agent' ? AGENT_VIEWPORT_CULL_EXTRA_WORLD_PX : 0,
        );
        const intersectsStrict = rectIntersects(node.x, node.y, w, h, strict);
        const shouldMount = intersects || forced || keepAlways || resistCull;
        if (!shouldMount) continue;

        visibleNodesList.push(node);

        const byDist = distanceQuality(
            node.x + w / 2, node.y + h / 2, cx, cy, highR, midR
        );
        const keepMounted = forced || keepAlways || resistCull;
        const offViewportLow = useScreenMargin
            ? intersects && !intersectsStrict && !keepMounted
            : !intersects && !keepMounted;
        const simplifyImage =
            TINY_ZOOM_SIMPLIFY_IMAGE_NODE_TYPES.has(node.type)
            && (isTinyZoom || isModerateZoom);
        const tinyAllLow = !keepMounted
            && view.zoom <= TINY_ZOOM_ALL_LOW_THRESHOLD;
        // 重节点：保留 byDist（默认 low），以便上层强制 high；与同步版分支一致
        const heavy = HEAVY_NODE_TYPES.has(node.type);

        let quality: RenderQuality;
        if (offViewportLow) quality = 'low';
        else if (tinyAllLow) quality = 'low';
        else if (simplifyImage) quality = 'low';
        else if (heavy) quality = byDist === 'low' ? 'low' : byDist;
        else quality = byDist;

        nodeQualityMap[node.id] = quality;
    }

    // 重媒体节点上限在 worker 内完成：主线程只保留「ids → 对象引用」这一趟不可省的过滤
    const limited = limitHeavyRenderableNodes(
        visibleNodesList,
        nodeQualityMap,
        view,
        viewportWidth,
        viewportHeight,
        forceIncludeNodeIds
    );
    return {
        type: 'result',
        requestId: -1,
        visibleNodeIds: limited.visibleNodeIds,
        nodeQualityMap: limited.nodeQualityMap,
        isTinyZoom,
    };
}

self.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type === 'reset') {
        snapshot.clear();
        return;
    }

    let nodes: Node[];
    if (msg.type === 'calculate') {
        resetSnapshot(msg.nodes);
        nodes = msg.nodes;
    } else {
        nodes = applyDiff(msg.diff);
    }

    const result = calculateVisibleNodes(
        nodes,
        msg.view,
        msg.viewportWidth,
        msg.viewportHeight,
        msg.overscan,
        msg.preloadMarginScreens,
        new Set(msg.forceIncludeNodeIds || []),
        msg.tinyZoomThreshold
    );
    result.requestId = msg.requestId;
    (self as unknown as Worker).postMessage(result);
};

export {};
