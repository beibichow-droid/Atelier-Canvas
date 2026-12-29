import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

export const MAX_BORDER_MAP_PIXELS = 16384 * 16384;
export const MAX_BORDER_MAP_SIDE = 16384;
export const DEFAULT_MAP_DPI = 72;

export const MAP_BORDER_VIEWS = [
    {
        id: 'isometric',
        label: '45° 等距',
        rule: '严格保持原图的 45° 等距斜俯视视角与建筑朝向，平行线不汇聚，物体缩放比例不随距离变化，不出现地平线或天空透视。',
    },
    {
        id: 'topdown',
        label: '正俯视',
        rule: '严格保持正交垂直俯视视角，地形与建筑投影比例与原图完全一致，不添加透视消失点或远景。',
    },
    {
        id: 'side',
        label: '横版正视',
        rule: '严格保持正交横版视角，水平地平线与分层景深与原图一致。',
    },
] as const;

export type MapBorderViewId = (typeof MAP_BORDER_VIEWS)[number]['id'];

export const MAP_BORDER_PRESETS = [
    {
        id: 'seamless-continue',
        label: '无缝延展',
        rule: '按原图地形、水面、建筑密度与地表材质自然向外延续，边缘无刻意框线。',
    },
    {
        id: 'cloud-ocean',
        label: '云海边框',
        rule: '符合 SLG/RPG 游戏世界地图的海岸与云雾边框风格：近处延续海浪、礁石与小岛，外缘自然过渡为轻盈的卡通手绘白云与深蓝海域边框。',
    },
    {
        id: 'island-coast',
        label: '岛屿海岸',
        rule: '沿着原有地形边缘自然生长出沙滩、岩壁、浅滩水波与零星岛礁，保持游戏大地图的清晰可读性。',
    },
    {
        id: 'forest-cliff',
        label: '林野山崖',
        rule: '使用茂密树冠、阶梯岩石山崖与自然地貌收边，作为游戏地图的可信自然边界。',
    },
    {
        id: 'mist-frontier',
        label: '迷雾边疆',
        rule: '保持近景地形完整细腻，最外缘自然融入手绘风格的游戏探索迷雾，避免突兀切边。',
    },
] as const;

export type MapBorderPresetId = (typeof MAP_BORDER_PRESETS)[number]['id'];

export type MapBorderTool = 'pan' | 'select' | 'pen' | 'lasso' | 'expand' | 'erase' | 'restore';

export interface MapBorderPoint {
    x: number;
    y: number;
}

export interface MapBorderRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface MapBorderRefImage {
    id: string;
    name: string;
    dataUrl: string;
}

export interface MapBorderAutoRef {
    id: string;
    label: string;
    reason: string;
    dataUrl: string;
}

export interface SmartRefCrop {
    label: string;
    reason: string;
    bbox: { x: number; y: number; width: number; height: number };
}

export interface MapBorderRegion extends MapBorderRect {
    id: string;
    label: string;
    /** 选区形状：默认矩形；钢笔/套索为不规则多边形（points 存文档像素坐标）。 */
    shape?: 'rect' | 'polygon';
    points?: MapBorderPoint[];
    prompt: string;
    /** 用户为该选区单独添加的参考素材图（造型/材质/元素参考）。 */
    references?: MapBorderRefImage[];
    /** 发送 API 时自动从选区周围截取的周边实景参照图（可见、可手动删减或预截取）。 */
    autoRefs?: MapBorderAutoRef[];
    featherPx: number;
    contextPx: number;
    colorMatch: boolean;
    smartHarvestRefs?: boolean;
    lockPixels: boolean;
    status?: 'idle' | 'generating' | 'done' | 'error';
    error?: string;
    seamDelta?: number;
}

export interface MapBorderPatchLayer {
    id: string;
    regionId: string;
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
    opacity: number;
    visible: boolean;
    dataUrl: string;
    /** 未应用羽化的原始对齐补丁图，用于生成后实时拖拽调整羽化程度！ */
    rawDataUrl?: string;
    /** 补丁对应的局部坐标系多边形（用于实时重算沿边羽化）。 */
    localPolygon?: MapBorderPoint[];
    /** 记录原图在补丁内哪些像素原本非透明（0=外扩空白区不羽化，1=已有底图区参与羽化），压缩为 alpha PNG。 */
    baseOpaqueMaskUrl?: string;
    /** 矩形选区四边是否紧邻原图（用于生成后实时重算羽化）。 */
    featherSides?: { left: boolean; right: boolean; top: boolean; bottom: boolean };
    /** 当前实时羽化像素值。 */
    featherPx?: number;
    maskDataUrl?: string;
    seamDelta?: number;
    prompt: string;
}

export interface MapBorderCanvasState {
    width: number;
    height: number;
    baseX: number;
    baseY: number;
    baseWidth: number;
    baseHeight: number;
    dpi: number;
    dpiSource: 'file' | 'default' | 'custom';
    gridSnap: number;
}

export interface MapBorderLlmSuggestion {
    regionIndex?: number;
    regionLabel?: string;
    prompt: string;
    /** 结构化 JSON 格式的完整选区提示词（含角度、构图、色彩、画风与主体描述）。 */
    jsonPrompt?: string;
    styleLock?: string;
    visualProfile?: Partial<MapVisualProfile>;
}

export interface MapVisualProfile {
    /** AI 识别出的相机角度/投影方式，例如 "45° 等距斜俯视"、"正垂直俯视"、"2.5D 高角俯视" */
    angle: string;
    /** 给生图模型执行的严格透视与角度约束 */
    angleRule: string;
    /** 构图与空间密度/比例特征 */
    composition: string;
    /** 整体色彩基调、饱和度与光源方向 */
    colorPalette: string;
    /** 美术画风、笔触与材质特征 */
    artStyle: string;
    /** 地图边缘与自然边框特征（如云海、海岸、林界等） */
    borderStyle: string;
    /** 融合后的画风与色彩锁定总描述（可微调） */
    styleLock: string;
    source: 'ai' | 'manual';
}

export interface MapBorderChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp: number;
    attachedImage?: boolean;
    suggestions?: MapBorderLlmSuggestion[];
}

export interface MapBorderDraft {
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    useGlobalStyleRef: boolean;
    defaultFeatherPx: number;
    defaultContextPx: number;
    defaultColorMatch: boolean;
    gridSnap: number;
    dpi: number;
    imageModelId: string;
    imageGroup: string;
    savedApiKeyId: string;
    resolution: string;
    chatModelId: string;
    chatGroup: string;
}

export interface MapBorderRecipe {
    name: string;
    canvas: MapBorderCanvasState;
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    regionCount: number;
    patchCount: number;
    operation: string;
}

export interface RegionCoverageStats {
    totalPixels: number;
    existingPixels: number;
    emptyPixels: number;
    emptyRatio: number;
    mode: 'inpaint' | 'outpaint' | 'hybrid';
}

export const MAP_BORDER_DRAFT_KEY = 'qiaodoumayi_map_border_expand_v1';

const clampInt = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value)
        ? Math.max(min, Math.min(max, Math.round(value)))
        : fallback;

export function parseMapBorderDraft(raw: string | null): MapBorderDraft {
    let parsed: Record<string, unknown> = {};
    try {
        parsed = (JSON.parse(raw || '{}') || {}) as Record<string, unknown>;
    } catch {
        parsed = {};
    }
    const text = (key: string, fallback = '') => (typeof parsed[key] === 'string' ? (parsed[key] as string) : fallback);
    const view = MAP_BORDER_VIEWS.some((item) => item.id === parsed.view)
        ? (parsed.view as MapBorderViewId)
        : 'isometric';
    const borderPreset = MAP_BORDER_PRESETS.some((item) => item.id === parsed.borderPreset)
        ? (parsed.borderPreset as MapBorderPresetId)
        : 'cloud-ocean';
    const group = text('imageGroup', PLATFORM_GROUP_AUTO);
    const chatGroup = text('chatGroup', PLATFORM_GROUP_AUTO);
    return {
        view,
        borderPreset,
        styleLock: text('styleLock').slice(0, 2000),
        useGlobalStyleRef: parsed.useGlobalStyleRef !== false,
        defaultFeatherPx: clampInt(parsed.defaultFeatherPx, 28, 0, 160),
        defaultContextPx: clampInt(parsed.defaultContextPx, 160, 32, 512),
        defaultColorMatch: parsed.defaultColorMatch !== false,
        gridSnap: [0, 16, 32, 64].includes(Number(parsed.gridSnap)) ? Number(parsed.gridSnap) : 0,
        dpi: clampInt(parsed.dpi, DEFAULT_MAP_DPI, 36, 600),
        imageModelId: text('imageModelId'),
        imageGroup: group === 'auto' ? PLATFORM_GROUP_AUTO : group,
        savedApiKeyId: text('savedApiKeyId'),
        resolution: text('resolution', '2K'),
        chatModelId: text('chatModelId'),
        chatGroup: chatGroup === 'auto' ? PLATFORM_GROUP_AUTO : chatGroup,
    };
}

/** 读取 PNG pHYs 或 JPEG JFIF APP0 中的真实 DPI；未携带 DPI 时返回 null。 */
export function readImageDpi(buffer: ArrayBuffer): number | null {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 16) return null;

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
        const view = new DataView(buffer);
        let offset = 8;
        while (offset + 12 <= bytes.length) {
            const length = view.getUint32(offset, false);
            const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
            if (type === 'pHYs' && length === 9 && offset + 12 + length <= bytes.length) {
                const ppuX = view.getUint32(offset + 8, false);
                const unit = bytes[offset + 16];
                if (unit === 1 && ppuX > 0) {
                    const dpi = Math.round(ppuX / 39.3700787);
                    return dpi >= 12 && dpi <= 2400 ? dpi : null;
                }
                return null;
            }
            if (type === 'IDAT' || type === 'IEND') break;
            offset += 12 + length;
        }
        return null;
    }

    // JPEG signature: FF D8
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        const view = new DataView(buffer);
        let offset = 2;
        while (offset + 4 <= bytes.length) {
            if (bytes[offset] !== 0xff) break;
            const marker = bytes[offset + 1];
            if (marker === 0xda || marker === 0xd9) break;
            const segmentLength = view.getUint16(offset + 2, false);
            if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) break;
            if (
                marker === 0xe0 && segmentLength >= 16 &&
                bytes[offset + 4] === 0x4a && bytes[offset + 5] === 0x46 &&
                bytes[offset + 6] === 0x49 && bytes[offset + 7] === 0x46 && bytes[offset + 8] === 0x00
            ) {
                const units = bytes[offset + 11];
                const xDensity = view.getUint16(offset + 12, false);
                if (units === 1 && xDensity >= 12 && xDensity <= 2400) return xDensity;
                if (units === 2 && xDensity > 0) {
                    const dpi = Math.round(xDensity * 2.54);
                    return dpi >= 12 && dpi <= 2400 ? dpi : null;
                }
            }
            offset += 2 + segmentLength;
        }
    }
    return null;
}

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

/** 将指定 DPI 写入 PNG 的 pHYs chunk，确保导出后在 PS / Unity 中保持精确 DPI。 */
export function writePngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
    if (
        pngBytes.length < 33 ||
        pngBytes[0] !== 0x89 || pngBytes[1] !== 0x50 || pngBytes[2] !== 0x4e || pngBytes[3] !== 0x47
    ) {
        return pngBytes;
    }
    const safeDpi = Math.max(12, Math.min(2400, Math.round(dpi || DEFAULT_MAP_DPI)));
    const ppm = Math.round(safeDpi * 39.3700787);

    // Build 21-byte pHYs chunk: 4(len=9) + 4("pHYs") + 9(data) + 4(crc)
    const physChunk = new Uint8Array(21);
    const physView = new DataView(physChunk.buffer);
    physView.setUint32(0, 9, false);
    physChunk[4] = 0x70; // p
    physChunk[5] = 0x48; // H
    physChunk[6] = 0x59; // Y
    physChunk[7] = 0x73; // s
    physView.setUint32(8, ppm, false);
    physView.setUint32(12, ppm, false);
    physChunk[16] = 1; // meters
    physView.setUint32(17, crc32(physChunk.subarray(4, 17)), false);

    // Strip any existing pHYs chunk and insert new pHYs right after IHDR
    const srcView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    const parts: Uint8Array[] = [pngBytes.subarray(0, 8)];
    let offset = 8;
    let inserted = false;
    while (offset + 12 <= pngBytes.length) {
        const length = srcView.getUint32(offset, false);
        const end = offset + 12 + length;
        if (end > pngBytes.length) return pngBytes;
        const type = String.fromCharCode(
            pngBytes[offset + 4],
            pngBytes[offset + 5],
            pngBytes[offset + 6],
            pngBytes[offset + 7],
        );
        if (type !== 'pHYs') {
            parts.push(pngBytes.subarray(offset, end));
        }
        if (type === 'IHDR' && !inserted) {
            parts.push(physChunk);
            inserted = true;
        }
        offset = end;
    }
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let cursor = 0;
    for (const part of parts) {
        out.set(part, cursor);
        cursor += part.length;
    }
    return out;
}

export function formatPhysicalSizeCm(px: number, dpi: number): string {
    const safeDpi = Math.max(1, dpi || DEFAULT_MAP_DPI);
    return ((px / safeDpi) * 2.54).toFixed(1);
}

export function formatDpiSummary(width: number, height: number, dpi: number): string {
    return `${width} × ${height} px · ${dpi} DPI (${formatPhysicalSizeCm(width, dpi)} × ${formatPhysicalSizeCm(height, dpi)} cm)`;
}

export function validateCanvasSize(width: number, height: number): string {
    if (width < 32 || height < 32) return '画布尺寸不能小于 32 × 32 px。';
    if (width > MAX_BORDER_MAP_SIDE || height > MAX_BORDER_MAP_SIDE) {
        return `画布单边不能超过浏览器上限 ${MAX_BORDER_MAP_SIDE} px。`;
    }
    if (width * height > MAX_BORDER_MAP_PIXELS) {
        return '画布总像素超过浏览器 2D 画布上限（16384×16384），请适当减小扩展尺寸。';
    }
    return '';
}

export function expandCanvasState(
    canvas: MapBorderCanvasState,
    delta: { top?: number; right?: number; bottom?: number; left?: number },
): {
    canvas: MapBorderCanvasState;
    shiftX: number;
    shiftY: number;
    error: string;
} {
    const top = Math.round(delta.top || 0);
    const right = Math.round(delta.right || 0);
    const bottom = Math.round(delta.bottom || 0);
    const left = Math.round(delta.left || 0);
    const nextWidth = canvas.width + left + right;
    const nextHeight = canvas.height + top + bottom;
    const error = validateCanvasSize(nextWidth, nextHeight);
    if (error) return { canvas, shiftX: 0, shiftY: 0, error };
    return {
        canvas: {
            ...canvas,
            width: nextWidth,
            height: nextHeight,
            baseX: canvas.baseX + left,
            baseY: canvas.baseY + top,
        },
        shiftX: left,
        shiftY: top,
        error: '',
    };
}

export function shiftRegionsAndPatches(
    regions: MapBorderRegion[],
    patches: MapBorderPatchLayer[],
    shiftX: number,
    shiftY: number,
    maxW: number,
    maxH: number,
): { regions: MapBorderRegion[]; patches: MapBorderPatchLayer[] } {
    const nextRegions = regions
        .map((region) => {
            const shiftedPoints = region.points?.map((p) => ({
                x: Math.max(0, Math.min(maxW, Math.round(p.x + shiftX))),
                y: Math.max(0, Math.min(maxH, Math.round(p.y + shiftY))),
            }));
            if (shiftedPoints && shiftedPoints.length >= 3) {
                const b = boundsFromPoints(shiftedPoints);
                return { ...region, ...b, points: shiftedPoints };
            }
            const x = Math.max(0, Math.min(maxW - 16, Math.round(region.x + shiftX)));
            const y = Math.max(0, Math.min(maxH - 16, Math.round(region.y + shiftY)));
            const width = Math.max(16, Math.min(maxW - x, Math.round(region.width)));
            const height = Math.max(16, Math.min(maxH - y, Math.round(region.height)));
            return { ...region, x, y, width, height };
        })
        .filter((region) => region.width >= 16 && region.height >= 16);

    const nextPatches = patches.map((patch) => ({
        ...patch,
        x: Math.round(patch.x + shiftX),
        y: Math.round(patch.y + shiftY),
    }));

    return { regions: nextRegions, patches: nextPatches };
}

/** 计算多边形顶点集的紧致像素外接矩形。 */
export function boundsFromPoints(points: readonly MapBorderPoint[]): MapBorderRect {
    if (!points.length) return { x: 0, y: 0, width: 16, height: 16 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }
    const x = Math.floor(minX);
    const y = Math.floor(minY);
    return {
        x,
        y,
        width: Math.max(16, Math.ceil(maxX) - x),
        height: Math.max(16, Math.ceil(maxY) - y),
    };
}

function pointToSegmentDistSq(
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
): number {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-6) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

/** Ramer-Douglas-Peucker 路径抽稀：将自由套索手绘路径简化为干净可编辑的钢笔锚点。 */
export function simplifyFreehandPoints(
    points: readonly MapBorderPoint[],
    tolerance = 6,
): MapBorderPoint[] {
    if (points.length <= 4) return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    const tolSq = tolerance * tolerance;
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack: Array<[number, number]> = [[0, points.length - 1]];
    while (stack.length) {
        const [start, end] = stack.pop()!;
        let maxDist = 0;
        let maxIdx = -1;
        const a = points[start];
        const b = points[end];
        for (let i = start + 1; i < end; i++) {
            const d = pointToSegmentDistSq(points[i].x, points[i].y, a.x, a.y, b.x, b.y);
            if (d > maxDist) {
                maxDist = d;
                maxIdx = i;
            }
        }
        if (maxDist > tolSq && maxIdx > start) {
            keep[maxIdx] = 1;
            stack.push([start, maxIdx], [maxIdx, end]);
        }
    }
    const simplified: MapBorderPoint[] = [];
    for (let i = 0; i < points.length; i++) {
        if (keep[i]) simplified.push({ x: Math.round(points[i].x), y: Math.round(points[i].y) });
    }
    return simplified;
}

/** 射线法判断像素中心是否位于多边形内部。 */
export function pointInPolygon(px: number, py: number, polygon: readonly MapBorderPoint[]): boolean {
    let inside = false;
    const n = polygon.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = polygon[i].x;
        const yi = polygon[i].y;
        const xj = polygon[j].x;
        const yj = polygon[j].y;
        const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

/** 计算点到多边形所有边的最短欧氏距离（用于沿不规则海岸线精准平滑羽化）。 */
export function distanceToPolygonEdge(px: number, py: number, polygon: readonly MapBorderPoint[]): number {
    let minSq = Infinity;
    const n = polygon.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const dSq = pointToSegmentDistSq(px, py, polygon[j].x, polygon[j].y, polygon[i].x, polygon[i].y);
        if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
}

export function snapRectToGrid(rect: MapBorderRect, gridSnap: number, maxW: number, maxH: number): MapBorderRect {
    const step = gridSnap > 0 ? gridSnap : 1;
    const snap = (v: number) => Math.round(v / step) * step;
    const x = Math.max(0, Math.min(maxW - 16, snap(rect.x)));
    const y = Math.max(0, Math.min(maxH - 16, snap(rect.y)));
    const x2 = Math.max(x + Math.max(16, step), Math.min(maxW, snap(rect.x + rect.width)));
    const y2 = Math.max(y + Math.max(16, step), Math.min(maxH, snap(rect.y + rect.height)));
    return {
        x,
        y,
        width: Math.max(16, Math.min(maxW - x, x2 - x)),
        height: Math.max(16, Math.min(maxH - y, y2 - y)),
    };
}

/**
 * 将允许越界到画布外部的选区框规范化：
 * 若选区框超出当前画布左/上/右/下边缘，自动计算需要向外扩展的透明画布边距，
 * 并返回扩展后坐标空间内对齐的新选区矩形。
 */
export function normalizeOutOfBoundsRegion(
    rect: MapBorderRect,
    canvas: MapBorderCanvasState,
    points?: readonly MapBorderPoint[],
): {
    expandDelta: { top: number; right: number; bottom: number; left: number };
    normalizedRect: MapBorderRect;
    normalizedPoints?: MapBorderPoint[];
    needsExpand: boolean;
} {
    const step = canvas.gridSnap > 0 ? canvas.gridSnap : 1;
    const snap = (v: number) => Math.round(v / step) * step;

    if (points && points.length >= 3) {
        const snappedPts = points.map((p) => ({ x: snap(p.x), y: snap(p.y) }));
        const rawBounds = boundsFromPoints(snappedPts);
        const left = rawBounds.x < 0 ? Math.ceil(-rawBounds.x) : 0;
        const top = rawBounds.y < 0 ? Math.ceil(-rawBounds.y) : 0;
        const right = rawBounds.x + rawBounds.width > canvas.width ? Math.ceil(rawBounds.x + rawBounds.width - canvas.width) : 0;
        const bottom = rawBounds.y + rawBounds.height > canvas.height ? Math.ceil(rawBounds.y + rawBounds.height - canvas.height) : 0;
        const needsExpand = left > 0 || top > 0 || right > 0 || bottom > 0;
        const shiftedPts = snappedPts.map((p) => ({ x: p.x + left, y: p.y + top }));
        return {
            expandDelta: { top, right, bottom, left },
            normalizedRect: boundsFromPoints(shiftedPts),
            normalizedPoints: shiftedPts,
            needsExpand,
        };
    }

    const rawX = snap(rect.x);
    const rawY = snap(rect.y);
    const rawW = Math.max(24, snap(rect.width));
    const rawH = Math.max(24, snap(rect.height));

    const left = rawX < 0 ? Math.ceil(-rawX) : 0;
    const top = rawY < 0 ? Math.ceil(-rawY) : 0;
    const right = rawX + rawW > canvas.width ? Math.ceil(rawX + rawW - canvas.width) : 0;
    const bottom = rawY + rawH > canvas.height ? Math.ceil(rawY + rawH - canvas.height) : 0;
    const needsExpand = left > 0 || top > 0 || right > 0 || bottom > 0;

    return {
        expandDelta: { top, right, bottom, left },
        normalizedRect: {
            x: rawX + left,
            y: rawY + top,
            width: rawW,
            height: rawH,
        },
        needsExpand,
    };
}

export function computeRegionContextWindow(
    region: MapBorderRect,
    canvasW: number,
    canvasH: number,
    contextPx: number,
): {
    window: MapBorderRect;
    localRegion: MapBorderRect;
} {
    const pad = Math.max(24, Math.min(512, Math.round(contextPx)));
    const x0 = Math.max(0, Math.floor(region.x - pad));
    const y0 = Math.max(0, Math.floor(region.y - pad));
    const x1 = Math.min(canvasW, Math.ceil(region.x + region.width + pad));
    const y1 = Math.min(canvasH, Math.ceil(region.y + region.height + pad));
    const winW = Math.max(16, x1 - x0);
    const winH = Math.max(16, y1 - y0);
    return {
        window: { x: x0, y: y0, width: winW, height: winH },
        localRegion: {
            x: Math.max(0, Math.round(region.x - x0)),
            y: Math.max(0, Math.round(region.y - y0)),
            width: Math.max(1, Math.min(winW, Math.round(region.width))),
            height: Math.max(1, Math.min(winH, Math.round(region.height))),
        },
    };
}

export function fitRegionRequestFrame(
    winW: number,
    winH: number,
    ratios: readonly string[],
    maxSide = 1536,
) {
    const parsed = ratios
        .map((label) => {
            const [a, b] = label.split(':').map(Number);
            return { label, ratio: a > 0 && b > 0 ? a / b : NaN };
        })
        .filter((item) => Number.isFinite(item.ratio) && item.ratio > 0);
    const targetRatio = winW / Math.max(1, winH);
    parsed.sort((a, b) => Math.abs(Math.log(a.ratio / targetRatio)) - Math.abs(Math.log(b.ratio / targetRatio)));
    const chosen = parsed[0] || { label: '1:1', ratio: 1 };
    const paddedW = Math.max(winW, winH * chosen.ratio);
    const paddedH = Math.max(winH, winW / chosen.ratio);
    const scale = Math.min(1, maxSide / Math.max(paddedW, paddedH));
    const outW = Math.max(64, Math.round((paddedW * scale) / 8) * 8);
    const outH = Math.max(64, Math.round((paddedH * scale) / 8) * 8);
    const drawW = Math.max(1, Math.round(winW * scale));
    const drawH = Math.max(1, Math.round(winH * scale));
    const left = Math.max(0, Math.floor((outW - drawW) / 2));
    const top = Math.max(0, Math.floor((outH - drawH) / 2));
    return {
        width: outW,
        height: outH,
        drawW,
        drawH,
        left,
        top,
        scale,
        ratio: chosen.label,
    };
}

export function analyzeRegionCoverage(
    canvasPixels: Uint8ClampedArray,
    canvasW: number,
    canvasH: number,
    region: MapBorderRect,
    polygon?: readonly MapBorderPoint[],
): RegionCoverageStats {
    const x0 = Math.max(0, Math.floor(region.x));
    const y0 = Math.max(0, Math.floor(region.y));
    const x1 = Math.min(canvasW, Math.ceil(region.x + region.width));
    const y1 = Math.min(canvasH, Math.ceil(region.y + region.height));
    const usePoly = !!polygon && polygon.length >= 3;
    let total = 0;
    let existing = 0;
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            if (usePoly && !pointInPolygon(x + 0.5, y + 0.5, polygon!)) continue;
            total++;
            if (canvasPixels[(y * canvasW + x) * 4 + 3] >= 24) existing++;
        }
    }
    const empty = total - existing;
    const emptyRatio = total > 0 ? empty / total : 0;
    const mode: RegionCoverageStats['mode'] =
        emptyRatio <= 0.02 ? 'inpaint' : emptyRatio >= 0.92 ? 'outpaint' : 'hybrid';
    return { totalPixels: total, existingPixels: existing, emptyPixels: empty, emptyRatio, mode };
}

/** 构建发给图像模型的双轨 Mask（Alpha=0 兼容 OpenAI，RGB=255 兼容网关）与半透明紫色引导图；支持矩形或自由钢笔多边形。 */
export function buildRegionGuideAndMask(
    frameW: number,
    frameH: number,
    mappedRegion: MapBorderRect,
    alphaMask: boolean,
    mappedPolygon?: readonly MapBorderPoint[],
): { mask: Uint8ClampedArray; guide: Uint8ClampedArray } {
    const mask = new Uint8ClampedArray(frameW * frameH * 4);
    const guide = new Uint8ClampedArray(frameW * frameH * 4);
    const rx0 = Math.max(0, Math.floor(mappedRegion.x));
    const ry0 = Math.max(0, Math.floor(mappedRegion.y));
    const rx1 = Math.min(frameW, Math.ceil(mappedRegion.x + mappedRegion.width));
    const ry1 = Math.min(frameH, Math.ceil(mappedRegion.y + mappedRegion.height));
    const usePoly = !!mappedPolygon && mappedPolygon.length >= 3;

    for (let y = 0; y < frameH; y++) {
        for (let x = 0; x < frameW; x++) {
            const idx = (y * frameW + x) * 4;
            const inBox = x >= rx0 && x < rx1 && y >= ry0 && y < ry1;
            const inside = inBox && (!usePoly || pointInPolygon(x + 0.5, y + 0.5, mappedPolygon!));
            const val = inside ? 255 : 0;
            mask[idx] = val;
            mask[idx + 1] = val;
            mask[idx + 2] = val;
            mask[idx + 3] = alphaMask ? 255 - val : 255;

            if (inside) {
                const isBorder = usePoly
                    ? distanceToPolygonEdge(x + 0.5, y + 0.5, mappedPolygon!) <= 1.8
                    : x === rx0 || x === rx1 - 1 || y === ry0 || y === ry1 - 1;
                guide[idx] = 228;
                guide[idx + 1] = 68;
                guide[idx + 2] = 196;
                guide[idx + 3] = isBorder ? 215 : 96;
            }
        }
    }
    return { mask, guide };
}

function smoothstep01(t: number): number {
    const clamped = Math.max(0, Math.min(1, t));
    return 0.5 - 0.5 * Math.cos(clamped * Math.PI);
}

function rgbToHex(r: number, g: number, b: number): string {
    const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
    return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * 采样选区外围 4~24px 邻接带的真实代表色值（按色相/明度分桶聚出 2~4 个主色 Hex），
 * 直接注入生图提示词，防止海水由深蓝偏移为青绿或岩石色温漂移。
 */
export function sampleBoundaryColorAnchors(
    basePixels: Uint8ClampedArray,
    winW: number,
    winH: number,
    localRegion: MapBorderRect,
    localPolygon?: readonly MapBorderPoint[],
): string[] {
    const usePoly = !!localPolygon && localPolygon.length >= 3;
    const ring = 24;
    const x0 = Math.max(0, localRegion.x - ring);
    const y0 = Math.max(0, localRegion.y - ring);
    const x1 = Math.min(winW, localRegion.x + localRegion.width + ring);
    const y1 = Math.min(winH, localRegion.y + localRegion.height + ring);

    // Coarse 4x4x4 RGB histogram buckets
    const buckets = new Map<number, { r: number; g: number; b: number; count: number }>();
    const step = Math.max(1, Math.floor(Math.max(x1 - x0, y1 - y0) / 140));
    for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
            const inside = usePoly
                ? pointInPolygon(x + 0.5, y + 0.5, localPolygon!)
                : x >= localRegion.x &&
                  x < localRegion.x + localRegion.width &&
                  y >= localRegion.y &&
                  y < localRegion.y + localRegion.height;
            if (inside) continue;
            if (usePoly && distanceToPolygonEdge(x + 0.5, y + 0.5, localPolygon!) > ring) continue;
            const idx = (y * winW + x) * 4;
            if (basePixels[idx + 3] < 200) continue;
            const r = basePixels[idx];
            const g = basePixels[idx + 1];
            const b = basePixels[idx + 2];
            const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
            const cur = buckets.get(key);
            if (cur) {
                cur.r += r;
                cur.g += g;
                cur.b += b;
                cur.count++;
            } else {
                buckets.set(key, { r, g, b, count: 1 });
            }
        }
    }

    const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
    const picked: Array<{ r: number; g: number; b: number }> = [];
    for (const b of sorted) {
        const mr = b.r / b.count;
        const mg = b.g / b.count;
        const mb = b.b / b.count;
        // Ensure distinct representative colors (Euclidean RGB distance >= 42)
        if (picked.every((p) => Math.hypot(p.r - mr, p.g - mg, p.b - mb) >= 42)) {
            picked.push({ r: mr, g: mg, b: mb });
            if (picked.length >= 4) break;
        }
    }
    return picked.map((p) => rgbToHex(p.r, p.g, p.b));
}

/**
 * 像素级无缝融合算法（支持生成后实时重算羽化 + 分区局部边缘色彩过渡）：
 * 1) 按选区外围 8 个方位扇区分别统计局部色彩偏差，避免崖壁与深海互相拉偏；
 * 2) 在边界内侧 2.5 * featherPx 范围内按平滑权重做空间渐变色彩对齐；
 * 3) 同时输出未羽化 `rawPatchPixels`（用于生成后实时拖动羽化滑块无损重算）与当前羽化后的 `patchPixels`。
 */
export function buildSeamlessPatchPixels(options: {
    basePixels: Uint8ClampedArray;
    canvasW: number;
    canvasH: number;
    generatedWindowPixels: Uint8ClampedArray;
    windowRect: MapBorderRect;
    localRegion: MapBorderRect;
    localPolygon?: readonly MapBorderPoint[];
    featherPx: number;
    colorMatch: boolean;
}): {
    patchPixels: Uint8ClampedArray;
    rawPatchPixels: Uint8ClampedArray;
    baseOpaqueMask: Uint8ClampedArray;
    featherSides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
    seamDelta: number;
} {
    const {
        basePixels,
        canvasW,
        canvasH,
        generatedWindowPixels,
        windowRect,
        localRegion,
        localPolygon,
        featherPx,
        colorMatch,
    } = options;
    const rw = localRegion.width;
    const rh = localRegion.height;
    const winW = windowRect.width;
    const winH = windowRect.height;
    const usePoly = !!localPolygon && localPolygon.length >= 3;

    // 1. Spatially-varying directional color alignment (8 angular sectors around region center!)
    const sectorCount = 8;
    const secBaseR = new Float64Array(sectorCount);
    const secBaseG = new Float64Array(sectorCount);
    const secBaseB = new Float64Array(sectorCount);
    const secGenR = new Float64Array(sectorCount);
    const secGenG = new Float64Array(sectorCount);
    const secGenB = new Float64Array(sectorCount);
    const secSamples = new Uint32Array(sectorCount);
    const centerX = localRegion.x + rw / 2;
    const centerY = localRegion.y + rh / 2;

    const sectorOffsetR = new Float64Array(sectorCount);
    const sectorOffsetG = new Float64Array(sectorCount);
    const sectorOffsetB = new Float64Array(sectorCount);
    let globalOffsetR = 0;
    let globalOffsetG = 0;
    let globalOffsetB = 0;

    if (colorMatch) {
        const ring = 18;
        const sx0 = Math.max(0, localRegion.x - ring);
        const sy0 = Math.max(0, localRegion.y - ring);
        const sx1 = Math.min(winW, localRegion.x + rw + ring);
        const sy1 = Math.min(winH, localRegion.y + rh + ring);
        let totalBaseR = 0;
        let totalBaseG = 0;
        let totalBaseB = 0;
        let totalGenR = 0;
        let totalGenG = 0;
        let totalGenB = 0;
        let totalSamples = 0;

        for (let wy = sy0; wy < sy1; wy++) {
            const cy = windowRect.y + wy;
            if (cy < 0 || cy >= canvasH) continue;
            for (let wx = sx0; wx < sx1; wx++) {
                const inEditable = usePoly
                    ? pointInPolygon(wx + 0.5, wy + 0.5, localPolygon!)
                    : wx >= localRegion.x &&
                      wx < localRegion.x + rw &&
                      wy >= localRegion.y &&
                      wy < localRegion.y + rh;
                if (inEditable) continue;
                if (usePoly && distanceToPolygonEdge(wx + 0.5, wy + 0.5, localPolygon!) > ring) continue;
                const cx = windowRect.x + wx;
                if (cx < 0 || cx >= canvasW) continue;
                const bIdx = (cy * canvasW + cx) * 4;
                const gIdx = (wy * winW + wx) * 4;
                if (basePixels[bIdx + 3] < 200 || generatedWindowPixels[gIdx + 3] < 200) continue;

                const angle = Math.atan2(wy - centerY, wx - centerX); // -PI..PI
                const sec = Math.floor(((angle + Math.PI) / (2 * Math.PI)) * sectorCount) % sectorCount;
                secBaseR[sec] += basePixels[bIdx];
                secBaseG[sec] += basePixels[bIdx + 1];
                secBaseB[sec] += basePixels[bIdx + 2];
                secGenR[sec] += generatedWindowPixels[gIdx];
                secGenG[sec] += generatedWindowPixels[gIdx + 1];
                secGenB[sec] += generatedWindowPixels[gIdx + 2];
                secSamples[sec]++;

                totalBaseR += basePixels[bIdx];
                totalBaseG += basePixels[bIdx + 1];
                totalBaseB += basePixels[bIdx + 2];
                totalGenR += generatedWindowPixels[gIdx];
                totalGenG += generatedWindowPixels[gIdx + 1];
                totalGenB += generatedWindowPixels[gIdx + 2];
                totalSamples++;
            }
        }
        const clampShift = (delta: number) => Math.max(-34, Math.min(34, delta * 0.78));
        if (totalSamples >= 24) {
            globalOffsetR = clampShift(totalBaseR / totalSamples - totalGenR / totalSamples);
            globalOffsetG = clampShift(totalBaseG / totalSamples - totalGenG / totalSamples);
            globalOffsetB = clampShift(totalBaseB / totalSamples - totalGenB / totalSamples);
        }
        for (let s = 0; s < sectorCount; s++) {
            if (secSamples[s] >= 12) {
                sectorOffsetR[s] = clampShift(secBaseR[s] / secSamples[s] - secGenR[s] / secSamples[s]);
                sectorOffsetG[s] = clampShift(secBaseG[s] / secSamples[s] - secGenG[s] / secSamples[s]);
                sectorOffsetB[s] = clampShift(secBaseB[s] / secSamples[s] - secGenB[s] / secSamples[s]);
            } else {
                sectorOffsetR[s] = globalOffsetR;
                sectorOffsetG[s] = globalOffsetG;
                sectorOffsetB[s] = globalOffsetB;
            }
        }
    }

    const touchesExisting = (side: 'left' | 'right' | 'top' | 'bottom'): boolean => {
        if (usePoly) return true;
        const probeDepth = 6;
        let opaqueCount = 0;
        let checked = 0;
        if (side === 'left') {
            for (let y = 0; y < rh; y += 2) {
                const cy = windowRect.y + localRegion.y + y;
                for (let dx = 1; dx <= probeDepth; dx++) {
                    const cx = windowRect.x + localRegion.x - dx;
                    if (cx >= 0 && cx < canvasW && cy >= 0 && cy < canvasH) {
                        checked++;
                        if (basePixels[(cy * canvasW + cx) * 4 + 3] >= 24) opaqueCount++;
                    }
                }
            }
        } else if (side === 'right') {
            for (let y = 0; y < rh; y += 2) {
                const cy = windowRect.y + localRegion.y + y;
                for (let dx = 0; dx < probeDepth; dx++) {
                    const cx = windowRect.x + localRegion.x + rw + dx;
                    if (cx >= 0 && cx < canvasW && cy >= 0 && cy < canvasH) {
                        checked++;
                        if (basePixels[(cy * canvasW + cx) * 4 + 3] >= 24) opaqueCount++;
                    }
                }
            }
        } else if (side === 'top') {
            for (let x = 0; x < rw; x += 2) {
                const cx = windowRect.x + localRegion.x + x;
                for (let dy = 1; dy <= probeDepth; dy++) {
                    const cy = windowRect.y + localRegion.y - dy;
                    if (cx >= 0 && cx < canvasW && cy >= 0 && cy < canvasH) {
                        checked++;
                        if (basePixels[(cy * canvasW + cx) * 4 + 3] >= 24) opaqueCount++;
                    }
                }
            }
        } else {
            for (let x = 0; x < rw; x += 2) {
                const cx = windowRect.x + localRegion.x + x;
                for (let dy = 0; dy < probeDepth; dy++) {
                    const cy = windowRect.y + localRegion.y + rh + dy;
                    if (cx >= 0 && cx < canvasW && cy >= 0 && cy < canvasH) {
                        checked++;
                        if (basePixels[(cy * canvasW + cx) * 4 + 3] >= 24) opaqueCount++;
                    }
                }
            }
        }
        return checked > 0 && opaqueCount / checked > 0.05;
    };

    const featherSides = {
        left: touchesExisting('left'),
        right: touchesExisting('right'),
        top: touchesExisting('top'),
        bottom: touchesExisting('bottom'),
    };

    const rawPatchPixels = new Uint8ClampedArray(rw * rh * 4);
    const baseOpaqueMask = new Uint8ClampedArray(rw * rh * 4);
    const colorBand = Math.max(24, Math.min(180, Math.round(Math.min(rw, rh) * 0.35)));
    let seamSum = 0;
    let seamCount = 0;

    for (let y = 0; y < rh; y++) {
        const wy = localRegion.y + y;
        const cy = windowRect.y + wy;
        for (let x = 0; x < rw; x++) {
            const wx = localRegion.x + x;
            const cx = windowRect.x + wx;
            const pIdx = (y * rw + x) * 4;
            const bIdx = (cy * canvasW + cx) * 4;
            const baseA = cx >= 0 && cx < canvasW && cy >= 0 && cy < canvasH ? basePixels[bIdx + 3] : 0;
            const isBaseOpaque = baseA >= 24;
            baseOpaqueMask[pIdx] = 255;
            baseOpaqueMask[pIdx + 1] = 255;
            baseOpaqueMask[pIdx + 2] = 255;
            baseOpaqueMask[pIdx + 3] = isBaseOpaque ? 255 : 0;

            if (usePoly && !pointInPolygon(wx + 0.5, wy + 0.5, localPolygon!)) {
                rawPatchPixels[pIdx + 3] = 0;
                continue;
            }

            const gIdx = (wy * winW + wx) * 4;
            let oR = 0;
            let oG = 0;
            let oB = 0;
            let edgeDist = Infinity;

            if (usePoly) {
                edgeDist = distanceToPolygonEdge(wx + 0.5, wy + 0.5, localPolygon!);
            } else {
                if (featherSides.left) edgeDist = Math.min(edgeDist, x + 0.5);
                if (featherSides.right) edgeDist = Math.min(edgeDist, rw - 1 - x + 0.5);
                if (featherSides.top) edgeDist = Math.min(edgeDist, y + 0.5);
                if (featherSides.bottom) edgeDist = Math.min(edgeDist, rh - 1 - y + 0.5);
            }

            if (colorMatch) {
                // Smoothly interpolate between the two adjacent angular sectors so color shifts never band
                const rawSector = ((Math.atan2(wy - centerY, wx - centerX) + Math.PI) / (2 * Math.PI)) * sectorCount;
                const s0 = Math.floor(rawSector) % sectorCount;
                const s1 = (s0 + 1) % sectorCount;
                const frac = rawSector - Math.floor(rawSector);
                const localR = sectorOffsetR[s0] * (1 - frac) + sectorOffsetR[s1] * frac;
                const localG = sectorOffsetG[s0] * (1 - frac) + sectorOffsetG[s1] * frac;
                const localB = sectorOffsetB[s0] * (1 - frac) + sectorOffsetB[s1] * frac;
                // Blend from local directional edge match at boundary -> global match deep inside
                const t = edgeDist < colorBand ? smoothstep01(edgeDist / colorBand) : 1;
                oR = localR * (1 - t) + globalOffsetR * t;
                oG = localG * (1 - t) + globalOffsetG * t;
                oB = localB * (1 - t) + globalOffsetB * t;
            }

            const genR = Math.max(0, Math.min(255, Math.round(generatedWindowPixels[gIdx] + oR)));
            const genG = Math.max(0, Math.min(255, Math.round(generatedWindowPixels[gIdx + 1] + oG)));
            const genB = Math.max(0, Math.min(255, Math.round(generatedWindowPixels[gIdx + 2] + oB)));
            const genA = generatedWindowPixels[gIdx + 3];

            rawPatchPixels[pIdx] = genR;
            rawPatchPixels[pIdx + 1] = genG;
            rawPatchPixels[pIdx + 2] = genB;
            rawPatchPixels[pIdx + 3] = genA;

            const onBoundary = usePoly
                ? edgeDist <= 1.5
                : x === 0 || x === rw - 1 || y === 0 || y === rh - 1;
            if (onBoundary && baseA >= 200 && genA >= 200) {
                seamSum +=
                    (Math.abs(genR - basePixels[bIdx]) +
                        Math.abs(genG - basePixels[bIdx + 1]) +
                        Math.abs(genB - basePixels[bIdx + 2])) /
                    3;
                seamCount++;
            }
        }
    }

    const patchLocalPoly = localPolygon?.map((p) => ({
        x: p.x - localRegion.x,
        y: p.y - localRegion.y,
    }));
    const patchPixels = applyLivePatchFeather({
        rawPatchPixels,
        width: rw,
        height: rh,
        featherPx,
        patchLocalPolygon: patchLocalPoly,
        baseOpaqueMask,
        featherSides,
    });

    return {
        patchPixels,
        rawPatchPixels,
        baseOpaqueMask,
        featherSides,
        seamDelta: seamCount > 0 ? seamSum / seamCount : 0,
    };
}

/** 生成后实时重算任意补丁图层的边缘羽化（毫秒级纯像素运算，无需重新调 API）。 */
export function applyLivePatchFeather(options: {
    rawPatchPixels: Uint8ClampedArray;
    width: number;
    height: number;
    featherPx: number;
    patchLocalPolygon?: readonly MapBorderPoint[];
    baseOpaqueMask?: Uint8ClampedArray;
    featherSides?: { left: boolean; right: boolean; top: boolean; bottom: boolean };
}): Uint8ClampedArray {
    const { rawPatchPixels, width, height, featherPx, patchLocalPolygon, baseOpaqueMask, featherSides } = options;
    const out = new Uint8ClampedArray(rawPatchPixels);
    const maxFeather = Math.max(0, Math.min(featherPx, Math.floor(Math.min(width, height) / 2)));
    if (maxFeather <= 0) return out;

    const usePoly = !!patchLocalPolygon && patchLocalPolygon.length >= 3;
    const sides = featherSides || { left: true, right: true, top: true, bottom: true };

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const pIdx = (y * width + x) * 4;
            const alpha = rawPatchPixels[pIdx + 3];
            if (alpha === 0) continue;
            // Only feather where underlying original map pixels exist (never erode pure outpaint areas)
            if (baseOpaqueMask && baseOpaqueMask[pIdx + 3] < 24) continue;

            let dist = Infinity;
            if (usePoly) {
                dist = distanceToPolygonEdge(x + 0.5, y + 0.5, patchLocalPolygon!);
            } else {
                if (sides.left) dist = Math.min(dist, x + 0.5);
                if (sides.right) dist = Math.min(dist, width - 1 - x + 0.5);
                if (sides.top) dist = Math.min(dist, y + 0.5);
                if (sides.bottom) dist = Math.min(dist, height - 1 - y + 0.5);
            }
            if (dist < maxFeather) {
                out[pIdx + 3] = Math.round(alpha * smoothstep01(dist / maxFeather));
            }
        }
    }
    return out;
}

export function buildMapBorderPrompt(options: {
    region: MapBorderRegion;
    coverage: RegionCoverageStats;
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    visualProfile?: MapVisualProfile | null;
    hasGlobalStyleRef: boolean;
    smartRefLabels?: string[];
    userRefCount?: number;
    boundaryColors?: string[];
    canvas: MapBorderCanvasState;
}): string {
    const {
        region,
        coverage,
        view,
        borderPreset,
        styleLock,
        visualProfile,
        hasGlobalStyleRef,
        smartRefLabels = [],
        userRefCount = 0,
        boundaryColors = [],
        canvas,
    } = options;
    const fallbackViewRule = MAP_BORDER_VIEWS.find((item) => item.id === view)?.rule || MAP_BORDER_VIEWS[0].rule;
    const fallbackPresetRule = MAP_BORDER_PRESETS.find((item) => item.id === borderPreset)?.rule || MAP_BORDER_PRESETS[0].rule;

    const angleBlock = visualProfile?.angle
        ? `【AI 识别视角与构图锁定】当前原图角度：${visualProfile.angle}。${visualProfile.angleRule || fallbackViewRule}${visualProfile.composition ? ` 构图与物体比例：${visualProfile.composition}` : ''}`
        : `【视角与游戏地图规范】${fallbackViewRule}`;

    const colorAndStyleParts = [
        visualProfile?.colorPalette ? `色彩与光影：${visualProfile.colorPalette}` : '',
        visualProfile?.artStyle ? `美术风格与笔触：${visualProfile.artStyle}` : '',
        styleLock.trim() || visualProfile?.styleLock || '',
    ].filter(Boolean);

    const borderBlock = visualProfile?.borderStyle
        ? `【地图边缘衔接规范】${visualProfile.borderStyle}`
        : `【地图边框衔接风格】${fallbackPresetRule}`;

    const modeLine =
        coverage.mode === 'inpaint'
            ? `任务类型：游戏地图局部${region.points?.length ? '不规则自由' : ''}区域重绘（严格锁定当前选区像素位置与尺度，只重绘紫红高亮选区内内容，选区外已绘制地图保持 100% 像素一致不动，不要切断或修改选区边缘外侧的码头、崖壁或植被）。`
            : coverage.mode === 'outpaint'
                ? '任务类型：游戏地图周围外扩补全（以邻接的已有地图上下文为唯一基准，填满透明/空白扩展选区，让地形、海岸与边框自然向外延续）。'
                : '任务类型：游戏地图边缘跨区延展与重绘（同时自然重绘并填满高亮选区内的原图边界与空白扩展区，确保新旧地貌无缝衔接、无任何拼接线）。';

    const refLines: string[] = [
        '第 1 张是待补全/重绘的局部上下文画布',
        '第 2 张是带紫红色半透明高亮层的选区定位引导图（紫红色高亮区域为唯一允许生成/修改的区域，切勿把紫红色或边框线画入结果）',
    ];
    let nextIdx = 3;
    if (hasGlobalStyleRef) {
        refLines.push(`第 ${nextIdx} 张是完整原游戏地图，用于严格锁定全图相机角度、构图尺度与整体风格`);
        nextIdx++;
    }
    if (smartRefLabels.length > 0) {
        const smartDescriptions = smartRefLabels
            .map((label, idx) => `第 ${nextIdx + idx} 张为从选区紧邻周围直接裁取的真实环境图「${label}」`)
            .join('；');
        refLines.push(
            `${smartDescriptions}——请严格复用这些周围实景图的真实海水主色、礁石岩块造型与描边粗细、浪花水波与地表笔触`,
        );
        nextIdx += smartRefLabels.length;
    }
    const userRefStartIdx = nextIdx;
    if (userRefCount > 0) {
        const range = userRefCount === 1 ? `第 ${nextIdx} 张` : `第 ${nextIdx} 至第 ${nextIdx + userRefCount - 1} 张`;
        const tagMapping = Array.from(
            { length: userRefCount },
            (_, i) => `@${i + 1}/@图片${i + 1} 对应第 ${userRefStartIdx + i} 张输入图`,
        ).join('，');
        refLines.push(
            `${range}是用户为当前选区提供的专属参考素材图（${tagMapping}），请严格按提示词中 @1/@2 标签引用其主体造型、元素布局或材质质感融入选区，同时整体画风、透视角度与周边海水/地面色板必须完全统一回原图`,
        );
    }

    const expandedRegionPrompt = region.prompt.trim().replace(/@(?:图片|img)?(\d+)/gi, (token, numStr) => {
        const idx1 = Number(numStr);
        if (userRefCount > 0 && idx1 >= 1 && idx1 <= userRefCount) {
            return `参考图${idx1}（第${userRefStartIdx + idx1 - 1}张输入图）`;
        }
        return token;
    });

    const colorAnchorLine = boundaryColors.length
        ? `【选区外围实测像素色板】选区紧邻区域的原图实测主色为 ${boundaryColors.join(' / ')}；新生成内容靠近选区边界过渡处（尤其是海水、沙滩与岩石交界）必须严格对齐这些真实色值与明度，严禁出现发青发绿或突兀色块断层。`
        : '';

    const seamlessEdgeDirective =
        '【边缘自然融合强制要求】严禁沿着紫红选区边界硬生生画一圈封闭石堤、围墙或突兀截断的岸线来“框住”选区！主体内容应自然布局在选区中内部，选区最外圈 15%~20% 区域必须主动平滑衰减并完全过渡回相邻周边实景图的真实材质与色调（如原图深蓝海面、连续水波或相邻岩壁），确保回填后完全看不出选区边界线。';

    return [
        modeLine,
        `【输入图说明】${refLines.join('；')}。`,
        seamlessEdgeDirective,
        angleBlock,
        borderBlock,
        `【像素与画幅要求】当前选区尺寸 ${region.width} × ${region.height} px（全图 ${canvas.width} × ${canvas.height} px，${canvas.dpi} DPI）。输出必须与第 1 张输入图保持完全一致的画幅、坐标位置与像素密度，不裁切、不缩放、不移动选区外内容，不添加文字、UI、水印或画框。`,
        colorAnchorLine,
        colorAndStyleParts.length
            ? `【全图色彩与画风锁定】${colorAndStyleParts.join('；')}`
            : '【全图色彩与画风锁定】完全沿用原图的手绘笔触、明暗对比、饱和度、线条粗细与地表肌理，让拼回后的地图看不出任何接缝。',
        expandedRegionPrompt
            ? `【当前选区描述词】${expandedRegionPrompt}`
            : '【当前选区描述词】根据相邻的地形、水域、植被或云层边框自然延续并补全选区，保持游戏地图整体和谐与无缝过渡。',
    ]
        .filter(Boolean)
        .join('\n\n');
}

/** 计算选区周围 ~2.6 倍的局部放大邻域窗口，让看图 LLM 能清晰看清紧邻的礁石、海岸与海水纹理。 */
export function computeNeighborhoodWindow(
    region: MapBorderRect,
    canvasW: number,
    canvasH: number,
): MapBorderRect {
    const padX = Math.max(240, Math.round(region.width * 0.85));
    const padY = Math.max(240, Math.round(region.height * 0.85));
    const x0 = Math.max(0, Math.floor(region.x - padX));
    const y0 = Math.max(0, Math.floor(region.y - padY));
    const x1 = Math.min(canvasW, Math.ceil(region.x + region.width + padX));
    const y1 = Math.min(canvasH, Math.ceil(region.y + region.height + padY));
    return {
        x: x0,
        y: y0,
        width: Math.max(64, x1 - x0),
        height: Math.max(64, y1 - y0),
    };
}

/** 确定性兜底：直接从选区上/下/左/右紧邻的外部区域计算最多 3 个不重叠的高清周边参照框。 */
export function computeSurroundingFallbackCrops(
    region: MapBorderRect,
    canvasW: number,
    canvasH: number,
): Array<{ label: string; reason: string; rect: MapBorderRect }> {
    const patchW = Math.max(128, Math.min(512, Math.round(region.width * 0.42)));
    const patchH = Math.max(128, Math.min(512, Math.round(region.height * 0.42)));
    const candidates: Array<{ label: string; reason: string; rect: MapBorderRect; area: number }> = [];

    const addIfValid = (label: string, reason: string, x0: number, y0: number, x1: number, y1: number) => {
        const cx0 = Math.max(0, Math.min(canvasW, Math.round(x0)));
        const cy0 = Math.max(0, Math.min(canvasH, Math.round(y0)));
        const cx1 = Math.max(0, Math.min(canvasW, Math.round(x1)));
        const cy1 = Math.max(0, Math.min(canvasH, Math.round(y1)));
        const w = cx1 - cx0;
        const h = cy1 - cy0;
        if (w >= 64 && h >= 64) {
            candidates.push({ label, reason, rect: { x: cx0, y: cy0, width: w, height: h }, area: w * h });
        }
    };

    const midX = region.x + region.width / 2;
    const midY = region.y + region.height / 2;

    // Prioritize immediate left, right, bottom, top neighbors bordering the selection
    addIfValid('左侧紧邻实景', '对齐左侧相邻地貌与色调', region.x - patchW, midY - patchH / 2, region.x, midY + patchH / 2);
    addIfValid('右侧紧邻实景', '对齐右侧相邻地貌与色调', region.x + region.width, midY - patchH / 2, region.x + region.width + patchW, midY + patchH / 2);
    addIfValid('下方紧邻实景', '对齐下方相邻水域或地形过渡', midX - patchW / 2, region.y + region.height, midX + patchW / 2, region.y + region.height + patchH);
    addIfValid('上方紧邻实景', '对齐上方相邻崖壁或植被过渡', midX - patchW / 2, region.y - patchH, midX + patchW / 2, region.y);

    // Keep up to 3 largest valid neighboring regions
    candidates.sort((a, b) => b.area - a.area);
    return candidates.slice(0, 3).map(({ label, reason, rect }) => ({ label, reason, rect }));
}

/** 让看图 LLM 从选区周围的放大邻域图中，智能精准挑选 2~3 处紧邻周围的真实参照区域（如海水、礁石、岸边过渡）。 */
export function buildSmartRefHarvestPrompt(region: MapBorderRegion, neighborWindow: MapBorderRect): string {
    return `你是游戏地图无缝融合总监。这张图是目标选区周围的局部高清放大图（尺寸 ${neighborWindow.width}×${neighborWindow.height}px），图中带有红色轮廓的区域就是即将重绘/延展的目标区域。
用户希望在红框内绘制：「${region.prompt.trim().slice(0, 260) || '自然延续周边地形与海岸'}」。

为了解决边缘生硬断层、海水色差或岩石画风不一致的问题，请你从**图中红框外部紧邻周围的区域**精准挑选 2 到 3 个最关键的**真实周边参照切片**（例如：紧贴红框下方/侧面的真实深蓝海面与浪花、红框旁边已有的灰褐崖壁/礁石、相邻的沙滩或草地边缘），返回它们在这张邻域图中的归一化坐标框（0~1），系统将自动从高清原图直接裁取这些周围参考图发送给生图 API！

要求：
- 每个框必须**避开红框内部**，紧贴红框四周选取最需要无缝过渡的真实环境材质；
- 单个框宽高建议在 0.14 ~ 0.34 之间，确保裁出的参照物完整清晰；
- 只返回 \`\`\`json 代码块：
\`\`\`json
{
  "refs": [
    { "label": "周边深蓝海域与浪花", "reason": "严格锁定外缘海水色值与浪花笔触", "bbox": { "x": 0.05, "y": 0.68, "width": 0.24, "height": 0.24 } },
    { "label": "相邻崖壁礁石样式", "reason": "锁定岩石折面、灰褐配色与描边粗细", "bbox": { "x": 0.72, "y": 0.32, "width": 0.22, "height": 0.26 } }
  ]
}
\`\`\``;
}

export function parseSmartRefCrops(text: string): SmartRefCrop[] {
    const candidates: string[] = [];
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(text)) !== null) {
        candidates.push(match[1].trim());
    }
    const braceMatch = text.match(/\{[\s\S]*\}/);
    if (braceMatch) candidates.push(braceMatch[0]);

    for (const raw of candidates) {
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed?.refs)) continue;
            const out: SmartRefCrop[] = [];
            for (const item of parsed.refs.slice(0, 3)) {
                const b = item?.bbox;
                const x = Number(b?.x);
                const y = Number(b?.y);
                const width = Number(b?.width);
                const height = Number(b?.height);
                if (![x, y, width, height].every(Number.isFinite)) continue;
                const cx = Math.max(0, Math.min(0.94, x));
                const cy = Math.max(0, Math.min(0.94, y));
                const cw = Math.max(0.05, Math.min(1 - cx, width));
                const ch = Math.max(0.05, Math.min(1 - cy, height));
                out.push({
                    label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 20) : '原图局部参照',
                    reason: typeof item.reason === 'string' ? item.reason.trim().slice(0, 60) : '',
                    bbox: { x: cx, y: cy, width: cw, height: ch },
                });
            }
            if (out.length) return out;
        } catch {
            // Try next candidate
        }
    }
    return [];
}

/** 构造自动调用 LLM 看图解析整张地图角度、构图、色彩与边界特征的提示词。 */
export function buildAutoAnalyzeMapPrompt(canvas: MapBorderCanvasState): string {
    return `你是资深游戏场景美术总监。请仔细观察这张游戏地图（${canvas.width} × ${canvas.height} px，${canvas.dpi} DPI），精准识别它的投影角度、构图比例、色彩光影、美术风格以及地图外缘的自然收边特征，供后续 AI 无缝扩图与局部重绘严格遵守。

请只返回一个 \`\`\`json 代码块（简体中文，简洁准确、可直接用于生图提示词）：
\`\`\`json
{
  "angle": "简短视角标签，如：45° 等距斜俯视 / 正垂直俯视 / 2.5D 高角俯视 / 横版正视",
  "angleRule": "给生图模型的具体角度与透视锁定指令（说明俯角、平行投影/透视关系、建筑朝向与物体尺度不变）",
  "composition": "整体构图特征、主体与周边元素密度比例（如微缩Q版岛屿居中、建筑紧凑等）",
  "colorPalette": "主色板、饱和度、明暗对比与主光源方向（如左上暖阳、高饱和明亮蓝海与暖黄沙滩等）",
  "artStyle": "美术画风与渲染笔触（如2.5D休闲卡通手绘SLG风格、干净柔和深色描边与赛璐璐厚涂质感等）",
  "borderStyle": "地图外缘的自然衔接与边框特征（如深蓝水波、礁石浅滩与手绘白云自然收边）",
  "styleLock": "一段 60~120 字的完整综合画风/角度/色彩锁定提示词，供扩图重绘直接复用"
}
\`\`\``;
}

export function parseMapVisualProfile(text: string): MapVisualProfile | null {
    const candidates: string[] = [];
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(text)) !== null) {
        candidates.push(match[1].trim());
    }
    const braceMatch = text.match(/\{[\s\S]*\}/);
    if (braceMatch) candidates.push(braceMatch[0]);

    for (const raw of candidates) {
        try {
            const parsed = JSON.parse(raw);
            const sourceObj = parsed?.visualProfile && typeof parsed.visualProfile === 'object' ? parsed.visualProfile : parsed;
            const pick = (key: string) =>
                typeof sourceObj?.[key] === 'string' ? sourceObj[key].trim() : '';
            const angle = pick('angle');
            const angleRule = pick('angleRule');
            const composition = pick('composition');
            const colorPalette = pick('colorPalette');
            const artStyle = pick('artStyle');
            const borderStyle = pick('borderStyle');
            const styleLock = pick('styleLock') || [angle, artStyle, colorPalette, composition].filter(Boolean).join('，');
            if (angle || colorPalette || artStyle || styleLock) {
                return {
                    angle: angle || '自动识别视角',
                    angleRule,
                    composition,
                    colorPalette,
                    artStyle,
                    borderStyle,
                    styleLock,
                    source: 'ai',
                };
            }
        } catch {
            // Try next candidate
        }
    }
    return null;
}

export function buildVisionAssistantPrompt(options: {
    userMessage: string;
    canvas: MapBorderCanvasState;
    regions: MapBorderRegion[];
    selectedRegionId: string;
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    visualProfile?: MapVisualProfile | null;
    selectedUserRefCount?: number;
    history: MapBorderChatMessage[];
}): string {
    const { userMessage, canvas, regions, selectedRegionId, styleLock, visualProfile, selectedUserRefCount = 0, history } = options;

    const regionSummary = regions.length
        ? regions
              .map((r, i) => {
                  const mark = r.id === selectedRegionId ? '【当前选中】' : '';
                  const outOfBase =
                      r.x < canvas.baseX ||
                      r.y < canvas.baseY ||
                      r.x + r.width > canvas.baseX + canvas.baseWidth ||
                      r.y + r.height > canvas.baseY + canvas.baseHeight;
                  const refCount = r.references?.length || 0;
                  return `- #${i + 1} (${r.label}) ${mark}: 坐标(${r.x},${r.y}) 尺寸 ${r.width}×${r.height}px (${formatPhysicalSizeCm(r.width, canvas.dpi)}×${formatPhysicalSizeCm(r.height, canvas.dpi)}cm @ ${canvas.dpi}DPI)，${outOfBase ? '含外扩空白区' : '纯局部重绘'}${refCount ? `，已附加 ${refCount} 张参考素材（可用 @1${refCount > 1 ? `~@${refCount}` : ''} 引用）` : ''}，已有描述词：${r.prompt.trim() || '（空）'}`;
              })
              .join('\n')
        : '（当前尚未框选区域，可基于整张地图分析角度、构图与色彩，并建议四周扩展方向）';

    const profileSummary = visualProfile
        ? `- AI 识别角度：${visualProfile.angle}
- 构图比例：${visualProfile.composition || '未填'}
- 色彩光影：${visualProfile.colorPalette || '未填'}
- 边缘特征：${visualProfile.borderStyle || '未填'}`
        : '- 尚未完成 AI 角度与色彩识别';

    const userRefGuide =
        selectedUserRefCount > 0
            ? `【附带参考素材说明】除了第 1 张带编号红框的地图预览外，后续第 2 至第 ${selectedUserRefCount + 1} 张图片依次是用户为当前选区导入的参考素材 @1${selectedUserRefCount > 1 ? ` 至 @${selectedUserRefCount}` : ''}。如果用户希望融入这些参考素材，请在生成的 JSON 提示词中直接使用 @1${selectedUserRefCount > 1 ? `、@2` : ''} 标签指代它们！`
            : '';

    const recentChat = history
        .slice(-6)
        .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`)
        .join('\n');

    return [
        '你是专业的游戏地图美术总监与 AI 扩图顾问。你会结合用户上传的当前游戏地图截图（图中带编号的红色轮廓即用户的选区，棋盘格为扩展的透明空白画布），主动分析整张图的拍摄/投影角度、构图比例、色彩光影与边缘氛围，并帮用户输出可直接用于无缝延展/重绘的结构化 JSON 提示词。',
        userRefGuide,
        `【当前地图画布状态】
- 画布总像素：${canvas.width} × ${canvas.height} px（原图：${canvas.baseWidth} × ${canvas.baseHeight} px，原图偏移：${canvas.baseX}, ${canvas.baseY}）
- 分辨率密度：${canvas.dpi} DPI（物理尺寸 ${formatPhysicalSizeCm(canvas.width, canvas.dpi)} × ${formatPhysicalSizeCm(canvas.height, canvas.dpi)} cm）
${profileSummary}
- 综合画风锁：${styleLock.trim() || '尚未设定'}
- 选区列表：
${regionSummary}`,
        recentChat ? `【最近对话】\n${recentChat}` : '',
        `【本次用户需求】\n${userMessage.trim()}`,
        `【输出格式要求】
1. 先用简洁清晰的简体中文给出画面角度/构图/色彩分析与无缝衔接建议。
2. 在回复末尾附带一个 \`\`\`json 代码块（系统会将这份结构化 JSON 提示词直接填入对应选区供生图模型使用）：
\`\`\`json
{
  "visualProfile": {
    "angle": "识别出的投影角度，如 2.5D 等距斜俯视",
    "angleRule": "角度透视约束描述",
    "composition": "构图与物体比例",
    "colorPalette": "色彩基调与光源方向",
    "artStyle": "美术画风与笔触",
    "borderStyle": "地图边缘自然收边风格",
    "styleLock": "综合画风与色彩锁定提示词"
  },
  "styleLock": "提炼后的全局画风锁描述",
  "suggestions": [
    {
      "regionIndex": 1,
      "regionLabel": "选区 #1",
      "prompt": "该选区的具体无缝延展/重绘描述词（如需引用用户参考素材，直接写 @1、@2 标签）"
    }
  ]
}
\`\`\``,
    ]
        .filter(Boolean)
        .join('\n\n');
}

function buildStructuredRegionJsonPrompt(
    parsedRoot: Record<string, unknown>,
    parsedProfile: MapVisualProfile | undefined,
    item: { regionIndex?: number; regionLabel?: string; prompt: string },
    totalSuggestions: number,
): string {
    // If single suggestion and the root JSON already matches the clean structured schema, keep full structured JSON nicely formatted
    if (totalSuggestions === 1 && parsedRoot && typeof parsedRoot === 'object') {
        const cleanRoot: Record<string, unknown> = {};
        if (parsedRoot.visualProfile && typeof parsedRoot.visualProfile === 'object') {
            cleanRoot.visualProfile = parsedRoot.visualProfile;
        }
        if (typeof parsedRoot.styleLock === 'string' && parsedRoot.styleLock.trim()) {
            cleanRoot.styleLock = parsedRoot.styleLock.trim();
        }
        cleanRoot.prompt = item.prompt.trim();
        return JSON.stringify(cleanRoot, null, 2);
    }
    const scoped: Record<string, unknown> = {};
    if (parsedProfile) {
        scoped.visualProfile = {
            angle: parsedProfile.angle,
            angleRule: parsedProfile.angleRule,
            composition: parsedProfile.composition,
            colorPalette: parsedProfile.colorPalette,
            artStyle: parsedProfile.artStyle,
            borderStyle: parsedProfile.borderStyle,
        };
    }
    if (item.regionLabel) scoped.regionLabel = item.regionLabel;
    scoped.prompt = item.prompt.trim();
    return JSON.stringify(scoped, null, 2);
}

export function parseLlmRegionSuggestions(text: string): MapBorderLlmSuggestion[] {
    const results: MapBorderLlmSuggestion[] = [];
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = fenceRegex.exec(text)) !== null) {
        try {
            const parsed = JSON.parse(match[1].trim()) as Record<string, unknown>;
            const parsedProfile = parseMapVisualProfile(match[0]) || undefined;
            const styleLock =
                (typeof parsed?.styleLock === 'string' && parsed.styleLock.trim()) ||
                parsedProfile?.styleLock ||
                undefined;
            if (Array.isArray(parsed?.suggestions) && parsed.suggestions.length > 0) {
                const validItems = parsed.suggestions.filter(
                    (item): item is { regionIndex?: number; regionLabel?: string; prompt: string } =>
                        !!item && typeof item === 'object' && typeof (item as { prompt?: unknown }).prompt === 'string' && Boolean((item as { prompt: string }).prompt.trim()),
                );
                for (const item of validItems) {
                    const cleanPrompt = item.prompt.trim();
                    results.push({
                        regionIndex: typeof item.regionIndex === 'number' ? item.regionIndex : undefined,
                        regionLabel: typeof item.regionLabel === 'string' ? item.regionLabel : undefined,
                        prompt: cleanPrompt,
                        jsonPrompt: buildStructuredRegionJsonPrompt(parsed, parsedProfile, item, validItems.length),
                        styleLock,
                        visualProfile: parsedProfile,
                    });
                }
            } else if (styleLock || parsedProfile) {
                results.push({
                    prompt: '',
                    jsonPrompt: JSON.stringify(parsed, null, 2),
                    styleLock,
                    visualProfile: parsedProfile,
                });
            }
        } catch {
            // Ignore non-JSON fenced blocks
        }
    }
    return results;
}
