import { clearDirectionBackground, directionCellRect } from '../eightDirections/eightDirections';
import type { ActionFrame, ActionPage } from './characterActions';

/** Keep enclosed costume colors; remove the connected key color and unmix its outer fringe. */
export function clearActionBackground(data: Uint8ClampedArray, width: number, height: number, rgb: number[]) {
    const isKey = (p: number) => data[p * 4 + 3] > 240 && rgb.every((value, c) => Math.abs(data[p * 4 + c] - value) <= 36);
    let hasKey = false;
    for (let x = 0; x < width && !hasKey; x++) hasKey = isKey(x) || isKey((height - 1) * width + x);
    for (let y = 0; y < height && !hasKey; y++) hasKey = isKey(y * width) || isKey(y * width + width - 1);
    if (!hasKey) return;
    clearDirectionBackground(data, width, height, rgb, 36);
    const channel = rgb.indexOf(Math.max(...rgb)), others = [0, 1, 2].filter(value => value !== channel);
    const keyChroma = rgb[channel] - Math.max(...others.map(value => rgb[value]));
    if (keyChroma < 96) return;
    const visited = new Uint8Array(width * height), queue: number[] = [];
    const visit = (p: number) => {
        if (visited[p]) return;
        visited[p] = 1;
        const offset = p * 4, base = Math.max(...others.map(value => data[offset + value]));
        const spill = Math.min(1, Math.max(0, (data[offset + channel] - base) / keyChroma));
        if (spill < .08) return;
        if (spill >= .9 || base <= 16 && data[offset + channel] - base > 32) {
            data[offset + 3] = 0; queue.push(p); return;
        }
        for (let c = 0; c < 3; c++) data[offset + c] = Math.max(0, Math.min(255, (data[offset + c] - spill * rgb[c]) / (1 - spill)));
        data[offset + 3] = Math.round(data[offset + 3] * (1 - spill));
        queue.push(p);
    };
    for (let p = 0; p < visited.length; p++) if (data[p * 4 + 3] && (
        p % width > 0 && !data[(p - 1) * 4 + 3] || p % width < width - 1 && !data[(p + 1) * 4 + 3] ||
        p >= width && !data[(p - width) * 4 + 3] || p < width * (height - 1) && !data[(p + width) * 4 + 3])) visit(p);
    for (let head = 0; head < queue.length; head++) {
        const p = queue[head];
        if (p % width) visit(p - 1); if (p % width < width - 1) visit(p + 1);
        if (p >= width) visit(p - width); if (p < width * (height - 1)) visit(p + width);
    }
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
function bands(values: Uint32Array, gap: number) {
    const result: { start: number; end: number }[] = [];
    for (let i = 0; i < values.length; i++) if (values[i]) {
        const last = result[result.length - 1];
        if (last && i - last.end <= gap) last.end = i;
        else result.push({ start: i, end: i });
    }
    return result;
}

/** Fit one shared lattice to empty bands, so moving limbs are never centered independently. */
export function actionSourceFrameRects(data: Uint8ClampedArray, width: number, height: number, page: ActionPage): ActionFrame[][] {
    const fallback = () => page.counts.map((count, direction) => Array.from({ length: count }, (_, frame) =>
        directionCellRect(width, height, (direction * page.blockRows + Math.floor(frame / page.columns)) * page.grid + frame % page.columns, page.grid)));
    const gap = Math.max(2, Math.round(width / page.grid * .06)), rows = new Uint32Array(height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 16) rows[y]++;
    const rowBands = bands(rows, gap), cells: { row: number; col: number; x: number; y: number; left: number; right: number; top: number; bottom: number }[] = [];
    for (const [row, band] of rowBands.entries()) {
        const columns = new Uint32Array(width);
        for (let y = band.start; y <= band.end; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 16) columns[x]++;
        const columnBands = bands(columns, gap);
        if (columnBands.length > page.columns) return fallback();
        columnBands.forEach((column, col) => cells.push({ row, col, x: (column.start + column.end) / 2, y: (band.start + band.end) / 2,
            left: column.start, right: column.end, top: band.start, bottom: band.end }));
    }
    if (cells.length !== page.counts.reduce((sum, count) => sum + count, 0)) return fallback();
    const horizontal = cells.flatMap((cell, index) => index && cells[index - 1].row === cell.row ? [cell.x - cells[index - 1].x] : []);
    const vertical = rowBands.slice(1).map((band, index) => (band.start + band.end - rowBands[index].start - rowBands[index].end) / 2);
    const cellWidth = horizontal.length ? median(horizontal) : width / page.grid;
    const cellHeight = vertical.length ? median(vertical) : cellWidth;
    const left = median(cells.map(cell => cell.x - cell.col * cellWidth)) - cellWidth / 2;
    const top = median(cells.map(cell => cell.y - cell.row * cellHeight)) - cellHeight / 2;
    const rects = cells.map(cell => ({ x: Math.round(left + cell.col * cellWidth), y: Math.round(top + cell.row * cellHeight), width: Math.round(cellWidth), height: Math.round(cellHeight) }));
    // Reject a guessed lattice that would cut through a subject or leave the image.
    if (rects.some((rect, i) => rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height ||
        cells[i].left <= rect.x || cells[i].right >= rect.x + rect.width - 1 || cells[i].top <= rect.y || cells[i].bottom >= rect.y + rect.height - 1)) return fallback();
    let index = 0;
    return page.counts.map(count => rects.slice(index, index += count));
}
