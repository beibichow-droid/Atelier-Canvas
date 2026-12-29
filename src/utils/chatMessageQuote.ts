import type { ChatMessage, ChatMessageQuote } from '../types';

const QUOTE_SNIPPET_MAX = 140;
const QUOTE_API_MAX = 3200;

export function stripMarkdownForSnippet(text: string): string {
    return String(text || '')
        .replace(/```[\s\S]*?```/g, '[代码块]')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[[^\]]*]\([^)]+\)/g, '[图片]')
        .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/[*_~]/g, '')
        .replace(/\n+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function buildChatMessageQuoteSnippet(text: string, maxLen = QUOTE_SNIPPET_MAX): string {
    const plain = stripMarkdownForSnippet(text);
    if (!plain) return '';
    if (plain.length <= maxLen) return plain;
    return `${plain.slice(0, maxLen)}…`;
}

export function resolveChatMessageQuoteSource(msg: ChatMessage): string {
    if (msg.role === 'user') {
        return String(msg.content || '').trim();
    }
    const plan = msg.agentPlanContent?.trim() || '';
    const body = msg.content?.trim() || '';
    if (!plan) return body;
    if (!body || body === plan) return plan;
    if (body.startsWith(plan)) return body;
    return `${plan}\n\n${body}`;
}

export function buildChatMessageQuoteFromMessage(msg: ChatMessage): ChatMessageQuote | null {
    const source = resolveChatMessageQuoteSource(msg);
    if (!source.trim()) return null;
    return buildChatMessageQuoteFromText(source, { messageId: msg.id, role: msg.role });
}

/** 从划选片段构造引用（局部文字引用） */
export function buildChatMessageQuoteFromText(
    text: string,
    meta: { messageId: string; role: 'user' | 'assistant' },
): ChatMessageQuote | null {
    const source = String(text || '').trim();
    if (!source) return null;
    const snippet = buildChatMessageQuoteSnippet(source);
    if (!snippet) return null;
    return {
        messageId: meta.messageId,
        role: meta.role,
        snippet,
        fullContent: source.length > QUOTE_API_MAX ? `${source.slice(0, QUOTE_API_MAX)}…` : source,
    };
}

export function formatChatMessageWithQuote(userText: string, quote?: ChatMessageQuote | null): string {
    const question = String(userText || '').trim();
    if (!quote?.fullContent && !quote?.snippet) return question;
    const quotedBody = String(quote.fullContent || quote.snippet || '').trim();
    const roleLabel = quote.role === 'assistant' ? '助手' : '用户';
    const quotedBlock = quotedBody
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    const header = `【引用${roleLabel}】\n${quotedBlock}`;
    if (!question) return header;
    return `${header}\n\n【提问】\n${question}`;
}

export function composeChatApiMessageContent(
    content: string,
    quotedFrom?: ChatMessageQuote,
): string {
    if (!quotedFrom) return content;
    return formatChatMessageWithQuote(content, quotedFrom);
}
