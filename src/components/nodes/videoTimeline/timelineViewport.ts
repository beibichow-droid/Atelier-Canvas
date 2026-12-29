/** Viewport culling + edge auto-scroll, adapted from jimeng-timeline-reverse. */

export const VIEWPORT_OVERSCAN_PIXELS = 160;
export const FILMSTRIP_TILE_WIDTH = 52;
export const MAX_FILMSTRIP_TILES = 63;
export const AUTO_SCROLL_EDGE_ZONE_PIXELS = 40;
export const AUTO_SCROLL_MAX_SPEED_PX = 300;
export const AUTO_SCROLL_ACTIVATE_DELAY_MS = 100;
export const PLAYBACK_UI_INTERVAL_MS = 50;

/** 画布卡片：约 60 秒刻度尺，给节点一个紧凑预览。 */
export const NODE_DEFAULT_PPS = 12;
export const NODE_MIN_PPS = 12;
export const NODE_MAX_PPS = 960;

/** 全屏工作区：即梦模块 73936 的缩放常量表。 */
export const WORKSPACE_DEFAULT_PPS = 21.4;
export const WORKSPACE_MIN_PPS = 14;
export const WORKSPACE_MAX_PPS = 180;
export const WORKSPACE_BUTTON_ZOOM_FACTOR = 1.1;

export function viewportTimeWindow(
    scrollLeft: number,
    viewportWidth: number,
    pixelsPerSecond: number,
    overscanPixels = VIEWPORT_OVERSCAN_PIXELS,
): { start: number; end: number } {
    const pps = Math.max(pixelsPerSecond, 1);
    const width = Math.max(0, viewportWidth);
    return {
        start: Math.max(0, (scrollLeft - overscanPixels) / pps),
        end: (scrollLeft + width + overscanPixels) / pps,
    };
}

export function rangesOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
    return startA < endB && endA > startB;
}

export function windowedItems<T>(
    items: T[],
    viewStart: number,
    viewEnd: number,
    rangeOf: (item: T) => { start: number; end: number },
): T[] {
    return items.filter((item) => {
        const range = rangeOf(item);
        return rangesOverlap(range.start, range.end, viewStart, viewEnd);
    });
}

export function windowedRulerTicks(
    duration: number,
    labelStep: number,
    minorStep: number,
    viewStart: number,
    viewEnd: number,
): Array<{ time: number; pct: number; major: boolean }> {
    if (!(duration > 0) || !(minorStep > 0)) return [];
    const first = Math.max(0, Math.floor(viewStart / minorStep) * minorStep);
    const last = Math.min(duration, Math.ceil(viewEnd / minorStep) * minorStep);
    const ticks: Array<{ time: number; pct: number; major: boolean }> = [];
    for (let time = first; time <= last + 1e-6; time += minorStep) {
        const pct = (time / duration) * 100;
        if (pct > 100) break;
        ticks.push({
            time,
            pct,
            major: Math.abs((time / labelStep) - Math.round(time / labelStep)) < 1e-6,
        });
    }
    return ticks;
}

export function windowedFilmstripTiles(input: {
    clipStart: number;
    clipDuration: number;
    viewStart: number;
    viewEnd: number;
    pixelsPerSecond: number;
    tileWidth?: number;
    sourceStart?: number;
    maxTiles?: number;
}): {
    startIndex: number;
    count: number;
    tileCount: number;
    displayTileWidth: number;
    offsetPixels: number;
} {
    const nativeTile = input.tileWidth ?? FILMSTRIP_TILE_WIDTH;
    const maxTiles = input.maxTiles ?? MAX_FILMSTRIP_TILES;
    const pps = Math.max(input.pixelsPerSecond, 1);
    const clipWidthPx = Math.max(1, input.clipDuration * pps);
    const offsetPixels = Math.max(0, (input.sourceStart ?? 0) * pps);
    const samplingSpanPx = offsetPixels + clipWidthPx;
    const viewWidthPx = Math.max(0, (input.viewEnd - input.viewStart) * pps);
    const samplingWidth = viewWidthPx > 0
        ? Math.min(samplingSpanPx, Math.max(clipWidthPx, 3 * viewWidthPx))
        : samplingSpanPx;
    const displayTileWidth = Math.max(nativeTile, samplingWidth / maxTiles);
    const tileCount = Math.max(1, Math.ceil(samplingSpanPx / displayTileWidth));
    const viewLeftInStrip = offsetPixels + (input.viewStart - input.clipStart) * pps;
    const viewRightInStrip = offsetPixels + (input.viewEnd - input.clipStart) * pps;
    const from = Math.max(0, viewLeftInStrip - viewWidthPx);
    const to = Math.min(samplingSpanPx, viewRightInStrip + viewWidthPx);
    const startIndex = Math.max(0, Math.min(tileCount, Math.floor(from / displayTileWidth)));
    const endIndex = Math.max(startIndex, Math.min(tileCount, Math.ceil(to / displayTileWidth)));
    return {
        startIndex,
        count: Math.max(0, endIndex - startIndex),
        tileCount,
        displayTileWidth,
        offsetPixels,
    };
}

/** Jimeng vertical leftover: overflow past the 40px edge / 3, signed scrollLeft delta. */
export function horizontalAutoScrollDelta(
    clientX: number,
    viewportRect: { left: number; right: number },
    edgeZonePixels = AUTO_SCROLL_EDGE_ZONE_PIXELS,
): number {
    if (clientX < viewportRect.left + edgeZonePixels) {
        return -Math.ceil((viewportRect.left + edgeZonePixels - clientX) / 3);
    }
    if (clientX > viewportRect.right - edgeZonePixels) {
        return Math.ceil((clientX - (viewportRect.right - edgeZonePixels)) / 3);
    }
    return 0;
}

/** Jimeng horizontal: 40px edge, ramp to 300 px/s. Sign is scrollLeft delta. */
export function horizontalAutoScrollSpeed(
    clientX: number,
    viewportRect: { left: number; right: number },
    edgeZonePixels = AUTO_SCROLL_EDGE_ZONE_PIXELS,
    maxSpeed = AUTO_SCROLL_MAX_SPEED_PX,
): number {
    if (clientX < viewportRect.left + edgeZonePixels) {
        const overflow = viewportRect.left + edgeZonePixels - clientX;
        return -Math.min(maxSpeed, (overflow / Math.max(edgeZonePixels, 1)) * maxSpeed);
    }
    if (clientX > viewportRect.right - edgeZonePixels) {
        const overflow = clientX - (viewportRect.right - edgeZonePixels);
        return Math.min(maxSpeed, (overflow / Math.max(edgeZonePixels, 1)) * maxSpeed);
    }
    return 0;
}

export function fitWorkspacePixelsPerSecond(
    durationSeconds: number,
    viewportWidth: number,
    addPadPixels = 64,
    min = WORKSPACE_MIN_PPS,
    max = WORKSPACE_MAX_PPS,
): number {
    if (!(durationSeconds > 0) || !(viewportWidth > addPadPixels)) return min;
    return Math.min(max, Math.max(min, (viewportWidth - addPadPixels) / durationSeconds));
}

/** Jimeng wheel unit: pixel / line / page. */
export function wheelZoomUnit(deltaMode: number): number {
    return deltaMode === 1 ? 0.05 : deltaMode === 2 ? 1 : 0.006;
}

/**
 * Jimeng: newPps = clamp(current × 2^(−deltaY × unit), min, max).
 * Double-clamp so a page-zoom from 21.4 lands on 14, not 10.7.
 */
export function nextWheelZoom(
    current: number,
    deltaY: number,
    min = WORKSPACE_MIN_PPS,
    max = WORKSPACE_MAX_PPS,
    deltaMode = 0,
): number {
    const clamped = Math.min(max, Math.max(min, current));
    if (!Number.isFinite(deltaY) || deltaY === 0) return clamped;
    return Math.min(max, Math.max(min, clamped * (2 ** (-deltaY * wheelZoomUnit(deltaMode)))));
}

export function applyButtonZoom(
    current: number,
    direction: 'in' | 'out',
    min = WORKSPACE_MIN_PPS,
    max = WORKSPACE_MAX_PPS,
    factor = WORKSPACE_BUTTON_ZOOM_FACTOR,
): number {
    const mul = direction === 'in' ? factor : 1 / factor;
    return Math.min(max, Math.max(min, current * mul));
}

/** 100% = default 21.4 px/s, not “actual size”. */
export function zoomPercent(pixelsPerSecond: number, defaultPixelsPerSecond = WORKSPACE_DEFAULT_PPS): number {
    if (!(defaultPixelsPerSecond > 0)) return 100;
    return Math.round(pixelsPerSecond / defaultPixelsPerSecond * 100);
}

export function shouldFollowPlayhead(
    playheadPixels: number,
    scrollLeft: number,
    viewportWidth: number,
    marginPixels = 24,
): boolean {
    return playheadPixels < scrollLeft + marginPixels
        || playheadPixels > scrollLeft + viewportWidth - marginPixels;
}
