import type { HistoryItem } from '../../types';

export type MaterialTileRect = { left: number; top: number; width: number; height: number };

type MaterialDimensions = Pick<HistoryItem, 'type' | 'width' | 'height' | 'ratio' | 'mjRatio' | 'mjImages'>;

export function materialAspectRatio(item: MaterialDimensions): number {
    if (item.type === 'audio' || (item.mjImages?.length ?? 0) > 1) return 1;
    const width = Number(item.width);
    const height = Number(item.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) return width / height;
    const parts = (item.ratio || item.mjRatio || '').split(/[:/]/).map(Number);
    if (parts.length === 2 && parts.every(n => Number.isFinite(n) && n > 0)) return parts[0] / parts[1];
    return item.type === 'video' ? 16 / 9 : 1;
}

/** 素材浏览按原始顺序逐行排列，尾行从左侧连续填充，卡片仍包裹原图比例。 */
export function layoutMaterialRows(items: MaterialDimensions[], width: number, columnWidth: number, captionHeight = 32) {
    const gap = 8;
    const cols = Math.max(1, Math.floor((width + gap) / (columnWidth + gap)));
    const tileWidth = Math.max(1, (width - gap * (cols - 1)) / cols);
    let top = 0;
    let rowHeight = 0;
    const tiles: MaterialTileRect[] = items.map((item, index) => {
        const column = index % cols;
        if (column === 0 && index > 0) {
            top += rowHeight + gap;
            rowHeight = 0;
        }
        const height = tileWidth / materialAspectRatio(item) + captionHeight;
        rowHeight = Math.max(rowHeight, height);
        return { left: column * (tileWidth + gap), top, width: tileWidth, height };
    });
    return { tiles, height: top + rowHeight, cols };
}

/** 按最短列排布；仅计算位置，仍由现有卡片负责加载、选择和预览。 */
export function layoutMaterialWaterfall(
    items: MaterialDimensions[],
    width: number,
    { columnWidth = 160, captionHeight = 0, preserveAspectRatio = false, gap = 8 }: {
        columnWidth?: number;
        captionHeight?: number;
        preserveAspectRatio?: boolean;
        gap?: number;
    } = {},
) {
    const cols = Math.max(1, Math.floor((width + gap) / (columnWidth + gap)));
    const tileWidth = Math.max(1, (width - gap * (cols - 1)) / cols);
    const bottoms = Array<number>(cols).fill(0);
    const tiles: MaterialTileRect[] = items.map(item => {
        const column = bottoms.indexOf(Math.min(...bottoms));
        const ratio = materialAspectRatio(item);
        // 默认限制极长图的滚动高度；素材库可按真实比例包裹图片。
        const height = tileWidth / (preserveAspectRatio ? ratio : Math.min(3, Math.max(1 / 3, ratio))) + captionHeight;
        const tile = { left: column * (tileWidth + gap), top: bottoms[column], width: tileWidth, height };
        bottoms[column] += height + gap;
        return tile;
    });
    return { tiles, height: items.length ? Math.max(...bottoms) - gap : 0, cols };
}
