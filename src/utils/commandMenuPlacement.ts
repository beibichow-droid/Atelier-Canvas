export const COMMAND_MENU_GUTTER = 12;

export type CommandMenuPlacement = {
    left: number;
    top: number;
    maxHeight: number;
    transformOrigin: string;
};

const clampMenuValue = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));

/**
 * qiaodomayi Aze：相对指针落点翻转/夹取，并把缩放原点钉在光标上。
 * 拉线松手菜单与空白右键创建菜单共用。
 */
export function clampCommandMenuToViewport({
    anchorX,
    anchorY,
    menuWidth,
    menuHeight,
    viewportWidth,
    viewportHeight,
    gutter = COMMAND_MENU_GUTTER,
}: {
    anchorX: number;
    anchorY: number;
    menuWidth: number;
    menuHeight: number;
    viewportWidth: number;
    viewportHeight: number;
    gutter?: number;
}): CommandMenuPlacement {
    const maxW = Math.max(0, viewportWidth - gutter * 2);
    const maxH = Math.max(0, viewportHeight - gutter * 2);
    const width = Math.min(menuWidth, maxW);
    const height = Math.min(menuHeight, maxH);
    const fitsRight = anchorX + width <= viewportWidth - gutter;
    const fitsLeft = anchorX - width >= gutter;
    const fitsBottom = anchorY + height <= viewportHeight - gutter;
    const fitsTop = anchorY - height >= gutter;
    const unclampedLeft = fitsRight ? anchorX : fitsLeft ? anchorX - width : anchorX;
    const unclampedTop = fitsBottom ? anchorY : fitsTop ? anchorY - height : anchorY;
    const left = clampMenuValue(unclampedLeft, gutter, viewportWidth - width - gutter);
    const top = clampMenuValue(unclampedTop, gutter, viewportHeight - height - gutter);
    const originX = clampMenuValue(anchorX - left, 0, width);
    const originY = clampMenuValue(anchorY - top, 0, height);
    return {
        left,
        top,
        maxHeight: maxH,
        transformOrigin: `${originX}px ${originY}px`,
    };
}
