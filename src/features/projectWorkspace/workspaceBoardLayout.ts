import type { WorkspaceFile } from './workspaceFiles';

export type BoardFrame = {
    key: string;
    title: string;
    source: WorkspaceFile['source'];
    x: number; y: number; width: number; height: number;
    items: Array<{ file: WorkspaceFile; x: number; y: number; width: number; height: number }>;
};

/** 画板上每组的标题在虚线框外（上方），框内按真实比例等高排列。 */
export const BOARD_TITLE = 28;
const PAD = 16;
const GAP = 10;
const FRAME_GAP_X = 56;
const FRAME_GAP_Y = 40;
/** 框内一行的目标高度和最大内宽；整块画板按这个宽度换行摆放分组。 */
const ROW_HEIGHT = 120;
const MAX_INNER = 460;
const WORLD_WIDTH = 1700;
/** 文档没有图像比例，按竖版卡片处理。 */
export const DOCUMENT_RATIO = 0.8;

/**
 * 画布总览布局（Flova 画布模式）：分组 → 虚线框，框内素材按宽高比等高成行；
 * 分组像书架一样从左到右摆，放不下就换到下一排。纯函数，坐标是缩放前的世界坐标。
 */
export function layoutWorkspaceBoard(
    groups: ReadonlyArray<{ key: string; title: string; source: WorkspaceFile['source']; files: WorkspaceFile[] }>,
    ratioOf: (file: WorkspaceFile) => number = file => (file.kind === 'document' ? DOCUMENT_RATIO : 1),
): BoardFrame[] {
    const frames: BoardFrame[] = [];
    let cursorX = 0, cursorY = 0, shelfHeight = 0;
    for (const group of groups) {
        const ratios = group.files.map(file => ({ id: file.id, ratio: ratioOf(file) }));
        const natural = ratios.reduce((sum, item) => sum + item.ratio * ROW_HEIGHT, 0) + GAP * Math.max(0, ratios.length - 1);
        const inner = Math.max(ROW_HEIGHT * DOCUMENT_RATIO, Math.min(MAX_INNER, natural));
        const rows = justifyRows(ratios, inner, ROW_HEIGHT, GAP);
        const byId = new Map(group.files.map(file => [file.id, file]));
        const items: BoardFrame['items'] = [];
        let y = BOARD_TITLE + PAD, contentWidth = 0;
        for (const row of rows) {
            let x = PAD;
            for (const cell of row.items) {
                items.push({ file: byId.get(cell.id)!, x, y, width: cell.width, height: row.height });
                x += cell.width + GAP;
            }
            contentWidth = Math.max(contentWidth, x - GAP - PAD);
            y += row.height + GAP;
        }
        const width = Math.round(contentWidth + PAD * 2);
        const height = Math.round(y - GAP + PAD);
        if (cursorX > 0 && cursorX + width > WORLD_WIDTH) { cursorX = 0; cursorY += shelfHeight + FRAME_GAP_Y; shelfHeight = 0; }
        frames.push({ key: group.key, title: group.title, source: group.source, x: cursorX, y: cursorY, width, height, items });
        cursorX += width + FRAME_GAP_X;
        shelfHeight = Math.max(shelfHeight, height);
    }
    return frames;
}

export function boardBounds(frames: readonly BoardFrame[]): { width: number; height: number } {
    return {
        width: Math.max(0, ...frames.map(frame => frame.x + frame.width)),
        height: Math.max(0, ...frames.map(frame => frame.y + frame.height)),
    };
}

/** 让整块内容装进视口并居中，缩放夹在 0.2–1。 */
export function fitBoardView(bounds: { width: number; height: number }, viewport: { width: number; height: number }) {
    if (!bounds.width || !viewport.width) return { x: 0, y: 0, zoom: 1 };
    const zoom = Math.min(1, Math.max(0.2, Math.min((viewport.width - 80) / bounds.width, (viewport.height - 80) / bounds.height)));
    return { zoom, x: (viewport.width - bounds.width * zoom) / 2, y: Math.max(40, (viewport.height - bounds.height * zoom) / 2) };
}

export type JustifiedItem = { id: string; ratio: number };
export type JustifiedRow = { height: number; items: Array<{ id: string; width: number }> };

/**
 * 等高行排版（Flova 列表与瀑布流）：按宽高比依次放进一行，攒够宽度就把整行缩放到正好填满。
 * 最后一行不拉伸，保持目标行高，避免一两张图被放得很大。
 */
export function justifyRows(items: readonly JustifiedItem[], width: number, rowHeight: number, gap: number): JustifiedRow[] {
    if (width <= 0 || rowHeight <= 0) return [];
    const rows: JustifiedRow[] = [];
    let current: JustifiedItem[] = [];
    let sum = 0;
    const flush = (stretch: boolean) => {
        if (!current.length) return;
        const available = width - gap * (current.length - 1);
        const height = stretch ? Math.min(rowHeight * 1.6, available / sum) : Math.min(rowHeight, available / sum);
        rows.push({ height: Math.round(height), items: current.map(item => ({ id: item.id, width: Math.max(24, Math.floor(item.ratio * height)) })) });
        current = []; sum = 0;
    };
    for (const item of items) {
        current.push(item);
        sum += item.ratio;
        if (sum * rowHeight + gap * (current.length - 1) >= width) flush(true);
    }
    flush(false);
    return rows;
}
