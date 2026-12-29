import { Marked } from 'marked';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
function safeUrl(href: string, image = false): string | null {
    const normalized = href.replace(/&#(?:x([\da-f]+)|(\d+));?/gi, (_, hex, dec) => String.fromCodePoint(parseInt(hex || dec, hex ? 16 : 10)))
        .replace(/&colon;/gi, ':').replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
    if (image) return /^(https?:|data:image\/(?:png|jpeg|gif|webp);base64,)/i.test(normalized) ? href : null;
    if (/^https?:\/\/asset\.(?:localhost|tauri\.localhost)\b/i.test(normalized) || normalized.startsWith('asset:')) return null;
    if (/^[a-z][a-z\d+.-]*:/i.test(normalized) && !/^(https?:|mailto:|[a-z]:[\\/])/i.test(normalized)) return null;
    return href;
}

/** External http(s) links render as small source tags: site icon + host, title on hover. */
function studioSourceParts(href: string): { host: string; letter: string; icon: string } | null {
    try {
        const parsed = new URL(href);
        if (!/^https?:$/.test(parsed.protocol)) return null;
        const host = parsed.hostname.replace(/^www\./i, '');
        if (!host || host === 'localhost' || /^127\./.test(host) || /(^|\.)(asset\.localhost|tauri\.localhost)$/i.test(host)) return null;
        return { host, letter: host[0].toUpperCase(), icon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32` };
    } catch { return null; }
}

const CODE_KEYWORDS = new Set('const let var function return if else for while class import export from async await true false null undefined type interface def elif lambda yield public private protected static void int string bool new this super try catch throw switch case break continue'.split(' '));

function codeTokenClass(token: string, keywords: boolean): string {
    if (token.startsWith('//') || token.startsWith('/*') || token.startsWith('#')) return 'tok-cmt';
    if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) return 'tok-str';
    if (/^\d/.test(token)) return 'tok-num';
    if (keywords && CODE_KEYWORDS.has(token)) return 'tok-key';
    if (/^[A-Za-z_]/.test(token)) {
        let tone = 0;
        for (let i = 0; i < token.length; i += 1) tone = (tone + token.charCodeAt(i)) % 4;
        return `tok-id tok-id-${tone}`;
    }
    return '';
}

function highlightStudioCode(source: string, lang: string): string {
    if (source.length > 20000) return escapeHtml(source);
    const keywords = /^(js|javascript|jsx|ts|tsx|typescript|py|python|go|rs|rust|java|sh|bash|css|json)$/i.test(lang);
    const commentHash = /^(py|python|sh|bash|ya?ml|rb)$/i.test(lang);
    const pattern = commentHash
        ? /\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b/g
        : /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b/g;
    let html = '';
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
        const start = match.index ?? 0;
        if (start > cursor) html += escapeHtml(source.slice(cursor, start));
        const token = match[0];
        const tone = codeTokenClass(token, keywords);
        html += tone ? `<span class="${tone}">${escapeHtml(token)}</span>` : escapeHtml(token);
        cursor = start + token.length;
    }
    return html + escapeHtml(source.slice(cursor));
}

function studioCodeCard(text: string, lang?: string): string {
    const label = String(lang || 'text').trim().split(/\s+/)[0]?.slice(0, 24) || 'text';
    const body = highlightStudioCode(text.replace(/\n$/, ''), label);
    return `<div class="chat-md-code-card"><div class="chat-md-code-head"><span class="chat-md-code-label">${escapeHtml(label)}</span><span class="chat-md-code-actions"><button type="button" class="chat-md-code-icon" data-chat-block-fold aria-label="折叠代码" title="折叠代码"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h16"/></svg></button><button type="button" class="chat-md-code-icon chat-md-code-copy" data-chat-block-copy aria-label="复制此段" title="复制此段"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>复制</span></button></span></div><pre><code>${body}</code></pre></div>`;
}

// Raw HTML is displayed as text. Executable documents belong in the sandboxed preview.
const parser = new Marked({ renderer: {
    html({ text }) { return escapeHtml(text); },
    code({ text, lang }) { return studioCodeCard(text, lang); },
    link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const url = safeUrl(href);
        if (url === null) return text;
        const source = studioSourceParts(url);
        if (source) {
            const plain = tokens.map(token => ('text' in token ? String(token.text) : '')).join('').trim();
            const hover = title || (plain && plain !== url && plain !== source.host ? plain : '');
            return `<a class="studio-source" href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener"${hover ? ` title="${escapeHtml(hover)}"` : ''}><span class="studio-source__mark" aria-hidden="true">${escapeHtml(source.letter)}<img src="${escapeHtml(source.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span><span class="studio-source__label">${escapeHtml(source.host)}</span></a>`;
        }
        return `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${text}</a>`;
    },
    image({ href, title, text }) {
        const url = safeUrl(href, true);
        return url === null ? escapeHtml(text) : `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ''}>`;
    },
} });
const cache = new Map<string, string>();
let cacheChars = 0;
function parseMarkdown(content: string): string {
    try { return parser.parse(content, { async: false }); } catch { return escapeHtml(content); }
}

/**
 * Split at blank lines that sit outside fenced code and are followed by an unindented line.
 * Each piece is closed except the last one, so earlier pieces can be cached while text streams in.
 */
export function splitStreamingMarkdownBlocks(content: string): string[] {
    const lines = content.split('\n');
    const blocks: string[] = [];
    let start = 0;
    let fence: string | null = null;
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
        if (marker) {
            if (!fence) fence = marker;
            else if (marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
            continue;
        }
        if (fence || line.trim() || index + 1 >= lines.length) continue;
        const next = lines[index + 1];
        // Indented lines, list items, quotes and tables may continue the previous block.
        if (!next || /^[ \t]|^([-*+]|\d+[.)])(\s|$)|^>|^\|/.test(next)) continue;
        // Raw HTML blocks keep their trailing blank line in marked's output; leave them whole.
        if (/^ {0,3}</.test(lines[start])) continue;
        blocks.push(lines.slice(start, index + 1).join('\n'));
        start = index + 1;
    }
    blocks.push(lines.slice(start).join('\n'));
    return blocks;
}

// Closed blocks of messages that are still streaming. Kept apart from the main cache so
// per-token prefixes never evict finished messages.
const streamingBlocks = new Map<string, string>();

/** Render a message that is still growing: only the last, unfinished block is parsed again. */
export function renderStudioMarkdownStreaming(content: string): string {
    const blocks = splitStreamingMarkdownBlocks(content);
    let html = '';
    for (let index = 0; index < blocks.length; index++) {
        const block = blocks[index];
        if (index === blocks.length - 1) { html += parseMarkdown(block); break; }
        let part = streamingBlocks.get(block);
        if (part === undefined) {
            part = parseMarkdown(block);
            streamingBlocks.set(block, part);
            if (streamingBlocks.size > 512) streamingBlocks.delete(streamingBlocks.keys().next().value!);
        }
        html += part;
    }
    return html;
}

export function renderStudioMarkdown(content: string): string {
    const cached = cache.get(content);
    if (cached !== undefined) { cache.delete(content); cache.set(content, cached); return cached; }
    const html = parseMarkdown(content);
    if (content.length + html.length <= 500_000) {
        cache.set(content, html);
        cacheChars += content.length + html.length;
        while (cache.size > 128 || cacheChars > 2_000_000) {
            const first = cache.entries().next().value!;
            cacheChars -= first[0].length + first[1].length;
            cache.delete(first[0]);
        }
    }
    return html;
}
