/**
 * 视觉点阵对齐 qiaodomayi / XYFlow `<Background>` 默认：gap=20，size=1（圆点半径 0.5）。
 * 吸附网格是另一套：qiaodomayi `snapGrid = [15, 15]`，见 CANVAS_SNAP_GRID_SIZE。
 */
export const CANVAS_GRID_SPACING_DEFAULT = 20;
export const CANVAS_GRID_SPACING_MIN = 8;
export const CANVAS_GRID_SPACING_MAX = 80;

export const CANVAS_GRID_DOT_SIZE_DEFAULT = 0.5;
export const CANVAS_GRID_DOT_SIZE_MIN = 0.5;
export const CANVAS_GRID_DOT_SIZE_MAX = 6;

/** qiaodomayi `jQe = [15, 15]`：吸附网格步长（世界 px）；视觉点阵仍用 20 */
export const CANVAS_SNAP_GRID_SIZE = 15;

/** 浅色仍用 XYFlow 默认点色。深色白点 30%：`color="rgba(255,255,255,0.3)"` */
export const CANVAS_GRID_DOT_COLOR_LIGHT = '#91919a';
export const CANVAS_GRID_DOT_COLOR_DARK = '#ffffff';
export const CANVAS_GRID_DOT_ALPHA_LIGHT = 1;
export const CANVAS_GRID_DOT_ALPHA_DARK = 0.3;

export function clampCanvasGridSpacing(value: number): number {
    if (!Number.isFinite(value)) return CANVAS_GRID_SPACING_DEFAULT;
    const rounded = Math.round(value);
    return Math.max(CANVAS_GRID_SPACING_MIN, Math.min(CANVAS_GRID_SPACING_MAX, rounded));
}

export function clampCanvasGridDotSize(value: number): number {
    if (!Number.isFinite(value)) return CANVAS_GRID_DOT_SIZE_DEFAULT;
    return Math.max(CANVAS_GRID_DOT_SIZE_MIN, Math.min(CANVAS_GRID_DOT_SIZE_MAX, value));
}

export function formatCanvasGridSpacingLabel(spacing: number): string {
    return `${clampCanvasGridSpacing(spacing)}px`;
}

export function formatCanvasGridDotSizeLabel(dotSize: number): string {
    const clamped = clampCanvasGridDotSize(dotSize);
    return `${Number(clamped.toFixed(2))}px`;
}
