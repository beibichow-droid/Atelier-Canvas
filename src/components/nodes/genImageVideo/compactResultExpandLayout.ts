import { calcInputImageNodeDisplaySize } from '../../../utils/imageOptimizer';
import {
    calcCompactGenViewportDisplaySize,
    parseCompactGenViewportRatio,
    parsePreviewSizeLabel,
} from './utils/compactPreviewUtils';

/** changelog：多图按最多 4 列铺开，主图占最后一行最左槽，其余结果让位。 */
export const COMPACT_RESULT_EXPAND_GAP_PX = 56;
export const COMPACT_RESULT_EXPAND_MAX_COLUMNS = 4;
export const COMPACT_RESULT_FAN_MS = 480;

export type CompactResultCardSize = { width: number; height: number };

type CompactResultSizeSource = {
    previewActualSize?: unknown;
    previewSize?: unknown;
    recipe?: { settings?: Record<string, unknown> };
    width?: unknown;
    height?: unknown;
};

function fallbackCardSize(fallback?: CompactResultCardSize): CompactResultCardSize {
    return {
        width: Math.max(1, fallback?.width || 250),
        height: Math.max(1, fallback?.height || 250),
    };
}

/** 每张叠卡用自己的像素/比例包边，禁止跟当前主图外框。 */
export function compactResultDisplaySize(
    source: CompactResultSizeSource | undefined,
    fallback?: CompactResultCardSize,
): CompactResultCardSize {
    const rest = fallbackCardSize(fallback);
    if (!source) return rest;
    const pixels =
        parsePreviewSizeLabel(source.previewActualSize) ||
        parsePreviewSizeLabel(source.previewSize);
    if (pixels) return calcInputImageNodeDisplaySize(pixels.w, pixels.h);
    // 视频结果没有像素尺寸时，配方里的 ratio 常是默认 16:9，不可信；跟主视频外框
    if ((source as { mediaType?: unknown }).mediaType === 'video') return rest;
    const recipeSettings = source.recipe?.settings;
    const ratio =
        parseCompactGenViewportRatio(recipeSettings?.ratio) ||
        parseCompactGenViewportRatio(recipeSettings?.aspectRatio) ||
        parseCompactGenViewportRatio(recipeSettings?.gptImage2AspectRatio);
    if (ratio) return calcCompactGenViewportDisplaySize(ratio.w, ratio.h);
    const w = Number(source.width);
    const h = Number(source.height);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
        return { width: w, height: h };
    }
    return rest;
}

export function compactResultBackSizes(
    entries: Array<CompactResultSizeSource | undefined>,
    activeIndex: number,
    fallback?: CompactResultCardSize,
    max = 3,
): CompactResultCardSize[] {
    if (entries.length <= 1) return [];
    const safeActive = Math.min(Math.max(0, activeIndex), entries.length - 1);
    const rest = fallbackCardSize(fallback);
    return entries
        .filter((_, index) => index !== safeActive)
        .slice(-max)
        .map((entry) => compactResultDisplaySize(entry, rest));
}

/** 收起叠层：与旧版装饰背板同一落点，展开时由此飞向宫格。 */
export function compactResultStackPose(depth: number): {
    x: number;
    y: number;
    rotate: number;
    scale: number;
    opacity: number;
} {
    const d = Math.max(1, depth);
    return {
        x: d * 10,
        y: 0,
        rotate: d * 5,
        scale: 1,
        opacity: 1 - d * 0.22,
    };
}

export function compactResultExpandGridSize(
    totalCount: number,
    width: number,
    height: number,
    gap = COMPACT_RESULT_EXPAND_GAP_PX,
): { columns: number; rows: number; width: number; height: number } {
    const count = Math.max(1, totalCount);
    const columns = Math.min(count, COMPACT_RESULT_EXPAND_MAX_COLUMNS);
    const rows = Math.ceil(count / columns);
    return {
        columns,
        rows,
        width: columns * width + Math.max(0, columns - 1) * gap,
        height: rows * height + Math.max(0, rows - 1) * gap,
    };
}

/** 另存节点落在展开宫格右侧空位；该格已被占用则继续往右让开。 */
export function compactResultApplyPlacement(
    source: { id?: string; x: number; y: number; width: number; height: number },
    resultCount: number,
    existingNodes: readonly { id?: string; x: number; y: number; width?: number; height?: number }[] = [],
    gap = COMPACT_RESULT_EXPAND_GAP_PX,
    copySize?: CompactResultCardSize,
): { x: number; y: number } {
    const sourceW = Math.max(1, source.width || 260);
    const sourceH = Math.max(1, source.height || 260);
    const cardW = Math.max(1, copySize?.width || sourceW);
    const cardH = Math.max(1, copySize?.height || sourceH);
    const grid = compactResultExpandGridSize(Math.max(1, resultCount), sourceW, sourceH, gap);
    const y = source.y;
    let x = source.x + grid.width + gap;
    const others = existingNodes.filter((node) => node.id && node.id !== source.id);
    const overlaps = (nx: number, ny: number) =>
        others.some((node) => {
            const nw = Math.max(0, node.width || 0);
            const nh = Math.max(0, node.height || 0);
            return nx < node.x + nw && nx + cardW > node.x && ny < node.y + nh && ny + cardH > node.y;
        });
    for (let step = 0; step < 24 && overlaps(x, y); step += 1) {
        x += cardW + gap;
    }
    return { x, y };
}

export function compactResultExpandRect(
    altIndex: number,
    totalCount: number,
    width: number,
    height: number,
    gap = COMPACT_RESULT_EXPAND_GAP_PX,
): { x: number; y: number } {
    const cards = compactResultExpandCards(
        Array.from({ length: Math.max(0, totalCount - 1) }, () => ({ width, height })),
        totalCount,
        { width, height },
        gap,
    );
    const card = cards[altIndex];
    return { x: card?.x || 0, y: card?.y || 0 };
}

/** 展开宫格按每张自己的包边摆，主图仍占最后一行最左。 */
export function compactResultExpandCards(
    altSizes: CompactResultCardSize[],
    totalCount: number,
    primarySize: CompactResultCardSize,
    gap = COMPACT_RESULT_EXPAND_GAP_PX,
): Array<{ x: number; y: number; width: number; height: number }> {
    const count = Math.max(1, totalCount);
    const columns = Math.min(count, COMPACT_RESULT_EXPAND_MAX_COLUMNS);
    const rows = Math.ceil(count / columns);
    const rootSlot = (rows - 1) * columns;
    const primary = fallbackCardSize(primarySize);
    const slotSizes: CompactResultCardSize[] = [];
    let altIndex = 0;
    for (let slot = 0; slot < count; slot += 1) {
        slotSizes.push(slot === rootSlot ? primary : fallbackCardSize(altSizes[altIndex++] || primary));
    }
    const rowHeight = Array.from({ length: rows }, () => 0);
    for (let slot = 0; slot < count; slot += 1) {
        const row = Math.floor(slot / columns);
        rowHeight[row] = Math.max(rowHeight[row], slotSizes[slot].height);
    }
    const rowY = Array.from({ length: rows }, () => 0);
    for (let row = rows - 2; row >= 0; row -= 1) {
        rowY[row] = rowY[row + 1] - rowHeight[row] - gap;
    }
    const placed: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (let row = 0; row < rows; row += 1) {
        let x = 0;
        for (let column = 0; column < columns; column += 1) {
            const slot = row * columns + column;
            if (slot >= count) break;
            const size = slotSizes[slot];
            if (slot !== rootSlot) {
                placed.push({ x, y: rowY[row], width: size.width, height: size.height });
            }
            x += size.width + gap;
        }
    }
    return placed;
}

export function isCompactResultsExpanded(settings: Record<string, unknown> | undefined): boolean {
    return settings?.compactResultsExpanded === true;
}

/** 多结果叠卡或展开宫格会溢出卡片外沿，未选中也要露出来。 */
export function shouldRevealCompactResultOverflow(
    resultCount: number,
    expanded = false,
): boolean {
    return expanded || resultCount > 1;
}

/** 轻壳只看数组长度，禁止走 getCompactGenResultEntries 整表规范化。 */
export function peekCompactResultCount(settings: Record<string, unknown> | undefined): number {
    if (!settings) return 0;
    const versions = settings.generationVersions;
    if (Array.isArray(versions) && versions.length > 0) return versions.length;
    for (const key of ['mjImages', 'previewMjImages', 'batchImages'] as const) {
        const list = settings[key];
        if (Array.isArray(list) && list.length > 0) return list.length;
    }
    return 0;
}

/** 轻壳装饰背板张数：0–3。展开宫格时不画；拖动可 ignoreExpanded 改回装饰叠卡。 */
export function peekLightShellStackBacks(
    settings: Record<string, unknown> | undefined,
    options?: { ignoreExpanded?: boolean },
): number {
    return peekLightShellStackBackSizes(settings, undefined, options).length;
}

function peekCompactResultSizeSources(
    settings: Record<string, unknown> | undefined,
): CompactResultSizeSource[] {
    if (!settings) return [];
    const versions = settings.generationVersions;
    if (Array.isArray(versions) && versions.length > 0) {
        return versions.filter((item): item is CompactResultSizeSource => Boolean(item) && typeof item === 'object');
    }
    const count = peekCompactResultCount(settings);
    if (count <= 0) return [];
    return Array.from({ length: count }, () => ({
        previewActualSize: settings.previewActualSize,
        previewSize: settings.previewSize,
    }));
}

/** 轻壳背板按各张自己的包边画，缺尺寸才回退当前节点。 */
export function peekLightShellStackBackSizes(
    settings: Record<string, unknown> | undefined,
    fallback?: CompactResultCardSize,
    options?: { ignoreExpanded?: boolean },
): CompactResultCardSize[] {
    if (!options?.ignoreExpanded && isCompactResultsExpanded(settings)) return [];
    const sources = peekCompactResultSizeSources(settings);
    if (sources.length <= 1) return [];
    const active = Math.min(
        Math.max(0, Number(settings?.activeGenerationVersionIndex ?? sources.length - 1)),
        sources.length - 1,
    );
    return compactResultBackSizes(sources, active, fallback);
}
