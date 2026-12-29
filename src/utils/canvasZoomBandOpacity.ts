import { getTinyZoomThreshold } from '../config/performanceFeatures';

/** 与 GenImageVideo 等节点一致的缩放过渡带宽度（相对极小缩放阈值之上） */
export const CANVAS_ZOOM_UI_FADE_BAND = 0.18;

/**
 * 与 `zoom-oss-lod-tiny` 对齐：低于此缩放改用 `--float-scale` 反向补偿，
 * 不再把标题/工具条淡到 0。须与 canvas.ts getZoomClassName 的 0.25 保持一致。
 */
export const CANVAS_FLOAT_SCALE_CHROME_ZOOM = 0.25;

export function shouldUseCanvasFloatScaleChrome(zoom: number): boolean {
    return Number.isFinite(zoom) && zoom > 0 && zoom < CANVAS_FLOAT_SCALE_CHROME_ZOOM;
}

/**
 * 画布缩小时的节点外 chrome 透明度：1 为正常，0 为强缩小端（与 tinyZoomThreshold 对齐）。
 * 用于标题栏、工具条等；节点内图片/视频保持不透明，避免缩放时媒体淡出闪一下。
 * 进入 float-scale 档后返回 1。标题由 CSS 保持可见；计时/删除钮仍只在选中或悬停时显示。
 */
export function getCanvasZoomBandOpacity(zoom: number): number {
    const z = typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : 1;
    if (shouldUseCanvasFloatScaleChrome(z)) return 1;
    const z0 = getTinyZoomThreshold();
    const z1 = z0 + CANVAS_ZOOM_UI_FADE_BAND;
    if (z >= z1) return 1;
    if (z <= z0) return 0;
    return (z - z0) / (z1 - z0);
}
