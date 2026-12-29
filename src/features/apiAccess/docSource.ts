/** 取模型回复里第一个完整的 JSON 对象，容忍前后说明文字和代码围栏。 */
export function extractJsonObject(text: string): string {
    const start = text.indexOf('{');
    if (start < 0) return text.trim();
    let depth = 0, inString = false, escaped = false;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
    }
    return text.slice(start);
}

const APIFOX_HOST = /(^|\.)apifox\.(cn|com|io)$/i;

export function isApifoxUrl(value: string): boolean {
    try { return APIFOX_HOST.test(new URL(value.trim()).hostname); } catch { return false; }
}

/** Apifox 文档页由前端渲染，加 .md 可直接取到接口的 Markdown / OpenAPI 正文。 */
export function apifoxMarkdownUrl(url: URL): string {
    if (!APIFOX_HOST.test(url.hostname) || /\.md$/i.test(url.pathname)) return url.href;
    const next = new URL(url.href);
    next.pathname = `${url.pathname.replace(/\/+$/, '')}.md`;
    return next.href;
}
