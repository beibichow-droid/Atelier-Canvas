import { extractGenNodePromptFromContentEditable } from './genNodePromptContentEditable';
import {
    normalizePromptChipEditableDom,
    placeCaretPointBeforeChip,
    PROMPT_CHIP_CARET_ZWSP,
    stripPromptChipCaretZwsp,
} from './promptChipCaret';

function applyPromptEditableRange(selection: Selection, range: Range): boolean {
    if (!range.startContainer?.isConnected) return false;
    try {
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
    } catch {
        return false;
    }
}

/** 与 extractGenNodePromptFromContentEditable 一致：单节点在纯文本坐标系中的长度 */
function getGenPromptNodePlainLength(node: Node): number {
    if (node.nodeType === Node.TEXT_NODE) {
        return stripPromptChipCaretZwsp((node as Text).textContent || '').length;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return 0;
    const el = node as HTMLElement;
    if (el.hasAttribute('data-tag')) {
        const tagContent = el.getAttribute('data-tag-content') || '';
        return `【${tagContent}】`.length;
    }
    if (el.hasAttribute('data-prompt-connector')) {
        return (el.getAttribute('data-connector-raw') || '').length;
    }
    if (el.hasAttribute('data-prompt-ref')) {
        return (el.getAttribute('data-ref-raw') || '').length;
    }
    if (el.hasAttribute('data-magic-item')) {
        return (el.getAttribute('data-magic-raw') || el.textContent || '').length;
    }
    if (el.hasAttribute('data-smart-edit-protocol')) {
        return (el.getAttribute('data-smart-edit-raw') || el.textContent || '').length;
    }
    if (el.hasAttribute('data-video') || el.hasAttribute('data-element') || el.hasAttribute('data-image')) {
        return el.textContent?.length || 0;
    }
    if (el.tagName === 'BR') return 1;
    if (el.tagName === 'DIV' || el.tagName === 'P') {
        return extractGenNodePromptFromContentEditable(el).length;
    }
    return el.textContent?.length || 0;
}

/** 给定 contentEditable 根与其中某子元素，返回该元素在纯文本坐标系中的起始偏移 */
export function getPlainTextOffsetBeforeElement(root: HTMLElement, targetEl: HTMLElement): number | null {
    if (!root.contains(targetEl)) return null;
    let offset = 0;
    let found = false;

    const walk = (parent: Node): void => {
        if (found) return;
        for (const child of Array.from(parent.childNodes)) {
            if (found) return;
            if (child === targetEl) {
                found = true;
                return;
            }
            if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).contains(targetEl)) {
                walk(child);
            } else {
                offset += getGenPromptNodePlainLength(child);
            }
        }
    };

    walk(root);
    return found ? offset : null;
}

function placeCursorAfterChipElement(el: HTMLElement, placeAt: (node: Node, nodeOffset: number) => void): boolean {
    const zwsp = el.nextSibling;
    if (zwsp?.nodeType === Node.TEXT_NODE && (zwsp.textContent || '').includes(PROMPT_CHIP_CARET_ZWSP)) {
        const idx = (zwsp.textContent || '').indexOf(PROMPT_CHIP_CARET_ZWSP);
        placeAt(zwsp, idx + 1);
        return true;
    }
    const parent = el.parentNode;
    if (!parent) return false;
    const nextIndex = Array.from(parent.childNodes).indexOf(el) + 1;
    placeAt(parent, nextIndex);
    return true;
}

/** contentEditable=false 的芯片内不能落 caret，放到芯片前的文本锚点，避免光标被标签背景盖住 */
function placeCursorBeforeChipElement(el: HTMLElement, placeAt: (node: Node, nodeOffset: number) => void): boolean {
    const point = placeCaretPointBeforeChip(el);
    if (!point) return false;
    placeAt(point.node, point.offset);
    return true;
}

/** 将 Range 边界映射为与 extractGenNodePromptFromContentEditable 一致的纯文本偏移 */
export function getGenPromptOffsetAtRangePoint(root: HTMLElement, container: Node, offset: number): number {
    try {
        const preRange = document.createRange();
        preRange.selectNodeContents(root);
        preRange.setEnd(container, offset);
        const fragment = preRange.cloneContents();
        const temp = document.createElement('div');
        temp.appendChild(fragment);
        return extractGenNodePromptFromContentEditable(temp).length;
    } catch {
        return 0;
    }
}

function clearGenPromptSavedSelection(root: HTMLElement): void {
    delete root.dataset.selectionStart;
    delete root.dataset.selectionEnd;
}

export type GenPromptTextSelection = { start: number; end: number };

function isGenPromptEditorActive(root: HTMLElement): boolean {
    if (typeof document === 'undefined') return false;
    const active = document.activeElement;
    return active === root || (!!active && root.contains(active));
}

/** 读取当前非折叠选区或折叠光标（优先 live Selection，其次 dataset） */
export function readGenPromptSelectionOffsets(root: HTMLElement): GenPromptTextSelection {
    const textLen = extractGenNodePromptFromContentEditable(root).length;
    // 未聚焦时不要 getSelection()：选区读取会强制刷新已脏的样式。
    // 点击视频预览、拖动节点都会在同一帧改 class，这里一读就把整棵画布的样式重算提前做完。
    if (typeof window !== 'undefined' && isGenPromptEditorActive(root)) {
        const selection = window.getSelection();
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        if (range && root.contains(range.startContainer)) {
            const start = getGenPromptOffsetAtRangePoint(root, range.startContainer, range.startOffset);
            const end = getGenPromptOffsetAtRangePoint(root, range.endContainer, range.endOffset);
            return {
                start: Math.min(Math.max(0, Math.min(start, end)), textLen),
                end: Math.min(Math.max(0, Math.max(start, end)), textLen),
            };
        }
    }
    const selStart = parseInt(root.dataset.selectionStart || '', 10);
    const selEnd = parseInt(root.dataset.selectionEnd || '', 10);
    if (!Number.isNaN(selStart) && !Number.isNaN(selEnd) && selEnd > selStart) {
        return {
            start: Math.min(Math.max(0, selStart), textLen),
            end: Math.min(Math.max(0, selEnd), textLen),
        };
    }
    const cursor = parseInt(root.dataset.cursorPos || '', 10);
    // 无 live 选区且无 dataset 时不要默认 textLen（文末），否则 normalize/strip 会把光标拽到最后
    if (Number.isNaN(cursor)) {
        return { start: -1, end: -1 };
    }
    const pos = Math.min(Math.max(0, cursor), textLen);
    return { start: pos, end: pos };
}

type GenPromptDomPoint = { node: Node; offset: number };

/** 正文与 ZWSP 锚点会被 normalize 合并；纯文本偏移必须换算回包含锚点的 DOM 偏移。 */
function getTextNodeDomOffset(node: Text, plainOffset: number): number {
    const text = node.data;
    let domOffset = 0;
    while (domOffset < text.length && (plainOffset > 0 || text[domOffset] === PROMPT_CHIP_CARET_ZWSP)) {
        if (text[domOffset] !== PROMPT_CHIP_CARET_ZWSP) plainOffset -= 1;
        domOffset += 1;
    }
    return domOffset;
}

function placeCursorAfterChipElementToPoint(
    el: HTMLElement,
    placeAt: (node: Node, nodeOffset: number) => boolean,
): boolean {
    const zwsp = el.nextSibling;
    if (zwsp?.nodeType === Node.TEXT_NODE && (zwsp.textContent || '').includes(PROMPT_CHIP_CARET_ZWSP)) {
        const idx = (zwsp.textContent || '').indexOf(PROMPT_CHIP_CARET_ZWSP);
        return placeAt(zwsp, idx + 1);
    }
    const parent = el.parentNode;
    if (!parent) return false;
    const nextIndex = Array.from(parent.childNodes).indexOf(el) + 1;
    return placeAt(parent, nextIndex);
}

function placeCursorBeforeChipElementToPoint(
    el: HTMLElement,
    placeAt: (node: Node, nodeOffset: number) => boolean,
): boolean {
    const point = placeCaretPointBeforeChip(el);
    if (!point) return false;
    return placeAt(point.node, point.offset);
}

/** 将纯文本偏移映射为 DOM Range 端点（与 extractGenNodePromptFromContentEditable 坐标系一致） */
function resolveGenPromptOffsetToDomPoint(root: HTMLElement, offset: number): GenPromptDomPoint | null {
    let current = 0;
    let placed: GenPromptDomPoint | null = null;

    const placeAt = (node: Node, nodeOffset: number): boolean => {
        placed = { node, offset: nodeOffset };
        return true;
    };

    const walkChildren = (parent: Node): boolean => {
        for (let i = 0; i < parent.childNodes.length; i++) {
            if (placed) return true;
            const child = parent.childNodes[i];
            const isBlock =
                child.nodeType === Node.ELEMENT_NODE &&
                ((child as HTMLElement).tagName === 'DIV' || (child as HTMLElement).tagName === 'P');
            const needsLeadingNewline = isBlock && (i > 0 || current > 0);
            const innerLen = getGenPromptNodePlainLength(child);
            const nodeLen = innerLen + (needsLeadingNewline ? 1 : 0);

            if (current + nodeLen >= offset) {
                if (child.nodeType === Node.TEXT_NODE) {
                    return placeAt(child, getTextNodeDomOffset(child as Text, offset - current));
                }
                if (child.nodeType === Node.ELEMENT_NODE) {
                    const el = child as HTMLElement;
                    if (
                        el.hasAttribute('data-tag') ||
                        el.hasAttribute('data-prompt-ref') ||
                        el.hasAttribute('data-prompt-connector') ||
                        el.hasAttribute('data-magic-item') ||
                        el.hasAttribute('data-smart-edit-protocol')
                    ) {
                        const chipEnd = current + innerLen;
                        if (offset > chipEnd || (offset === chipEnd && innerLen > 0)) {
                            if (placeCursorAfterChipElementToPoint(el, placeAt)) return true;
                        }
                        return placeCursorBeforeChipElementToPoint(el, placeAt);
                    }
                    if (isBlock) {
                        if (needsLeadingNewline && offset <= current) {
                            return placeAt(el, 0);
                        }
                        const blockStart = current + (needsLeadingNewline ? 1 : 0);
                        const innerOffset = offset - blockStart;
                        if (innerOffset <= 0) {
                            return placeAt(el, 0);
                        }
                        if (walkBlockAtOffset(el, innerOffset)) return true;
                        return placeAt(el, el.childNodes.length);
                    }
                    if (walkChildren(child)) return true;
                    return placeAt(child, el.childNodes.length);
                }
            }

            current += nodeLen;
        }
        return false;
    };

    const walkBlockAtOffset = (block: HTMLElement, innerOffset: number): boolean => {
        let innerCurrent = 0;
        for (let i = 0; i < block.childNodes.length; i++) {
            if (placed) return true;
            const child = block.childNodes[i];
            const isBlock =
                child.nodeType === Node.ELEMENT_NODE &&
                ((child as HTMLElement).tagName === 'DIV' || (child as HTMLElement).tagName === 'P');
            const needsLeadingNewline = isBlock && (i > 0 || innerCurrent > 0);
            const innerLen = getGenPromptNodePlainLength(child);
            const nodeLen = innerLen + (needsLeadingNewline ? 1 : 0);

            if (innerCurrent + nodeLen >= innerOffset) {
                if (child.nodeType === Node.TEXT_NODE) {
                    return placeAt(child, getTextNodeDomOffset(child as Text, innerOffset - innerCurrent));
                }
                if (child.nodeType === Node.ELEMENT_NODE) {
                    const el = child as HTMLElement;
                    if (
                        el.hasAttribute('data-tag') ||
                        el.hasAttribute('data-prompt-ref') ||
                        el.hasAttribute('data-prompt-connector') ||
                        el.hasAttribute('data-magic-item') ||
                        el.hasAttribute('data-smart-edit-protocol')
                    ) {
                        const chipEnd = innerCurrent + innerLen;
                        if (innerOffset > chipEnd || (innerOffset === chipEnd && innerLen > 0)) {
                            if (placeCursorAfterChipElementToPoint(el, placeAt)) return true;
                        }
                        return placeCursorBeforeChipElementToPoint(el, placeAt);
                    }
                    if (isBlock) {
                        const blockStart = innerCurrent + (needsLeadingNewline ? 1 : 0);
                        const nestedOffset = innerOffset - blockStart;
                        if (nestedOffset <= 0) {
                            return placeAt(el, 0);
                        }
                        if (walkBlockAtOffset(el, nestedOffset)) return true;
                        return placeAt(el, el.childNodes.length);
                    }
                    if (walkChildren(child)) return true;
                    return placeAt(child, el.childNodes.length);
                }
            }
            innerCurrent += nodeLen;
        }
        return false;
    };

    walkChildren(root);
    if (!placed) {
        return { node: root, offset: root.childNodes.length };
    }
    return placed;
}

/** 按纯文本偏移设置选区（start === end 时折叠为光标） */
export function setGenPromptSelectionInEditable(
    root: HTMLElement,
    start: number,
    end: number,
): void {
    if (typeof window === 'undefined') return;
    if (start < 0 || end < 0) return;
    const selection = window.getSelection();
    if (!selection) return;

    const textLen = extractGenNodePromptFromContentEditable(root).length;
    const selStart = Math.min(Math.max(0, start), textLen);
    const selEnd = Math.min(Math.max(0, end), textLen);
    if (selStart === selEnd) {
        setCursorToOffsetInEditable(root, selStart);
        return;
    }

    const startPoint = resolveGenPromptOffsetToDomPoint(root, selStart);
    const endPoint = resolveGenPromptOffsetToDomPoint(root, selEnd);
    if (!startPoint || !endPoint) return;

    const range = document.createRange();
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
    applyPromptEditableRange(selection, range);
}

/**
 * 计算 contentEditable 内当前光标在纯文本（与 extractGenNodePromptFromContentEditable 一致）中的偏移
 */
export function getCursorOffsetInGenPromptEditable(root: HTMLElement, range?: Range | null): number {
    if (typeof window === 'undefined') return 0;
    if (root instanceof HTMLTextAreaElement || root.tagName === 'TEXTAREA') {
        const ta = root as HTMLTextAreaElement;
        return typeof ta.selectionStart === 'number' ? ta.selectionStart : (ta.value || '').length;
    }
    const selection = window.getSelection();
    const r = range ?? (selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null);
    if (!r || !root.contains(r.startContainer)) {
        const saved = parseInt(root.dataset.cursorPos || '', 10);
        return Number.isNaN(saved) ? 0 : Math.max(0, saved);
    }
    try {
        const preRange = r.cloneRange();
        preRange.selectNodeContents(root);
        preRange.setEnd(r.endContainer, r.endOffset);
        const fragment = preRange.cloneContents();
        const temp = document.createElement('div');
        temp.appendChild(fragment);
        return extractGenNodePromptFromContentEditable(temp).length;
    } catch {
        const saved = parseInt(root.dataset.cursorPos || '', 10);
        return Number.isNaN(saved) ? 0 : Math.max(0, saved);
    }
}

/** 将当前光标/选区偏移写入 data-cursor-pos（及选区时的 selectionStart/End），供失焦后从素材条插入 @ 引用 */
export function saveGenPromptCursorPos(root: HTMLElement): void {
    if (typeof window === 'undefined') return;
    if (root instanceof HTMLTextAreaElement || root.tagName === 'TEXTAREA') {
        const ta = root as HTMLTextAreaElement;
        const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : (ta.value || '').length;
        const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
        root.dataset.cursorPos = String(end);
        if (end > start) {
            root.dataset.selectionStart = String(start);
            root.dataset.selectionEnd = String(end);
        } else {
            clearGenPromptSavedSelection(root);
        }
        return;
    }
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (range && root.contains(range.startContainer)) {
        const start = getGenPromptOffsetAtRangePoint(root, range.startContainer, range.startOffset);
        const end = getGenPromptOffsetAtRangePoint(root, range.endContainer, range.endOffset);
        const selStart = Math.min(start, end);
        const selEnd = Math.max(start, end);
        root.dataset.cursorPos = String(selEnd);
        if (selEnd > selStart) {
            root.dataset.selectionStart = String(selStart);
            root.dataset.selectionEnd = String(selEnd);
        } else {
            clearGenPromptSavedSelection(root);
        }
        return;
    }
    root.dataset.cursorPos = String(getCursorOffsetInGenPromptEditable(root));
}

/**
 * 点击参考缩略图插入 @ 前恢复光标：优先 data-cursor-pos（mousedown/失焦已保存），
 * 避免 focus 后选区落到末尾导致 @ 插到后面。
 */
export function restoreGenPromptInsertCursor(root: HTMLElement): number {
    if (typeof window === 'undefined') return 0;

    const text = extractGenNodePromptFromContentEditable(root);
    const saved = parseInt(root.dataset.cursorPos || '', 10);
    if (!Number.isNaN(saved)) {
        const offset = Math.min(Math.max(0, saved), text.length);
        setCursorToOffsetInEditable(root, offset);
        saveGenPromptCursorPos(root);
        return offset;
    }

    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (range && root.contains(range.startContainer)) {
        const offset = getCursorOffsetInGenPromptEditable(root, range);
        setCursorToOffsetInEditable(root, offset);
        saveGenPromptCursorPos(root);
        return offset;
    }

    const offset = text.length;
    setCursorToOffsetInEditable(root, offset);
    saveGenPromptCursorPos(root);
    return offset;
}

/** 浏览器输入拉丁字符时常插入无意义单壳 DIV/P，展平后避免 extract 与 node.prompt 不一致触发整段 DOM 重写 */
export function normalizeGenNodePromptEditableDom(root: HTMLElement): void {
    if (typeof window === 'undefined') return;

    const isPlainBlock = (el: HTMLElement) =>
        (el.tagName === 'DIV' || el.tagName === 'P') &&
        !el.hasAttribute('data-tag') &&
        !el.hasAttribute('data-prompt-ref') &&
        !el.hasAttribute('data-video') &&
        !el.hasAttribute('data-element') &&
        !el.hasAttribute('data-image');

    let needsFlatten = false;
    if (root.childNodes.length === 1) {
        const only = root.firstChild;
        if (only?.nodeType === Node.ELEMENT_NODE && isPlainBlock(only as HTMLElement)) needsFlatten = true;
    }
    if (!needsFlatten && root.childNodes.length >= 2) {
        const last = root.lastChild;
        if (last?.nodeType === Node.ELEMENT_NODE && isPlainBlock(last as HTMLElement)) {
            const block = last as HTMLElement;
            const inner = extractGenNodePromptFromContentEditable(block);
            if (inner.length > 0 && !inner.includes('\n') && !block.querySelector('div, p, br')) {
                needsFlatten = true;
            }
        }
    }
    // 结构已经是平的就不要碰 Selection。anchorNode 会强制重排，
    // 点击/拖动视频节点时样式刚刚被选中 class 标脏，这一读就是几十毫秒的整页样式重算。
    if (!needsFlatten) {
        normalizePromptChipEditableDom(root, { restoreCursor: false });
        return;
    }

    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const editorActive = active === root || (!!active && root.contains(active));
    const selection = editorActive ? window.getSelection() : null;
    const hadFocus = !!(selection?.anchorNode && root.contains(selection.anchorNode));
    const savedSelection = hadFocus ? readGenPromptSelectionOffsets(root) : null;

    let changed = false;

    while (root.childNodes.length === 1) {
        const only = root.firstChild;
        if (only?.nodeType !== Node.ELEMENT_NODE) break;
        const el = only as HTMLElement;
        if (!isPlainBlock(el)) break;
        while (el.firstChild) {
            root.insertBefore(el.firstChild, el);
        }
        root.removeChild(el);
        changed = true;
    }

    // 中文后追加英文时浏览器常生成 [text][div] 结构，合并为单文本节点
    if (root.childNodes.length >= 2) {
        const last = root.lastChild;
        if (last?.nodeType === Node.ELEMENT_NODE && isPlainBlock(last as HTMLElement)) {
            const block = last as HTMLElement;
            const inner = extractGenNodePromptFromContentEditable(block);
            if (inner.length > 0 && !inner.includes('\n') && !block.querySelector('div, p, br')) {
                root.insertBefore(document.createTextNode(inner), block);
                root.removeChild(block);
                changed = true;
            }
        }
    }

    if (changed) {
        root.normalize();
    }

    changed = normalizePromptChipEditableDom(root, { restoreCursor: false }) || changed;

    if (
        changed &&
        savedSelection !== null &&
        hadFocus &&
        savedSelection.start >= 0 &&
        savedSelection.end >= 0
    ) {
        setGenPromptSelectionInEditable(root, savedSelection.start, savedSelection.end);
    }
}

/**
 * 将 contentEditable 内光标设到指定文本偏移（与 extractGenNodePromptFromContentEditable 的 DOM 结构一致）
 */
export function setCursorToOffsetInEditable(root: HTMLElement, offset: number): void {
    if (root instanceof HTMLTextAreaElement || root.tagName === 'TEXTAREA') {
        const ta = root as HTMLTextAreaElement;
        const len = (ta.value || '').length;
        const pos = Math.min(Math.max(0, offset), len);
        try {
            ta.focus({ preventScroll: true });
            ta.setSelectionRange(pos, pos);
        } catch {
            /* ignore */
        }
        root.dataset.cursorPos = String(pos);
        return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    let current = 0;
    let placed = false;

    const placeAt = (node: Node, nodeOffset: number) => {
        range.setStart(node, nodeOffset);
        range.collapse(true);
        applyPromptEditableRange(selection, range);
        placed = true;
    };

    const walkChildren = (parent: Node): boolean => {
        for (let i = 0; i < parent.childNodes.length; i++) {
            if (placed) return true;
            const child = parent.childNodes[i];
            const isBlock =
                child.nodeType === Node.ELEMENT_NODE &&
                ((child as HTMLElement).tagName === 'DIV' || (child as HTMLElement).tagName === 'P');
            const needsLeadingNewline = isBlock && (i > 0 || current > 0);
            const innerLen = getGenPromptNodePlainLength(child);
            const nodeLen = innerLen + (needsLeadingNewline ? 1 : 0);

            if (current + nodeLen >= offset) {
                if (child.nodeType === Node.TEXT_NODE) {
                    placeAt(child, getTextNodeDomOffset(child as Text, offset - current));
                    return true;
                }
                if (child.nodeType === Node.ELEMENT_NODE) {
                    const el = child as HTMLElement;
                    if (
                        el.hasAttribute('data-tag') ||
                        el.hasAttribute('data-prompt-ref') ||
                        el.hasAttribute('data-prompt-connector') ||
                        el.hasAttribute('data-magic-item') ||
                        el.hasAttribute('data-smart-edit-protocol')
                    ) {
                        const chipEnd = current + innerLen;
                        if (offset > chipEnd || (offset === chipEnd && innerLen > 0)) {
                            if (placeCursorAfterChipElement(el, placeAt)) return true;
                        }
                        if (placeCursorBeforeChipElement(el, placeAt)) return true;
                        return true;
                    }
                    if (isBlock) {
                        if (needsLeadingNewline && offset <= current) {
                            placeAt(el, 0);
                            return true;
                        }
                        const blockStart = current + (needsLeadingNewline ? 1 : 0);
                        const innerOffset = offset - blockStart;
                        if (innerOffset <= 0) {
                            placeAt(el, 0);
                            return true;
                        }
                        if (walkBlockAtOffset(el, innerOffset)) return true;
                        placeAt(el, el.childNodes.length);
                        return true;
                    }
                    if (walkChildren(child)) return true;
                    placeAt(child, el.childNodes.length);
                    return true;
                }
            }

            current += nodeLen;
        }
        return false;
    };

    const walkBlockAtOffset = (block: HTMLElement, innerOffset: number): boolean => {
        let innerCurrent = 0;
        for (let i = 0; i < block.childNodes.length; i++) {
            if (placed) return true;
            const child = block.childNodes[i];
            const isBlock =
                child.nodeType === Node.ELEMENT_NODE &&
                ((child as HTMLElement).tagName === 'DIV' || (child as HTMLElement).tagName === 'P');
            const needsLeadingNewline = isBlock && (i > 0 || innerCurrent > 0);
            const innerLen = getGenPromptNodePlainLength(child);
            const nodeLen = innerLen + (needsLeadingNewline ? 1 : 0);

            if (innerCurrent + nodeLen >= innerOffset) {
                if (child.nodeType === Node.TEXT_NODE) {
                    placeAt(child, getTextNodeDomOffset(child as Text, innerOffset - innerCurrent));
                    return true;
                }
                if (child.nodeType === Node.ELEMENT_NODE) {
                    const el = child as HTMLElement;
                    if (
                        el.hasAttribute('data-tag') ||
                        el.hasAttribute('data-prompt-ref') ||
                        el.hasAttribute('data-prompt-connector') ||
                        el.hasAttribute('data-magic-item') ||
                        el.hasAttribute('data-smart-edit-protocol')
                    ) {
                        // 必须用块内坐标系；误用外层 current/offset 会在长多段提示词里把光标甩飞
                        const chipEnd = innerCurrent + innerLen;
                        if (innerOffset > chipEnd || (innerOffset === chipEnd && innerLen > 0)) {
                            if (placeCursorAfterChipElement(el, placeAt)) return true;
                        }
                        if (placeCursorBeforeChipElement(el, placeAt)) return true;
                        return true;
                    }
                    if (isBlock) {
                        const blockStart = innerCurrent + (needsLeadingNewline ? 1 : 0);
                        const nestedOffset = innerOffset - blockStart;
                        if (nestedOffset <= 0) {
                            placeAt(el, 0);
                            return true;
                        }
                        if (walkBlockAtOffset(el, nestedOffset)) return true;
                        placeAt(el, el.childNodes.length);
                        return true;
                    }
                    if (walkChildren(child)) return true;
                    placeAt(child, el.childNodes.length);
                    return true;
                }
            }
            innerCurrent += nodeLen;
        }
        return false;
    };

    walkChildren(root);
    // 偏移映射失败时保持现有选区，禁止 collapse(false) 甩到文末
    // （点击落点后 DOM 归一化再 restore 失败时，旧逻辑会表现为「光标自动往下跑」）
}

function isValidCaretClientRect(rect: DOMRect | null | undefined): rect is DOMRect {
    if (!rect) return false;
    const { left, top, width, height } = rect;
    if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
    // contentEditable 折叠选区常返回全 0，不能当作有效锚点
    if (left === 0 && top === 0 && width === 0 && height === 0) return false;
    if (width === 0 && height === 0 && left < 2 && top < 2) return false;
    return true;
}

function estimateCaretRectFromOffset(root: HTMLElement, offset: number): DOMRect {
    const rootRect = root.getBoundingClientRect();
    const style = window.getComputedStyle(root);
    const lineHeight = parseFloat(style.lineHeight) || 22;
    const paddingTop = parseFloat(style.paddingTop) || 8;
    const paddingLeft = parseFloat(style.paddingLeft) || 8;
    const text = extractGenNodePromptFromContentEditable(root);
    const before = text.slice(0, Math.max(0, offset));
    const lines = before.split('\n');
    const lineIndex = Math.max(0, lines.length - 1);
    const lastLine = lines[lineIndex] || '';
    const fontSize = parseFloat(style.fontSize) || 18;
    const avgCharWidth = fontSize * 0.55;
    const left = rootRect.left + paddingLeft + lastLine.length * avgCharWidth;
    const top = rootRect.top + paddingTop + lineIndex * lineHeight;
    return new DOMRect(left, top, 0, lineHeight);
}

/**
 * 获取 contentEditable 内当前光标的视口坐标（用于 @ 弹层锚定）
 */
export function getGenPromptCaretClientRect(root: HTMLElement): DOMRect | null {
    if (typeof window === 'undefined') return null;

    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (!range || !root.contains(range.startContainer)) {
        const offset = getCursorOffsetInGenPromptEditable(root);
        return estimateCaretRectFromOffset(root, offset);
    }

    const clientRects = range.getClientRects();
    for (let i = clientRects.length - 1; i >= 0; i--) {
        if (isValidCaretClientRect(clientRects[i])) return clientRects[i];
    }

    const bbox = range.getBoundingClientRect();
    if (isValidCaretClientRect(bbox)) return bbox;

    const savedRange = range.cloneRange();
    const marker = document.createElement('span');
    marker.setAttribute('data-at-mention-caret-probe', '1');
    marker.appendChild(document.createTextNode('\u200b'));
    try {
        savedRange.collapse(true);
        savedRange.insertNode(marker);
        const probeRect = marker.getBoundingClientRect();
        marker.remove();
        if (isValidCaretClientRect(probeRect)) return probeRect;
    } catch {
        marker.remove();
    }

    const offset = getCursorOffsetInGenPromptEditable(root, range);
    return estimateCaretRectFromOffset(root, offset);
}

/** 锚定在输入中 @ 字符右侧（用于 @ 弹层定位，仅打开/滚动时调用） */
export function getAtMentionAnchorClientRect(root: HTMLElement): DOMRect | null {
    if (typeof window === 'undefined') return null;

    const selection = window.getSelection();
    const savedRange =
        selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;

    const cursorOffset = getCursorOffsetInGenPromptEditable(root);
    const text = extractGenNodePromptFromContentEditable(root);
    let anchorOffset = cursorOffset;
    for (let i = cursorOffset - 1; i >= 0; i--) {
        const ch = text[i];
        if (ch === '@') {
            anchorOffset = i + 1;
            break;
        }
        if (/\s/.test(ch)) break;
    }

    setCursorToOffsetInEditable(root, anchorOffset);
    const rect = getGenPromptCaretClientRect(root);

    if (savedRange && selection) {
        applyPromptEditableRange(selection, savedRange);
    }

    return rect;
}
