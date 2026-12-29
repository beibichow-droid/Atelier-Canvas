export const AT_MENTION_DROPDOWN_WIDTH = 280;
export const AT_MENTION_DROPDOWN_MAX_HEIGHT = 340;

export type AtMentionDropdownPositionOptions = {
    /** 固定编辑器等场景下，将浮层限制在该边界内。 */
    boundaryRect?: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> | null;
    /** 底部 composer 优先向上展开，避免遮住输入区和操作栏。 */
    preferAbove?: boolean;
};

function isValidCaretAnchorRect(rect: DOMRect | null | undefined): rect is DOMRect {
    if (!rect) return false;
    const { left, top, width, height } = rect;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
    if (left === 0 && top === 0 && width === 0 && height === 0) return false;
    if (width === 0 && height === 0 && left < 2 && top < 2) return false;
    return true;
}

function clamp(n: number, min: number, max: number): number {
    return Math.max(min, Math.min(n, max));
}

/** @ 弹层锚点：水平贴在 @ 右侧；优先光标下方，空间不足则贴紧光标上方（按实际高度，避免悬空） */
export function computeAtMentionDropdownPosition(
    caretRect: DOMRect | null | undefined,
    fallbackRect: DOMRect | null | undefined,
    dropdownWidth = AT_MENTION_DROPDOWN_WIDTH,
    dropdownMaxHeight = AT_MENTION_DROPDOWN_MAX_HEIGHT,
    dropdownHeight?: number,
    options?: AtMentionDropdownPositionOptions,
): { left: number; top: number } {
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 720;
    const rect = isValidCaretAnchorRect(caretRect) ? caretRect : fallbackRect;
    const anchorTop = rect?.top ?? 120;
    const anchorBottom = rect?.bottom ?? anchorTop + (rect?.height || 18);
    const usedHeight = clamp(
        dropdownHeight && dropdownHeight > 0 ? dropdownHeight : dropdownMaxHeight,
        80,
        dropdownMaxHeight,
    );
    const boundary = options?.boundaryRect;
    const boundaryLeft = clamp(boundary?.left ?? 8, 8, Math.max(8, viewportW - 8));
    const boundaryTop = clamp(boundary?.top ?? 8, 8, Math.max(8, viewportH - 8));
    const boundaryRight = clamp(boundary?.right ?? viewportW - 8, boundaryLeft, viewportW - 8);
    const boundaryBottom = clamp(boundary?.bottom ?? viewportH - 8, boundaryTop, viewportH - 8);

    // 水平锚在 @ / 光标右侧
    const anchorRight = isValidCaretAnchorRect(caretRect)
        ? caretRect.right
        : (fallbackRect?.left ?? 24) + 12;
    const left = clamp(
        anchorRight + 4,
        boundaryLeft,
        Math.max(boundaryLeft, boundaryRight - dropdownWidth),
    );

    const spaceBelow = boundaryBottom - anchorBottom;
    const spaceAbove = anchorTop - boundaryTop;
    const gap = 6;
    let top: number;
    const shouldPlaceAbove = options?.preferAbove
        ? spaceAbove >= Math.min(96, usedHeight) || spaceAbove >= spaceBelow
        : spaceBelow < Math.min(160, usedHeight) && spaceBelow < spaceAbove;
    if (!shouldPlaceAbove) {
        top = anchorBottom + gap;
    } else {
        // 贴紧光标上方：用实际高度，避免按 maxHeight 上推后和下方 @ 脱节
        top = anchorTop - usedHeight - gap;
    }
    top = clamp(top, boundaryTop, Math.max(boundaryTop, boundaryBottom - usedHeight));

    return { left, top };
}

const TEXTAREA_MIRROR_STYLE_PROPS = [
    'boxSizing',
    'width',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'fontStyle',
    'fontVariant',
    'fontWeight',
    'fontStretch',
    'fontSize',
    'lineHeight',
    'fontFamily',
    'textAlign',
    'textTransform',
    'textIndent',
    'textDecoration',
    'letterSpacing',
    'wordSpacing',
    'whiteSpace',
    'wordWrap',
    'wordBreak',
] as const;

/** textarea 当前光标视口坐标（用于 Chat @ 弹层锚定在 @ 右侧） */
export function getTextareaCaretClientRect(textarea: HTMLTextAreaElement): DOMRect | null {
    if (typeof window === 'undefined' || typeof document === 'undefined') return null;
    const pos = textarea.selectionStart ?? 0;
    const style = window.getComputedStyle(textarea);
    const mirror = document.createElement('div');
    mirror.setAttribute('data-at-mention-textarea-caret', '1');
    const mirrorStyle = mirror.style;
    mirrorStyle.position = 'absolute';
    mirrorStyle.visibility = 'hidden';
    mirrorStyle.overflow = 'hidden';
    mirrorStyle.whiteSpace = 'pre-wrap';
    mirrorStyle.wordWrap = 'break-word';
    mirrorStyle.top = '0';
    mirrorStyle.left = '0';
    if (style.font) mirrorStyle.font = style.font;
    for (const prop of TEXTAREA_MIRROR_STYLE_PROPS) {
        const value = style[prop];
        if (typeof value === 'string' && value) mirrorStyle[prop] = value;
    }
    mirrorStyle.width = `${textarea.clientWidth}px`;

    const value = textarea.value;
    mirror.textContent = value.slice(0, pos);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);

    const taRect = textarea.getBoundingClientRect();
    const borderTop = parseFloat(style.borderTopWidth) || 0;
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const lineHeight = marker.offsetHeight || parseFloat(style.lineHeight) || 18;
    const top = taRect.top + borderTop + marker.offsetTop - textarea.scrollTop;
    const left = taRect.left + borderLeft + marker.offsetLeft - textarea.scrollLeft;
    mirror.remove();

    const rect = new DOMRect(left, top, 0, lineHeight);
    return isValidCaretAnchorRect(rect) ? rect : taRect;
}
