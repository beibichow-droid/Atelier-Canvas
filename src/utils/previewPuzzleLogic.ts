/** qiaodomayi拼图节点：归一化 regions + 预览/导出共用语义，接到本画布预览节点。 */

export const PUZZLE_EXPORT_MAX_EDGE = 8192;
export const PUZZLE_GRID_MAX = 6;
export const PUZZLE_GAP_MAX = 20;
export const PUZZLE_ZOOM_MIN = 1;
export const PUZZLE_ZOOM_MAX = 3;

export type PuzzleLayoutMode = 'grid' | 'horizontal' | 'vertical' | 'template';
export type PuzzleFit = 'contain' | 'cover';

export type PuzzleRegion = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type PuzzlePiece = {
    sourceId: string;
    fit: PuzzleFit;
    offsetX: number;
    offsetY: number;
    zoom: number;
};

export type PuzzleStyle = {
    gap: number;
    borderRadius: number;
    backgroundColor: string;
    borderWidth: number;
    borderColor: string;
    shadowEnabled: boolean;
    shadowBlur: number;
    shadowColor: string;
};

export type PuzzleWatermark = {
    enabled: boolean;
    text: string;
    fontSize: number;
    color: string;
    opacity: number;
};

export type PuzzleTemplate = {
    id: string;
    name: string;
    minImages: number;
    slots: number;
    regions: PuzzleRegion[];
};

export type PreviewPuzzleSettings = {
    layoutMode: PuzzleLayoutMode;
    gridCols: number;
    gridRows: number | null;
    selectedTemplateId: string;
    pieces: PuzzlePiece[];
    concatRatios: number[] | null;
    gridColRatios: number[] | null;
    gridRowRatios: number[] | null;
    gridAspectRatio: string;
    style: PuzzleStyle;
    watermark: PuzzleWatermark;
};

export type PuzzleImageSize = {
    naturalWidth: number;
    naturalHeight: number;
};

export const PUZZLE_WATERMARK_DEFAULTS: PuzzleWatermark = {
    enabled: false,
    text: '',
    fontSize: 12,
    color: '#ffffff',
    opacity: 0.15,
};

export const PUZZLE_LAYOUT_TABS: Array<{ mode: PuzzleLayoutMode; label: string }> = [
    { mode: 'grid', label: '网格' },
    { mode: 'horizontal', label: '横拼' },
    { mode: 'vertical', label: '竖拼' },
    { mode: 'template', label: '模板' },
];

export const PUZZLE_STYLE_DEFAULTS: PuzzleStyle = {
    gap: 0,
    borderRadius: 0,
    backgroundColor: '#000000',
    borderWidth: 0,
    borderColor: '#ffffff',
    shadowEnabled: false,
    shadowBlur: 8,
    shadowColor: 'rgba(0,0,0,0.5)',
};

export const PUZZLE_ASPECT_OPTIONS: Array<{ label: string; value: string }> = [
    { label: '自动', value: 'auto' },
    { label: '1:1', value: '1:1' },
    { label: '3:4', value: '3:4' },
    { label: '4:3', value: '4:3' },
    { label: '4:5', value: '4:5' },
    { label: '5:4', value: '5:4' },
    { label: '1:2', value: '1:2' },
    { label: '2:1', value: '2:1' },
    { label: '1:3', value: '1:3' },
    { label: '3:1', value: '3:1' },
    { label: '16:9', value: '16:9' },
    { label: '9:16', value: '9:16' },
    { label: '21:9', value: '21:9' },
    { label: '9:21', value: '9:21' },
];

export const PUZZLE_TEMPLATES: PuzzleTemplate[] = [
    {
        id: '2-side-by-side',
        name: '双栏平衡',
        minImages: 2,
        slots: 2,
        regions: [
            { x: 0, y: 0, width: 0.5, height: 1 },
            { x: 0.5, y: 0, width: 0.5, height: 1 },
        ],
    },
    {
        id: '2-top-bottom',
        name: '上下分屏',
        minImages: 2,
        slots: 2,
        regions: [
            { x: 0, y: 0, width: 1, height: 0.5 },
            { x: 0, y: 0.5, width: 1, height: 0.5 },
        ],
    },
    {
        id: '2-big-small-right',
        name: '主图侧栏',
        minImages: 2,
        slots: 2,
        regions: [
            { x: 0, y: 0, width: 0.65, height: 1 },
            { x: 0.65, y: 0, width: 0.35, height: 1 },
        ],
    },
    {
        id: '3-one-top-two-bottom',
        name: '横幅主图',
        minImages: 3,
        slots: 3,
        regions: [
            { x: 0, y: 0, width: 1, height: 0.5 },
            { x: 0, y: 0.5, width: 0.5, height: 0.5 },
            { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
        ],
    },
    {
        id: '3-big-left-two-right',
        name: '左主右辅',
        minImages: 3,
        slots: 3,
        regions: [
            { x: 0, y: 0, width: 0.6, height: 1 },
            { x: 0.6, y: 0, width: 0.4, height: 0.5 },
            { x: 0.6, y: 0.5, width: 0.4, height: 0.5 },
        ],
    },
    {
        id: '3-L-shape',
        name: 'L 型分区',
        minImages: 3,
        slots: 3,
        regions: [
            { x: 0, y: 0, width: 0.5, height: 1 },
            { x: 0.5, y: 0, width: 0.5, height: 0.5 },
            { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
        ],
    },
    {
        id: '4-big-top-three-bottom',
        name: '顶部主视觉',
        minImages: 4,
        slots: 4,
        regions: [
            { x: 0, y: 0, width: 1, height: 0.55 },
            { x: 0, y: 0.55, width: 1 / 3, height: 0.45 },
            { x: 1 / 3, y: 0.55, width: 1 / 3, height: 0.45 },
            { x: 2 / 3, y: 0.55, width: 1 / 3, height: 0.45 },
        ],
    },
    {
        id: '4-cross',
        name: '交错陈列',
        minImages: 4,
        slots: 4,
        regions: [
            { x: 0, y: 0, width: 0.55, height: 0.55 },
            { x: 0.55, y: 0, width: 0.45, height: 0.45 },
            { x: 0, y: 0.55, width: 0.45, height: 0.45 },
            { x: 0.45, y: 0.45, width: 0.55, height: 0.55 },
        ],
    },
    {
        id: '5-center-focus',
        name: '中心主视觉',
        minImages: 5,
        slots: 5,
        regions: [
            { x: 0.2, y: 0.15, width: 0.6, height: 0.7 },
            { x: 0, y: 0, width: 0.25, height: 0.5 },
            { x: 0.75, y: 0, width: 0.25, height: 0.5 },
            { x: 0, y: 0.5, width: 0.25, height: 0.5 },
            { x: 0.75, y: 0.5, width: 0.25, height: 0.5 },
        ],
    },
    {
        id: '6-magazine',
        name: '杂志版式',
        minImages: 6,
        slots: 6,
        regions: [
            { x: 0, y: 0, width: 0.5, height: 0.5 },
            { x: 0.5, y: 0, width: 0.25, height: 0.5 },
            { x: 0.75, y: 0, width: 0.25, height: 0.5 },
            { x: 0, y: 0.5, width: 0.25, height: 0.5 },
            { x: 0.25, y: 0.5, width: 0.25, height: 0.5 },
            { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
        ],
    },
];

export const DEFAULT_PREVIEW_PUZZLE: PreviewPuzzleSettings = {
    layoutMode: 'grid',
    gridCols: 2,
    gridRows: null,
    selectedTemplateId: '',
    pieces: [],
    concatRatios: null,
    gridColRatios: null,
    gridRowRatios: null,
    gridAspectRatio: 'auto',
    style: { ...PUZZLE_STYLE_DEFAULTS },
    watermark: { ...PUZZLE_WATERMARK_DEFAULTS },
};

export function clampPuzzleInt(value: unknown, min: number, max: number, fallback: number): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

export function defaultPuzzlePiece(sourceId: string): PuzzlePiece {
    return { sourceId, fit: 'contain', offsetX: 0.5, offsetY: 0.5, zoom: 1 };
}

export function syncPuzzlePieces(existing: PuzzlePiece[] | null | undefined, sourceIds: string[]): PuzzlePiece[] {
    const prev = Array.isArray(existing) ? existing : [];
    const used = new Set<number>();
    return sourceIds.map((sourceId) => {
        const found = prev.findIndex((piece, i) => !used.has(i) && piece.sourceId === sourceId);
        if (found >= 0) {
            used.add(found);
            const piece = prev[found];
            return {
                sourceId,
                fit: piece.fit === 'contain' ? 'contain' : 'cover',
                offsetX: clamp01(piece.offsetX, 0.5),
                offsetY: clamp01(piece.offsetY, 0.5),
                zoom: clampPuzzleZoom(piece.zoom),
            };
        }
        return defaultPuzzlePiece(sourceId);
    });
}

export function parseAspectRatio(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
    if (!value || value === 'auto') return null;
    const m = String(value).trim().match(/^(\d+(?:\.\d+)?)[:/](\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = Number(m[2]);
    return Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 ? a / b : null;
}

export function aspectFromSize(width?: number, height?: number): number | null {
    if (!Number.isFinite(width) || !Number.isFinite(height) || !width || !height || width <= 0 || height <= 0) {
        return null;
    }
    return width / height;
}

export function normalizeRatios(values: number[] | null | undefined, count: number): number[] {
    if (count <= 0) return [];
    if (Array.isArray(values) && values.length === count && values.every((n) => Number.isFinite(n) && n > 0)) {
        return values.slice();
    }
    return Array.from({ length: count }, () => 1);
}

export function buildGridRegions(
    cols: number,
    rows: number,
    colRatios?: number[] | null,
    rowRatios?: number[] | null,
): PuzzleRegion[] {
    const c = Math.max(1, cols);
    const r = Math.max(1, rows);
    const colsN = normalizeRatios(colRatios, c);
    const rowsN = normalizeRatios(rowRatios, r);
    const colSum = colsN.reduce((a, b) => a + b, 0) || 1;
    const rowSum = rowsN.reduce((a, b) => a + b, 0) || 1;
    const out: PuzzleRegion[] = [];
    let y = 0;
    for (let row = 0; row < r; row++) {
        const height = rowsN[row] / rowSum;
        let x = 0;
        for (let col = 0; col < c; col++) {
            const width = colsN[col] / colSum;
            out.push({ x, y, width, height });
            x += width;
        }
        y += height;
    }
    return out;
}

export function buildConcatRegions(
    count: number,
    direction: 'horizontal' | 'vertical',
    ratios?: number[] | null,
): PuzzleRegion[] {
    const n = Math.max(0, count);
    const parts = normalizeRatios(ratios, n);
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    let cursor = 0;
    return parts.map((part) => {
        const size = part / sum;
        const region =
            direction === 'horizontal'
                ? { x: cursor, y: 0, width: size, height: 1 }
                : { x: 0, y: cursor, width: 1, height: size };
        cursor += size;
        return region;
    });
}

export function filterPuzzleTemplates(imageCount: number): PuzzleTemplate[] {
    return PUZZLE_TEMPLATES.filter((t) => imageCount >= t.minImages && imageCount >= t.slots - 1);
}

export function resolvePuzzleRows(imageCount: number, gridCols: number, gridRows: number | null): number {
    const cols = Math.max(1, gridCols);
    const needed = Math.max(1, Math.ceil(Math.max(0, imageCount) / cols) || 1);
    return Math.max(gridRows ?? needed, needed);
}

export function resolvePuzzleRegions(settings: PreviewPuzzleSettings, imageCount: number): PuzzleRegion[] {
    const count = Math.max(0, imageCount);
    if (settings.layoutMode === 'template') {
        const tpl = PUZZLE_TEMPLATES.find((t) => t.id === settings.selectedTemplateId);
        if (tpl) return tpl.regions;
    }
    if (settings.layoutMode === 'horizontal') {
        return buildConcatRegions(count, 'horizontal', settings.concatRatios);
    }
    if (settings.layoutMode === 'vertical') {
        return buildConcatRegions(count, 'vertical', settings.concatRatios);
    }
    const cols = clampPuzzleInt(settings.gridCols, 1, PUZZLE_GRID_MAX, 2);
    const rows = resolvePuzzleRows(count, cols, settings.gridRows);
    return buildGridRegions(cols, rows, settings.gridColRatios, settings.gridRowRatios);
}

export function fallbackPuzzleAspect(settings: PreviewPuzzleSettings, imageCount: number): number {
    if (settings.layoutMode === 'horizontal') return Math.max(1, imageCount);
    if (settings.layoutMode === 'vertical') return 1 / Math.max(1, imageCount);
    if (settings.layoutMode === 'template') {
        const tpl = PUZZLE_TEMPLATES.find((t) => t.id === settings.selectedTemplateId);
        if (tpl) {
            const w = Math.max(...tpl.regions.map((r) => r.x + r.width));
            const h = Math.max(...tpl.regions.map((r) => r.y + r.height));
            if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return w / h;
        }
    }
    const cols = clampPuzzleInt(settings.gridCols, 1, PUZZLE_GRID_MAX, 2);
    return cols / resolvePuzzleRows(imageCount, cols, settings.gridRows);
}

/** 预览窗口外框比例：只跟用户选的比例或布局，不用首图，避免整窗变成「参考图」竖幅。 */
export function resolvePuzzleWindowAspect(settings: PreviewPuzzleSettings, imageCount = 0): number {
    return parseAspectRatio(settings.gridAspectRatio) || fallbackPuzzleAspect(settings, imageCount);
}

export function resolvePuzzleAspect(
    settings: PreviewPuzzleSettings,
    firstImage?: PuzzleImageSize | null,
    imageCount = 0,
): number {
    return (
        parseAspectRatio(settings.gridAspectRatio) ||
        aspectFromSize(firstImage?.naturalWidth, firstImage?.naturalHeight) ||
        fallbackPuzzleAspect(settings, imageCount)
    );
}

export function puzzleSettingsToDisplayGrid(
    settings: PreviewPuzzleSettings,
    imageCount: number,
): { rows: number; cols: number } | null {
    const n = Math.max(1, imageCount);
    if (settings.layoutMode === 'horizontal') return { rows: 1, cols: n };
    if (settings.layoutMode === 'vertical') return { rows: n, cols: 1 };
    if (settings.layoutMode === 'grid') {
        const cols = clampPuzzleInt(settings.gridCols, 1, PUZZLE_GRID_MAX, 2);
        return { rows: resolvePuzzleRows(n, cols, settings.gridRows), cols };
    }
    return null;
}

/** 只写 previewPuzzle，不改 previewGridRows/Cols，避免预览节点被撑变形、连线跳动。 */
export function previewPuzzlePersistPatch(settings: PreviewPuzzleSettings): Record<string, unknown> {
    return { previewPuzzle: settings };
}

export function readPreviewPuzzleSettings(settings?: Record<string, unknown> | null): PreviewPuzzleSettings {
    const raw = settings?.previewPuzzle;
    if (raw && typeof raw === 'object') {
        return normalizePreviewPuzzleSettings(raw as Partial<PreviewPuzzleSettings>);
    }
    const rows = settings?.previewGridRows;
    const cols = settings?.previewGridCols;
    if (typeof rows === 'number' && typeof cols === 'number' && rows > 0 && cols > 0) {
        return {
            ...DEFAULT_PREVIEW_PUZZLE,
            layoutMode: 'grid',
            gridCols: clampPuzzleInt(cols, 1, PUZZLE_GRID_MAX, 2),
            gridRows: clampPuzzleInt(rows, 1, PUZZLE_GRID_MAX, rows),
        };
    }
    return { ...DEFAULT_PREVIEW_PUZZLE, style: { ...PUZZLE_STYLE_DEFAULTS } };
}

export function normalizePreviewPuzzleSettings(raw?: Partial<PreviewPuzzleSettings> | null): PreviewPuzzleSettings {
    const mode: PuzzleLayoutMode =
        raw?.layoutMode === 'horizontal' || raw?.layoutMode === 'vertical' || raw?.layoutMode === 'template'
            ? raw.layoutMode
            : 'grid';
    return {
        layoutMode: mode,
        gridCols: clampPuzzleInt(raw?.gridCols, 1, PUZZLE_GRID_MAX, 2),
        gridRows: raw?.gridRows == null ? null : clampPuzzleInt(raw.gridRows, 1, PUZZLE_GRID_MAX, 1),
        selectedTemplateId: typeof raw?.selectedTemplateId === 'string' ? raw.selectedTemplateId : '',
        pieces: Array.isArray(raw?.pieces)
            ? syncPuzzlePieces(
                raw.pieces.filter((p): p is PuzzlePiece => !!p && typeof p.sourceId === 'string'),
                raw.pieces.filter((p): p is PuzzlePiece => !!p && typeof p.sourceId === 'string').map((p) => p.sourceId),
            )
            : [],
        concatRatios: Array.isArray(raw?.concatRatios) ? raw.concatRatios.filter((n) => Number.isFinite(n)) : null,
        gridColRatios: Array.isArray(raw?.gridColRatios) ? raw.gridColRatios.filter((n) => Number.isFinite(n)) : null,
        gridRowRatios: Array.isArray(raw?.gridRowRatios) ? raw.gridRowRatios.filter((n) => Number.isFinite(n)) : null,
        gridAspectRatio: typeof raw?.gridAspectRatio === 'string' ? raw.gridAspectRatio : 'auto',
        style: {
            ...PUZZLE_STYLE_DEFAULTS,
            ...(raw?.style && typeof raw.style === 'object' ? raw.style : {}),
            gap: clampPuzzleInt(raw?.style?.gap, 0, PUZZLE_GAP_MAX, 0),
            borderRadius: clampPuzzleInt(raw?.style?.borderRadius, 0, 24, 0),
            borderWidth: clampPuzzleInt(raw?.style?.borderWidth, 0, 4, 0),
        },
        watermark: {
            ...PUZZLE_WATERMARK_DEFAULTS,
            ...(raw?.watermark && typeof raw.watermark === 'object' ? raw.watermark : {}),
            fontSize: clampPuzzleInt(raw?.watermark?.fontSize, 10, 48, 12),
            opacity: clamp01(raw?.watermark?.opacity, 0.15),
            enabled: Boolean(raw?.watermark?.enabled),
            text: typeof raw?.watermark?.text === 'string' ? raw.watermark.text : '',
            color: typeof raw?.watermark?.color === 'string' ? raw.watermark.color : '#ffffff',
        },
    };
}

export function puzzleDividerStops(count: number, ratios?: number[] | null): number[] {
    const parts = normalizeRatios(ratios, count);
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    const stops: number[] = [];
    let acc = 0;
    for (let i = 0; i < count - 1; i++) {
        acc += parts[i] / sum;
        stops.push(acc);
    }
    return stops;
}

export function applyPuzzleDividerDrag(
    ratios: number[],
    index: number,
    pointerDelta: number,
    containerSize: number,
    min = 0.15,
): number[] {
    if (index < 0 || index + 1 >= ratios.length || !(containerSize > 0)) return ratios.slice();
    const sum = ratios.reduce((a, b) => a + b, 0) || 1;
    const delta = (pointerDelta / containerSize) * sum;
    const next = ratios.slice();
    next[index] = Math.max(min, next[index] + delta);
    next[index + 1] = Math.max(min, next[index + 1] - delta);
    return next;
}

export function applyPuzzlePieceWheel(
    piece: PuzzlePiece,
    deltaY: number,
    offsetX: number,
    offsetY: number,
): PuzzlePiece {
    const zoom = Math.max(PUZZLE_ZOOM_MIN, Math.min(PUZZLE_ZOOM_MAX, piece.zoom + (deltaY > 0 ? -0.1 : 0.1)));
    if (zoom <= 1) return { ...piece, zoom: 1, offsetX: 0.5, offsetY: 0.5 };
    return {
        ...piece,
        zoom: Math.round(zoom * 100) / 100,
        offsetX: clamp01(offsetX, 0.5),
        offsetY: clamp01(offsetY, 0.5),
    };
}

export function applyPuzzlePiecePan(
    piece: PuzzlePiece,
    startOX: number,
    startOY: number,
    dx: number,
    dy: number,
): PuzzlePiece {
    return {
        ...piece,
        offsetX: clamp01(startOX - dx / 200, 0.5),
        offsetY: clamp01(startOY - dy / 200, 0.5),
    };
}

export function togglePuzzlePieceFit(piece: PuzzlePiece): PuzzlePiece {
    return {
        ...piece,
        fit: piece.fit === 'cover' ? 'contain' : 'cover',
        offsetX: 0.5,
        offsetY: 0.5,
    };
}

export function swapPuzzleItems<T>(items: T[], from: number, to: number): T[] {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
    const next = items.slice();
    const tmp = next[from];
    next[from] = next[to];
    next[to] = tmp;
    return next;
}

/**
 * 拼图合成用的源地址。原图解析若把多格收成同一张，退回每格自己的预览图。
 */
export function puzzleMergeSourceUrls(displayUrls: string[], originalUrls?: string[] | null): string[] {
    const display = displayUrls.map((url) => String(url || '').trim());
    const originals = (originalUrls || []).map((url) => String(url || '').trim());
    const resolved = display.map((url, index) => originals[index] || url);
    const distinctDisplay = new Set(display.filter(Boolean));
    const distinctResolved = new Set(resolved.filter(Boolean));
    if (distinctDisplay.size > 1 && distinctResolved.size <= 1) return display;
    return resolved;
}

export function puzzleOutputPlacement(
    source: { x: number; y: number; width: number; height: number },
    outputHeight = 280,
): { x: number; y: number } {
    return {
        x: source.x + source.width + 80,
        y: source.y + Math.max(0, (source.height - outputHeight) / 2),
    };
}

export const PUZZLE_PREVIEW_MIN = 360;
export const PUZZLE_PREVIEW_BASE = 400;
export const PUZZLE_PREVIEW_MAX = 520;
/** qiaodomayi拼图节点默认外框，点「拼图」后预览窗按这个走，不跟首图变形。 */
export const PUZZLE_NODE_DEFAULT_SIZE = { width: 400, height: 420 };

/** 横/竖拼一格：用原图像素比定宽高，不均分拉伸，避免格子里留黑边间隔。 */
export function puzzleConcatCellBox(
    image: PuzzleImageSize | null | undefined,
    direction: 'horizontal' | 'vertical',
    ratio?: number,
    useRatios = false,
): { width: string; height: string; aspectRatio: string; flex: string } {
    const nw = image?.naturalWidth && image.naturalWidth > 0 ? image.naturalWidth : 1;
    const nh = image?.naturalHeight && image.naturalHeight > 0 ? image.naturalHeight : 1;
    const isVertical = direction === 'vertical';
    const native = isVertical ? nh / nw : nw / nh;
    const scale = useRatios && ratio && ratio > 0 ? ratio / native : 1;
    const boxW = isVertical ? nw : nw * scale;
    const boxH = isVertical ? nh * scale : nh;
    return isVertical
        ? { width: '100%', height: 'auto', aspectRatio: `${boxW} / ${boxH}`, flex: '0 0 auto' }
        : { height: '100%', width: 'auto', aspectRatio: `${boxW} / ${boxH}`, flex: '0 0 auto' };
}
/** 横图 16:9 等宽幅不要压成 200px 高的「缩略条」 */
export const PUZZLE_PREVIEW_MIN_SHORT = 280;

export function puzzleLayoutKey(settings: PreviewPuzzleSettings): string {
    return [
        settings.layoutMode,
        settings.gridAspectRatio,
        settings.gridCols,
        settings.gridRows ?? '',
        settings.selectedTemplateId,
    ].join('|');
}

/** qiaodomayi拼图窗：按比例适配预览节点，长边约 400、不超过 520，短边至少 280。 */
export function puzzlePreviewNodeSize(
    aspect: number,
    current?: { width?: number; height?: number },
): { width: number; height: number } {
    const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    const currentWidth = current?.width && current.width > 0 ? current.width : 0;
    const currentHeight = current?.height && current.height > 0 ? current.height : 0;
    const currentLong = Math.max(currentWidth, currentHeight);
    const preferredLong =
        currentLong >= PUZZLE_PREVIEW_MIN
            ? Math.min(currentLong, PUZZLE_PREVIEW_MAX)
            : PUZZLE_PREVIEW_BASE;

    let width: number;
    let height: number;
    if (ratio >= 1) {
        width = preferredLong;
        height = width / ratio;
        if (height < PUZZLE_PREVIEW_MIN_SHORT) {
            height = PUZZLE_PREVIEW_MIN_SHORT;
            width = height * ratio;
        }
        if (width > PUZZLE_PREVIEW_MAX) {
            width = PUZZLE_PREVIEW_MAX;
            height = width / ratio;
        }
    } else {
        height = preferredLong;
        width = height * ratio;
        if (width < PUZZLE_PREVIEW_MIN_SHORT) {
            width = PUZZLE_PREVIEW_MIN_SHORT;
            height = width / ratio;
        }
        if (height > PUZZLE_PREVIEW_MAX) {
            height = PUZZLE_PREVIEW_MAX;
            width = height * ratio;
        }
    }
    return {
        width: Math.max(200, Math.round(width)),
        height: Math.max(200, Math.round(height)),
    };
}

export function paintPuzzleWatermark(
    ctx: CanvasRenderingContext2D,
    watermark: PuzzleWatermark,
    width: number,
    height: number,
) {
    if (!watermark.enabled || !watermark.text) return;
    ctx.save();
    ctx.globalAlpha = clamp01(watermark.opacity, 0.15);
    ctx.font = `${Math.max(10, watermark.fontSize)}px sans-serif`;
    ctx.fillStyle = watermark.color || '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stepX = ctx.measureText(watermark.text).width + 60;
    const stepY = 3 * Math.max(10, watermark.fontSize);
    const radius = Math.sqrt(width * width + height * height);
    ctx.translate(width / 2, height / 2);
    ctx.rotate((-30 * Math.PI) / 180);
    for (let y = -radius; y < radius; y += stepY) {
        for (let x = -radius; x < radius; x += stepX) {
            ctx.fillText(watermark.text, x, y);
        }
    }
    ctx.restore();
}

export function puzzleCellRect(
    region: PuzzleRegion,
    canvasW: number,
    canvasH: number,
    gap: number,
): { x: number; y: number; width: number; height: number } {
    const inset = gap / 2;
    return {
        x: region.x * canvasW + inset,
        y: region.y * canvasH + inset,
        width: region.width * canvasW - gap,
        height: region.height * canvasH - gap,
    };
}

export function puzzleCellCss(region: PuzzleRegion, gap: number): {
    left: string;
    top: string;
    width: string;
    height: string;
} {
    const inset = gap / 2;
    return {
        left: `calc(${100 * region.x}% + ${inset}px)`,
        top: `calc(${100 * region.y}% + ${inset}px)`,
        width: `calc(${100 * region.width}% - ${gap}px)`,
        height: `calc(${100 * region.height}% - ${gap}px)`,
    };
}

export function puzzleStageCss(aspect: number): { width: string; height: string } {
    const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    return {
        width: `min(100cqw, calc(100cqh * ${a}))`,
        height: `min(100cqh, calc(100cqw / ${a}))`,
    };
}

export function computePuzzleCanvasSize(
    images: PuzzleImageSize[],
    aspect: number,
    maxEdge = PUZZLE_EXPORT_MAX_EDGE,
): { width: number; height: number } {
    const n = Math.max(1, images.length);
    const maxW = Math.max(1, ...images.map((img) => img.naturalWidth || 1));
    const maxH = Math.max(1, ...images.map((img) => img.naturalHeight || 1));
    const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    const cellScale = Math.min(n, 3);
    let width: number;
    let height: number;
    if (ratio >= 1) {
        width = Math.min(maxEdge, Math.max(maxW * cellScale, Math.round(maxH * ratio)));
        height = Math.max(1, Math.round(width / ratio));
    } else {
        height = Math.min(maxEdge, Math.max(maxH * cellScale, Math.round(maxW / ratio)));
        width = Math.max(1, Math.round(height * ratio));
    }
    const longest = Math.max(width, height);
    if (longest > maxEdge) {
        const k = maxEdge / longest;
        width = Math.max(1, Math.round(width * k));
        height = Math.max(1, Math.round(height * k));
    }
    return { width, height };
}

export function computeConcatLayout(
    images: PuzzleImageSize[],
    direction: 'horizontal' | 'vertical',
    gap: number,
    ratios?: number[] | null,
    maxEdge = PUZZLE_EXPORT_MAX_EDGE,
): { width: number; height: number; cells: Array<{ x: number; y: number; width: number; height: number }> } {
    const n = images.length;
    const g = Math.max(0, gap);
    if (n === 0) return { width: 1, height: 1, cells: [] };

    if (direction === 'horizontal') {
        const targetH = Math.max(1, ...images.map((img) => img.naturalHeight || 1));
        const nativeWs = images.map((img) => {
            const w = img.naturalWidth || 1;
            const h = img.naturalHeight || 1;
            return Math.max(1, Math.round((w / h) * targetH));
        });
        const useRatios = Array.isArray(ratios) && ratios.length === n;
        const parts = useRatios ? normalizeRatios(ratios, n) : nativeWs;
        const sum = parts.reduce((a, b) => a + b, 0) || 1;
        const contentW = useRatios ? nativeWs.reduce((a, b) => a + b, 0) : sum;
        const totalW = (useRatios ? contentW : sum) + g * (n - 1);
        const scale = Math.min(1, maxEdge / Math.max(totalW, targetH, 1));
        const width = Math.max(1, Math.round(totalW * scale));
        const height = Math.max(1, Math.round(targetH * scale));
        const net = (useRatios ? contentW : sum);
        let x = 0;
        const cells = parts.map((part, i) => {
            const cellW = useRatios ? (net * part) / sum : part;
            const drawW = useRatios ? Math.min(nativeWs[i], cellW) : cellW;
            const cell = {
                x: (x + (useRatios ? (cellW - drawW) / 2 : 0)) * scale,
                y: 0,
                width: drawW * scale,
                height: height,
            };
            x += cellW + g;
            return cell;
        });
        return { width, height, cells };
    }

    const targetW = Math.max(1, ...images.map((img) => img.naturalWidth || 1));
    const nativeHs = images.map((img) => {
        const w = img.naturalWidth || 1;
        const h = img.naturalHeight || 1;
        return Math.max(1, Math.round((h / w) * targetW));
    });
    const useRatios = Array.isArray(ratios) && ratios.length === n;
    const parts = useRatios ? normalizeRatios(ratios, n) : nativeHs;
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    const contentH = useRatios ? nativeHs.reduce((a, b) => a + b, 0) : sum;
    const totalH = (useRatios ? contentH : sum) + g * (n - 1);
    const scale = Math.min(1, maxEdge / Math.max(totalH, targetW, 1));
    const width = Math.max(1, Math.round(targetW * scale));
    const height = Math.max(1, Math.round(totalH * scale));
    const net = useRatios ? contentH : sum;
    let y = 0;
    const cells = parts.map((part, i) => {
        const cellH = useRatios ? (net * part) / sum : part;
        const drawH = useRatios ? Math.min(nativeHs[i], cellH) : cellH;
        const cell = {
            x: 0,
            y: (y + (useRatios ? (cellH - drawH) / 2 : 0)) * scale,
            width,
            height: drawH * scale,
        };
        y += cellH + g;
        return cell;
    });
    return { width, height, cells };
}

export function drawPuzzleImageInCell(
    ctx: CanvasRenderingContext2D,
    image: CanvasImageSource & PuzzleImageSize,
    piece: PuzzlePiece,
    cell: { x: number; y: number; width: number; height: number },
    style: PuzzleStyle,
) {
    const { x, y, width, height } = cell;
    if (width <= 0 || height <= 0) return;
    const srcW = image.naturalWidth || 1;
    const srcH = image.naturalHeight || 1;
    ctx.save();
    clipRoundedRect(ctx, x, y, width, height, style.borderRadius);
    const scale = piece.fit === 'contain' ? Math.min(width / srcW, height / srcH) : Math.max(width / srcW, height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    let dx: number;
    let dy: number;
    if (piece.fit === 'contain') {
        dx = (width - drawW) / 2;
        dy = (height - drawH) / 2;
    } else {
        dx = -Math.max(0, drawW - width) * clamp01(piece.offsetX, 0.5);
        dy = -Math.max(0, drawH - height) * clamp01(piece.offsetY, 0.5);
    }
    const zoom = clampPuzzleZoom(piece.zoom);
    if (zoom !== 1) {
        const ox = x + width * clamp01(piece.offsetX, 0.5);
        const oy = y + height * clamp01(piece.offsetY, 0.5);
        ctx.translate(ox, oy);
        ctx.scale(zoom, zoom);
        ctx.translate(-ox, -oy);
    }
    ctx.drawImage(image, x + dx, y + dy, drawW, drawH);
    if (style.borderWidth > 0) {
        ctx.strokeStyle = style.borderColor;
        ctx.lineWidth = style.borderWidth;
        const inset = style.borderWidth / 2;
        const radius = Math.max(0, style.borderRadius - inset);
        ctx.beginPath();
        strokeRoundedRect(ctx, x + inset, y + inset, width - style.borderWidth, height - style.borderWidth, radius);
        ctx.stroke();
    }
    ctx.restore();
}

export function paintPuzzleGrid(
    ctx: CanvasRenderingContext2D,
    images: Array<CanvasImageSource & PuzzleImageSize>,
    pieces: PuzzlePiece[],
    regions: PuzzleRegion[],
    style: PuzzleStyle,
    canvasW: number,
    canvasH: number,
) {
    ctx.fillStyle = style.backgroundColor || '#000000';
    ctx.fillRect(0, 0, canvasW, canvasH);
    const count = Math.min(images.length, pieces.length, regions.length);
    for (let i = 0; i < count; i++) {
        drawPuzzleImageInCell(ctx, images[i], pieces[i], puzzleCellRect(regions[i], canvasW, canvasH, style.gap), style);
    }
}

export function paintPuzzleConcat(
    ctx: CanvasRenderingContext2D,
    images: Array<CanvasImageSource & PuzzleImageSize>,
    direction: 'horizontal' | 'vertical',
    style: PuzzleStyle,
    ratios?: number[] | null,
    maxEdge = PUZZLE_EXPORT_MAX_EDGE,
): { width: number; height: number } {
    const layout = computeConcatLayout(images, direction, style.gap, ratios, maxEdge);
    if (style.gap > 0) {
        ctx.fillStyle = style.backgroundColor || '#000000';
        ctx.fillRect(0, 0, layout.width, layout.height);
    }
    for (let i = 0; i < images.length; i++) {
        const cell = layout.cells[i];
        if (!cell) continue;
        ctx.save();
        clipRoundedRect(ctx, cell.x, cell.y, cell.width, cell.height, style.borderRadius);
        ctx.drawImage(images[i], cell.x, cell.y, cell.width, cell.height);
        ctx.restore();
    }
    return { width: layout.width, height: layout.height };
}

function clamp01(value: unknown, fallback = 0.5): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(1, n));
}

function clampPuzzleZoom(value: unknown): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(PUZZLE_ZOOM_MIN, Math.min(PUZZLE_ZOOM_MAX, Math.round(n * 100) / 100));
}

function clipRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
) {
    ctx.beginPath();
    if (radius > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.clip();
}

function strokeRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
) {
    if (radius > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
}
