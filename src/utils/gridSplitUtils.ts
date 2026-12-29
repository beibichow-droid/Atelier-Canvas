import type { CropRect } from './helpers';

export interface GridSplitLine {
    type: 'h' | 'v';
    /** 相对图片宽/高的 0–1 位置 */
    pos: number;
}

export interface GridSplitRect {
    row: number;
    col: number;
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface GridSplitPreset {
    rows: number;
    cols: number;
    label: string;
}

export const GRID_SPLIT_PRESETS: GridSplitPreset[] = [
    { rows: 1, cols: 2, label: '1×2' },
    { rows: 2, cols: 1, label: '2×1' },
    { rows: 2, cols: 2, label: '2×2' },
    { rows: 2, cols: 3, label: '2×3' },
    { rows: 3, cols: 2, label: '3×2' },
    { rows: 3, cols: 3, label: '3×3' },
];

export function clampGridLines(value: number): number {
    return Math.max(0, Math.min(20, Math.round(value)));
}

export function clampGridGap(value: number): number {
    return Math.max(0, Math.min(240, Math.round(value)));
}

/** 常规模式：按横/竖线数量等分，间隔从线两侧扣除 */
export function computeGridSplitRectsRegular(
    width: number,
    height: number,
    horizontalLines: number,
    verticalLines: number,
    gap: number,
): GridSplitRect[] {
    const rows = horizontalLines + 1;
    const cols = verticalLines + 1;
    const halfGap = gap / 2;
    const rects: GridSplitRect[] = [];
    for (let row = 0; row < rows; row++) {
        const topLine = (row * height) / rows;
        const bottomLine = ((row + 1) * height) / rows;
        const y1 = Math.round(row === 0 ? 0 : topLine + halfGap);
        const y2 = Math.round(row === rows - 1 ? height : bottomLine - halfGap);
        for (let col = 0; col < cols; col++) {
            const leftLine = (col * width) / cols;
            const rightLine = ((col + 1) * width) / cols;
            const x1 = Math.round(col === 0 ? 0 : leftLine + halfGap);
            const x2 = Math.round(col === cols - 1 ? width : rightLine - halfGap);
            if (x2 > x1 && y2 > y1) {
                rects.push({ row, col, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
            }
        }
    }
    return rects;
}

/** 自定义模式：按放置的切割线分割 */
export function computeGridSplitRectsCustom(
    width: number,
    height: number,
    lines: GridSplitLine[],
    gap: number,
): GridSplitRect[] {
    const halfGap = gap / 2;
    const rawH = [...new Set(lines.filter((l) => l.type === 'h').map((l) => l.pos * height))].sort(
        (a, b) => a - b,
    );
    const rawV = [...new Set(lines.filter((l) => l.type === 'v').map((l) => l.pos * width))].sort(
        (a, b) => a - b,
    );
    const hCuts = [0, ...rawH, height];
    const vCuts = [0, ...rawV, width];
    const rects: GridSplitRect[] = [];
    for (let row = 0; row < hCuts.length - 1; row++) {
        for (let col = 0; col < vCuts.length - 1; col++) {
            const y1 = Math.round(row === 0 ? hCuts[row] : hCuts[row] + halfGap);
            const y2 = Math.round(row === hCuts.length - 2 ? hCuts[row + 1] : hCuts[row + 1] - halfGap);
            const x1 = Math.round(col === 0 ? vCuts[col] : vCuts[col] + halfGap);
            const x2 = Math.round(col === vCuts.length - 2 ? vCuts[col + 1] : vCuts[col + 1] - halfGap);
            if (x2 > x1 && y2 > y1) {
                rects.push({ row, col, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
            }
        }
    }
    return rects;
}

export function gridSplitRectsToCropRects(rects: GridSplitRect[]): CropRect[] {
    return rects.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
}

export function countGridSplitOutput(
    customMode: boolean,
    horizontalLines: number,
    verticalLines: number,
    customLines: GridSplitLine[],
): number {
    if (customMode) {
        const h = customLines.filter((l) => l.type === 'h').length;
        const v = customLines.filter((l) => l.type === 'v').length;
        return Math.max(0, (h + 1) * (v + 1));
    }
    return (horizontalLines + 1) * (verticalLines + 1);
}
