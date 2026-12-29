/**
 * qiaodomayi 式能力查询：用 pointer / hover 能力切换交互，不按设备名分支。
 * 画布仍是左键拖动画布；触屏/笔走同一套手势，不套中键/右键平移。
 */

export const HOVERABLE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';

/** 是不是真·鼠标设备（有 hover + 精细指针）。触屏/笔为 false。 */
export function hoverablePointer(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(HOVERABLE_POINTER_QUERY).matches;
}

/** 触摸或笔。拉线/平移/捏合走触屏路径，不按 mouse 的 button 语义过滤。 */
export function isTouchLike(pointerType: string | undefined | null): boolean {
    return pointerType === 'touch' || pointerType === 'pen';
}

/** 只有鼠标才过滤非左/中键；触屏/笔的 button 语义不同，不过滤。 */
export function shouldAcceptCanvasPanButton(
    button: number,
    pointerType?: string | null,
): boolean {
    if (isTouchLike(pointerType)) return true;
    return button === 0 || button === 1;
}

/**
 * 触屏 pointerdown 已接管后，兼容 mousedown/mousemove 必须丢掉，
 * 否则会再开一套待定平移，并在 buttons=0 时立刻松手。
 */
export function shouldIgnoreCanvasMouseWhileTouchGesture(touchGestureActive: boolean): boolean {
    return touchGestureActive;
}

/** 离开画布时取消拉线/结束拖节点：只对真·鼠标生效。 */
export function shouldHonorCanvasStageMouseLeave(p: {
    hoverable: boolean;
    touchGestureActive: boolean;
}): boolean {
    if (p.touchGestureActive) return false;
    return p.hoverable;
}
