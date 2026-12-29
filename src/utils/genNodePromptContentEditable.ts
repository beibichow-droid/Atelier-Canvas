/**
 * 从生图/视频节点 contenteditable 提示词区提取纯文本（与 GenImageVideoNodeInline 中 PromptInputWithTags 的 DOM 结构一致）。
 * 供防抖未落库时从 DOM 取最新文案，以及 useGeneration 打组执行与 node.prompt 对齐。
 */
import { stripPromptChipCaretZwsp } from './promptChipCaret';
import { getPlainTextOffsetBeforeElement } from './promptEditableCursor';
import { serializeTextNodeMarkdownDom } from './textNodeMarkdownDom';

function isPromptMarkdownRoot(el: HTMLElement): boolean {
    return (
        el.hasAttribute('data-prompt-md-root') ||
        el.classList.contains('text-node-rich-root') ||
        el.classList.contains('prompt-md-rich-root')
    );
}

export function extractGenNodePromptFromContentEditable(element: HTMLElement): string {
    // 语音节点等仍用 textarea：取值走 value，保证参考条点击插入 @N 可用
    if (element instanceof HTMLTextAreaElement || element.tagName === 'TEXTAREA') {
        return (element as HTMLTextAreaElement).value || '';
    }
    // 整棵编辑器几乎全是 markdown 根时，直接序列化（保留加粗/字号标记）
    if (isPromptMarkdownRoot(element)) {
        return serializeTextNodeMarkdownDom(element);
    }
    const onlyMdRoot =
        element.childNodes.length === 1 &&
        element.firstElementChild instanceof HTMLElement &&
        isPromptMarkdownRoot(element.firstElementChild);
    if (onlyMdRoot) {
        return serializeTextNodeMarkdownDom(element);
    }

    let text = '';
    element.childNodes.forEach((child, index) => {
        if (child.nodeType === Node.TEXT_NODE) {
            text += stripPromptChipCaretZwsp(child.textContent || '');
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            const el = child as HTMLElement;
            if (isPromptMarkdownRoot(el)) {
                if (index > 0 || text.length > 0) text += '\n';
                text += serializeTextNodeMarkdownDom(el);
                return;
            }
            if (el.hasAttribute('data-tag')) {
                const tagContent = el.getAttribute('data-tag-content') || '';
                text += `【${tagContent}】`;
            } else if (el.hasAttribute('data-video')) {
                text += el.textContent || '';
            } else if (el.hasAttribute('data-element')) {
                text += el.textContent || '';
            } else if (el.hasAttribute('data-magic-item')) {
                text += el.getAttribute('data-magic-raw') || el.textContent || '';
            } else if (el.hasAttribute('data-smart-edit-protocol')) {
                text += el.getAttribute('data-smart-edit-raw') || el.textContent || '';
            } else if (el.hasAttribute('data-prompt-connector')) {
                text += el.getAttribute('data-connector-raw') || '';
            } else if (el.hasAttribute('data-prompt-ref')) {
                text += el.getAttribute('data-ref-raw') || '';
            } else if (el.hasAttribute('data-image')) {
                text += el.textContent || '';
            } else if (el.tagName === 'BR') {
                text += '\n';
            } else if (el.tagName === 'DIV' || el.tagName === 'P' || el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3') {
                // 首个块级子节点前不加换行，避免浏览器单壳 DIV 包装导致与 node.prompt 不一致
                if (index > 0 || text.length > 0) {
                    text += '\n';
                }
                text += extractGenNodePromptFromContentEditable(el);
            } else if (el.tagName === 'STRONG' || el.tagName === 'B') {
                text += `**${el.textContent || ''}**`;
            } else if (el.tagName === 'EM' || el.tagName === 'I') {
                text += `*${el.textContent || ''}*`;
            } else if (el.tagName === 'DEL' || el.tagName === 'S') {
                text += `~~${el.textContent || ''}~~`;
            } else {
                text += el.textContent || '';
            }
        }
    });
    return text;
}

/** 比较两段提示词是否语义一致（忽略多余空白，避免芯片 DOM 与纯文本轻微差异触发整段重写） */
export function genNodePromptTextsEquivalent(a: string, b: string): boolean {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    return norm(a) === norm(b);
}

/** 缩略图点击插入 @ 后，由 GenConnectedImagesStrip 打上此标记以触发 pill 升级（聚焦打字期间不做 DOM 重写） */
export const GEN_PROMPT_PENDING_REF_PILL_UPGRADE = 'data-pending-ref-pill-upgrade';

/** 缩略图条：按已保存偏移插入文案并刷新 pill（避免 focus 后 execCommand 落到末尾） */
export const GEN_PROMPT_APPLY_TEXT_EVENT = 'gen-prompt-apply-text';

/**
 * 生成前 / 失焦前：强制把 contentEditable 未落库文案 sync 到 node.prompt。
 * PromptInputWithTags 监听此事件并调用 flushPendingPromptToParent。
 */
export const GEN_PROMPT_FLUSH_EVENT = 'gen-prompt-flush';

/** 向指定节点提示词编辑区派发 flush（生成按钮 mousedown / handleStartGenerate 调用） */
export function flushGenNodePromptEditor(nodeId: string): void {
    const el = getGenNodePromptEditorElement(nodeId);
    if (!el) return;
    el.dispatchEvent(new CustomEvent(GEN_PROMPT_FLUSH_EVENT));
}

export type GenPromptApplyTextDetail = {
    text: string;
    cursor: number;
    pillUpgrade?: boolean;
};

/** 读取 data-cursor-pos 或末尾，作为缩略图插入 @ 的纯文本偏移 */
export function resolveGenPromptInsertOffset(root: HTMLElement): number {
    const text = extractGenNodePromptFromContentEditable(root);
    const saved = parseInt(root.dataset.cursorPos || '', 10);
    if (Number.isNaN(saved)) return text.length;
    return Math.min(Math.max(0, saved), text.length);
}

/** 读取已保存的选区（点缩略图前由 saveGenPromptCursorPos 写入），无选区时 start === end */
function readGenPromptSavedSelectionRange(root: HTMLElement): { start: number; end: number } {
    const textLen = extractGenNodePromptFromContentEditable(root).length;
    const cursor = parseInt(root.dataset.cursorPos || '', 10);
    const selStart = parseInt(root.dataset.selectionStart || '', 10);
    const selEnd = parseInt(root.dataset.selectionEnd || '', 10);
    if (!Number.isNaN(selStart) && !Number.isNaN(selEnd) && selEnd > selStart) {
        return {
            start: Math.min(Math.max(0, selStart), textLen),
            end: Math.min(Math.max(0, selEnd), textLen),
        };
    }
    const pos = Number.isNaN(cursor) ? textLen : Math.min(Math.max(0, cursor), textLen);
    return { start: pos, end: pos };
}

function clearGenPromptSavedSelectionAttrs(root: HTMLElement): void {
    delete root.dataset.selectionStart;
    delete root.dataset.selectionEnd;
}

export function buildGenPromptTextWithInsert(root: HTMLElement, insert: string): {
    text: string;
    offset: number;
    cursor: number;
} {
    const plain = extractGenNodePromptFromContentEditable(root);
    const { start, end } = readGenPromptSavedSelectionRange(root);
    const text = plain.slice(0, start) + insert + plain.slice(end);
    clearGenPromptSavedSelectionAttrs(root);
    return { text, offset: start, cursor: start + insert.length };
}

/** 若当前画布上存在该节点的提示词编辑区，则返回其 DOM 元素，否则 null */
export function getGenNodePromptEditorElement(nodeId: string): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const safeNodeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(nodeId) : nodeId;
    return document.querySelector(`[data-node-id="${safeNodeId}"][data-prompt-editor-area="true"]`) as HTMLElement | null;
}

/** Agent / 增强提示词写入后立刻画进可见输入框，避免只落在 node.prompt 而编辑区仍是旧稿。 */
export function applyAgentPromptToGenNodeEditor(nodeId: string, prompt: string): void {
    const text = String(prompt || '').trim();
    if (!text) return;
    const editable = getGenNodePromptEditorElement(nodeId);
    if (!editable) return;
    editable.dispatchEvent(
        new CustomEvent<GenPromptApplyTextDetail>(GEN_PROMPT_APPLY_TEXT_EVENT, {
            detail: { text, cursor: text.length },
        }),
    );
}

/** 将某个 @ pill 的 token 替换为新的 @N（仅改该处 pill，不影响同文案中其它相同 token） */
export function replacePromptReferenceTokenAtPill(
    root: HTMLElement,
    pillEl: HTMLElement,
    newRawToken: string,
): { text: string; cursor: number } | null {
    const oldToken = pillEl.getAttribute('data-ref-raw') || '';
    const nextToken = String(newRawToken || '').trim();
    if (!oldToken || !nextToken) return null;
    const offset = getPlainTextOffsetBeforeElement(root, pillEl);
    if (offset === null) return null;
    const text = extractGenNodePromptFromContentEditable(root);
    const newText = text.slice(0, offset) + nextToken + text.slice(offset + oldToken.length);
    return { text: newText, cursor: offset + nextToken.length };
}

/** 粘贴文案是否含需 pill / 富文本重建的特殊 token（纯汉字长提示词走快路径） */
export function genPromptPasteNeedsRichRebuild(text: string): boolean {
    if (!text) return false;
    if (/\{\{magic_item:/.test(text)) return true;
    if (/【[^】]+】/.test(text)) return true;
    if (/<<<(?:video|element|image)_\d+>>>/.test(text)) return true;
    // 全局 regex 复用会污染 lastIndex，每次新建
    return /@(?:图片|视频|音频)\d+|@\d+/.test(text);
}

/**
 * 将纯文本写入 contentEditable（\n → <br>），避免 document.execCommand('insertText')
 * 在大段中文粘贴时阻塞主线程。调用方负责光标与 lastValue 同步。
 */
export function writePlainPromptTextToEditable(root: HTMLElement, text: string): void {
    root.innerHTML = '';
    if (!text) {
        root.appendChild(document.createTextNode(''));
        return;
    }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (i > 0) root.appendChild(document.createElement('br'));
        const line = lines[i];
        if (line) root.appendChild(document.createTextNode(line));
    }
}

/**
 * 在当前选区插入纯文本（\n → <br>）。选区无效时追加到末尾。
 * 返回插入后的纯文本偏移（光标应落在此处）。
 */
export function insertPlainTextAtGenPromptSelection(
    root: HTMLElement,
    text: string,
    selection: { start: number; end: number },
    baseText: string,
): { nextText: string; cursor: number } {
    const start = selection.start < 0 ? baseText.length : selection.start;
    const end = selection.end < 0 ? baseText.length : selection.end;
    const nextText = baseText.slice(0, start) + text + baseText.slice(end);
    const cursor = start + text.length;

    const winSel = typeof window !== 'undefined' ? window.getSelection() : null;
    const liveRange =
        winSel && winSel.rangeCount > 0 && root.contains(winSel.getRangeAt(0).commonAncestorContainer)
            ? winSel.getRangeAt(0)
            : null;

    // 大段替换或无 live 选区：整段纯文本重写更快、更稳
    const replaceSpan = Math.max(0, end - start);
    if (!liveRange || text.length >= 120 || replaceSpan >= 120) {
        writePlainPromptTextToEditable(root, nextText);
        return { nextText, cursor };
    }

    liveRange.deleteContents();
    const frag = document.createDocumentFragment();
    const lines = text.split('\n');
    let last: Node | null = null;
    for (let i = 0; i < lines.length; i++) {
        if (i > 0) {
            last = document.createElement('br');
            frag.appendChild(last);
        }
        if (lines[i]) {
            last = document.createTextNode(lines[i]);
            frag.appendChild(last);
        }
    }
    if (!last) {
        last = document.createTextNode('');
        frag.appendChild(last);
    }
    liveRange.insertNode(frag);
    if (winSel && last) {
        const caret = document.createRange();
        if (last.nodeType === Node.TEXT_NODE) {
            caret.setStart(last, (last.textContent || '').length);
        } else {
            caret.setStartAfter(last);
        }
        caret.collapse(true);
        try {
            if (last.isConnected) {
                winSel.removeAllRanges();
                winSel.addRange(caret);
            }
        } catch {
            /* contentEditable 被替换后 Range 已脱离 document */
        }
    }
    return { nextText, cursor };
}
