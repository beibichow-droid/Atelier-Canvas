/**
 * 文字节点 markdown 的检测 / DOM 渲染 / 反序列化。
 * 供 TextNode 与提示词输入框共用：提示词区只负责「显示」加粗与字号，不提供设置工具栏。
 */
import {
    PROMPT_REFERENCE_TOKEN_REGEX,
    type PromptReferenceDisplayItem,
    parsePromptReferenceTokenPosition,
} from './referenceStripAtTag';
import { createPromptReferenceTagSpan } from './promptReferenceTagDom';
import { appendPromptChipCaretAnchor } from './promptChipCaret';

export const TEXT_NODE_SIZE_LG_PREFIX = '::lg:: ';
export const TEXT_NODE_SIZE_SM_PREFIX = '::sm:: ';
export const TEXT_NODE_SIZE_CLASS_LG = 'text-node-size-lg';
export const TEXT_NODE_SIZE_CLASS_MD = 'text-node-size-md';
export const TEXT_NODE_SIZE_CLASS_SM = 'text-node-size-sm';
export const TEXT_NODE_HR_CLASS = 'text-node-hr';
export const PROMPT_MD_ROOT_ATTR = 'data-prompt-md-root';
export const PROMPT_MD_RAW_ATTR = 'data-prompt-md-raw';

export type TextNodeFontSize = 'sm' | 'md' | 'lg';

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

export function textNodeSizeClassName(size: TextNodeFontSize): string {
    if (size === 'lg') return TEXT_NODE_SIZE_CLASS_LG;
    if (size === 'sm') return TEXT_NODE_SIZE_CLASS_SM;
    return TEXT_NODE_SIZE_CLASS_MD;
}

export function textNodeHrClassName(_isDark: boolean): string {
    return `${TEXT_NODE_HR_CLASS} block w-full border-0`;
}

function appendTextNode(parent: HTMLElement, text: string) {
    if (!text) return;
    parent.appendChild(document.createTextNode(text));
}

/** 行内 markdown → DOM（可穿插 @N 参考 pill） */
export function appendInlineMarkdownToDom(
    parent: HTMLElement,
    text: string,
    options?: {
        isDark?: boolean;
        refItems?: PromptReferenceDisplayItem[];
    },
): void {
    const isDark = options?.isDark ?? true;
    const refItems = options?.refItems ?? [];
    const pattern =
        /(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|@(?:图片|视频|音频)\d+|@\d+)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) {
            appendTextNode(parent, text.slice(lastIndex, match.index));
        }
        const token = match[0];
        if (token.startsWith('@')) {
            const pos = parsePromptReferenceTokenPosition(token, refItems);
            const item = pos ? refItems.find((r) => r.position1Based === pos) : undefined;
            if (pos && item) {
                const pill = createPromptReferenceTagSpan({
                    rawToken: token,
                    position1Based: pos,
                    nodeName: item.nodeName,
                    thumbSrc: item.thumbSrc,
                    mediaType: item.mediaType,
                    isDark,
                    referenceItems: refItems,
                });
                parent.appendChild(pill);
                appendPromptChipCaretAnchor(parent);
            } else {
                appendTextNode(parent, token);
            }
        } else if (token.startsWith('***')) {
            const el = document.createElement('strong');
            const em = document.createElement('em');
            em.textContent = token.slice(3, -3);
            el.appendChild(em);
            parent.appendChild(el);
        } else if (token.startsWith('**') || token.startsWith('__')) {
            const el = document.createElement('strong');
            el.textContent = token.slice(2, -2);
            parent.appendChild(el);
        } else if (token.startsWith('~~')) {
            const el = document.createElement('del');
            el.textContent = token.slice(2, -2);
            parent.appendChild(el);
        } else if (token.startsWith('`')) {
            const el = document.createElement('code');
            el.className = 'rounded bg-black/15 px-1 py-0.5 font-mono text-[0.9em]';
            el.textContent = token.slice(1, -1);
            parent.appendChild(el);
        } else {
            const el = document.createElement('em');
            el.textContent = token.slice(1, -1);
            parent.appendChild(el);
        }
        lastIndex = match.index + token.length;
    }
    if (lastIndex < text.length) {
        appendTextNode(parent, text.slice(lastIndex));
    }
}

/**
 * 将整段文字节点风格 markdown 渲染进 parent。
 * 根节点带 data-prompt-md-root / data-prompt-md-raw，便于提示词区 round-trip。
 */
export function appendTextNodeMarkdownBlocksToDom(
    parent: HTMLElement,
    text: string,
    options: {
        isDark: boolean;
        refItems?: PromptReferenceDisplayItem[];
        /** 写入 raw，extract 时可直接取回 */
        rawMarkdown?: string;
    },
): void {
    const { isDark, refItems = [] } = options;
    const raw = options.rawMarkdown ?? text;
    const root = document.createElement('div');
    root.className = 'text-node-rich-root prompt-md-rich-root';
    root.setAttribute(PROMPT_MD_ROOT_ATTR, '1');
    root.setAttribute(PROMPT_MD_RAW_ATTR, raw);

    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let i = 0;

    const pushInline = (el: HTMLElement, lineText: string) => {
        appendInlineMarkdownToDom(el, lineText, { isDark, refItems });
    };

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
            i += 1;
            continue;
        }
        if (/^---+$/.test(trimmed)) {
            const wrap = document.createElement('div');
            wrap.className = 'text-node-hr-wrap';
            const hr = document.createElement('hr');
            hr.className = textNodeHrClassName(isDark);
            wrap.appendChild(hr);
            root.appendChild(wrap);
            i += 1;
            continue;
        }
        const sizedLine = /^::(sm|lg)::\s*(.+)$/.exec(line);
        if (sizedLine) {
            const size: TextNodeFontSize = sizedLine[1] === 'lg' ? 'lg' : 'sm';
            const p = document.createElement('p');
            p.className = `whitespace-pre-wrap ${textNodeSizeClassName(size)}`;
            pushInline(p, sizedLine[2]);
            root.appendChild(p);
            i += 1;
            continue;
        }
        const legacyHeading = /^(#{1,3})\s+(.+)$/.exec(line);
        if (legacyHeading) {
            const level = legacyHeading[1].length;
            const tag = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
            const heading = document.createElement(tag);
            heading.className = 'whitespace-pre-wrap';
            pushInline(heading, legacyHeading[2]);
            root.appendChild(heading);
            i += 1;
            continue;
        }
        const quote = /^>\s?(.+)$/.exec(line);
        if (quote) {
            const bq = document.createElement('blockquote');
            bq.className = 'text-node-quote';
            while (i < lines.length) {
                const m = /^>\s?(.+)$/.exec(lines[i]);
                if (!m) break;
                const row = document.createElement('div');
                pushInline(row, m[1]);
                bq.appendChild(row);
                i += 1;
            }
            root.appendChild(bq);
            continue;
        }
        const bullet = /^\s*[-*+•]\s+(.+)$/.exec(line);
        if (bullet) {
            const ul = document.createElement('ul');
            ul.className = '';
            while (i < lines.length) {
                const m = /^\s*[-*+•]\s+(.+)$/.exec(lines[i]);
                if (!m) break;
                const li = document.createElement('li');
                pushInline(li, m[1]);
                ul.appendChild(li);
                i += 1;
            }
            root.appendChild(ul);
            continue;
        }
        const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
        if (ordered) {
            const ol = document.createElement('ol');
            ol.className = '';
            while (i < lines.length) {
                const m = /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]);
                if (!m) break;
                const li = document.createElement('li');
                pushInline(li, m[1]);
                ol.appendChild(li);
                i += 1;
            }
            root.appendChild(ol);
            continue;
        }

        const paragraphLines: string[] = [];
        while (i < lines.length) {
            const current = lines[i];
            if (!current.trim()) break;
            if (
                /^::(?:sm|lg)::\s+/.test(current) ||
                /^(#{1,3})\s+/.test(current) ||
                /^>\s?/.test(current) ||
                /^\s*[-*+•]\s+/.test(current) ||
                /^\s*\d+[.)]\s+/.test(current) ||
                /^---+$/.test(current.trim())
            ) {
                break;
            }
            paragraphLines.push(current);
            i += 1;
        }
        if (paragraphLines.length > 0) {
            const p = document.createElement('p');
            p.className = 'whitespace-pre-wrap';
            pushInline(p, paragraphLines.join('\n'));
            root.appendChild(p);
        } else {
            i += 1;
        }
    }

    parent.appendChild(root);
}

function serializeInlineMarkdownFromDom(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
    if (!(node instanceof HTMLElement)) return '';
    if (node.hasAttribute('data-prompt-ref')) {
        return node.getAttribute('data-ref-raw') || '';
    }
    if (node.hasAttribute('data-prompt-chip-caret')) return '';
    const inner = Array.from(node.childNodes).map(serializeInlineMarkdownFromDom).join('');
    if (node.tagName === 'STRONG' || node.tagName === 'B') return `**${inner}**`;
    if (node.tagName === 'EM' || node.tagName === 'I') return `*${inner}*`;
    if (node.tagName === 'DEL' || node.tagName === 'S' || node.tagName === 'STRIKE') return `~~${inner}~~`;
    if (node.tagName === 'CODE') return `\`${inner}\``;
    if (node.tagName === 'BR') return '\n';
    return inner;
}

function serializeBlockLine(node: HTMLElement): string {
    const text = serializeInlineMarkdownFromDom(node).trim();
    const tag = node.tagName;
    if (tag === 'H1') return `# ${text}`.trimEnd();
    if (tag === 'H2') return `## ${text}`.trimEnd();
    if (tag === 'H3') return `### ${text}`.trimEnd();
    if (node.classList.contains(TEXT_NODE_SIZE_CLASS_LG)) {
        return `${TEXT_NODE_SIZE_LG_PREFIX}${text}`.trimEnd();
    }
    if (node.classList.contains(TEXT_NODE_SIZE_CLASS_SM)) {
        return `${TEXT_NODE_SIZE_SM_PREFIX}${text}`.trimEnd();
    }
    return serializeInlineMarkdownFromDom(node).trimEnd();
}

/** 从富文本根反序列化为文字节点 markdown 字符串 */
export function serializeTextNodeMarkdownDom(root: HTMLElement): string {
    const richRoot =
        (root.matches?.(`[${PROMPT_MD_ROOT_ATTR}]`) ? root : null) ||
        root.querySelector(`[${PROMPT_MD_ROOT_ATTR}]`) ||
        root.querySelector(':scope > .text-node-rich-root') ||
        root.querySelector('.text-node-rich-root');

    if (!richRoot) {
        return (root.innerText || '')
            .replace(/\r\n/g, '\n')
            .replace(/\u200b/g, '')
            .trim();
    }

    // 未脏写时优先用原始 markdown，避免 pill/空白造成轻微漂移
    const cached = richRoot.getAttribute(PROMPT_MD_RAW_ATTR);
    if (cached != null && richRoot.getAttribute('data-prompt-md-dirty') !== '1') {
        return cached;
    }

    const lines: string[] = [];
    Array.from(richRoot.childNodes).forEach((node) => {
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
            lines.push(serializeBlockLine(node));
            return;
        }
        if (tag === 'BLOCKQUOTE') {
            serializeInlineMarkdownFromDom(node)
                .split('\n')
                .filter(Boolean)
                .forEach((line) => lines.push(`> ${line}`));
            return;
        }
        if (tag === 'UL' || tag === 'OL') {
            Array.from(node.children).forEach((child, idx) => {
                const prefix = tag === 'OL' ? `${idx + 1}. ` : '- ';
                lines.push(`${prefix}${serializeInlineMarkdownFromDom(child).trim()}`);
            });
            return;
        }
        if (tag === 'HR') {
            lines.push('---');
            return;
        }
        lines.push(serializeInlineMarkdownFromDom(node).trimEnd());
    });

    return lines
        .filter((line) => line.length > 0)
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/** 提示词区：若含 markdown，则走富文本渲染；否则返回 false 由调用方走普通路径 */
export function tryAppendPromptMarkdownSegmentToDom(
    parent: HTMLElement,
    text: string,
    options: {
        isDark: boolean;
        refItems: PromptReferenceDisplayItem[];
    },
): boolean {
    if (!textNodeHasInlineMarkdown(text)) return false;
    // 去掉 @ 引用后仍需有排版标记，否则走普通 pill 路径
    const withoutRefs = text.replace(new RegExp(PROMPT_REFERENCE_TOKEN_REGEX.source, 'g'), '').trim();
    if (!textNodeHasInlineMarkdown(withoutRefs)) return false;
    appendTextNodeMarkdownBlocksToDom(parent, text, {
        isDark: options.isDark,
        refItems: options.refItems,
        rawMarkdown: text,
    });
    return true;
}

export function markPromptMarkdownDomDirty(root: HTMLElement | null): void {
    if (!root) return;
    root.querySelectorAll(`[${PROMPT_MD_ROOT_ATTR}]`).forEach((el) => {
        el.setAttribute('data-prompt-md-dirty', '1');
    });
}
