function withHttpProtocol(url: string): string {
    const text = String(url || '').trim();
    return /^https?:\/\//i.test(text) ? text : `https://${text}`;
}

export function isSoonStudioFalGateway(url: string): boolean {
    const text = String(url || '').trim();
    if (!text) return false;
    try {
        const host = new URL(withHttpProtocol(text)).hostname.toLowerCase();
        return host === 'soonstudio.ai' || host.endsWith('.soonstudio.ai');
    } catch {
        return false;
    }
}

/** 提交、状态和结果都走 /fal/，不带 /v1。 */
export function isSoonStudioFalRequestUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (host !== 'soonstudio.ai' && !host.endsWith('.soonstudio.ai')) return false;
        const path = parsed.pathname.replace(/\/+$/, '') || '/';
        return path === '/fal' || path.startsWith('/fal/');
    } catch {
        return false;
    }
}
