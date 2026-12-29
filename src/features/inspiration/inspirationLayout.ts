/** 初始每页数量，窗口尚未量到之前用。 */
export const INSPIRATION_PAGE_SIZE = 30;
/** 单页上限，避免大屏一次挂太多预览。 */
export const INSPIRATION_PAGE_MAX = 60;
/** 剩余高度达到一行的这个比例时，再塞一行（卡片略缩小铺满）。 */
export const INSPIRATION_FILL_ROW = 0.28;

export function inspirationPageFit({
    viewportHeight, paddingY, gap, cardHeight, columns, maxItems = INSPIRATION_PAGE_MAX,
}: {
    viewportHeight: number;
    paddingY: number;
    gap: number;
    cardHeight: number;
    columns: number;
    maxItems?: number;
}): { rows: number; pageSize: number } {
    const cols = Math.max(1, Math.floor(columns) || 1);
    const rowGap = Math.max(0, gap);
    const card = Math.max(1, cardHeight);
    const available = Math.max(card, viewportHeight - Math.max(0, paddingY));
    const ratio = (available + rowGap) / (card + rowGap);
    const leftover = ratio - Math.floor(ratio);
    let rows = Math.max(1, leftover >= INSPIRATION_FILL_ROW ? Math.ceil(ratio - 1e-6) : Math.floor(ratio + 1e-6));
    rows = Math.min(rows, Math.max(1, Math.floor(Math.max(cols, maxItems) / cols)));
    return { rows, pageSize: rows * cols };
}
