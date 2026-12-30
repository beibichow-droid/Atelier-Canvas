/**
 * Gemini Chat：官方 generateContent 与 OpenAI 兼容 chat/completions 互转。
 */

import {
    buildGeminiOfficialThinkingConfig,
    resolveChatMaxTokensForModel,
    type ReasoningEffort,
} from './reasoningEffort';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isGoogleChatOfficialModel } from '../config/googleOfficialModels';
import { isRunwareModel } from './runwareSoon';
import { isRunningHubModel } from './runningHubApi';

export type GeminiChatApiFormat = 'openai' | 'gemini-official';

export type OpenAIContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string; detail?: string } };

export type AgentChatMessage = {
    role: string;
    content: string | OpenAIContentPart[];
};

type GeminiContentPart =
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
    | { fileData: { mimeType: string; fileUri: string } };

export function isGeminiChatModel(modelId: string | undefined | null, modelName?: string | null): boolean {
    // OpenRouter / Google 官方直连固定走各自协议，不参与第三方中转的 Gemini 格式切换下拉。
    if (isOpenRouterModel(modelId) || isGoogleChatOfficialModel(modelId) || isRunwareModel(modelId) || isRunningHubModel(modelId)) return false;
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    return id.includes('gemini') || name.includes('gemini') || name.startsWith('google/gemini');
}

export function normalizeGeminiApiFormat(raw: unknown): GeminiChatApiFormat {
    return raw === 'gemini-official' ? 'gemini-official' : 'openai';
}

export const CHAT_GEMINI_API_FORMAT_LS_KEY = 'qiaodoumayi_chat_gemini_api_format';

export function loadChatGeminiApiFormat(): GeminiChatApiFormat {
    try {
        return normalizeGeminiApiFormat(localStorage.getItem(CHAT_GEMINI_API_FORMAT_LS_KEY));
    } catch {
        return 'openai';
    }
}

export function saveChatGeminiApiFormat(format: GeminiChatApiFormat): void {
    try {
        localStorage.setItem(CHAT_GEMINI_API_FORMAT_LS_KEY, normalizeGeminiApiFormat(format));
    } catch {
        /* ignore */
    }
}

export function getGeminiOfficialEndpoint(
    baseUrl: string,
    modelName: string,
    stream = true,
): string {
    const base = baseUrl.replace(/\/+$/, '');
    const model = encodeURIComponent(modelName);
    if (stream) {
        return `${base}/v1beta/models/${model}:streamGenerateContent?alt=sse`;
    }
    return `${base}/v1beta/models/${model}:generateContent`;
}

function inferMimeTypeFromUrl(url: string): string {
    const lower = url.toLowerCase();
    if (/\.jpe?g(\?|$)/.test(lower)) return 'image/jpeg';
    if (/\.webp(\?|$)/.test(lower)) return 'image/webp';
    if (/\.gif(\?|$)/.test(lower)) return 'image/gif';
    if (/\.png(\?|$)/.test(lower)) return 'image/png';
    if (/\.(mp4|mov|webm|m4v)(\?|$)/.test(lower)) return 'video/mp4';
    if (lower.includes('/videos/') || lower.includes('/upload')) return 'video/mp4';
    if (lower.startsWith('data:video/')) {
        const m = lower.match(/^data:([^;]+)/);
        return m?.[1] || 'video/mp4';
    }
    if (lower.startsWith('data:image/')) {
        const m = lower.match(/^data:([^;]+)/);
        return m?.[1] || 'image/png';
    }
    return 'image/png';
}

export async function mediaUrlToGeminiPart(url: string): Promise<GeminiContentPart> {
    const u = String(url || '').trim();
    if (!u) throw new Error('媒体 URL 为空');

    if (u.startsWith('data:')) {
        const comma = u.indexOf(',');
        if (comma < 0) throw new Error('无效的 data URL');
        const header = u.slice(0, comma);
        const data = u.slice(comma + 1).trim();
        const mimeMatch = header.match(/^data:([^;]+)/i);
        const mimeType = mimeMatch?.[1] || inferMimeTypeFromUrl(u);
        return { inlineData: { mimeType, data } };
    }

    if (/^https?:\/\//i.test(u)) {
        return {
            fileData: {
                mimeType: inferMimeTypeFromUrl(u),
                fileUri: u,
            },
        };
    }

    throw new Error(`Gemini 官方格式不支持的媒体 URL: ${u.slice(0, 96)}`);
}

export async function openAiMessagesToGeminiOfficialBody(
    messages: AgentChatMessage[],
    modelName: string,
    options?: {
        maxOutputTokens?: number;
        temperature?: number;
        reasoningEffort?: ReasoningEffort;
    },
): Promise<Record<string, unknown>> {
    let systemInstruction: { parts: { text: string }[] } | undefined;
    const contents: Array<{ role: string; parts: GeminiContentPart[] }> = [];

    for (const msg of messages) {
        if (msg.role === 'system') {
            const text = typeof msg.content === 'string' ? msg.content : '';
            if (text.trim()) {
                systemInstruction = { parts: [{ text }] };
            }
            continue;
        }

        const role = msg.role === 'assistant' ? 'model' : 'user';

        if (typeof msg.content === 'string') {
            contents.push({ role, parts: [{ text: msg.content }] });
            continue;
        }

        const parts: GeminiContentPart[] = [];
        for (const item of msg.content) {
            if (item.type === 'text') {
                parts.push({ text: item.text });
            } else if (item.type === 'image_url') {
                parts.push(await mediaUrlToGeminiPart(item.image_url.url));
            }
        }
        if (parts.length > 0) {
            contents.push({ role, parts });
        }
    }

    const thinkingConfig = buildGeminiOfficialThinkingConfig(modelName, options?.reasoningEffort);
    const maxOutputTokens = resolveChatMaxTokensForModel(
        undefined,
        modelName,
        options?.reasoningEffort,
        options?.maxOutputTokens,
    );
    const generationConfig: Record<string, unknown> = {
        maxOutputTokens,
        temperature: options?.temperature ?? 0.7,
    };

    if (thinkingConfig) {
        generationConfig.thinkingConfig = thinkingConfig;
        console.log(
            `[GeminiOfficial] thinkingBudget=${thinkingConfig.thinkingBudget} maxOutputTokens=${maxOutputTokens}`,
        );
    }

    const body: Record<string, unknown> = {
        contents,
        generationConfig,
    };
    if (systemInstruction) {
        body.systemInstruction = systemInstruction;
    }
    return body;
}

export function extractGeminiOfficialText(payload: unknown): string {
    if (!payload || typeof payload !== 'object') return '';

    const root = payload as Record<string, unknown>;
    if (typeof root.output_text === 'string' && root.output_text.trim()) {
        return root.output_text;
    }

    const candidates = Array.isArray(root.candidates) ? root.candidates : [];
    let text = '';
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') continue;
        const content = (candidate as Record<string, unknown>).content;
        if (!content || typeof content !== 'object') continue;
        const parts = Array.isArray((content as Record<string, unknown>).parts)
            ? ((content as Record<string, unknown>).parts as unknown[])
            : [];
        for (const part of parts) {
            if (!part || typeof part !== 'object') continue;
            const p = part as Record<string, unknown>;
            if (p.thought === true) continue;
            if (typeof p.text === 'string') text += p.text;
        }
    }
    return text;
}

export function isGeminiOfficialTruncated(payload: unknown): boolean {
    if (!payload || typeof payload !== 'object') return false;
    const candidates = Array.isArray((payload as Record<string, unknown>).candidates)
        ? ((payload as Record<string, unknown>).candidates as unknown[])
        : [];
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') continue;
        const reason = String((candidate as Record<string, unknown>).finishReason || '').toUpperCase();
        if (reason === 'MAX_TOKENS' || reason === 'LENGTH') return true;
    }
    return false;
}

function normalizeOpenAiAssistantContent(raw: unknown): string {
    if (raw == null) return '';
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
        return raw
            .map((part) => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object') {
                    const o = part as Record<string, unknown>;
                    if (o.thought === true) return '';
                    const partType = String(o.type || '').toLowerCase();
                    if (partType === 'thinking' || partType === 'reasoning' || partType === 'thought') {
                        return '';
                    }
                    if (typeof o.text === 'string') return o.text;
                    if (typeof o.content === 'string') return o.content;
                    if (typeof o.output_text === 'string') return o.output_text;
                }
                return '';
            })
            .join('');
    }
    if (typeof raw === 'object') {
        const o = raw as Record<string, unknown>;
        if (typeof o.text === 'string') return o.text;
        if (typeof o.content === 'string') return o.content;
        if (typeof o.output_text === 'string') return o.output_text;
    }
    return '';
}

function firstNonEmptyOpenAiText(candidates: unknown[]): string {
    for (const raw of candidates) {
        const text = normalizeOpenAiAssistantContent(raw);
        if (text) return text;
    }
    return '';
}

/** 网关把思考写在 reasoning 字段、正文仍为空时，用于诊断而非展示。 */
export function openAiPayloadHasReasoningDelta(payload: unknown): boolean {
    if (!payload || typeof payload !== 'object') return false;
    const json = payload as Record<string, unknown>;
    const choices = Array.isArray(json.choices) ? json.choices : [];
    const first = (choices[0] ?? null) as Record<string, unknown> | null;
    const delta = ((first?.delta ?? json.delta) || {}) as Record<string, unknown>;
    const message = (first?.message || {}) as Record<string, unknown>;
    const raw =
        delta.reasoning_content ??
        delta.reasoning ??
        message.reasoning_content ??
        message.reasoning;
    if (typeof raw === 'string') return raw.trim().length > 0;
    return firstNonEmptyOpenAiText([raw]).trim().length > 0;
}

/**
 * OpenAI 兼容流式/非流式 chunk 文本提取（兼容多段 content）。
 * 不把 reasoning / reasoning_content 当作可见正文：推理模型会先推思考过程，
 * 写入文字节点会泄漏 `<think>` 或思考摘要。
 */
export function extractOpenAiStreamDelta(payload: unknown): string {
    if (!payload || typeof payload !== 'object') return '';
    const json = payload as Record<string, unknown>;
    const choices = Array.isArray(json.choices) ? json.choices : [];
    const first = (choices[0] ?? null) as Record<string, unknown> | null;
    if (!first) {
        return firstNonEmptyOpenAiText([json.content, json.output_text, json.text]);
    }

    const delta = (first.delta ?? json.delta) as Record<string, unknown> | undefined;
    const message = first.message as Record<string, unknown> | undefined;
    // content:"" 时不能用 ?? 短路，部分网关把正文放在 text / output_text
    let text = firstNonEmptyOpenAiText([
        delta?.content,
        delta?.text,
        delta?.output_text,
        first.text,
        json.content,
        json.output_text,
        json.text,
        message?.content,
        message?.output_text,
    ]);
    if (text) return text;

    const nested = json.data as Record<string, unknown> | undefined;
    const nestedChoice = (Array.isArray(nested?.choices) ? nested!.choices[0] : null) as
        | Record<string, unknown>
        | null;
    const nestedMsg = nestedChoice?.message as Record<string, unknown> | undefined;
    return firstNonEmptyOpenAiText([nestedMsg?.content, nestedMsg?.output_text, nested?.output_text]);
}

export function extractOpenAiFinishReason(payload: unknown): string | undefined {
    if (!payload || typeof payload !== 'object') return undefined;
    const choices = Array.isArray((payload as Record<string, unknown>).choices)
        ? ((payload as Record<string, unknown>).choices as unknown[])
        : [];
    const first = choices[0];
    if (!first || typeof first !== 'object') return undefined;
    const reason = (first as Record<string, unknown>).finish_reason;
    return typeof reason === 'string' ? reason : undefined;
}
