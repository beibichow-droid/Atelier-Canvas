export const DEEPSEEK_OFFICIAL_HOST = 'api.deepseek.com';
export const DEEPSEEK_OFFICIAL_BASE_URL = `https://${DEEPSEEK_OFFICIAL_HOST}`;

export const DEEPSEEK_THIRD_PARTY_CHAT_MODEL_IDS = [
    'deepseek-v4-flash',
    'deepseek-v4-pro',
    'deepseek-v4-exp',
] as const;

export const DEEPSEEK_OFFICIAL_CHAT_MODEL_IDS = [
    'deepseek-v4-flash-official',
    'deepseek-v4-pro-official',
    'deepseek-v4-exp-official',
] as const;

/** 官方 Flash / Pro 上下文窗口：1M */
export const DEEPSEEK_OFFICIAL_CONTEXT_TOKENS = 1_000_000;
export const DEEPSEEK_OFFICIAL_CHAT_CAPABILITIES = {
    contextWindow: DEEPSEEK_OFFICIAL_CONTEXT_TOKENS,
    maxOutputTokens: 384 * 1024,
    tools: true,
    videos: false,
};

export type DeepSeekOfficialContextUsage = {
    promptTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
};

export function parseDeepSeekOfficialUsage(usage: unknown): DeepSeekOfficialContextUsage | null {
    if (!usage || typeof usage !== 'object') return null;
    const u = usage as Record<string, unknown>;
    const prompt = Number(u.prompt_tokens);
    if (!Number.isFinite(prompt) || prompt < 0) return null;
    const hit = Number(u.prompt_cache_hit_tokens);
    const miss = Number(u.prompt_cache_miss_tokens);
    return {
        promptTokens: prompt,
        cacheHitTokens: Number.isFinite(hit) && hit >= 0 ? hit : 0,
        cacheMissTokens: Number.isFinite(miss) && miss >= 0 ? miss : Math.max(0, prompt - (Number.isFinite(hit) && hit >= 0 ? hit : 0)),
    };
}

export function formatDeepSeekTokenCount(tokens: number): string {
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
    if (tokens >= 1000) return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}K`;
    return String(Math.round(tokens));
}

export function isDeepSeekChatModel(modelId?: string | null, modelName?: string | null): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    return id.includes('deepseek') || name.includes('deepseek');
}

export function isDeepSeekOfficialChatModel(modelId?: string | null): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    return (DEEPSEEK_OFFICIAL_CHAT_MODEL_IDS as readonly string[]).includes(id);
}

export function isDeepSeekThirdPartyChatModel(modelId?: string | null): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    return (DEEPSEEK_THIRD_PARTY_CHAT_MODEL_IDS as readonly string[]).includes(id);
}

export function isDeepSeekOfficialUrl(url: string | undefined | null): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    try {
        return new URL(raw).hostname.toLowerCase() === DEEPSEEK_OFFICIAL_HOST;
    } catch {
        return raw.toLowerCase().includes(DEEPSEEK_OFFICIAL_HOST);
    }
}

function officialOpenAiBase(url: string): string {
    return String(url || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/** 兼容服务商可能使用 /api/paas/v4、/api/v3 或 /inference 作为 API 根路径。 */
function openAiCompatRoot(base: string): string {
    return /\/(?:v\d+|v\d+\/openai|inference|maas)$/.test(base) ? base : `${base}/v1`;
}

/** DeepSeek 官方不需要版本前缀；其余服务商尊重显式 API 根路径。 */
export function resolveOpenAiCompatChatCompletionsUrl(baseUrl: string): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (base.endsWith('/chat/completions')) return base;
    if (isDeepSeekOfficialUrl(base)) return `${officialOpenAiBase(base)}/chat/completions`;
    return `${openAiCompatRoot(base)}/chat/completions`;
}

/** 官方：https://api.deepseek.com/responses；其它网关仍走 /v1/responses */
export function resolveOpenAiCompatResponsesUrl(baseUrl: string): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (base.endsWith('/responses')) return base;
    if (isDeepSeekOfficialUrl(base)) return `${officialOpenAiBase(base)}/responses`;
    return `${openAiCompatRoot(base)}/responses`;
}

/** 官方 DeepSeek 无版本前缀；已带 /v1 的网关（如 MiMo）不再重复拼接。 */
export function resolveOpenAiCompatModelsUrl(baseUrl: string): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '');
    if (isDeepSeekOfficialUrl(base)) return `${officialOpenAiBase(base)}/models`;
    return `${openAiCompatRoot(base)}/models`;
}

/** 官方映射：minimal→low，medium/xhigh→high，ultra→max；none 只表示关闭思考。 */
export function resolveDeepSeekOfficialReasoningEffort(
    effort?: string | null,
): 'none' | 'low' | 'high' | 'max' {
    if (effort === 'none') return 'none';
    if (effort === 'low' || effort === 'minimal') return 'low';
    if (effort === 'max' || effort === 'ultra') return 'max';
    return 'high';
}

/**
 * 官方 Chat Completions：
 * - 关闭：只发 thinking.type=disabled，不发 reasoning_effort（官方枚举只有 low/high/max）
 * - 开启：thinking.type=enabled + reasoning_effort=low|high|max
 */
export function applyDeepSeekOfficialChatMode(
    body: Record<string, unknown>,
    effort?: string | null,
): Record<string, unknown> {
    const officialEffort = resolveDeepSeekOfficialReasoningEffort(effort);
    if (officialEffort === 'none') {
        body.thinking = { type: 'disabled' };
        delete body.reasoning_effort;
    } else {
        body.thinking = { type: 'enabled' };
        body.reasoning_effort = officialEffort;
    }
    if (body.stream === true) {
        body.stream_options = { include_usage: true };
    }
    return body;
}
