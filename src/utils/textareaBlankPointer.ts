/**
 * Agent 等 textarea：判断指针是否落在「文字下方的空白」，
 * 空白处按下后拖动应拖节点，单击才进入文字编辑。
 */

export const AGENT_BODY_TEXTAREA_SELECTOR = 'textarea[data-agent-body-textarea]';

const RESIZE_HANDLE_PX = 16;
const LAST_LINE_SLACK_PX = 4;
const SCROLLBAR_MIN_PX = 4;

const TEXTAREA_MIRROR_PROPS = [
    'direction',
    'boxSizing',
    'overflowX',
    'overflowY',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'borderStyle',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'fontStyle',
    'fontVariant',
    'fontWeight',
    'fontSize',
    'fontFamily',
    'lineHeight',
    'textAlign',
    'textTransform',
    'textIndent',
    'textDecoration',
    'letterSpacing',
    'wordSpacing',
    'tabSize',
    'MozTabSize',
    'whiteSpace',
    'wordWrap',
    'overflowWrap',
    'wordBreak',
] as const;

/** 空白命中所需的布局快照（便于 Node 单测，不依赖 jsdom） */
export type TextareaBlankHitLayout = {
    clientX: number;
    clientY: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
    value: string;
    resize: string;
    offsetWidth: number;
    clientWidth: number;
    borderRight: number;
    borderTop: number;
    paddingTop: number;
    scrollTop: number;
    /** 文末字符相对内容区顶部；空内容时忽略 */
    lastCharContentTop: number;
    lineHeight: number;
};

function isOnNativeResizeHandle(layout: TextareaBlankHitLayout): boolean {
    const { resize, clientX, clientY, right, bottom } = layout;
    if (resize !== 'both' && resize !== 'vertical' && resize !== 'horizontal') return false;
    return clientX >= right - RESIZE_HANDLE_PX && clientY >= bottom - RESIZE_HANDLE_PX;
}

function isOnScrollbar(layout: TextareaBlankHitLayout): boolean {
    const sbw = layout.offsetWidth - layout.clientWidth;
    if (sbw <= SCROLLBAR_MIN_PX) return false;
    return layout.clientX >= layout.right - layout.borderRight - sbw;
}

/**
 * 指针是否落在 textarea 文字下方（或完全空内容）的空白区。
 * 点在文字行上、缩放角、滚动条时返回 false，保留划选/编辑。
 */
export function isTextareaBlankHit(layout: TextareaBlankHitLayout): boolean {
    const { clientX, clientY, left, top, right, bottom, value } = layout;
    if (clientX < left || clientX > right || clientY < top || clientY > bottom) {
        return false;
    }
    if (isOnNativeResizeHandle(layout)) return false;
    if (isOnScrollbar(layout)) return false;
    if (!value) return true;
    const textBottom =
        top + layout.borderTop + layout.paddingTop + layout.lastCharContentTop - layout.scrollTop + layout.lineHeight;
    return clientY > textBottom + LAST_LINE_SLACK_PX;
}

function getApproxLineHeightPx(textarea: HTMLTextAreaElement): number {
    const win = textarea.ownerDocument.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const fontSize = parseFloat(style.fontSize) || 16;
    const raw = parseFloat(style.lineHeight);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return fontSize * 1.5;
}

/** 末字符相对内容区顶部的偏移（与 caret 镜像测量同一思路，只测文末一行） */
function measureLastCharContentTop(textarea: HTMLTextAreaElement): number {
    const doc = textarea.ownerDocument;
    const win = doc.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const div = doc.createElement('div');
    TEXTAREA_MIRROR_PROPS.forEach((prop) => {
        const v = style[prop as keyof CSSStyleDeclaration];
        if (typeof v === 'string' && v) {
            const cssName = prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
            div.style.setProperty(cssName, v);
        }
    });
    div.style.position = 'absolute';
    div.style.visibility = 'hidden';
    div.style.overflow = 'hidden';
    div.style.whiteSpace = 'pre-wrap';
    div.style.wordWrap = 'break-word';
    div.style.width = `${textarea.offsetWidth}px`;
    div.textContent = textarea.value;
    const span = doc.createElement('span');
    span.textContent = '.';
    div.appendChild(span);
    doc.body.appendChild(div);
    const top = span.offsetTop;
    doc.body.removeChild(div);
    return top;
}

function readTextareaBlankHitLayout(
    textarea: HTMLTextAreaElement,
    clientX: number,
    clientY: number
): TextareaBlankHitLayout {
    const win = textarea.ownerDocument.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const rect = textarea.getBoundingClientRect();
    const value = textarea.value;
    let lastCharContentTop = 0;
    if (value) {
        try {
            lastCharContentTop = measureLastCharContentTop(textarea);
        } catch {
            // 测不到文末时不要把文字行当成空白
            lastCharContentTop = Number.POSITIVE_INFINITY;
        }
    }
    return {
        clientX,
        clientY,
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        value,
        resize: style.resize || 'none',
        offsetWidth: textarea.offsetWidth,
        clientWidth: textarea.clientWidth,
        borderRight: parseFloat(style.borderRightWidth) || 0,
        borderTop: parseFloat(style.borderTopWidth) || 0,
        paddingTop: parseFloat(style.paddingTop) || 0,
        scrollTop: textarea.scrollTop,
        lastCharContentTop,
        lineHeight: getApproxLineHeightPx(textarea),
    };
}

export function isTextareaPointerInBlankSpace(
    textarea: HTMLTextAreaElement,
    clientX: number,
    clientY: number
): boolean {
    return isTextareaBlankHit(readTextareaBlankHitLayout(textarea, clientX, clientY));
}

/** Agent 正文 textarea（元提示词 / 用户需求 / 输出）且点在空白时返回该元素 */
export function resolveAgentBodyBlankTextarea(
    target: EventTarget | null,
    nodeType: string,
    clientX: number,
    clientY: number
): HTMLTextAreaElement | null {
    if (nodeType !== 'custom-agent' || target == null) return null;
    if (typeof Element === 'undefined' || !(target instanceof Element)) return null;
    const ta = target.closest(AGENT_BODY_TEXTAREA_SELECTOR);
    if (!(ta instanceof HTMLTextAreaElement)) return null;
    return isTextareaPointerInBlankSpace(ta, clientX, clientY) ? ta : null;
}
