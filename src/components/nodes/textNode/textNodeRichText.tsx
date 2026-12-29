import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tokenizeImageInfoJson } from '../../../utils/imageInfoJson';

/** 富文本字号标记（存储在文本行首，非 Markdown 标题） */
const TEXT_NODE_SIZE_LG_PREFIX = '::lg:: ';

const TEXT_NODE_SIZE_SM_PREFIX = '::sm:: ';

const TEXT_NODE_SIZE_CLASS_LG = 'text-node-size-lg';

const TEXT_NODE_SIZE_CLASS_MD = 'text-node-size-md';

const TEXT_NODE_SIZE_CLASS_SM = 'text-node-size-sm';

const TEXT_NODE_HR_CLASS = 'text-node-hr-spaced';

function renderTextNodeInlineMarkdown(text: string): React.ReactNode[] {
    const nodes: React.ReactNode[] = [];
    const pattern = /(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let key = 0;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
        const token = match[0];
        if (token.startsWith('***')) {
            nodes.push(<strong key={`strong-em-${key++}`}><em>{token.slice(3, -3)}</em></strong>);
        } else if (token.startsWith('**') || token.startsWith('__')) {
            nodes.push(<strong key={`strong-${key++}`}>{token.slice(2, -2)}</strong>);
        } else if (token.startsWith('~~')) {
            nodes.push(<del key={`del-${key++}`}>{token.slice(2, -2)}</del>);
        } else if (token.startsWith('`')) {
            nodes.push(
                <code key={`code-${key++}`} className="rounded bg-black/15 px-1 py-0.5 font-mono text-[0.9em]">
                    {token.slice(1, -1)}
                </code>
            );
        } else {
            nodes.push(<em key={`em-${key++}`}>{token.slice(1, -1)}</em>);
        }
        lastIndex = match.index + token.length;
    }
    if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
    return nodes;
}

export function TextNodeLoadingSkeleton({ isDark }: { isDark: boolean }) {
    const bar = `h-2 rounded-sm sketch-skeleton-pulse ${isDark ? 'bg-white/20' : 'bg-gray-200'}`;
    return (
        <div className="pointer-events-none space-y-2 p-2" aria-hidden>
            <div className={`w-full ${bar}`} />
            <div className={`w-2/3 ${bar}`} />
            <div className={`w-1/3 ${bar}`} />
        </div>
    );
}

export type TextNodeFontSize = 'sm' | 'md' | 'lg';

export function textNodeBaseFontClass(size: TextNodeFontSize): string {
    if (size === 'lg') return 'text-node-body--lg';
    if (size === 'sm') return 'text-node-body--sm';
    return '';
}

export function normalizeTextNodeFontSize(raw: unknown): TextNodeFontSize {
    if (raw === 'sm' || raw === 'lg') return raw;
    return 'md';
}

function textNodeSizeClassName(size: TextNodeFontSize): string {
    if (size === 'lg') return TEXT_NODE_SIZE_CLASS_LG;
    if (size === 'sm') return TEXT_NODE_SIZE_CLASS_SM;
    return TEXT_NODE_SIZE_CLASS_MD;
}

function textNodeHrClassName(_isDark: boolean): string {
    return `${TEXT_NODE_HR_CLASS} block w-full border-0`;
}

function textNodeHrInsertHtml(isDark: boolean): string {
    const hrClass = textNodeHrClassName(isDark);
    return `<hr class="${hrClass}" />`;
}

function stripTextNodeLineFormatPrefix(line: string): string {
    return line
        .replace(/^::(?:sm|lg)::\s+/, '')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(\s*)([-*]|\d+\.)\s+/, '$1');
}

function serializeTextNodeBlockLine(node: HTMLElement, inlineText: (node: Node) => string): string {
    const tag = node.tagName;
    const text = inlineText(node).trim();
    if (tag === 'H1') return `# ${text}`.trimEnd();
    if (tag === 'H2') return `## ${text}`.trimEnd();
    if (tag === 'H3') return `### ${text}`.trimEnd();
    if (node.classList.contains(TEXT_NODE_SIZE_CLASS_LG)) {
        return `${TEXT_NODE_SIZE_LG_PREFIX}${text}`.trimEnd();
    }
    if (node.classList.contains(TEXT_NODE_SIZE_CLASS_SM)) {
        return `${TEXT_NODE_SIZE_SM_PREFIX}${text}`.trimEnd();
    }
    return inlineText(node).trimEnd();
}

function getTextNodeRichBlockElement(node: Node | null, root: HTMLElement): HTMLElement | null {
    let current: Node | null = node;
    while (current && current !== root) {
        if (current instanceof HTMLElement) {
            const tag = current.tagName;
            if (tag === 'DIV' && current.classList.contains('text-node-rich-root')) {
                current = current.parentElement;
                continue;
            }
            if (['P', 'DIV', 'H1', 'H2', 'H3', 'LI', 'BLOCKQUOTE'].includes(tag)) {
                return current;
            }
        }
        current = current.parentElement;
    }
    return null;
}

function stripTextNodeLineSizePrefixes(text: string): string {
    return text
        .split('\n')
        .map(stripTextNodeLineFormatPrefix)
        .join('\n');
}

function renderTextNodeMarkdownBlocks(
    text: string,
    isDark: boolean,
    preserveBlankLines = false,
): React.ReactNode[] {
    const lines = text.split('\n');
    const blocks: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
            // 预览与编辑使用同样的空段落，避免切换时正文位置跳动。
            if (preserveBlankLines) {
                blocks.push(
                    <div key={`blank-${i}`} className="text-node-blank-line" aria-hidden>
                        <br />
                    </div>,
                );
            }
            i += 1;
            continue;
        }
        if (/^---+$/.test(trimmed)) {
            blocks.push(
                <div key={`hr-wrap-${i}`} className="text-node-hr-wrap">
                    <hr className={textNodeHrClassName(isDark)} />
                </div>
            );
            i += 1;
            continue;
        }
        const sizedLine = /^::(sm|lg)::\s*(.+)$/.exec(line);
        if (sizedLine) {
            const size: TextNodeFontSize = sizedLine[1] === 'lg' ? 'lg' : 'sm';
            blocks.push(
                <p key={`size-${i}`} className={`whitespace-pre-wrap ${textNodeSizeClassName(size)}`}>
                    {renderTextNodeInlineMarkdown(sizedLine[2])}
                </p>
            );
            i += 1;
            continue;
        }
        const legacyHeading = /^(#{1,3})\s+(.+)$/.exec(line);
        if (legacyHeading) {
            const level = legacyHeading[1].length;
            const headingContent = renderTextNodeInlineMarkdown(legacyHeading[2]);
            if (level === 1) {
                blocks.push(<h1 key={`heading-${i}`} className="whitespace-pre-wrap">{headingContent}</h1>);
            } else if (level === 2) {
                blocks.push(<h2 key={`heading-${i}`} className="whitespace-pre-wrap">{headingContent}</h2>);
            } else {
                blocks.push(<h3 key={`heading-${i}`} className="whitespace-pre-wrap">{headingContent}</h3>);
            }
            i += 1;
            continue;
        }
        const quote = /^>\s?(.+)$/.exec(line);
        if (quote) {
            const quoteLines: React.ReactNode[] = [];
            while (i < lines.length) {
                const m = /^>\s?(.+)$/.exec(lines[i]);
                if (!m) break;
                quoteLines.push(<div key={`quote-line-${i}`}>{renderTextNodeInlineMarkdown(m[1])}</div>);
                i += 1;
            }
            blocks.push(
                <blockquote key={`quote-${i}`} className="text-node-quote">
                    {quoteLines}
                </blockquote>
            );
            continue;
        }
        const bullet = /^\s*[-*+•]\s+(.+)$/.exec(line);
        if (bullet) {
            const items: React.ReactNode[] = [];
            while (i < lines.length) {
                const m = /^\s*[-*+•]\s+(.+)$/.exec(lines[i]);
                if (!m) break;
                items.push(<li key={`li-${i}`}>{renderTextNodeInlineMarkdown(m[1])}</li>);
                i += 1;
            }
            blocks.push(<ul key={`ul-${i}`}>{items}</ul>);
            continue;
        }
        const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
        if (ordered) {
            const items: React.ReactNode[] = [];
            while (i < lines.length) {
                const m = /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]);
                if (!m) break;
                items.push(<li key={`oli-${i}`}>{renderTextNodeInlineMarkdown(m[1])}</li>);
                i += 1;
            }
            blocks.push(<ol key={`ol-${i}`}>{items}</ol>);
            continue;
        }

        const paragraphLines: string[] = [];
        while (i < lines.length) {
            const current = lines[i];
            if (!current.trim()) break;
            if (/^::(?:sm|lg)::\s+/.test(current) || /^(#{1,3})\s+/.test(current) || /^>\s?/.test(current) || /^\s*[-*+•]\s+/.test(current) || /^\s*\d+[.)]\s+/.test(current) || /^---+$/.test(current.trim())) break;
            paragraphLines.push(current);
            i += 1;
        }
        if (paragraphLines.length > 0) {
            blocks.push(
                <p key={`p-${i}`} className="whitespace-pre-wrap">
                    {renderTextNodeInlineMarkdown(paragraphLines.join('\n'))}
                </p>
            );
        } else {
            i += 1;
        }
    }

    return blocks;
}

function renderImageInfoJsonBody(text: string, isDark: boolean): React.ReactNode {
    const colors = isDark
        ? { key: '#8fb8ff', str: '#c3e88d', num: '#f7a76c', text: 'inherit' }
        : { key: '#2563eb', str: '#15803d', num: '#c2410c', text: 'inherit' };
    return (
        <div className="whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.6]">
            {tokenizeImageInfoJson(text).map((token, index) => (
                <span key={index} style={{ color: colors[token.kind] }}>
                    {token.value}
                </span>
            ))}
        </div>
    );
}

export function renderTextNodeBodyContent(
    text: string,
    isDark: boolean,
    streamingPlain = false,
    useMarkdownPreview = false,
    imageInfoJson = false,
): React.ReactNode {
    if (!text) return null;
    if (imageInfoJson) return renderImageInfoJsonBody(text, isDark);
    if (streamingPlain || !useMarkdownPreview) {
        return <div className="whitespace-pre-wrap">{text}</div>;
    }
    return renderTextNodeMarkdownBlocks(text, isDark, true);
}

function escapeTextNodeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export function normalizeTextNodeDuplicateLines(raw: string): string {
    // 重复段落与不同的首尾格式都是合法内容；修复只限于工具栏操作边界。
    return String(raw || '')
        .replace(/\r\n/g, '\n')
        .replace(/\u200b/g, '')
        .trim();
}

function canonicalizeTextNodeFormatting(text: string): string {
    return text
        .split('\n')
        .filter((line) => !/^\s*---+\s*$/.test(line))
        .map((line) => stripTextNodeLineFormatPrefix(line))
        .join('\n')
        .replace(/\*\*\*|\*\*|\*|__|~~|`/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Chromium 的 contentEditable 在块格式切换时，偶发把旧根节点与格式化后的根节点同时保留。
 * 仅在新文本明确包含“旧正文 + 同内容格式化副本”时保留格式化副本，避免误伤正常粘贴。
 */
export function stabilizeTextNodeToolbarSerialization(nextText: string, previousText: string): string {
    const next = normalizeTextNodeDuplicateLines(nextText);
    const previous = normalizeTextNodeDuplicateLines(previousText);
    if (!next || !previous || next === previous) return next;
    const previousCanonical = canonicalizeTextNodeFormatting(previous);
    if (!previousCanonical) return next;
    const trimDividerBoundary = (value: string) => value
        .replace(/^(?:\s*---+\s*)+/, '')
        .replace(/(?:\s*---+\s*)+$/, '')
        .trim();

    if (next.startsWith(previous)) {
        const formattedTail = trimDividerBoundary(next.slice(previous.length));
        if (formattedTail && formattedTail !== previous && canonicalizeTextNodeFormatting(formattedTail) === previousCanonical) {
            return formattedTail;
        }
    }
    if (next.endsWith(previous)) {
        const formattedHead = trimDividerBoundary(next.slice(0, -previous.length));
        if (formattedHead && formattedHead !== previous && canonicalizeTextNodeFormatting(formattedHead) === previousCanonical) {
            return formattedHead;
        }
    }
    return next;
}

export function finalizeTextNodeStorageText(raw: string): string {
    return normalizeTextNodeDuplicateLines(raw);
}

export function textNodeHasInlineMarkdown(text: string): boolean {
    if (!text.trim()) return false;
    return (
        /\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|~~[^~\n]+~~|`[^`\n]+`/.test(text) ||
        /^#{1,3}\s/m.test(text) ||
        /^::(?:sm|lg)::\s/m.test(text) ||
        /^---+\s*$/m.test(text) ||
        /^>\s?/m.test(text) ||
        /^\s*[-*+•]\s+/m.test(text) ||
        /^\s*\d+[.)]\s+/m.test(text)
    );
}

const TEXT_NODE_EMPTY_RICH_HTML = '<p><br></p>';

function resolveTextNodeRichContentRoot(root: HTMLElement): HTMLElement {
    if (root.classList.contains('text-node-rich-root')) return root;
    return (root.querySelector(':scope > .text-node-rich-root') as HTMLElement | null) ?? root;
}

export function getTextNodeEditorScrollHost(el: HTMLElement): HTMLElement {
    if (el instanceof HTMLTextAreaElement) return el;
    const host = el.closest('[data-scrollable="true"]');
    return host instanceof HTMLElement ? host : el;
}

function isTextNodeEditorLeadingChromeNode(node: Node): boolean {
    if (node.nodeType === Node.TEXT_NODE) {
        return !(node.textContent || '').replace(/\u200b/g, '').trim();
    }
    if (!(node instanceof HTMLElement)) return false;
    if (node.tagName === 'BR') return true;
    if (node.classList.contains('text-node-hr-wrap') || node.tagName === 'HR') return false;
    const text = (node.innerText || '').replace(/\u200b/g, '').trim();
    if (text) return false;
    if (node.querySelector('img, hr, ul, ol, table')) return false;
    return true;
}

/** Chromium 在 contenteditable 根上常会插一个空段/br，编辑态顶部多出一行 */
export function stripTextNodeEditorLeadingChrome(editor: HTMLElement) {
    const root = resolveTextNodeRichContentRoot(editor);
    while (root.childNodes.length > 1 && root.firstChild && isTextNodeEditorLeadingChromeNode(root.firstChild)) {
        root.removeChild(root.firstChild);
    }
}

export function initTextNodeEditorContent(
    editor: HTMLElement,
    text: string,
    isDark: boolean,
    useMarkdownPreview: boolean
) {
    if (useMarkdownPreview) {
        editor.innerHTML = buildTextNodeEditHtml(text, isDark, true);
        stripTextNodeEditorLeadingChrome(editor);
        return;
    }
    editor.replaceChildren();
    const normalized = normalizeTextNodeDuplicateLines(text);
    if (normalized) editor.textContent = normalized;
}

function buildTextNodeEditHtml(text: string, isDark: boolean, useMarkdownPreview: boolean): string {
    const normalized = normalizeTextNodeDuplicateLines(text);
    if (!normalized) {
        return useMarkdownPreview ? TEXT_NODE_EMPTY_RICH_HTML : '';
    }
    if (!useMarkdownPreview) {
        return `<div class="whitespace-pre-wrap leading-relaxed">${escapeTextNodeHtml(normalized)}</div>`;
    }
    // 编辑初始化保留空行占位块，保证「A\n\nB」编辑往返不丢段落分隔
    return renderToStaticMarkup(<>{renderTextNodeMarkdownBlocks(normalized, isDark, true)}</>);
}

export function serializeTextNodeRichEditor(root: HTMLElement): string {
    const contentRoot = resolveTextNodeRichContentRoot(root);

    const inlineText = (node: Node): string => {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
        if (!(node instanceof HTMLElement)) return '';
        const inner = Array.from(node.childNodes).map(inlineText).join('');
        if (node.tagName === 'STRONG' || node.tagName === 'B') return `**${inner}**`;
        if (node.tagName === 'EM' || node.tagName === 'I') return `*${inner}*`;
        if (node.tagName === 'DEL' || node.tagName === 'S' || node.tagName === 'STRIKE') return `~~${inner}~~`;
        if (node.tagName === 'CODE') return `\`${inner}\``;
        if (node.tagName === 'BR') return '\n';
        return inner;
    };

    const lines: string[] = [];
    Array.from(contentRoot.childNodes).forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            const text = node.textContent || '';
            if (text.trim()) lines.push(text);
            return;
        }
        if (!(node instanceof HTMLElement)) return;
        const tag = node.tagName;
        if (tag === 'DIV' && node.classList.contains('text-node-hr-wrap')) {
            lines.push('---');
            return;
        }
        if (tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'P' || tag === 'DIV') {
            lines.push(serializeTextNodeBlockLine(node, inlineText));
            return;
        }
        if (tag === 'BLOCKQUOTE') {
            inlineText(node).split('\n').filter(Boolean).forEach((line) => lines.push(`> ${line}`));
            return;
        }
        if (tag === 'UL' || tag === 'OL') {
            Array.from(node.children).forEach((child, idx) => {
                const prefix = tag === 'OL' ? `${idx + 1}. ` : '- ';
                lines.push(`${prefix}${inlineText(child).trim()}`);
            });
            return;
        }
        if (tag === 'HR') {
            lines.push('---');
            return;
        }
        lines.push(inlineText(node).trimEnd());
    });

    // 保留空行段落（filter 掉会让「A\n\nB」编辑往返后变「A\nB」），仅压缩连续空行为至多一个空行
    const joined = lines
        .map((line) => line.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return normalizeTextNodeDuplicateLines(joined);
}

function applyEditorRange(selection: Selection, range: Range, editor?: Node | null): boolean {
    const start = range.startContainer;
    if (!start?.isConnected) return false;
    if (editor && (!editor.isConnected || !editor.contains(start))) return false;
    try {
        selection.removeAllRanges();
        selection.addRange(range);
        return true;
    } catch {
        return false;
    }
}

function restoreTextNodeEditorSelection(editor: HTMLElement, saved: Range | null) {
    if (!editor.isConnected) return;
    editor.focus();
    const selection = window.getSelection();
    if (!selection) return;
    if (saved && applyEditorRange(selection, saved, editor)) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    applyEditorRange(selection, range, editor);
}

export function applyRichEditorMarkdownAction(
    editor: HTMLElement,
    action: TextToolbarAction,
    saved: Range | null,
    isDark: boolean
) {
    restoreTextNodeEditorSelection(editor, saved);
    if (action === 'bold') document.execCommand('bold');
    else if (action === 'italic') document.execCommand('italic');
    else if (action === 'heading1') document.execCommand('formatBlock', false, 'h1');
    else if (action === 'heading2') document.execCommand('formatBlock', false, 'h2');
    else if (action === 'heading3') document.execCommand('formatBlock', false, 'h3');
    else if (action === 'paragraph') document.execCommand('formatBlock', false, 'p');
    else if (action === 'bulletList') document.execCommand('insertUnorderedList');
    else if (action === 'numberedList') document.execCommand('insertOrderedList');
    else if (action === 'divider') {
        const selection = window.getSelection();
        if (selection?.rangeCount) {
            const range = selection.getRangeAt(0);
            if (editor.contains(range.startContainer)) {
                range.collapse(false);
                applyEditorRange(selection, range, editor);
            }
        }
        document.execCommand('insertHTML', false, textNodeHrInsertHtml(isDark));
    }
}

export function readTextNodeToolbarState(editor: HTMLElement, selection: Selection | null): TextToolbarState {
    if (!selection?.anchorNode || !editor.contains(selection.anchorNode)) return DEFAULT_TEXT_TOOLBAR_STATE;
    const anchorElement = selection.anchorNode instanceof HTMLElement
        ? selection.anchorNode
        : selection.anchorNode.parentElement;
    if (!anchorElement) return DEFAULT_TEXT_TOOLBAR_STATE;
    const block = getTextNodeRichBlockElement(selection.anchorNode, editor);
    const tag = block?.tagName;
    const blockType: TextToolbarState['block'] =
        tag === 'H1' ? 'heading1' : tag === 'H2' ? 'heading2' : tag === 'H3' ? 'heading3' : 'paragraph';
    const closestInsideEditor = (selector: string) => {
        const match = anchorElement.closest(selector);
        return Boolean(match && editor.contains(match));
    };
    return {
        block: blockType,
        bold: closestInsideEditor('strong, b') || document.queryCommandState('bold'),
        italic: closestInsideEditor('em, i') || document.queryCommandState('italic'),
        bulletList: closestInsideEditor('ul'),
        numberedList: closestInsideEditor('ol'),
    };
}

export function applyTextToolbarActionToPlainValue(
    value: string,
    selectionStart: number,
    selectionEnd: number,
    action: TextToolbarAction
): string {
    const start = Math.max(0, Math.min(selectionStart, value.length));
    const end = Math.max(start, Math.min(selectionEnd, value.length));
    if (action === 'divider') {
        // 分割线只插入在选区之后，绝不替换选中的正文。
        const before = value.slice(0, end).replace(/\s*$/, '');
        const after = value.slice(end).replace(/^\s*/, '');
        return [before, '---', after].filter(Boolean).join('\n');
    }
    if (action === 'bold' || action === 'italic') {
        const wrap = action === 'bold' ? '**' : '*';
        const from = start === end && value ? 0 : start;
        const to = start === end && value ? value.length : end;
        const selected = value.slice(from, to);
        if (selected.startsWith(wrap) && selected.endsWith(wrap) && selected.length >= wrap.length * 2) {
            return `${value.slice(0, from)}${selected.slice(wrap.length, -wrap.length)}${value.slice(to)}`;
        }
        if (
            from >= wrap.length &&
            value.slice(from - wrap.length, from) === wrap &&
            value.slice(to, to + wrap.length) === wrap
        ) {
            return `${value.slice(0, from - wrap.length)}${selected}${value.slice(to + wrap.length)}`;
        }
        return `${value.slice(0, from)}${wrap}${selected}${wrap}${value.slice(to)}`;
    }

    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const nextBreak = value.indexOf('\n', end);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const selectedLines = value.slice(lineStart, lineEnd).split('\n');
    const withoutBlockPrefix = (line: string) => line.replace(/^\s*(?:#{1,3}\s+|[-*+]\s+|\d+[.)]\s+)/, '');
    const nonEmptyLines = selectedLines.filter((line) => line.trim());
    const hasActionPrefix = (line: string) => {
        if (action === 'heading1') return /^\s*#\s+/.test(line);
        if (action === 'heading2') return /^\s*##\s+/.test(line);
        if (action === 'heading3') return /^\s*###\s+/.test(line);
        if (action === 'bulletList') return /^\s*[-*+]\s+/.test(line);
        if (action === 'numberedList') return /^\s*\d+[.)]\s+/.test(line);
        return false;
    };
    const shouldRemove = action !== 'paragraph' && nonEmptyLines.length > 0 && nonEmptyLines.every(hasActionPrefix);
    const transformed = selectedLines.map((line, index) => {
        if (!line.trim()) return line;
        const content = withoutBlockPrefix(line);
        if (action === 'paragraph' || shouldRemove) return content;
        if (action === 'heading1') return `# ${content}`;
        if (action === 'heading2') return `## ${content}`;
        if (action === 'heading3') return `### ${content}`;
        if (action === 'bulletList') return `- ${content}`;
        if (action === 'numberedList') return `${index + 1}. ${content}`;
        return content;
    }).join('\n');
    return `${value.slice(0, lineStart)}${transformed}${value.slice(lineEnd)}`;
}

export function readPlainTextToolbarState(value: string): TextToolbarState {
    const trimmed = value.trim();
    const lines = value.split('\n').filter((line) => line.trim());
    const allLinesMatch = (pattern: RegExp) => lines.length > 0 && lines.every((line) => pattern.test(line));
    const block: TextToolbarState['block'] = allLinesMatch(/^\s*#\s+/)
        ? 'heading1'
        : allLinesMatch(/^\s*##\s+/)
            ? 'heading2'
            : allLinesMatch(/^\s*###\s+/)
                ? 'heading3'
                : 'paragraph';
    const bold = /^\*\*[\s\S]+\*\*$/.test(trimmed);
    const italic = /^\*\*\*[\s\S]+\*\*\*$/.test(trimmed) || /^\*(?!\*)[\s\S]+(?<!\*)\*$/.test(trimmed);
    return {
        block,
        bold,
        italic,
        bulletList: allLinesMatch(/^\s*[-*+]\s+/),
        numberedList: allLinesMatch(/^\s*\d+[.)]\s+/),
    };
}

function scrollRichEditorCaretIntoView(editor: HTMLElement) {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (!rect.height && !rect.width) return;
    const host = getTextNodeEditorScrollHost(editor);
    const hostRect = host.getBoundingClientRect();
    const pad = 6;
    if (rect.top < hostRect.top + pad) {
        host.scrollTop -= hostRect.top + pad - rect.top;
    } else if (rect.bottom > hostRect.bottom - pad) {
        host.scrollTop += rect.bottom - (hostRect.bottom - pad);
    }
}

export function placeCaretInTextNodeRichEditor(
    editor: HTMLElement,
    clientX: number,
    clientY: number,
    scrollOverride?: { scrollTop: number; scrollLeft: number }
) {
    if (!editor.isConnected) return;
    const host = getTextNodeEditorScrollHost(editor);
    if (scrollOverride) {
        host.scrollTop = scrollOverride.scrollTop;
        host.scrollLeft = scrollOverride.scrollLeft;
    }
    editor.focus({ preventScroll: true });
    stripTextNodeEditorLeadingChrome(editor);
    const selection = window.getSelection();
    if (!selection) return;

    let range: Range | null = null;
    const docWithCaret = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };

    if (docWithCaret.caretRangeFromPoint) {
        range = docWithCaret.caretRangeFromPoint(clientX, clientY);
    } else if (docWithCaret.caretPositionFromPoint) {
        const pos = docWithCaret.caretPositionFromPoint(clientX, clientY);
        if (pos) {
            range = document.createRange();
            range.setStart(pos.offsetNode, pos.offset);
            range.collapse(true);
        }
    }

    if (!range || !editor.contains(range.startContainer) || range.startContainer === editor) {
        range = document.createRange();
        const firstBlock = editor.querySelector('p, h1, h2, h3, li, blockquote, div') ?? editor.firstChild;
        const hostRect = host.getBoundingClientRect();
        const atStart = clientY <= hostRect.top + 28;
        if (firstBlock && atStart) {
            if (firstBlock.nodeType === Node.TEXT_NODE) {
                range.setStart(firstBlock, 0);
            } else {
                const walker = document.createTreeWalker(firstBlock, NodeFilter.SHOW_TEXT);
                const textNode = walker.nextNode();
                if (textNode) range.setStart(textNode, 0);
                else range.setStart(firstBlock, 0);
            }
            range.collapse(true);
        } else {
            range.selectNodeContents(editor);
            range.collapse(false);
        }
    }

    applyEditorRange(selection, range, editor);
    scrollRichEditorCaretIntoView(editor);
}

/** focus 本身不一定画出插入符；没有落在编辑器内的选区时补一个折叠光标 */
export function ensureTextNodeEditorHasVisibleCaret(editor: HTMLElement): boolean {
    if (!editor.isConnected) return false;
    try {
        editor.focus({ preventScroll: true });
    } catch {
        editor.focus();
    }
    const selection = window.getSelection();
    if (!selection) return false;
    if (selection.rangeCount > 0 && editor.contains(selection.anchorNode)) return true;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    return applyEditorRange(selection, range, editor);
}

export function getTextNodeEditorCaretTextOffset(editor: HTMLElement): number {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return 0;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer)) return 0;
    const preRange = range.cloneRange();
    preRange.selectNodeContents(editor);
    preRange.setEnd(range.startContainer, range.startOffset);
    return preRange.toString().length;
}

export function setTextNodeEditorCaretTextOffset(editor: HTMLElement, offset: number) {
    if (!editor.isConnected) return;
    editor.focus();
    const selection = window.getSelection();
    if (!selection) return;

    const clamped = Math.max(0, offset);
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let remaining = clamped;
    let textNode: Node | null;

    while ((textNode = walker.nextNode())) {
        const len = textNode.textContent?.length ?? 0;
        if (remaining <= len) {
            const range = document.createRange();
            range.setStart(textNode, remaining);
            range.collapse(true);
            applyEditorRange(selection, range, editor);
            return;
        }
        remaining -= len;
    }

    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    applyEditorRange(selection, range, editor);
}

export type TextToolbarAction =
    | 'sizeSmall'
    | 'sizeMedium'
    | 'sizeLarge'
    | 'heading1'
    | 'heading2'
    | 'heading3'
    | 'paragraph'
    | 'bold'
    | 'italic'
    | 'bulletList'
    | 'numberedList'
    | 'divider';

export interface TextToolbarState {
    block: 'heading1' | 'heading2' | 'heading3' | 'paragraph';
    bold: boolean;
    italic: boolean;
    bulletList: boolean;
    numberedList: boolean;
}

export const DEFAULT_TEXT_TOOLBAR_STATE: TextToolbarState = {
    block: 'paragraph',
    bold: false,
    italic: false,
    bulletList: false,
    numberedList: false,
};
