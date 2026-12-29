/** Grid placement passed to each memoized history card. */
export interface HistoryCardGridLayout {
    row: number;
    col: number;
    cols: number;
    cardWidth: number;
    rowHeight: number;
    rowOffset: number;
    gap: number;
}

/** Compare every field that determines a card's absolute position and size. */
export function areHistoryCardGridLayoutsEqual(
    prev: HistoryCardGridLayout | undefined,
    next: HistoryCardGridLayout | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next) return false;
    return (
        prev.row === next.row &&
        prev.col === next.col &&
        prev.cols === next.cols &&
        prev.cardWidth === next.cardWidth &&
        prev.rowHeight === next.rowHeight &&
        prev.rowOffset === next.rowOffset &&
        prev.gap === next.gap
    );
}

/** Offsets are sorted. Find the first matching row without scanning the entire history each frame. */
export function getHistoryVisibleRows(offsets: readonly number[], heights: readonly number[], top: number, height: number, overscan: number) {
    const count = offsets.length;
    if (!count) return { visibleStartRow: 0, visibleEndRow: 0 };
    const first = (matches: (index: number) => boolean) => {
        let lo = 0, hi = count;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (matches(mid)) hi = mid;
            else lo = mid + 1;
        }
        return Math.min(lo, count - 1);
    };
    return {
        visibleStartRow: Math.max(0, first(i => offsets[i] + heights[i] >= top) - overscan),
        visibleEndRow: Math.min(count - 1, first(i => offsets[i] > top + height) + overscan),
    };
}
