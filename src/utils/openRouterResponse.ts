import { readAgentToolUsage, type AgentToolStreamUsage } from './chatCompletionStream';

export type OpenRouterReplyInfo = { usage?: AgentToolStreamUsage; sources?: { url: string; title: string }[] };

export function mergeOpenRouterReplyInfo(previous: OpenRouterReplyInfo | undefined, payload: any): OpenRouterReplyInfo | undefined {
    if (!payload || typeof payload !== 'object') return previous;
    const usage = readAgentToolUsage(payload);
    let changed = !!usage && JSON.stringify(usage) !== JSON.stringify(previous?.usage);
    const message = payload?.choices?.[0]?.delta || payload?.choices?.[0]?.message;
    const sources = new Map((previous?.sources || []).map(source => [source.url, source]));
    for (const annotation of Array.isArray(message?.annotations) ? message.annotations : []) {
        const citation = annotation?.type === 'url_citation' ? annotation.url_citation : undefined;
        if (typeof citation?.url !== 'string') continue;
        try {
            const url = new URL(citation.url);
            if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
            const title = typeof citation.title === 'string' ? citation.title : url.hostname;
            if (sources.get(url.href)?.title !== title) { sources.set(url.href, { url: url.href, title }); changed = true; }
        } catch { /* Invalid provider links are not shown. */ }
    }
    if (!changed) return previous;
    return { usage: usage || previous?.usage, ...(sources.size ? { sources: [...sources.values()] } : {}) };
}
