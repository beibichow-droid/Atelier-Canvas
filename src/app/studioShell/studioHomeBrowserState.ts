const ADDRESS_KEY = 'atelier-home-browser-address:';

export function studioHomeBrowserUrl(raw: string): string | null {
    const input = raw.trim();
    const hostPort = /^(?:localhost|[^/:\s]+\.[^/:\s]+|\[[\da-f:]+\]):\d+(?:[/?#]|$)/i.test(input);
    if (!input || (/^[a-z][a-z\d+.-]*:/i.test(input) && !/^https?:\/\//i.test(input) && !hostPort)) return null;
    try {
        const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
}

export function readStudioHomeBrowserAddress(scope: string): string {
    try { return studioHomeBrowserUrl(localStorage.getItem(ADDRESS_KEY + scope) || '') || ''; }
    catch { return ''; }
}

export function saveStudioHomeBrowserAddress(scope: string, url: string): void {
    const safe = studioHomeBrowserUrl(url);
    if (!safe) return;
    try { localStorage.setItem(ADDRESS_KEY + scope, safe); } catch { /* retain the live address */ }
}
