/** 屏幕像素 → 元素未缩放本地坐标。画布 zoom 走 canvas-world 的 CSS scale，getBoundingClientRect 已含缩放。 */

export function screenDeltaToLocalX(
    screenDelta: number,
    screenWidth: number,
    localWidth: number,
): number {
    if (!(screenWidth > 0) || !(localWidth > 0)) return screenDelta;
    return screenDelta * (localWidth / screenWidth);
}

export function cssScaleX(el: HTMLElement, rect?: DOMRectReadOnly): number {
    const box = rect ?? el.getBoundingClientRect();
    const localWidth = el.offsetWidth;
    if (!(box.width > 0) || !(localWidth > 0)) return 1;
    return box.width / localWidth;
}

export function localXFromClientX(el: HTMLElement, clientX: number): number {
    const rect = el.getBoundingClientRect();
    return screenDeltaToLocalX(clientX - rect.left, rect.width, el.offsetWidth);
}

export function localDeltaFromClientX(el: HTMLElement, clientDeltaX: number): number {
    return clientDeltaX / Math.max(cssScaleX(el), 0.0001);
}
