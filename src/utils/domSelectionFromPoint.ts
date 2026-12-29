/**
 * 根据视口坐标放置 caret，避免「进入编辑态」时光标被强制落到文本末尾。
 */

import { extractGenNodePromptFromContentEditable } from './genNodePromptContentEditable';
import {
    getCursorOffsetInGenPromptEditable,
    setCursorToOffsetInEditable,
} from './promptEditableCursor';

function clamp(n: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, n));
}

/** 生图/视频提示词内不可编辑的内联节点（素材标记等） */
function isNonEditableInlineInGenPrompt(el: HTMLElement, root: HTMLElement): boolean {
    if (!root.contains(el) || el === root) return false;
    if (el.getAttribute('contenteditable') === 'false') return true;
    return (
        el.hasAttribute('data-video') ||
        el.hasAttribute('data-element') ||
        el.hasAttribute('data-image') ||
        el.hasAttribute('data-tag') ||
        el.hasAttribute('data-prompt-ref') ||
        el.hasAttribute('data-magic-item') ||
        el.hasAttribute('data-smart-edit-protocol')
    );
}

/** 落点落在不可编辑子节点上时，按水平位置改到该节点前/后 */
function adjustRangeAwayFromNonEditable(
    range: Range,
    root: HTMLElement,
    clientX: number
): Range {
    let el: HTMLElement | null =
        range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement;
    while (el && el !== root) {
        if (isNonEditableInlineInGenPrompt(el, root)) {
            const rect = el.getBoundingClientRect();
            const placeBefore = clientX < rect.left + rect.width / 2;
            const next = range.cloneRange();
            if (placeBefore) next.setStartBefore(el);
            else next.setStartAfter(el);
            next.collapse(true);
            return next;
        }
        el = el.parentElement;
    }
    return range;
}

function applyRangeToSelection(root: HTMLElement, range: Range, clientX: number): boolean {
    const win = root.ownerDocument.defaultView;
    const sel = win?.getSelection();
    if (!sel) return false;
    const adjusted = adjustRangeAwayFromNonEditable(range, root, clientX);
    if (!root.contains(adjusted.startContainer) || !root.isConnected || !adjusted.startContainer.isConnected) return false;
    try {
        sel.removeAllRanges();
        sel.addRange(adjusted);
        return true;
    } catch {
        return false;
    }
}

/** 读取某纯文本偏移处 caret 的视口矩形（用于点击落点探测）；放置失败则返回 null */
function getCaretRectAtPlainOffset(root: HTMLElement, offset: number): DOMRect | null {
    setCursorToOffsetInEditable(root, offset);
    const actual = getCursorOffsetInGenPromptEditable(root);
    // 放置失败或严重偏移时，旧选区矩形会污染二分，导致长文落到文末
    if (Math.abs(actual - offset) > 2) return null;
    const sel = root.ownerDocument.defaultView?.getSelection();
    if (!sel?.rangeCount) return null;
    const rects = sel.getRangeAt(0).getClientRects();
    const rect = rects.length > 0 ? rects[0] : sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0 && rect.left === 0 && rect.top === 0)) {
        return null;
    }
    return rect;
}

/**
 * 按纯文本偏移二分 + 邻域扫描，将光标对齐到点击坐标（caretRangeFromPoint 失败时的兜底）。
 */
function placeGenPromptCaretByPlainTextProbe(
    root: HTMLElement,
    clientX: number,
    clientY: number
): boolean {
    const plain = extractGenNodePromptFromContentEditable(root);
    const len = plain.length;
    if (len === 0) {
        setCursorToOffsetInEditable(root, 0);
        return true;
    }

    let lo = 0;
    let hi = len;
    let probed = 0;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const rect = getCaretRectAtPlainOffset(root, mid);
        if (!rect) break;
        probed += 1;
        const midY = rect.top + rect.height / 2;
        if (midY < clientY) lo = mid + 1;
        else hi = mid;
    }

    // 探测样本不足时不要瞎落到 lo/len，交给调用方保留原选区
    if (probed === 0) return false;

    const candidates = new Set<number>();
    for (const o of [lo - 1, lo, lo + 1, lo + 2]) {
        if (o >= 0 && o <= len) candidates.add(o);
    }

    let bestOffset = clamp(lo, 0, len);
    let bestScore = Infinity;
    let scored = 0;
    for (const offset of candidates) {
        const rect = getCaretRectAtPlainOffset(root, offset);
        if (!rect) continue;
        scored += 1;
        const cx = rect.left;
        const cy = rect.top + rect.height / 2;
        const score = Math.abs(cy - clientY) * 1000 + Math.abs(cx - clientX);
        if (score < bestScore) {
            bestScore = score;
            bestOffset = offset;
        }
    }

    if (scored === 0) return false;
    setCursorToOffsetInEditable(root, bestOffset);
    return Math.abs(getCursorOffsetInGenPromptEditable(root) - bestOffset) <= 2;
}

/**
 * contentEditable 根节点：用 caretRangeFromPoint / caretPositionFromPoint 对齐点击位置。
 */
export function tryPlaceCaretInContentEditableRoot(root: HTMLElement, clientX: number, clientY: number): boolean {
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    if (!win) return false;

    const r = doc.caretRangeFromPoint?.(clientX, clientY);
    if (r && root.contains(r.startContainer)) {
        return applyRangeToSelection(root, r, clientX);
    }

    type DocWithCaretPos = Document & {
        caretPositionFromPoint?: (
            x: number,
            y: number
        ) => { offsetNode: Node; offset: number } | null;
    };
    const cp = (doc as DocWithCaretPos).caretPositionFromPoint?.(clientX, clientY);
    if (!cp?.offsetNode) return false;
    if (!root.contains(cp.offsetNode)) return false;

    const range = doc.createRange();
    try {
        const maxOffset =
            cp.offsetNode.nodeType === Node.TEXT_NODE
                ? (cp.offsetNode as Text).length
                : (cp.offsetNode as HTMLElement).childNodes.length;
        const safe = clamp(cp.offset, 0, maxOffset);
        range.setStart(cp.offsetNode, safe);
        range.collapse(true);
        return applyRangeToSelection(root, range, clientX);
    } catch {
        return false;
    }
}

/**
 * 生图/视频节点提示词 contentEditable：按鼠标点击位置放置光标（优先浏览器落点，失败则纯文本探测）。
 */
export function tryPlaceCaretInGenPromptEditableFromPoint(
    root: HTMLElement,
    clientX: number,
    clientY: number
): boolean {
    if (tryPlaceCaretInContentEditableRoot(root, clientX, clientY)) {
        return true;
    }
    return placeGenPromptCaretByPlainTextProbe(root, clientX, clientY);
}

/** textarea 镜像测量样式（与 textarea-caret-position 一致） */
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

/** 双击瞬间锁定的内容区坐标（避免拖节点后布局变化导致 getBoundingClientRect 漂移） */
export type TextareaCaretAnchor = {
    contentX: number;
    contentY: number;
    scrollTop: number;
    scrollLeft: number;
};

/**
 * 在 mousedown / dblclick 当下立即采样：把视口坐标换成 textarea 内容区坐标。
 */
export function captureTextareaCaretAnchor(
    textarea: HTMLTextAreaElement,
    clientX: number,
    clientY: number
): TextareaCaretAnchor {
    const win = textarea.ownerDocument.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const rect = textarea.getBoundingClientRect();
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const borderTop = parseFloat(style.borderTopWidth) || 0;
    const paddingLeft = parseFloat(style.paddingLeft) || 0;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    return {
        contentX: clientX - rect.left - borderLeft - paddingLeft + textarea.scrollLeft,
        contentY: clientY - rect.top - borderTop - paddingTop + textarea.scrollTop,
        scrollTop: textarea.scrollTop,
        scrollLeft: textarea.scrollLeft,
    };
}

function measureTextareaCaretContentOffset(
    textarea: HTMLTextAreaElement,
    position: number
): { top: number; left: number } {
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

    const content = textarea.value.substring(0, position);
    div.textContent = content;
    const span = doc.createElement('span');
    span.textContent = textarea.value.substring(position) || '.';
    div.appendChild(span);

    doc.body.appendChild(div);
    const top = span.offsetTop;
    const left = span.offsetLeft;
    doc.body.removeChild(div);
    return { top, left };
}

function findTextareaIndexFromContentPoint(
    textarea: HTMLTextAreaElement,
    contentX: number,
    contentY: number
): number {
    const value = textarea.value;
    if (!value) return 0;

    let low = 0;
    let high = value.length;
    let best = 0;
    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const { top, left } = measureTextareaCaretContentOffset(textarea, mid);
        if (top < contentY || (top === contentY && left < contentX)) {
            best = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return clamp(best, 0, value.length);
}

/** 镜像测量用到的近似行高（lineHeight 为 normal 时 fallback） */
function getApproxTextareaLineHeightPx(textarea: HTMLTextAreaElement): number {
    const win = textarea.ownerDocument.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const fontSize = parseFloat(style.fontSize) || 16;
    const raw = parseFloat(style.lineHeight);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return fontSize * 1.5;
}

/**
 * 在给定 UTF-16 偏移处，用镜像测量将 caret 近似换算到视口坐标（与生图节点「按像素找偏移」同一思路）。
 */
function getTextareaCaretViewportPoint(textarea: HTMLTextAreaElement, offset: number): { x: number; y: number } | null {
    try {
        const value = textarea.value;
        const o = clamp(offset, 0, value.length);
        const { top, left } = measureTextareaCaretContentOffset(textarea, o);
        const doc = textarea.ownerDocument;
        const win = doc.defaultView ?? window;
        const style = win.getComputedStyle(textarea);
        const rect = textarea.getBoundingClientRect();
        const borderLeft = parseFloat(style.borderLeftWidth) || 0;
        const borderTop = parseFloat(style.borderTopWidth) || 0;
        const paddingLeft = parseFloat(style.paddingLeft) || 0;
        const paddingTop = parseFloat(style.paddingTop) || 0;
        const x = rect.left + borderLeft + paddingLeft + left - textarea.scrollLeft;
        const y = rect.top + borderTop + paddingTop + top - textarea.scrollTop;
        return { x, y };
    } catch {
        return null;
    }
}

/**
 * 按双击/单击的视口坐标，用二分 + 邻域评分把 textarea 光标落到最近字符前（兜底修正换行与布局变化误差）。
 */
function placeTextareaCaretByViewportProbe(textarea: HTMLTextAreaElement, clientX: number, clientY: number): boolean {
    const len = textarea.value.length;
    textarea.focus({ preventScroll: true });
    if (len === 0) {
        textarea.setSelectionRange(0, 0);
        return true;
    }

    const lineHeight = getApproxTextareaLineHeightPx(textarea);

    let lo = 0;
    let hi = len;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const pt = getTextareaCaretViewportPoint(textarea, mid);
        if (!pt) break;
        const midY = pt.y + lineHeight * 0.45;
        if (midY < clientY) lo = mid + 1;
        else hi = mid;
    }

    const candidates = new Set<number>();
    for (const o of [lo - 1, lo, lo + 1, lo + 2]) {
        if (o >= 0 && o <= len) candidates.add(o);
    }

    let bestOffset = clamp(lo, 0, len);
    let bestScore = Infinity;
    for (const offset of candidates) {
        const pt = getTextareaCaretViewportPoint(textarea, offset);
        if (!pt) continue;
        const cx = pt.x;
        const cy = pt.y + lineHeight * 0.45;
        const score = Math.abs(cy - clientY) * 1000 + Math.abs(cx - clientX);
        if (score < bestScore) {
            bestScore = score;
            bestOffset = offset;
        }
    }

    textarea.setSelectionRange(bestOffset, bestOffset);
    return true;
}

function scrollTextareaCaretIntoView(textarea: HTMLTextAreaElement, position: number): void {
    const win = textarea.ownerDocument.defaultView ?? window;
    const style = win.getComputedStyle(textarea);
    const lineHeight =
        parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 16) * 1.625;
    const { top } = measureTextareaCaretContentOffset(textarea, position);
    const visibleTop = textarea.scrollTop;
    const visibleBottom = visibleTop + textarea.clientHeight;
    if (top < visibleTop + lineHeight * 0.25) {
        textarea.scrollTop = Math.max(0, top - lineHeight);
    } else if (top + lineHeight > visibleBottom - lineHeight * 0.25) {
        textarea.scrollTop = Math.max(
            0,
            Math.min(
                textarea.scrollHeight - textarea.clientHeight,
                top - textarea.clientHeight + lineHeight * 2
            )
        );
    }
}

/** 按已锁定的内容区坐标放置光标 */
export function tryPlaceCaretAtTextareaAnchor(
    textarea: HTMLTextAreaElement,
    anchor: TextareaCaretAnchor
): boolean {
    try {
        textarea.scrollTop = anchor.scrollTop;
        textarea.scrollLeft = anchor.scrollLeft;
        const pos = findTextareaIndexFromContentPoint(textarea, anchor.contentX, anchor.contentY);
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(pos, pos);
        scrollTextareaCaretIntoView(textarea, pos);
        return true;
    } catch {
        return false;
    }
}

/**
 * textarea：根据视口坐标放置光标（与生图 Prompt 一致的「按像素探测」兜底，双击进编辑后布局稳定再调）。
 * scrollOverride：画布拖移后若需沿用旧滚动位置可传入。
 */
export function tryPlaceCaretInTextareaFromPoint(
    textarea: HTMLTextAreaElement,
    clientX: number,
    clientY: number,
    scrollOverride?: { scrollTop: number; scrollLeft: number }
): boolean {
    try {
        if (scrollOverride) {
            textarea.scrollTop = scrollOverride.scrollTop;
            textarea.scrollLeft = scrollOverride.scrollLeft;
        }
        placeTextareaCaretByViewportProbe(textarea, clientX, clientY);
        const pos = textarea.selectionStart ?? 0;
        scrollTextareaCaretIntoView(textarea, pos);
        return true;
    } catch {
        try {
            const anchor = captureTextareaCaretAnchor(textarea, clientX, clientY);
            if (scrollOverride) {
                anchor.scrollTop = scrollOverride.scrollTop;
                anchor.scrollLeft = scrollOverride.scrollLeft;
            }
            return tryPlaceCaretAtTextareaAnchor(textarea, anchor);
        } catch {
            return false;
        }
    }
}
