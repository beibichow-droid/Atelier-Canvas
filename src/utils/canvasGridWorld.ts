/**
 * 画布网格视图层辅助（视口 SVG 世界锁，见 components/Canvas/CanvasWorldGrid）
 * - computeCanvasGridOpacity：zoom 有效时网格可见
 * - registerCanvasGridPanApplier / applyCanvasGridPan：平移热路径直写网格位移
 * - getCanvasGridDotColor：浅色 #91919a；深色白点 30%
 */

import {
    CANVAS_GRID_DOT_ALPHA_DARK,
    CANVAS_GRID_DOT_ALPHA_LIGHT,
    CANVAS_GRID_DOT_COLOR_DARK,
    CANVAS_GRID_DOT_COLOR_LIGHT,
} from '../config/canvasGrid';

function hexToRgb(hex: string): [number, number, number] {
    const n = hex.replace('#', '');
    return [
        parseInt(n.slice(0, 2), 16) / 255,
        parseInt(n.slice(2, 4), 16) / 255,
        parseInt(n.slice(4, 6), 16) / 255,
    ];
}

export function computeCanvasGridOpacity(zoom: number): number {
    return Number.isFinite(zoom) && zoom > 0 ? 1 : 0;
}

type CanvasGridPanApplier = (x: number, y: number) => void;
let canvasGridPanApplier: CanvasGridPanApplier | null = null;

/** 平移热路径直写网格原点，不走 React / pan-frame 广播 */
export function registerCanvasGridPanApplier(fn: CanvasGridPanApplier | null): void {
    canvasGridPanApplier = fn;
}

export function applyCanvasGridPan(x: number, y: number): void {
    canvasGridPanApplier?.(x, y);
}

export function getCanvasGridDotColor(isDark: boolean, opacity: number): [number, number, number, number] {
    const [r, g, b] = hexToRgb(isDark ? CANVAS_GRID_DOT_COLOR_DARK : CANVAS_GRID_DOT_COLOR_LIGHT);
    const themeAlpha = isDark ? CANVAS_GRID_DOT_ALPHA_DARK : CANVAS_GRID_DOT_ALPHA_LIGHT;
    const fade = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
    return [r, g, b, themeAlpha * fade];
}

export function getCanvasGridDotCssColor(isDark: boolean, opacity: number): string {
    const [r, g, b, a] = getCanvasGridDotColor(isDark, opacity);
    return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}
