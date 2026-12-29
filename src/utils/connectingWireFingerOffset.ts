import { getAppliedCanvasRenderScale } from './canvasRenderScale';

/**
 * 从「+」/输入口拉出预览线时，`clientX/Y` 对应 CSS 光标 url(..., hotX, hotY) 的热点；
 * 若 `选择首尾帧时.ico` 的视觉指尖与热点不一致，在此用屏幕像素偏移把线端对齐指尖（正右、正下）。
 * 与 `index.css` 中 `url('/选择首尾帧时.ico') hotX hotY` 二选一微调即可。
 */
export const CONNECTING_WIRE_FINGER_OFFSET_SCREEN_PX = { x: 12, y: 12 } as const;

export function withWireFingerWorldOffset(
    worldX: number,
    worldY: number,
    zoom: number,
    canvasEl?: HTMLElement | null,
): { x: number; y: number } {
    const z = zoom > 0 ? zoom : 1;
    const s = getAppliedCanvasRenderScale(canvasEl);
    const screenToWorld = z * (s > 0 ? s : 1);
    const { x: ox, y: oy } = CONNECTING_WIRE_FINGER_OFFSET_SCREEN_PX;
    return {
        x: worldX + ox / screenToWorld,
        y: worldY + oy / screenToWorld,
    };
}
