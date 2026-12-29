import { extractGenNodePromptFromContentEditable } from './genNodePromptContentEditable';
import {
    getCursorOffsetInGenPromptEditable,
    readGenPromptSelectionOffsets,
    saveGenPromptCursorPos,
    setCursorToOffsetInEditable,
    setGenPromptSelectionInEditable,
} from './promptEditableCursor';

function applyChipCaretRange(selection: Selection, range: Range): boolean {
    if (!range.startContainer?.isConnected) return false;
    try {
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
    } catch {
        return false;
    }
}

/** contentEditable 芯片后的隐形光标锚点（不写入 node.prompt） */
export const PROMPT_CHIP_CARET_ZWSP = '\u200B';

export function stripPromptChipCaretZwsp(text: string): string {
    return text.replace(/\u200B/g, '');
}

export function isPromptChipElement(el: HTMLElement): boolean {
    return (
        el.hasAttribute('data-prompt-ref') ||
        el.hasAttribute('data-prompt-connector') ||
        el.hasAttribute('data-magic-item') ||
        el.hasAttribute('data-smart-edit-protocol') ||
        el.hasAttribute('data-tag') ||
        el.hasAttribute('data-video') ||
        el.hasAttribute('data-element') ||
        el.hasAttribute('data-image')
    );
}

export function stripVisibleSpacesAroundZwsp(raw: string): string {
    return raw
        .replace(new RegExp(`${PROMPT_CHIP_CARET_ZWSP}[\\t ]+`, 'g'), PROMPT_CHIP_CARET_ZWSP)
        .replace(new RegExp(`[\\t ]+${PROMPT_CHIP_CARET_ZWSP}`, 'g'), PROMPT_CHIP_CARET_ZWSP);
}

/** 芯片旁只用来落光标的填充：ZWSP 或纯空白，删标签时不应单独占一次删除键 */
export function isInvisibleChipCaretText(text: string): boolean {
    return text.length > 0 && /^[\t \u200B]+$/.test(text);
}

function skipInvisibleChipCaretSiblings(node: Node | null, direction: 'next' | 'prev'): Node | null {
    let current = node;
    while (current?.nodeType === Node.TEXT_NODE && isInvisibleChipCaretText(current.textContent || '')) {
        current = direction === 'next' ? current.nextSibling : current.previousSibling;
    }
    return current;
}

function chipIfElement(node: Node | null): HTMLElement | null {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    return isPromptChipElement(el) ? el : null;
}

function findChipAheadOfCaret(container: Node, offset: number): HTMLElement | null {
    if (container.nodeType === Node.TEXT_NODE) {
        const after = (container.textContent || '').slice(offset);
        if (after.length > 0 && !isInvisibleChipCaretText(after)) return null;
        return chipIfElement(skipInvisibleChipCaretSiblings(container.nextSibling, 'next'));
    }
    if (container.nodeType !== Node.ELEMENT_NODE) return null;
    return chipIfElement(skipInvisibleChipCaretSiblings(container.childNodes[offset] ?? null, 'next'));
}

function findChipBehindCaret(container: Node, offset: number): HTMLElement | null {
    if (container.nodeType === Node.TEXT_NODE) {
        const before = (container.textContent || '').slice(0, offset);
        if (before.length > 0 && !isInvisibleChipCaretText(before)) return null;
        return chipIfElement(skipInvisibleChipCaretSiblings(container.previousSibling, 'prev'));
    }
    if (container.nodeType !== Node.ELEMENT_NODE) return null;
    const child = offset > 0 ? container.childNodes[offset - 1] : null;
    return chipIfElement(skipInvisibleChipCaretSiblings(child, 'prev'));
}

function isRangeInBeforeChipAnchor(range: Range, chip: HTMLElement): boolean {
    const prev = chip.previousSibling;
    if (!prev || prev.nodeType !== Node.TEXT_NODE) return false;
    const text = prev.textContent || '';
    if (!text.endsWith(PROMPT_CHIP_CARET_ZWSP)) return false;
    return range.startContainer === prev;
}

/**
 * 删除键紧挨芯片时：跳过 ZWSP/空格，一次删掉标签。
 * 点击标签后光标在标签前的锚点里，Backspace 也删该标签。
 */
export function findChipToRemoveOnDeleteKey(
    root: HTMLElement,
    key: 'Backspace' | 'Delete',
): HTMLElement | null {
    if (typeof window === 'undefined') return null;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer)) return null;

    const ahead = findChipAheadOfCaret(range.startContainer, range.startOffset);
    const behind = findChipBehindCaret(range.startContainer, range.startOffset);
    if (key === 'Delete') return ahead;
    if (behind) return behind;
    if (ahead && isRangeInBeforeChipAnchor(range, ahead)) return ahead;
    return null;
}

function isZwspOnlyTextNode(node: Node | null | undefined): boolean {
    return node?.nodeType === Node.TEXT_NODE && (node.textContent || '') === PROMPT_CHIP_CARET_ZWSP;
}

export function appendPromptChipCaretAnchor(parent: Node, before: Node | null = null): Text {
    const anchor = document.createTextNode(PROMPT_CHIP_CARET_ZWSP);
    parent.insertBefore(anchor, before);
    return anchor;
}

function isPlainEditableBlock(el: HTMLElement): boolean {
    return (
        (el.tagName === 'DIV' || el.tagName === 'P') &&
        !isPromptChipElement(el) &&
        !el.hasAttribute('data-prompt-editor-area')
    );
}

function flattenPlainBlocks(root: HTMLElement): boolean {
    let changed = false;

    while (root.childNodes.length === 1) {
        const only = root.firstChild;
        if (only?.nodeType !== Node.ELEMENT_NODE) break;
        const el = only as HTMLElement;
        if (!isPlainEditableBlock(el)) break;
        while (el.firstChild) {
            root.insertBefore(el.firstChild, el);
        }
        root.removeChild(el);
        changed = true;
    }

    const blocks = [...root.childNodes].filter(
        (n): n is HTMLElement => n.nodeType === Node.ELEMENT_NODE && isPlainEditableBlock(n as HTMLElement),
    );
    if (blocks.length > 0) {
        for (const block of blocks) {
            while (block.firstChild) {
                root.insertBefore(block.firstChild, block);
            }
            root.removeChild(block);
            changed = true;
        }
    }

    return changed;
}

type ChipTextEdit = (node: Text, nextText: string | null) => void;

function removeSpuriousSpacesAroundChips(root: HTMLElement, onEdit?: ChipTextEdit): boolean {
    let changed = false;
    const removeNode = (node: ChildNode) => {
        onEdit?.(node as Text, null);
        root.removeChild(node);
    };
    const setText = (node: ChildNode, text: string) => {
        onEdit?.(node as Text, text);
        node.textContent = text;
    };
    for (const node of [...root.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const raw = node.textContent || '';
        const prev = node.previousSibling;
        const next = node.nextSibling;
        const prevMeaningful = skipInvisibleChipCaretSiblings(prev, 'prev');
        const nextMeaningful = skipInvisibleChipCaretSiblings(next, 'next');
        const prevIsChip = !!chipIfElement(prevMeaningful);
        const nextIsChip = !!chipIfElement(nextMeaningful);

        // 仅去掉两个芯片之间的幽灵空格，保留「芯片 + 正文」间用户主动输入的空格
        if (prevIsChip && nextIsChip && /^[\t ]+$/.test(raw)) {
            removeNode(node);
            changed = true;
            continue;
        }

        // 芯片前的纯空白（含「空格 + ZWSP + 芯片」，否则删除键要先吃掉空格）
        if (nextIsChip && /^[\t ]+$/.test(raw)) {
            removeNode(node);
            changed = true;
            continue;
        }

        // ZWSP 锚点后的纯空白（点击编辑区后常见）
        const prevIsZwspOnly = isZwspOnlyTextNode(prev);
        if (prevIsZwspOnly && /^[\t ]+$/.test(raw)) {
            removeNode(node);
            changed = true;
            continue;
        }

        // ZWSP 与可见空格混在同一文本节点，如 "\u200b "
        if (raw.includes(PROMPT_CHIP_CARET_ZWSP)) {
            const cleaned = stripVisibleSpacesAroundZwsp(raw);
            if (cleaned !== raw) {
                setText(node, cleaned || PROMPT_CHIP_CARET_ZWSP);
                changed = true;
                continue;
            }
        }

        // 芯片后的纯空白 → 隐形光标锚点（点击编辑区聚焦时浏览器常会留下可见空格）
        if (prevIsChip && /^[\t ]+$/.test(raw)) {
            setText(node, PROMPT_CHIP_CARET_ZWSP);
            changed = true;
            continue;
        }

        // 芯片后文本节点内 @ 前的误插空白，如 " @1"
        if (prevIsChip && /^[\t ]+@/.test(raw)) {
            setText(node, raw.replace(/^[\t ]+/, ''));
            changed = true;
            continue;
        }
    }
    return changed;
}

/** 将混在正文里的 ZWSP 拆成独立锚点节点，避免提取时吞掉 @1、打字被归一化擦掉 */
export function splitChipCaretTextNodes(root: HTMLElement): boolean {
    let changed = false;
    for (const node of [...root.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const raw = node.textContent || '';
        if (!raw.includes(PROMPT_CHIP_CARET_ZWSP) || raw === PROMPT_CHIP_CARET_ZWSP) continue;

        const parent = node.parentNode;
        if (!parent) continue;
        const parts = raw.split(PROMPT_CHIP_CARET_ZWSP);
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < parts.length; i++) {
            if (i > 0) {
                fragment.appendChild(document.createTextNode(PROMPT_CHIP_CARET_ZWSP));
            }
            if (parts[i]) {
                fragment.appendChild(document.createTextNode(parts[i]));
            }
        }
        parent.insertBefore(fragment, node);
        parent.removeChild(node);
        changed = true;
    }
    return changed;
}

/** 仅清理芯片旁幽灵空格，不补 ZWSP 锚点（避免点击落光标后改写 DOM 导致跳字） */
export function stripSpuriousChipSpacesOnly(root: HTMLElement): boolean {
    const savedSelection =
        typeof window !== 'undefined' ? readGenPromptSelectionOffsets(root) : null;
    let changed = splitChipCaretTextNodes(root);
    // 删掉/改写的空格可能在光标前面：按每次改动把保存的纯文本偏移一起挪，否则光标会往后错一格
    const shiftSaved = (node: Text, nextText: string | null) => {
        if (!savedSelection || savedSelection.start < 0 || savedSelection.end < 0) return;
        const range = document.createRange();
        range.setStart(node, 0);
        range.collapse(true);
        const nodeStart = getCursorOffsetInGenPromptEditable(root, range);
        const oldLen = stripPromptChipCaretZwsp(node.textContent || '').length;
        const newLen = stripPromptChipCaretZwsp(nextText || '').length;
        const shift = (offset: number) => {
            if (offset <= nodeStart) return offset;
            if (offset >= nodeStart + oldLen) return offset - (oldLen - newLen);
            return nodeStart + Math.min(offset - nodeStart, newLen);
        };
        savedSelection.start = shift(savedSelection.start);
        savedSelection.end = shift(savedSelection.end);
    };
    changed = removeSpuriousSpacesAroundChips(root, shiftSaved) || changed;
    if (changed) {
        root.normalize();
        if (
            savedSelection &&
            savedSelection.start >= 0 &&
            savedSelection.end >= 0
        ) {
            setGenPromptSelectionInEditable(root, savedSelection.start, savedSelection.end);
            saveGenPromptCursorPos(root);
        }
    }
    return changed;
}

function previousTextEndsWithCaretAnchor(chip: HTMLElement): Text | null {
    const prev = chip.previousSibling;
    if (prev?.nodeType !== Node.TEXT_NODE) return null;
    const text = prev.textContent || '';
    if (!text.endsWith(PROMPT_CHIP_CARET_ZWSP)) return null;
    return prev as Text;
}

/**
 * 光标必须落在标签前的文本锚点里。
 * setStartBefore(chip) 会贴在 contenteditable=false 标签的边框上，Chromium 把输入法光标画进标签背景下面。
 */
export function placeCaretPointBeforeChip(chip: HTMLElement): { node: Node; offset: number } | null {
    const parent = chip.parentNode;
    if (!parent) return null;
    const existing = previousTextEndsWithCaretAnchor(chip);
    if (existing) {
        return { node: existing, offset: (existing.textContent || '').length };
    }
    const anchor = document.createTextNode(PROMPT_CHIP_CARET_ZWSP);
    parent.insertBefore(anchor, chip);
    return { node: anchor, offset: 1 };
}

function ensureChipCaretAnchors(root: HTMLElement): boolean {
    let changed = splitChipCaretTextNodes(root);

    for (const node of [...root.childNodes]) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const chip = node as HTMLElement;
        if (!isPromptChipElement(chip)) continue;

        if (!previousTextEndsWithCaretAnchor(chip)) {
            root.insertBefore(document.createTextNode(PROMPT_CHIP_CARET_ZWSP), chip);
            changed = true;
        }

        const next = chip.nextSibling;
        if (next?.nodeType === Node.TEXT_NODE) {
            const raw = next.textContent || '';
            if (raw === PROMPT_CHIP_CARET_ZWSP) continue;
            if (/^[\t ]+$/.test(raw)) {
                (next as Text).textContent = PROMPT_CHIP_CARET_ZWSP;
                changed = true;
                continue;
            }
            if (raw.length > 0) {
                // 用户正文紧挨芯片：在芯片与正文之间补独立 ZWSP，不覆盖正文
                root.insertBefore(document.createTextNode(PROMPT_CHIP_CARET_ZWSP), next);
                changed = true;
                continue;
            }
        }

        appendPromptChipCaretAnchor(root, next);
        changed = true;
    }
    return changed;
}

/** 展平误生成的块级壳、去掉芯片旁幽灵空格、补齐 ZWSP 光标锚点 */
export function normalizePromptChipEditableDom(
    root: HTMLElement,
    options?: { restoreCursor?: boolean },
): boolean {
    if (typeof window === 'undefined') return false;
    const restoreCursor = options?.restoreCursor !== false;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const editorActive =
        restoreCursor && (active === root || (!!active && root.contains(active)));
    const selection = editorActive ? window.getSelection() : null;
    const hadFocus = !!(selection?.anchorNode && root.contains(selection.anchorNode));
    const savedSelection = hadFocus ? readGenPromptSelectionOffsets(root) : null;

    let changed = false;
    changed = splitChipCaretTextNodes(root) || changed;
    changed = flattenPlainBlocks(root) || changed;
    changed = removeSpuriousSpacesAroundChips(root) || changed;
    changed = ensureChipCaretAnchors(root) || changed;

    if (changed) {
        root.normalize();
    }

    if (
        changed &&
        savedSelection !== null &&
        hadFocus &&
        savedSelection.start >= 0 &&
        savedSelection.end >= 0
    ) {
        setGenPromptSelectionInEditable(root, savedSelection.start, savedSelection.end);
    }

    return changed;
}

export function placeCursorAtEndOfPromptEditable(root: HTMLElement): void {
    if (typeof window === 'undefined') return;
    splitChipCaretTextNodes(root);
    const text = extractGenNodePromptFromContentEditable(root);
    setCursorToOffsetInEditable(root, text.length);
}

export function placeCursorAfterPromptChip(root: HTMLElement, chip: HTMLElement): void {
    if (typeof window === 'undefined') return;
    const selection = window.getSelection();
    if (!selection) return;

    normalizePromptChipEditableDom(root, { restoreCursor: false });

    let anchor = chip.nextSibling;
    if (
        anchor?.nodeType === Node.TEXT_NODE &&
        (anchor.textContent || '').includes(PROMPT_CHIP_CARET_ZWSP)
    ) {
        const text = anchor.textContent || '';
        const idx = text.indexOf(PROMPT_CHIP_CARET_ZWSP);
        const range = document.createRange();
        range.setStart(anchor, idx + 1);
        range.collapse(true);
        applyChipCaretRange(selection, range);
        root.dataset.cursorPos = String(getCursorOffsetInGenPromptEditable(root));
        return;
    }

    anchor = appendPromptChipCaretAnchor(chip.parentNode || root, anchor);
    const range = document.createRange();
    range.setStart(anchor, 1);
    range.collapse(true);
    applyChipCaretRange(selection, range);
    root.dataset.cursorPos = String(getCursorOffsetInGenPromptEditable(root));
}

function applyCaretBeforeChip(root: HTMLElement, chip: HTMLElement, selection: Selection): boolean {
    if (!chip.isConnected) return false;
    const point = placeCaretPointBeforeChip(chip);
    if (!point) return false;
    const range = document.createRange();
    range.setStart(point.node, point.offset);
    range.collapse(true);
    if (!applyChipCaretRange(selection, range)) return false;
    root.dataset.cursorPos = String(getCursorOffsetInGenPromptEditable(root));
    return true;
}

/** 点击提示词标签时：光标落在标签前面的锚点上，避免被标签背景挡住 */
export function placeCursorBeforePromptChip(root: HTMLElement, chip: HTMLElement): void {
    if (typeof window === 'undefined') return;
    const selection = window.getSelection();
    if (!selection) return;

    normalizePromptChipEditableDom(root, { restoreCursor: false });
    if (!applyCaretBeforeChip(root, chip, selection)) return;

    // 浏览器 click 默认会把光标甩到 contenteditable=false 标签后面，再落一次钉住
    requestAnimationFrame(() => {
        const live = window.getSelection();
        if (!live || !chip.isConnected) return;
        applyCaretBeforeChip(root, chip, live);
    });
}

export function getEditablePlainTextLength(node: Node): number {
    if (node.nodeType === Node.TEXT_NODE) {
        return stripPromptChipCaretZwsp((node as Text).textContent || '').length;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return 0;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') return 1;
    if (el.tagName === 'DIV' || el.tagName === 'P') {
        return extractGenNodePromptFromContentEditable(el).length;
    }
    return stripPromptChipCaretZwsp(el.textContent || '').length;
}
