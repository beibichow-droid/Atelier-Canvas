/**
 * StaticConnectionsCanvas — 静态（非交互）连线的视觉层
 *
 * 把「非点选连线 / 非拖动关联 / 非生成中流光」的连线一次性画进一张世界坐标 canvas，
 * 选中节点的入/出线也留在本层用高亮描边，避免升 SVG 后拖画布闪线。
 * 放进 canvas-world 变换容器（与节点同纪律）：平移/缩放走 transform（合成器），仅在
 * 几何 / 拓扑 / 主题 / 视图 settle / 砖越界 时重画。本层 `pointer-events:none`：点选/删除走
 * 世界坐标几何命中（AABB 格网），由 useCanvasEvents 在 click 时查询，避免全量 SVG hit path。
 *
 * Path2D 只依赖 zoom 与几何，不依赖 view.x/y。平移/缩放期间砖原点冻结，
 * 由 canvas-world transform 带走；松手后再换砖。跟手帧上换砖会和进视口的节点抢主线程，
 * 下一帧相机跳到最新指针。
 *
 * CSS 尺寸是砖的屏幕像素（rectW*zoom）。画布挂在世界层外面，只用 translate 跟手。
 * 低缩放不再套 scale(1/zoom)：那一层会把屏幕大小的线砖放大好几倍，再被父级缩回去，
 * 拖动时每帧重采样，缩小后就发沉。缩放过程中才临时乘 viewZoom/tileZoom。
 *
 * A/B 开关：ENABLE_STATIC_CONNECTIONS_CANVAS，由统一配置控制静态 Canvas 与 SVG 分层。
 * 展开打组内互连不进本层，见 collectStaticConnectionIds / intraGroupConnectionIds。
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasNode, Connection } from '../../types';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import { ENABLE_STATIC_CONNECTIONS_CANVAS } from '../../config/canvasConnectionFeatures';
import {
    buildNodeIncomingConnectionCounts,
    buildNodeOutgoingConnectionCounts,
    buildNodeOutgoingDistinctTargetCounts,
} from '../../utils/connectionPathConfig';
import { getConnectionVirtualEndpoint } from '../../utils/groupIntraConnectionDisplay';
import {
    getCanvasPanning,
    getCanvasZooming,
    isCanvasViewInteracting,
    isCanvasNodeMovementActive,
    getActiveNodeDragIds,
    subscribeCanvasInteractionSettled,
} from '../../utils/canvasDragState';
import {
    isCanvasWindowResizing,
    subscribeCanvasWindowResizeRelease,
} from '../../utils/canvasWindowResize';
import { registerStaticConnectionsScreenFollow, snapToDevicePixel } from '../../utils/viewportTransform';
import { CONNECTION_SELECTION_CHROME_EVENT, isCanvasConnectionSelectionChromeHidden } from '../../utils/immediateCanvasNodeSelection';
import {
    calculateInitialPath,
    buildConnectionStrokeWidths,
    clampConnectionLineStrokeWidth,
    clampConnectionLineOpacityPercent,
    getConnectionIdleGroupOpacity,
    CONNECTION_STROKE_WIDTH_DEFAULT,
    getQiaodoumayiEdgeStrokeColor,
} from './ConnectionsLayerDirect';
import {
    getConnectionLineStrokeLive,
    subscribeConnectionLineStrokeLive,
} from '../../utils/connectionLineStrokeLive';
import {
    buildStaticConnectionHitIndex,
    EMPTY_STATIC_CONNECTION_HIT_INDEX,
    hitTestStaticConnectionIndex,
    makeStaticConnectionHitGeom,
    staticConnectionHitThresholdWorld,
    type StaticConnectionHitGeom,
    type StaticConnectionHitIndex,
} from '../../utils/staticConnectionHit';

/**
 * 静态 canvas 连线命中 API：canvas 为 pointer-events:none，点选由 #canvas-bg 的
 * click / dblclick / contextmenu 把屏幕坐标换成世界坐标后查询。
 */
export interface StaticConnectionsHitApi {
    hitTestWorld: (worldX: number, worldY: number, zoom: number) => string | null;
    select: (connectionId: string) => void;
    delete: (connectionId: string) => void;
}
let staticConnectionsHitApi: StaticConnectionsHitApi | null = null;
export function registerStaticConnectionsHitApi(api: StaticConnectionsHitApi | null): void {
    staticConnectionsHitApi = api;
}
export function getStaticConnectionsHitApi(): StaticConnectionsHitApi | null {
    return staticConnectionsHitApi;
}

/** 连线砖包含四倍视口面积，单限边长仍可能在拖动起手时上传 80MB 以上的位图。 */
const CANVAS_MAX_EDGE = 6144;
const CANVAS_MAX_PIXELS = 5_400_000;
/** 画布相对视口的世界坐标外扩（屏倍数），覆盖「端点近屏/穿越视口」的连线可见段 */
export const CANVAS_VIEWPORT_MARGIN_SCREENS = 0.5;
/** 视口裁切回挂：新线单独淡入，已在砖上的线保持不透明。平移中不播。 */
export const STATIC_CONNECTION_ENTER_FADE_MS = 280;
/** 超过此连线数或位图像素数时，新线直接落位，避免 280ms 内每帧全砖重画掉帧。 */
const STATIC_CONNECTION_FADE_MAX_EDGES = 48;
const STATIC_CONNECTION_FADE_MAX_PIXELS = 4_000_000;

function shouldSkipStaticConnectionEnterFade(
    connectionCount: number,
    tile: StaticConnectionsTile | null,
): boolean {
    if (connectionCount >= STATIC_CONNECTION_FADE_MAX_EDGES) return true;
    if (!tile) return false;
    const { internalW, internalH } = getStaticConnectionsPaintScale(tile);
    return internalW * internalH > STATIC_CONNECTION_FADE_MAX_PIXELS;
}

export function collectEnteringStaticConnectionIds(
    liveIds: readonly string[],
    revealed: Set<string>,
    retainedIds: readonly string[] = liveIds,
): string[] {
    const live = new Set(retainedIds);
    for (const id of revealed) {
        if (!live.has(id)) revealed.delete(id);
    }
    const entering: string[] = [];
    for (const id of liveIds) {
        if (!revealed.has(id)) entering.push(id);
    }
    return entering;
}

function easeOutQuad(t: number): number {
    return 1 - (1 - t) * (1 - t);
}

export type StaticConnectionsTile = {
    viewX: number;
    viewY: number;
    zoom: number;
    viewportWidth: number;
    viewportHeight: number;
    worldLeft: number;
    worldTop: number;
    rectW: number;
    rectH: number;
};

export function computeStaticConnectionsTile(
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
    marginScreens = CANVAS_VIEWPORT_MARGIN_SCREENS,
): StaticConnectionsTile {
    const z = view.zoom > 0 ? view.zoom : 1;
    const worldWidth = viewportWidth / z;
    const worldHeight = viewportHeight / z;
    // 砖边与尺寸对齐到烘焙 zoom 下的设备像素网格：位图 1:1 贴屏，不被亚像素重采样，
    // 位图宽高 round 也不会把线拉伸半像素（松手 settle 时“偏一下再回正”的来源之一）。
    const dpr = typeof globalThis.devicePixelRatio === 'number' && globalThis.devicePixelRatio > 0
        ? Math.min(globalThis.devicePixelRatio, 2) : 1;
    const grid = z * dpr;
    const snapWorld = (v: number) => Math.round(v * grid) / grid;
    const worldLeft = snapWorld(-view.x / z - worldWidth * marginScreens);
    const worldTop = snapWorld(-view.y / z - worldHeight * marginScreens);
    const rectW = Math.ceil(worldWidth * (1 + marginScreens * 2) * grid) / grid;
    const rectH = Math.ceil(worldHeight * (1 + marginScreens * 2) * grid) / grid;
    return {
        viewX: view.x,
        viewY: view.y,
        zoom: z,
        viewportWidth,
        viewportHeight,
        worldLeft,
        worldTop,
        rectW,
        rectH,
    };
}

/**
 * 平移/缩放手势中不换砖、不重画。节点拖动除外：关联线必须立刻从 canvas 摘掉，避免和 SVG 双线。
 */
export function shouldFreezeStaticConnectionPaint(input: {
    interacting: boolean;
    zooming: boolean;
    nodeMovement: boolean;
}): boolean {
    if (!input.interacting) return false;
    if (input.zooming) return true;
    return !input.nodeMovement;
}

/**
 * 砖的屏幕覆盖：向视口四边各伸出 marginScreens。
 * 新视口仍落在这块里面时，窗口尺寸变化不需要换砖。
 */
export function staticTileCoversViewport(
    tile: Pick<StaticConnectionsTile, 'viewportWidth' | 'viewportHeight'>,
    viewportWidth: number,
    viewportHeight: number,
    marginScreens = CANVAS_VIEWPORT_MARGIN_SCREENS,
): boolean {
    return (
        viewportWidth <= tile.viewportWidth * (1 + marginScreens) + 0.5 &&
        viewportHeight <= tile.viewportHeight * (1 + marginScreens) + 0.5
    );
}

/**
 * 交互中：位移超过半个 margin（屏）或 zoom/视口超出旧砖才换砖，避免生成中拖画布每帧 clear。
 * 空闲 settle：由调用方用 snap 把砖重新对准当前视口。
 * 手势进行中不调用本函数做同步重画，见 shouldFreezeStaticConnectionPaint。
 */
export function shouldRetileStaticConnections(
    tile: StaticConnectionsTile | null,
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
    marginScreens = CANVAS_VIEWPORT_MARGIN_SCREENS,
): boolean {
    if (!tile) return true;
    const z = view.zoom > 0 ? view.zoom : 1;
    if (Math.abs(tile.zoom - z) > 1e-6) return true;
    // 砖在视口外各留了 margin。窗口小幅拉大或缩小时旧背板仍盖住新视口，不必重分配位图。
    if (!staticTileCoversViewport(tile, viewportWidth, viewportHeight, marginScreens)) return true;
    const halfMarginX = viewportWidth * (marginScreens / 2);
    const halfMarginY = viewportHeight * (marginScreens / 2);
    return Math.abs(view.x - tile.viewX) > halfMarginX || Math.abs(view.y - tile.viewY) > halfMarginY;
}

/**
 * 屏幕层布局：砖按烘焙 zoom 的屏幕像素摆放，平移只改 translate。
 * 视口同一条纪律——线不要再套一层 scale(1/zoom)。
 */
export function getStaticConnectionsCanvasLayout(
    tile: StaticConnectionsTile,
    view: { x: number; y: number; zoom: number } = {
        x: tile.viewX,
        y: tile.viewY,
        zoom: tile.zoom,
    },
): {
    cssWidth: number;
    cssHeight: number;
    transform: string;
} {
    const baked = tile.zoom > 0 ? tile.zoom : 1;
    const z = view.zoom > 0 ? view.zoom : baked;
    // 与世界层完全同一公式：世界层是 snap(view.x) + p*z，这里先 snap 视口位移再加砖偏移，
    // 缩放/平移中两层逐帧重合，不会出现线相对节点偏一点、松手又回正。
    const screenX = snapToDevicePixel(view.x) + tile.worldLeft * z;
    const screenY = snapToDevicePixel(view.y) + tile.worldTop * z;
    const scale = z / baked;
    const translate = `translate(${screenX}px, ${screenY}px)`;
    return {
        cssWidth: tile.rectW * baked,
        cssHeight: tile.rectH * baked,
        transform: Math.abs(scale - 1) < 1e-6 ? translate : `${translate} scale(${scale})`,
    };
}

/**
 * 缩放跟手时改用实时 zoom 铺同一块世界砖，CSS 不再 scale 旧位图。
 * 旧位图被 scale 拉大会发糊；矢量线在世界层里每帧重栅格，所以一直是清晰的。
 */
export function staticConnectionsTileAtZoom(
    tile: StaticConnectionsTile,
    zoom: number,
): StaticConnectionsTile {
    const z = zoom > 0 ? zoom : 1;
    if (Math.abs(z - tile.zoom) < 1e-6) return tile;
    return { ...tile, zoom: z };
}

/**
 * 缩放跟手时，实时 zoom 比已画 zoom 放大超过该比例才重画位图。
 * 整砖位图约 5000×3000，每次重画都要重新分配并上传给 GPU，0.15 时一次滚轮手势重画 ~30 次，
 * GPU Present 卡到 50~120ms（实测 35~45 FPS）。缩小时位图只是被缩放显示，线不会发糊，不重画；
 * 放大到 1.5 倍以内的轻微发软只在手势中出现，停轮 settle 会按最终 zoom 重画清晰版本。
 */
export const LIVE_ZOOM_REPAINT_RATIO = 0.5;

/**
 * 缩放跟手重画用的小砖外扩（屏倍数）。整砖外扩 0.5 屏，位图面积是视口的 4 倍；
 * 跟手重画只铺视口外 0.25 屏，位图面积约为整砖的一半，且尺寸跟视口走、手势中不再重新分配。
 */
export const LIVE_ZOOM_TILE_MARGIN_SCREENS = 0.25;

/** 当前视口对应的世界区域是否仍落在已画砖内（缩小或缩放原点偏移后可能露出砖外的线） */
export function staticTileCoversView(
    tile: Pick<StaticConnectionsTile, 'worldLeft' | 'worldTop' | 'rectW' | 'rectH'>,
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
): boolean {
    const z = view.zoom > 0 ? view.zoom : 1;
    const left = -view.x / z;
    const top = -view.y / z;
    const eps = 1 / z;
    return (
        left >= tile.worldLeft - eps &&
        top >= tile.worldTop - eps &&
        left + viewportWidth / z <= tile.worldLeft + tile.rectW + eps &&
        top + viewportHeight / z <= tile.worldTop + tile.rectH + eps
    );
}

/**
 * 缩放跟手是否需要按实时 zoom 重画静态连线位图：
 * 放大超过阈值（避免发糊），或视口已超出已画砖（避免边缘缺线）。缩小且仍被覆盖时只改 CSS scale。
 */
export function shouldLiveRepaintStaticConnections(
    painted: Pick<StaticConnectionsTile, 'zoom' | 'worldLeft' | 'worldTop' | 'rectW' | 'rectH'>,
    view: { x: number; y: number; zoom: number },
    viewportWidth: number,
    viewportHeight: number,
): boolean {
    if (!(view.zoom > 0) || !(painted.zoom > 0)) return false;
    if (view.zoom / painted.zoom - 1 > LIVE_ZOOM_REPAINT_RATIO) return true;
    return !staticTileCoversView(painted, view, viewportWidth, viewportHeight);
}

/** 世界坐标 → 背板像素；宽高等比，避免 CANVAS_MAX_EDGE 分别 round 后 sx≠sy 把曲线拉斜。 */
export function getStaticConnectionsPaintScale(
    tile: StaticConnectionsTile,
    devicePixelRatio = typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1,
): { sx: number; sy: number; internalW: number; internalH: number } {
    const dpr = Math.min(Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1, 2);
    const worldToBitmap = Math.min(
        tile.zoom * dpr,
        CANVAS_MAX_EDGE / Math.max(tile.rectW, tile.rectH),
        Math.sqrt(CANVAS_MAX_PIXELS / (tile.rectW * tile.rectH)),
    );
    const internalW = tile.rectW * worldToBitmap;
    const internalH = tile.rectH * worldToBitmap;
    return {
        sx: worldToBitmap,
        sy: worldToBitmap,
        internalW: Math.max(1, Math.round(internalW)),
        internalH: Math.max(1, Math.round(internalH)),
    };
}

interface StaticConnectionsCanvasProps {
    /** 静态（非交互）连线 */
    connections: Connection[];
    /** 全量可见连线（用于扇入/扇出计数，保证曲线与 SVG 逐像素一致） */
    allConnections: Connection[];
    /**
     * 仅含节点 x/y/width/height 的稳定 Map。
     * App 只在布局签名变化时重建，避免 content / URL / 生成进度更新重建静态 Path2D。
     */
    nodesGeometryMap: ReadonlyMap<string, CanvasNode>;
    view: { x: number; y: number; zoom: number };
    viewportWidth: number;
    viewportHeight: number;
    isDark: boolean;
    connectionLineStrokeWidth?: number;
    connectionLineOpacityPercent?: number;
    connectionLineColor?: string;
    connectionLineEndColor?: string;
    collectionEndpoints?: CollectionEndpoints;
    intraGroupConnectionIds?: ReadonlySet<string>;
    /** 框选内部等固定使用直线几何的连线 */
    forceStraightConnectionIds?: ReadonlySet<string>;
    /** Canvas2D 中需要使用选中高亮样式的连线 */
    highlightConnectionIds?: ReadonlySet<string>;
    /** 严格单节点聚焦：退出时将背景连接线作为单个合成层渐显 */
    singleNodeFocusActive?: boolean;
    /** 连线全显等场景：不要走单点聚焦退出的整层 opacity 闪白 */
    skipFocusReveal?: boolean;
    /** canvas 命中检测：点击选中静态线（全显等 SVG 稀疏命中未覆盖的线） */
    onSelectConnection?: (connectionId: string) => void;
    /** canvas 命中检测：双击 / 右键删除静态线 */
    onDeleteConnection?: (connectionId: string) => void;
    /** 连线命中热区（屏幕 px） */
    connectionHitWidth?: number;
}

type StaticConnectionPaths = {
    paintKey: string;
    idle: Path2D | null;
    highlight: Path2D | null;
    entering: Path2D | null;
    hitIndex: StaticConnectionHitIndex;
    gradientBounds: [number, number, number, number];
};

function buildStaticPaths(
    connections: Connection[],
    nodesMap: ReadonlyMap<string, CanvasNode>,
    zoom: number,
    incoming: Map<string, number>,
    outgoing: Map<string, number>,
    distinctOutgoing: Map<string, number>,
    connectionCount: number,
    collectionEndpoints?: CollectionEndpoints,
    intraGroupConnectionIds?: ReadonlySet<string>,
    forceStraightConnectionIds?: ReadonlySet<string>,
    highlightConnectionIds?: ReadonlySet<string>,
    enteringIds?: ReadonlySet<string>,
): StaticConnectionPaths {
    let idleCombined = '';
    let highlightCombined = '';
    let enteringCombined = '';
    let idleCount = 0;
    let highlightCount = 0;
    let enteringCount = 0;
    const hitGeoms: StaticConnectionHitGeom[] = [];
    const gradientBounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const conn of connections) {
        const from = nodesMap.get(conn.from);
        const to = nodesMap.get(conn.to);
        if (!from || !to) continue;
        const overrideStart = getConnectionVirtualEndpoint(
            conn, conn.from, collectionEndpoints, intraGroupConnectionIds, 'output',
        );
        const overrideEnd = getConnectionVirtualEndpoint(
            conn, conn.to, collectionEndpoints, intraGroupConnectionIds, 'input',
        );
        const { pathD, x0, y0, x1, y1, x2, y2, x3, y3 } = calculateInitialPath(
            from, to,
            0, 0,
            // 整理/撤销的提交先于节点 effect 更新缓存；静态路径与命中索引使用本次几何快照。
            overrideStart ?? { x: from.x + from.width, y: from.y + from.height / 2 },
            overrideEnd ?? { x: to.x, y: to.y + to.height / 2 },
            zoom,
            connectionCount,
            incoming.get(conn.to) ?? 1,
            outgoing.get(conn.from) ?? 1,
            distinctOutgoing.get(conn.from) ?? 1,
            conn.from, conn.to,
            forceStraightConnectionIds?.has(conn.id),
        );
        hitGeoms.push(makeStaticConnectionHitGeom(conn.id, x0, y0, x1, y1, x2, y2, x3, y3));
        gradientBounds[0] = Math.min(gradientBounds[0], x0, x3);
        gradientBounds[1] = Math.min(gradientBounds[1], y0, y3);
        gradientBounds[2] = Math.max(gradientBounds[2], x0, x3);
        gradientBounds[3] = Math.max(gradientBounds[3], y0, y3);
        if (highlightConnectionIds?.has(conn.id)) {
            highlightCombined += pathD;
            highlightCount++;
        } else if (enteringIds?.has(conn.id)) {
            enteringCombined += pathD;
            enteringCount++;
        } else {
            idleCombined += pathD;
            idleCount++;
        }
    }
    return {
        paintKey: `${idleCombined}|${highlightCombined}|${enteringCombined}`,
        idle: idleCount > 0 ? new Path2D(idleCombined) : null,
        highlight: highlightCount > 0 ? new Path2D(highlightCombined) : null,
        entering: enteringCount > 0 ? new Path2D(enteringCombined) : null,
        hitIndex: buildStaticConnectionHitIndex(hitGeoms),
        gradientBounds,
    };
}

function paintStaticConnections(
    canvas: HTMLCanvasElement,
    paths: StaticConnectionPaths,
    tile: StaticConnectionsTile,
    strokeColor: string,
    highlightStrokeColor: string,
    strokeWidth: number,
    idleOpacity: number,
    enteringOpacity = 1,
    endColor?: string,
): { sx: number; sy: number } {
    const { sx, sy, internalW, internalH } = getStaticConnectionsPaintScale(tile);
    if (canvas.width !== internalW) canvas.width = internalW;
    if (canvas.height !== internalH) canvas.height = internalH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return { sx, sy };
    ctx.clearRect(0, 0, internalW, internalH);
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, -tile.worldLeft * sx, -tile.worldTop * sy);
    // 共享世界坐标渐变，保留三批 Path2D 绘制；平移时无需逐线重画或重新建渐变。
    const makeStroke = (color: string) => {
        if (!endColor || !Number.isFinite(paths.gradientBounds[0])) return color;
        const gradient = ctx.createLinearGradient(...paths.gradientBounds);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, `${endColor}${color.slice(7)}`);
        return gradient;
    };
    const idleStroke = makeStroke(strokeColor);
    ctx.strokeStyle = idleStroke;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (paths.idle) {
        ctx.strokeStyle = idleStroke;
        ctx.globalAlpha = idleOpacity;
        ctx.stroke(paths.idle);
    }
    if (paths.entering && enteringOpacity > 0) {
        ctx.strokeStyle = idleStroke;
        ctx.globalAlpha = idleOpacity * enteringOpacity;
        ctx.stroke(paths.entering);
    }
    if (paths.highlight) {
        const selectionHidden = isCanvasConnectionSelectionChromeHidden();
        ctx.strokeStyle = selectionHidden ? idleStroke : makeStroke(highlightStrokeColor);
        ctx.globalAlpha = selectionHidden ? idleOpacity : 1;
        ctx.stroke(paths.highlight);
    }
    ctx.restore();

    return { sx, sy };
}

export const StaticConnectionsCanvas: React.FC<StaticConnectionsCanvasProps> = ({
    connections,
    allConnections,
    nodesGeometryMap,
    view,
    viewportWidth,
    viewportHeight,
    isDark,
    connectionLineStrokeWidth = CONNECTION_STROKE_WIDTH_DEFAULT,
    connectionLineOpacityPercent = 100,
    connectionLineColor,
    connectionLineEndColor,
    collectionEndpoints,
    intraGroupConnectionIds,
    forceStraightConnectionIds,
    highlightConnectionIds,
    singleNodeFocusActive = false,
    skipFocusReveal = false,
    onSelectConnection,
    onDeleteConnection,
    connectionHitWidth,
}) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const tileRef = useRef<StaticConnectionsTile | null>(null);
    const lastDrawRef = useRef<{
        paths: StaticConnectionPaths;
        strokeColor: string;
        highlightStrokeColor: string;
        endColor?: string;
        strokeWidth: number;
        idleOpacity: number;
        worldLeft: number;
        worldTop: number;
        rectW: number;
        rectH: number;
        zoom: number;
        sx: number;
        sy: number;
    } | null>(null);
    /** 缩放跟手期间最近一次按实时 zoom 重画的砖；settle 换砖后失效 */
    const liveTileRef = useRef<StaticConnectionsTile | null>(null);
    const [screenHost, setScreenHost] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setScreenHost(document.getElementById('canvas-static-connections-host'));
    }, []);

    useEffect(() => {
        registerStaticConnectionsScreenFollow((next) => {
            const canvas = canvasRef.current;
            const tile = tileRef.current;
            if (!canvas || !tile || canvas.style.display === 'none') return;
            const z = next.zoom > 0 ? next.zoom : 1;
            const last = lastDrawRef.current;
            // 缩放中先复用上次位图，只改 CSS scale；放大超过阈值才按实时 zoom 重画，缩小不重画。
            // 整砖重画要重新分配大位图并上传 GPU，是缩放掉帧的主因。
            // 跟手小砖在 settle 换整砖时清空（见 paint effect），手势中一直沿用。
            const painted = liveTileRef.current ?? tile;
            if (last && shouldLiveRepaintStaticConnections(painted, next, tile.viewportWidth, tile.viewportHeight)) {
                const liveTile = computeStaticConnectionsTile(
                    { x: next.x, y: next.y, zoom: z },
                    tile.viewportWidth,
                    tile.viewportHeight,
                    LIVE_ZOOM_TILE_MARGIN_SCREENS,
                );
                liveTileRef.current = liveTile;
                paintStaticConnections(
                    canvas,
                    last.paths,
                    liveTile,
                    last.strokeColor,
                    last.highlightStrokeColor,
                    last.strokeWidth,
                    last.idleOpacity,
                    1,
                    last.endColor,
                );
                const layout = getStaticConnectionsCanvasLayout(liveTile, next);
                canvas.style.width = `${layout.cssWidth}px`;
                canvas.style.height = `${layout.cssHeight}px`;
                canvas.style.transform = layout.transform;
                return;
            }
            const layout = getStaticConnectionsCanvasLayout(painted, next);
            if (painted !== tile) {
                const w = `${layout.cssWidth}px`, h = `${layout.cssHeight}px`;
                if (canvas.style.width !== w) canvas.style.width = w;
                if (canvas.style.height !== h) canvas.style.height = h;
            }
            if (canvas.style.transform !== layout.transform) {
                canvas.style.transform = layout.transform;
            }
        });
        return () => registerStaticConnectionsScreenFollow(null);
    }, []);

    const previousSingleNodeFocusRef = useRef(singleNodeFocusActive);
    const revealAfterPaintRef = useRef(false);
    const revealRafRef = useRef<number | null>(null);
    /**
     * Path2D 构建时使用的 zoom（settle 值）。缩放手势中保持旧值，避免每帧重建；
     * 视图 settle 后对齐当前 zoom，触发一次按新 zoom 的重栅格化。
     */
    const [settledZoom, setSettledZoom] = useState<number>(view.zoom > 0 ? view.zoom : 1);
    /** 交互中内容变化但被推迟重绘（纯平移时静态集变化）的标记：settle 后由 settleTick 补画 */
    const dirtyContentRef = useRef(false);
    /** 纯平移期间跳过的换砖，松手后延后一帧再画，避开可见集挂载。 */
    const paintHoldRef = useRef(false);
    /** 交互完全静止 200ms 后 +1，驱动被推迟的内容重绘 */
    const [settleTick, setSettleTick] = useState(0);
    /** 单点聚焦进入：背景线淡出隐藏流程 */
    const focusFadeHideTimerRef = useRef<number | null>(null);
    const focusFadeOutActiveRef = useRef(false);
    /** 空闲内容变化延后一帧绘制：避免松手/任务完成帧被全量重绘卡住 */
    const idleDeferRafRef = useRef<number | null>(null);
    const revealedStaticIdsRef = useRef<Set<string>>(new Set());
    const fadeStartRef = useRef(0);
    const enterFadeRafRef = useRef<number | null>(null);
    const [fadingIds, setFadingIds] = useState<ReadonlySet<string>>(() => new Set());

    useEffect(() => {
        // 起手只重用已绘路径改一次颜色，不重建几何、不改跟手 transform。
        const repaintSelection = () => {
            const canvas = canvasRef.current, last = lastDrawRef.current, tile = tileRef.current;
            if (!canvas || !last?.paths.highlight || !tile) return;
            paintStaticConnections(canvas, last.paths, tile, last.strokeColor,
                last.highlightStrokeColor, last.strokeWidth, last.idleOpacity, 1, last.endColor);
        };
        window.addEventListener(CONNECTION_SELECTION_CHROME_EVENT, repaintSelection);
        return () => window.removeEventListener(CONNECTION_SELECTION_CHROME_EVENT, repaintSelection);
    }, []);

    useEffect(() => {
        const unsubscribeSettled = subscribeCanvasInteractionSettled(() => {
            setSettleTick((t) => t + 1);
        });
        const unsubscribeResize = subscribeCanvasWindowResizeRelease(() => {
            setSettleTick((t) => t + 1);
        });
        return () => {
            unsubscribeSettled();
            unsubscribeResize();
        };
    }, []);

    /** 世界坐标命中：格网 + AABB + 折线距离，只在 click 时调用 */
    const hitTestStaticConnectionWorld = useCallback(
        (worldX: number, worldY: number, zoom: number): string | null => {
            const canvas = canvasRef.current;
            const last = lastDrawRef.current;
            if (!canvas || !last) return null;
            if (canvas.style.display === 'none') return null;
            const hitIndex = last.paths.hitIndex ?? EMPTY_STATIC_CONNECTION_HIT_INDEX;
            return hitTestStaticConnectionIndex(
                hitIndex,
                worldX,
                worldY,
                staticConnectionHitThresholdWorld(zoom, connectionHitWidth),
            );
        },
        [connectionHitWidth],
    );

    useEffect(() => {
        registerStaticConnectionsHitApi({
            hitTestWorld: hitTestStaticConnectionWorld,
            select: (connectionId) => onSelectConnection?.(connectionId),
            delete: (connectionId) => onDeleteConnection?.(connectionId),
        });
        return () => registerStaticConnectionsHitApi(null);
    }, [hitTestStaticConnectionWorld, onSelectConnection, onDeleteConnection]);

    const incoming = useMemo(() => buildNodeIncomingConnectionCounts(allConnections), [allConnections]);
    const outgoing = useMemo(() => buildNodeOutgoingConnectionCounts(allConnections), [allConnections]);
    const distinctOutgoing = useMemo(() => buildNodeOutgoingDistinctTargetCounts(allConnections), [allConnections]);

    const liveStrokeWidth = useSyncExternalStore(
        subscribeConnectionLineStrokeLive,
        getConnectionLineStrokeLive,
        getConnectionLineStrokeLive,
    );
    const strokeWidths = useMemo(() => {
        const visual = clampConnectionLineStrokeWidth(liveStrokeWidth ?? connectionLineStrokeWidth);
        return buildConnectionStrokeWidths(visual);
    }, [connectionLineStrokeWidth, liveStrokeWidth]);
    const idleOpacity = useMemo(
        () => getConnectionIdleGroupOpacity(isDark, clampConnectionLineOpacityPercent(connectionLineOpacityPercent)),
        [isDark, connectionLineOpacityPercent],
    );
    const strokeColor = getQiaodoumayiEdgeStrokeColor(isDark, 'idle', connectionLineColor);
    const highlightStrokeColor = getQiaodoumayiEdgeStrokeColor(isDark, 'selected', connectionLineColor);

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const wasFocused = previousSingleNodeFocusRef.current;
        previousSingleNodeFocusRef.current = singleNodeFocusActive;
        if (singleNodeFocusActive) {
            revealAfterPaintRef.current = false;
            if (revealRafRef.current != null) {
                cancelAnimationFrame(revealRafRef.current);
                revealRafRef.current = null;
            }
            // 聚焦进入且尚未进入淡出流程：保持可见（旧内容仍留在 canvas 上），
            // 由 paint effect 判定「背景线已清空」时做 420ms 淡出，避免瞬时消失。
            if (!focusFadeOutActiveRef.current && canvas && canvas.style.display !== 'none' && canvas.style.opacity !== '0') {
                canvas.style.transition = 'none';
                canvas.style.opacity = '1';
            }
            return;
        }
        // 已显示的聚焦连线只取消高亮；整层淡入仅用于此前被隐藏的背景层。
        const wasHidden = !canvas || canvas.style.display === 'none' || canvas.style.opacity === '0';
        if (wasFocused && !skipFocusReveal && wasHidden) {
            revealAfterPaintRef.current = true;
        }
        // 退出聚焦：取消聚焦淡出隐藏定时器，交回 reveal 淡入流程
        if (focusFadeHideTimerRef.current != null) {
            window.clearTimeout(focusFadeHideTimerRef.current);
            focusFadeHideTimerRef.current = null;
        }
        focusFadeOutActiveRef.current = false;
    }, [singleNodeFocusActive, skipFocusReveal]);

    useLayoutEffect(() => {
        return () => {
            if (revealRafRef.current != null) {
                cancelAnimationFrame(revealRafRef.current);
            }
            if (focusFadeHideTimerRef.current != null) {
                window.clearTimeout(focusFadeHideTimerRef.current);
            }
            if (idleDeferRafRef.current != null) {
                cancelAnimationFrame(idleDeferRafRef.current);
                idleDeferRafRef.current = null;
            }
            if (enterFadeRafRef.current != null) {
                cancelAnimationFrame(enterFadeRafRef.current);
                enterFadeRafRef.current = null;
            }
        };
    }, []);

    // 缩放转节点拖动时连线已允许重画，直接按新比例建路径，避免松手再按新档位重画。
    const pathZoom = !getCanvasZooming() && getActiveNodeDragIds().size > 0 ? view.zoom : settledZoom;
    const paths = useMemo(
        () => buildStaticPaths(
            connections, nodesGeometryMap, pathZoom, incoming, outgoing, distinctOutgoing,
            allConnections.length, collectionEndpoints, intraGroupConnectionIds,
            forceStraightConnectionIds, highlightConnectionIds, fadingIds,
        ),
        [
            connections,
            nodesGeometryMap,
            pathZoom,
            incoming,
            outgoing,
            distinctOutgoing,
            allConnections.length,
            collectionEndpoints,
            intraGroupConnectionIds,
            forceStraightConnectionIds,
            highlightConnectionIds,
            fadingIds,
        ],
    );

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        // 【聚焦进入】单点聚焦且背景线清空：保留旧内容做 420ms 淡出再隐藏，
        // 避免背景线瞬时消失（与退出时的 420ms 淡入对称）。
        if (singleNodeFocusActive && !skipFocusReveal && !paths.idle && !paths.highlight && !paths.entering) {
            if (
                !focusFadeOutActiveRef.current &&
                canvas.style.display !== 'none' &&
                canvas.style.opacity !== '0'
            ) {
                focusFadeOutActiveRef.current = true;
                canvas.style.transition = 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)';
                canvas.style.opacity = '0';
                focusFadeHideTimerRef.current = window.setTimeout(() => {
                    focusFadeHideTimerRef.current = null;
                    focusFadeOutActiveRef.current = false;
                    canvas.style.display = 'none';
                }, 460);
            }
            return;
        }

        // 聚焦态下静态集重新非空（极少见）：取消进行中的淡出，恢复正常绘制。
        if (focusFadeOutActiveRef.current || focusFadeHideTimerRef.current != null) {
            if (focusFadeHideTimerRef.current != null) {
                window.clearTimeout(focusFadeHideTimerRef.current);
                focusFadeHideTimerRef.current = null;
            }
            focusFadeOutActiveRef.current = false;
            canvas.style.transition = 'none';
            canvas.style.opacity = '1';
        }

        if (!ENABLE_STATIC_CONNECTIONS_CANVAS || (!paths.idle && !paths.highlight && !paths.entering)) {
            canvas.style.display = 'none';
            tileRef.current = null;
            liveTileRef.current = null;
            lastDrawRef.current = null;
            return;
        }
        canvas.style.display = 'block';

        const interacting =
            getCanvasPanning() ||
            getCanvasZooming() ||
            isCanvasViewInteracting();

        // 缩放 / 纯平移：砖留在世界坐标里，由 canvas-world transform 带走。
        // 不在跟手帧换砖。进视口的节点若和 clear+定位落在同一 commit，主线程一长，
        // 下一帧平移会跳到最新指针。换砖留到松手后的下一帧。
        const freezePaint = shouldFreezeStaticConnectionPaint({
            interacting,
            zooming: getCanvasZooming(),
            nodeMovement:
                isCanvasNodeMovementActive() || getActiveNodeDragIds().size > 0,
        });
        if (freezePaint && getCanvasZooming()) {
            return;
        }
        if (freezePaint) {
            dirtyContentRef.current = true;
            paintHoldRef.current = true;
            return;
        }
        if (!interacting && paintHoldRef.current) {
            paintHoldRef.current = false;
            if (idleDeferRafRef.current == null) {
                idleDeferRafRef.current = requestAnimationFrame(() => {
                    idleDeferRafRef.current = null;
                    setSettleTick((t) => t + 1);
                });
            }
            return;
        }

        // 视图 settle 后 zoom 变化：先对齐 settledZoom，下一帧按新 zoom 重建 Path2D 再绘制。
        const currentZoom = view.zoom > 0 ? view.zoom : 1;
        if (!interacting && settledZoom !== currentZoom) {
            setSettledZoom(currentZoom);
            return;
        }

        // 窗口还在拉：这一拍只提交新的可见区域，连线位图留到下一帧。
        if (isCanvasWindowResizing()) {
            dirtyContentRef.current = true;
            paintHoldRef.current = true;
            return;
        }

        const needRetile = shouldRetileStaticConnections(
            tileRef.current,
            view,
            viewportWidth,
            viewportHeight,
        );
        const viewportNeedsTile = !!tileRef.current && !staticTileCoversViewport(
            tileRef.current,
            viewportWidth,
            viewportHeight,
        );
        const snapToView = !interacting && !!tileRef.current && (
            tileRef.current.viewX !== view.x ||
            tileRef.current.viewY !== view.y ||
            Math.abs(tileRef.current.zoom - (view.zoom > 0 ? view.zoom : 1)) > 1e-6 ||
            viewportNeedsTile
        );

        const tile = (!tileRef.current || needRetile || snapToView)
            ? computeStaticConnectionsTile(view, viewportWidth, viewportHeight)
            : tileRef.current;

        const last = lastDrawRef.current;
        const sameContent = !!(
            last &&
            last.paths.paintKey === paths.paintKey &&
            last.strokeColor === strokeColor &&
            last.highlightStrokeColor === highlightStrokeColor &&
            last.endColor === connectionLineEndColor &&
            last.strokeWidth === strokeWidths.main &&
            last.idleOpacity === idleOpacity
        );
        const sameTile = !!(
            last &&
            last.worldLeft === tile.worldLeft &&
            last.worldTop === tile.worldTop &&
            last.rectW === tile.rectW &&
            last.rectH === tile.rectH &&
            last.zoom === tile.zoom
        );
        if (last && !liveTileRef.current && !dirtyContentRef.current && sameContent && sameTile) {
            // 拖动切换图层时路径对象可能重建，几何未变仍须更新连线 ID 对应的命中索引。
            last.paths = paths;
            if (fadingIds.size === 0 || enterFadeRafRef.current != null) return;
        }

        // 【空闲内容变化】砖几何不变时延后一帧绘制（非交互且非 reveal）：
        // 避免松手/任务完成帧被整层 clear+stroke 卡住；settleTick 触发后立即补画。
        if (sameTile && !interacting && !revealAfterPaintRef.current && !dirtyContentRef.current) {
            dirtyContentRef.current = true;
            if (idleDeferRafRef.current == null) {
                idleDeferRafRef.current = requestAnimationFrame(() => {
                    idleDeferRafRef.current = null;
                    setSettleTick((t) => t + 1);
                });
            }
            return;
        }
        dirtyContentRef.current = false;

        const skipEnterFade = shouldSkipStaticConnectionEnterFade(connections.length, tile);
        let enterAlpha = 1;
        if (!interacting && !skipEnterFade && fadingIds.size > 0) {
            const t = Math.min(
                1,
                (performance.now() - fadeStartRef.current) / STATIC_CONNECTION_ENTER_FADE_MS,
            );
            enterAlpha = easeOutQuad(t);
        }

        // 视口布局只在提交/换砖时更新；淡入帧仅重画位图，不覆盖 DOM 跟手的位置。
        const layout = getStaticConnectionsCanvasLayout(tile, view);
        canvas.style.width = `${layout.cssWidth}px`;
        canvas.style.height = `${layout.cssHeight}px`;
        canvas.style.transform = layout.transform;
        const painted = paintStaticConnections(
            canvas,
            paths,
            tile,
            strokeColor,
            highlightStrokeColor,
            strokeWidths.main,
            idleOpacity,
            enterAlpha,
            connectionLineEndColor,
        );
        if (revealAfterPaintRef.current) {
            revealAfterPaintRef.current = false;
            if (!interacting) {
                if (revealRafRef.current != null) {
                    cancelAnimationFrame(revealRafRef.current);
                }
                canvas.style.transition = 'none';
                canvas.style.opacity = '0';
                void canvas.offsetWidth;
                revealRafRef.current = requestAnimationFrame(() => {
                    revealRafRef.current = null;
                    canvas.style.transition = 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)';
                    canvas.style.opacity = '1';
                });
            } else {
                canvas.style.transition = 'none';
                canvas.style.opacity = '1';
            }
        }
        tileRef.current = tile;
        liveTileRef.current = null;
        lastDrawRef.current = {
            paths,
            strokeColor,
            highlightStrokeColor,
            endColor: connectionLineEndColor,
            strokeWidth: strokeWidths.main,
            idleOpacity,
            worldLeft: tile.worldLeft,
            worldTop: tile.worldTop,
            rectW: tile.rectW,
            rectH: tile.rectH,
            zoom: tile.zoom,
            sx: painted.sx,
            sy: painted.sy,
        };
        if (!interacting && fadingIds.size > 0 && (skipEnterFade || enterAlpha >= 1)) {
            if (enterFadeRafRef.current != null) {
                cancelAnimationFrame(enterFadeRafRef.current);
                enterFadeRafRef.current = null;
            }
            for (const id of fadingIds) revealedStaticIdsRef.current.add(id);
            setFadingIds(new Set());
        } else if (!interacting && !skipEnterFade && fadingIds.size > 0 && enterAlpha < 1) {
            const fadingNow = fadingIds;
            const tick = (now: number) => {
                const el = canvasRef.current;
                const drawn = lastDrawRef.current;
                const tileNow = tileRef.current;
                if (!el || !drawn || !tileNow) {
                    enterFadeRafRef.current = null;
                    return;
                }
                // DOM 直驱平移可不触发 React render；淡入也要遵守交互期间不重绘的规则。
                if (getCanvasPanning() || getCanvasZooming() || isCanvasViewInteracting()) {
                    enterFadeRafRef.current = null;
                    for (const id of fadingNow) revealedStaticIdsRef.current.add(id);
                    dirtyContentRef.current = true;
                    paintHoldRef.current = true;
                    return;
                }
                const t = Math.min(1, (now - fadeStartRef.current) / STATIC_CONNECTION_ENTER_FADE_MS);
                paintStaticConnections(
                    el,
                    drawn.paths,
                    tileNow,
                    drawn.strokeColor,
                    drawn.highlightStrokeColor,
                    drawn.strokeWidth,
                    drawn.idleOpacity,
                    easeOutQuad(t),
                    drawn.endColor,
                );
                if (t < 1) {
                    enterFadeRafRef.current = requestAnimationFrame(tick);
                    return;
                }
                enterFadeRafRef.current = null;
                for (const id of fadingNow) revealedStaticIdsRef.current.add(id);
                setFadingIds(new Set());
            };
            if (enterFadeRafRef.current != null) cancelAnimationFrame(enterFadeRafRef.current);
            enterFadeRafRef.current = requestAnimationFrame(tick);
        }
    }, [
        paths,
        settledZoom,
        view.x,
        view.y,
        view.zoom,
        viewportWidth,
        viewportHeight,
        strokeColor,
        highlightStrokeColor,
        connectionLineEndColor,
        strokeWidths.main,
        idleOpacity,
        singleNodeFocusActive,
        settleTick,
        connections.length,
        fadingIds,
    ]);

    const liveConnectionIds = useMemo(() => connections.map((connection) => connection.id), [connections]);
    const allConnectionIds = useMemo(() => allConnections.map((connection) => connection.id), [allConnections]);

    useLayoutEffect(() => {
        // 拖动/点选时暂移 SVG 的线仍在视觉集合中，回到静态层不算首次进入。
        const enteringIds = collectEnteringStaticConnectionIds(
            liveConnectionIds, revealedStaticIdsRef.current, allConnectionIds,
        );
        const gestureActive = getCanvasPanning() || getCanvasZooming() || isCanvasViewInteracting();
        const skipFade = gestureActive || shouldSkipStaticConnectionEnterFade(liveConnectionIds.length, tileRef.current);
        if (skipFade) {
            for (const id of liveConnectionIds) revealedStaticIdsRef.current.add(id);
            if (enterFadeRafRef.current != null) {
                cancelAnimationFrame(enterFadeRafRef.current);
                enterFadeRafRef.current = null;
            }
            if (fadingIds.size > 0) setFadingIds(new Set());
            return;
        }
        if (enteringIds.length > 0) {
            let sameFade = enteringIds.length === fadingIds.size;
            if (sameFade) {
                for (const id of enteringIds) {
                    if (!fadingIds.has(id)) {
                        sameFade = false;
                        break;
                    }
                }
            }
            if (!sameFade) {
                fadeStartRef.current = performance.now();
                setFadingIds(new Set(enteringIds));
            }
        } else if (fadingIds.size > 0) {
            setFadingIds(new Set());
        }
    }, [liveConnectionIds, allConnectionIds, fadingIds, settleTick]);

    const canvasNode = (
        <canvas
            ref={canvasRef}
            data-static-connections-canvas
            className="absolute pointer-events-none"
            aria-hidden
            // 已栅格化的屏幕位图单独合成；否则仅改 translate 仍会逐帧触发页面 Paint。
            // 缩放跟手时按实时 zoom 重画，不靠 CSS scale 拉伸旧位图。
            style={{ display: 'none', zIndex: 1, left: 0, top: 0, transformOrigin: '0 0', willChange: 'transform' }}
        />
    );
    return screenHost ? createPortal(canvasNode, screenHost) : canvasNode;
};

export default StaticConnectionsCanvas;
