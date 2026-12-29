/**
 * 同屏密集 / 远距概览：压 LOD + 超轻微缩略图。
 *
 * 档位（由重到轻）：
 * 1) 正常 LOD
 * 2) 微缩略图：zoom ≤ 0.75 进入，> 0.80 退出（仍看得出图，合成轻；拖动也保留）
 * 3) 统一远景轻壳：zoom ≤ 0.4 进入，> 0.45 退出
 *
 * 进出阈值错开 0.05，避免滚轮在边界反复拆/挂完整节点树。
 * 远景拖动：依赖已挂载的 64/96px 纹理 + 连线降级，不再靠交互期切换节点形态。
 * LOD 近看豁免：zoom > 0.80 且上一档已退出后恢复正常 LOD。
 */

export const DENSE_MEDIA_OVERVIEW_ZOOM = 0.4;
/** 远景轻壳退出阈值；与进入档错开 0.05，防止 0.4 附近反复拆树 */
export const DENSE_MEDIA_OVERVIEW_EXIT_ZOOM = 0.45;
/** @deprecated 展示形态不再按可见节点数切换，仅保留导出兼容 */
export const DENSE_MEDIA_VISIBLE_THRESHOLD = 80;
/** 统一远景轻壳的缩放边界 */
export const DENSE_MEDIA_FAR_STUB_ZOOM = 0.4;
/** @deprecated 展示形态不再按可见节点数切换，仅保留导出兼容 */
export const DENSE_MEDIA_FAR_STUB_VISIBLE_THRESHOLD = 96;
/** 与既有大项目近看档对齐：≥ 此缩放不再强制微档 / stub */
export const DENSE_MEDIA_LOD_NEAR_ZOOM = 0.85;
export const DENSE_MEDIA_LOD_EDGE = 128;
/** @deprecated 微缩略图不再按可见节点数切换，仅保留导出兼容 */
export const DENSE_MEDIA_COLOR_PROXY_VISIBLE_THRESHOLD = 56;
/** 微缩略图：进入档（含）；再放大先走死区，越过 EXIT 才恢复正常 LOD */
export const DENSE_MEDIA_COLOR_PROXY_MAX_ZOOM = 0.75;
/** 微缩略图退出阈值 */
export const DENSE_MEDIA_COLOR_PROXY_EXIT_ZOOM = 0.8;
/**
 * 微缩略图长边。
 * 远景档（≤ EXIT_ZOOM）统一 128：节点落屏只有几十像素，够清晰且解码最省。
 * 中段档（EXIT_ZOOM～0.75）升到 256：这里节点已有数百像素高，128 要放大 4～6 倍，
 * 明显发糊。256 单张解码约 256KB，且只合成已解码纹理，平移 FPS 不受影响。
 */
export const DENSE_MEDIA_MICRO_THUMB_EDGE = 128;
/** 中段微缩略图上限 */
export const DENSE_MEDIA_MICRO_THUMB_MID_EDGE = 256;

/** 微缩略图按缩放取上限：远景 128，中段 256。 */
export function getDenseMediaMicroThumbEdge(zoom: number): number {
    return normalizeZoom(zoom) <= DENSE_MEDIA_OVERVIEW_EXIT_ZOOM
        ? DENSE_MEDIA_MICRO_THUMB_EDGE
        : DENSE_MEDIA_MICRO_THUMB_MID_EDGE;
}

/**
 * 用户需要持续阅读/编辑正文的节点永远保留完整组件树。
 * 这些节点不含大图纹理，不能用截断摘要或色块换取远景 FPS。
 * 表格编辑器同理：远景只剩标题色砖的话完全看不出表结构，
 * 而它本来就没有媒体纹理，完整挂载的代价和文字 / Agent 同级。
 */
const FULL_DETAIL_READABLE_NODE_TYPES = new Set([
    'text-node',
    'custom-agent',
    'script-parse',
    'table-editor-node',
]);

export function isFullDetailReadableNodeType(nodeType: string | undefined): boolean {
    return Boolean(nodeType && FULL_DETAIL_READABLE_NODE_TYPES.has(nodeType));
}

let visibleNodeCountHint = 0;
const listeners = new Set<() => void>();

export function getDenseMediaVisibleNodeCount(): number {
    try {
        const g = globalThis as unknown as {
            __VISIBLE_NODE_COUNT__?: number;
            window?: { __VISIBLE_NODE_COUNT__?: number };
        };
        const fromGlobal = g.__VISIBLE_NODE_COUNT__ ?? g.window?.__VISIBLE_NODE_COUNT__;
        if (typeof fromGlobal === 'number' && Number.isFinite(fromGlobal)) {
            return Math.max(0, Math.floor(fromGlobal));
        }
    } catch {
        /* ignore */
    }
    return visibleNodeCountHint;
}

/** App 在可见集变化时同步统计；展示档位已不再读取该数量 */
export function setDenseMediaVisibleNodeCount(count: number): void {
    const next = Math.max(0, Math.floor(Number(count) || 0));
    if (next === visibleNodeCountHint) return;
    visibleNodeCountHint = next;
    try {
        const g = globalThis as unknown as { __VISIBLE_NODE_COUNT__?: number; window?: { __VISIBLE_NODE_COUNT__?: number } };
        g.__VISIBLE_NODE_COUNT__ = next;
        if (g.window) g.window.__VISIBLE_NODE_COUNT__ = next;
    } catch {
        /* ignore */
    }
}

export function subscribeDenseMediaOverview(cb: () => void): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

function normalizeZoom(zoom: number): number {
    return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

/** 施密特触发：未传入上一档时按进入阈值判定，兼容一次性算档。 */
export function zoomLodActive(
    zoom: number,
    enterZoom: number,
    exitZoom: number,
    wasActive?: boolean,
): boolean {
    return normalizeZoom(zoom) <= (wasActive ? exitZoom : enterZoom);
}

/** 是否进入密集远距档（仍用于连线稀疏、LOD 与交互优化） */
export function isDenseMediaOverviewActive(
    zoom: number,
    visibleCount?: number,
    wasActive?: boolean,
): boolean {
    void visibleCount;
    return zoomLodActive(zoom, DENSE_MEDIA_OVERVIEW_ZOOM, DENSE_MEDIA_OVERVIEW_EXIT_ZOOM, wasActive);
}

/**
 * 未选中轻壳：按缩放统一切微缩略图（64px），不再读取可见节点数量。
 * - 密集远距档：仍使用微缩略图
 * - zoom ≤ 0.75 进入，> 0.80 退出
 */
export function shouldUseDenseMediaColorProxy(
    zoom: number,
    visibleCount?: number,
    wasActive?: boolean,
): boolean {
    void visibleCount;
    return zoomLodActive(
        zoom,
        DENSE_MEDIA_COLOR_PROXY_MAX_ZOOM,
        DENSE_MEDIA_COLOR_PROXY_EXIT_ZOOM,
        wasActive,
    );
}

/**
 * 中等缩放密屏与远距概览：统一用微缩略图代替大图，不再走实心色块。
 */
export function shouldUseDenseMediaMicroThumb(
    zoom: number,
    visibleCount?: number,
    wasActive?: boolean,
): boolean {
    return shouldUseDenseMediaColorProxy(zoom, visibleCount, wasActive);
}

/**
 * 图片节点的「表格批量分发」扇出快照（i/b/d/f 字符串）。
 * 远景轻壳用它画轻量 SVG 扇出图，既不挂整棵生成节点，也不落成灰砖。
 */
export function getTableBatchFanSnapshot(node: {
    type?: string;
    settings?: Record<string, unknown>;
}): string {
    if (node.type !== 'gen-image') return '';
    const snap = node.settings?._tableBatchSnap;
    return typeof snap === 'string' && snap ? snap : '';
}

/**
 * 密集远距 stub 类型色块底色（画布上近黑占位，避免抢媒体观感）。
 * 纯查表，无分配。
 */
export function getDenseOverviewStubBackground(nodeType: string, isDark: boolean): string {
    switch (nodeType) {
        case 'gen-image':
        case 'gen-video':
        case 'input-image':
        case 'preview':
        case 'video-input':
        case 'motion-control':
        case 'virtual-try-on':
        case 'canvas-node':
            return isDark ? '#1f1f1f' : '#f4f4f5';
        case 'text-node':
        case 'novel-input':
            return isDark ? '#2a2a2a' : '#ffffff';
        case 'custom-agent':
            return isDark ? '#252530' : '#eef0f5';
        case 'gen-speech':
        case 'gen-music':
            return isDark ? '#1a2420' : '#ecfdf5';
        case 'director-3d':
        case 'previs-stage':
        case 'gen-3d':
        case 'world-3d':
        case 'three-d-studio':
            return isDark ? '#1e2430' : '#eef2ff';
        default:
            return isDark ? '#262626' : '#f4f4f5';
    }
}

/**
 * 导航小窗 · 视窗外色块：偏暗中灰，再叠 composite 灰罩后接近「图四」炭灰色。
 */
export function getMinimapNodeFillOutside(_nodeType: string, isDark: boolean): string {
    return isDark ? '#3a3a42' : '#b8b8c0';
}

/**
 * 导航小窗 · 视窗内色块：同类型色相提亮。
 */
export function getMinimapNodeFill(nodeType: string, isDark: boolean): string {
    switch (nodeType) {
        case 'gen-image':
        case 'gen-video':
        case 'input-image':
        case 'preview':
        case 'video-input':
        case 'motion-control':
        case 'virtual-try-on':
        case 'canvas-node':
            return isDark ? '#6b6b76' : '#a1a1aa';
        case 'text-node':
        case 'novel-input':
            return isDark ? '#8a8a96' : '#d4d4d8';
        case 'custom-agent':
            return isDark ? '#6e6e8a' : '#c7c9d9';
        case 'gen-speech':
        case 'gen-music':
            return isDark ? '#5a7a6c' : '#86efac';
        case 'director-3d':
        case 'previs-stage':
        case 'gen-3d':
        case 'world-3d':
        case 'three-d-studio':
            return isDark ? '#5a6a8a' : '#a5b4fc';
        default:
            return isDark ? '#72727a' : '#a1a1aa';
    }
}

/**
 * 密集概览使用真实缩略图轻壳替代完整节点树。
 * 工具态 / 扩图态保持完整节点，避免功能面板被卸载。
 * 文字 / Agent 始终保留完整可读交互树；媒体和其它工具节点仍可进入远景轻壳。
 * 单选中的绘画 / 视频节点退出轻壳，才能挂上提示词面板。
 */
export function shouldUseDenseOverviewNodeStub(
    zoom: number | undefined,
    node: {
        type?: string;
        isGenerating?: boolean;
        settings?: Record<string, unknown>;
        _expandPending?: boolean;
    },
    options?: {
        visibleCount?: number;
        /** 节点层已按缩放阈值计算时传入，避免每个节点依赖连续变化的 zoom。 */
        overviewActive?: boolean;
        focusEditActiveSourceNodeId?: string | null;
        nodeId?: string;
        historyGenerating?: boolean;
        visualGenerating?: boolean;
        isSelected?: boolean;
        /** 单选绘画/视频：退出轻壳，单击才能打开提示词。框选多选不要传。 */
        keepGenPromptInteractive?: boolean;
    },
): boolean {
    const overviewActive =
        options?.overviewActive ?? isDenseMediaOverviewActive(zoom ?? 1, options?.visibleCount);
    if (!overviewActive) return false;
    if (node.type === 'world-3d' && node.settings?.abotWorldLive === true) return false;
    if (
        options?.keepGenPromptInteractive &&
        (node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'world-3d')
    ) {
        return false;
    }
    if (isFullDetailReadableNodeType(node.type)) return false;
    const sett = node.settings as Record<string, unknown> | undefined;
    if (sett?.editImageToolActive) return false;
    if (sett?.eraserToolActive) return false;
    if (sett?.relightToolActive) return false;
    if (sett?.textEditToolActive) return false;
    if (sett?.previewPuzzleChromeOpen) return false;
    if (sett?._expandSourceHidden) return false;
    if (node._expandPending || sett?._expandPending === true) return false;
    if (
        options?.focusEditActiveSourceNodeId &&
        options.nodeId &&
        options.focusEditActiveSourceNodeId === options.nodeId
    ) {
        return false;
    }
    return true;
}
