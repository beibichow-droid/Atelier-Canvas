/** URL / 搜索词识别，对齐 Canvas-Browser-Plugin `bridge.normalize` */
const SEARCH = (q: string) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`;

export function looksLikeUrl(input: string): boolean {
    const s = input.trim();
    if (!s) return false;
    return (
        /^(https?:\/\/|file:\/\/|about:)/i.test(s) ||
        /^localhost(:\d+)?(\/|$)/i.test(s) ||
        /^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(s)
    );
}

export function isBlankWorkspaceBrowserUrl(url: string): boolean {
    return /^about:(blank)?$/i.test(url.trim());
}

export function normalizeWorkspaceBrowserInput(input: string): { url: string; kind: 'empty' | 'url' | 'search' } {
    const v = input.trim();
    if (!v) return { url: '', kind: 'empty' };
    if (!looksLikeUrl(v)) return { url: SEARCH(v), kind: 'search' };
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return { url: v, kind: 'url' };
    if (/^[\w-]+(\.[\w-]+)+/.test(v)) return { url: `https://${v}`, kind: 'url' };
    return { url: `https://${v}`, kind: 'url' };
}

export function workspaceBrowserSearchUrl(query: string): string {
    return SEARCH(query);
}
