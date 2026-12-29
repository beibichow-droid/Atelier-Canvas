import type { ApiConfig } from '../config/api.types';
import { getSavedApiKeyById } from './savedApiKeys';

/** 小米 MiMo 开放平台：按量付费 / Token Plan 同属官方域 */
export const MIMO_OFFICIAL_HOST_SUFFIX = 'xiaomimimo.com';
export const MIMO_OFFICIAL_HOST = 'api.xiaomimimo.com';
export const MIMO_TOKEN_PLAN_HOST = 'token-plan-cn.xiaomimimo.com';
export const MIMO_OFFICIAL_BASE_URL = `https://${MIMO_OFFICIAL_HOST}/v1`;
export const MIMO_TOKEN_PLAN_BASE_URL = `https://${MIMO_TOKEN_PLAN_HOST}/v1`;

export const MIMO_OFFICIAL_CHAT_MODEL_IDS = [
    'mimo-v2.6-pro-official',
    'mimo-v2.6-flash-official',
] as const;

export function isMimoOfficialChatModel(modelId?: string | null): boolean {
    const id = String(modelId || '').trim().toLowerCase();
    return (MIMO_OFFICIAL_CHAT_MODEL_IDS as readonly string[]).includes(id);
}

export function isMimoOfficialUrl(url: string | undefined | null): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    if (raw.toLowerCase().includes(MIMO_OFFICIAL_HOST_SUFFIX)) return true;
    try {
        const host = new URL(raw).hostname.toLowerCase();
        return host === MIMO_OFFICIAL_HOST_SUFFIX || host.endsWith(`.${MIMO_OFFICIAL_HOST_SUFFIX}`);
    } catch {
        return false;
    }
}

export function isMimoOfficialApiConfig(
    config: { id?: string; url?: string } | undefined | null,
): boolean {
    if (!config) return false;
    return isMimoOfficialChatModel(config.id) || isMimoOfficialUrl(config.url);
}

function normalizeToken(key: string | undefined | null): string {
    return String(key || '').trim().replace(/^Bearer\s+/i, '');
}

/** 从任意已配置的 MiMo 官渠模型上取可用 Key（含 savedApiKeyId） */
export function findSharedMimoOfficialToken(
    excludeModelId?: string,
    configs?: ApiConfig[],
): { key: string; savedApiKeyId?: string } {
    const list = configs || [];
    for (const config of list) {
        if (excludeModelId && config.id === excludeModelId) continue;
        if (!isMimoOfficialApiConfig(config)) continue;
        const fromSaved = getSavedApiKeyById(config.savedApiKeyId);
        const key = normalizeToken(fromSaved?.key || config.key);
        if (key) {
            return {
                key,
                savedApiKeyId: fromSaved?.id || (String(config.savedApiKeyId || '').trim() || undefined),
            };
        }
    }
    return { key: '' };
}

/** 官方 Flash / Pro 上下文窗口：1M */
export const MIMO_OFFICIAL_CONTEXT_TOKENS = 1_000_000;

export type MimoOfficialContextUsage = {
    promptTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
};

export function isMimoOfficialThinkingOn(effort?: string | null): boolean {
    return effort !== 'none' && effort !== 'low' && effort !== 'minimal';
}

/** 思考下拉里的「联网思考」：thinking.enabled + 官方 web_search 工具 */
export function isMimoOfficialWebSearchOn(effort?: string | null): boolean {
    return effort === 'xhigh' || effort === 'max';
}

export const MIMO_OFFICIAL_WEB_SEARCH_TOOL = {
    type: 'web_search',
    max_keyword: 3,
    force_search: true,
} as const;

/** 官方推荐系统提示；日期按当天填。 */
export function buildMimoOfficialSystemPrompt(now = new Date()): string {
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][now.getDay()] || '';
    const date = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;
    return `你是MiMo（中文名称也是MiMo），是小米公司研发的AI智能助手。\n今天的日期：${date} ${week}，你的知识截止日期是2024年12月。`;
}

type MimoMessagePart = {
    type?: string;
    text?: string;
    image_url?: { url?: string };
    video_url?: { url?: string };
    fps?: number;
    media_resolution?: string;
    input_audio?: { data?: string };
};

export function toMimoOfficialMediaPart(
    kind: 'image' | 'video',
    url: string,
): Record<string, unknown> {
    const mediaUrl = String(url || '').trim();
    if (kind === 'video') {
        return {
            type: 'video_url',
            video_url: { url: mediaUrl },
            fps: 2,
            media_resolution: 'default',
        };
    }
    return { type: 'image_url', image_url: { url: mediaUrl } };
}

export function isMimoOfficialMediaDownloadError(status?: number | string, body?: string): boolean {
    const code = Number(status);
    if (Number.isFinite(code) && code !== 400) return false;
    return String(body || '').toLowerCase().includes('failed to download or process media');
}

export function formatMimoOfficialRequestError(status: number | string, body: string): string {
    const raw = String(body || '').trim();
    try {
        const data = JSON.parse(raw) as { error?: { param?: string; message?: string }; param?: string; message?: string };
        const param = String(data?.error?.param || data?.param || '').trim();
        const message = String(data?.error?.message || data?.message || '').trim();
        if (isMimoOfficialMediaDownloadError(status, `${param} ${message} ${raw}`)) {
            return '小米拉不到这段图床视频。已按官方格式先发公网 URL；若对方服务器仍拉失败，会自动改成本地内联。视频请压到 37MB 以内。';
        }
        const detail = [param, message].filter(Boolean).join(' · ');
        if (detail) return `小米接口 ${status}：${detail}`;
    } catch {
        /* 非 JSON */
    }
    return `小米接口请求失败：${status}`;
}
export type MimoOfficialChatMessage = {
    role: string;
    content: string | MimoMessagePart[];
    reasoning_content?: string;
    name?: string;
    tool_call_id?: string;
    tool_calls?: unknown;
};

/** 纯文本收成 string；有图才保留 content 数组。空消息丢掉，避免 400 messages must not be empty。 */
export function toMimoOfficialMessages(messages: Array<{
    role?: string;
    content?: unknown;
    reasoning_content?: unknown;
    name?: unknown;
    tool_call_id?: unknown;
    tool_calls?: unknown;
}>): MimoOfficialChatMessage[] {
    const out: MimoOfficialChatMessage[] = [];
    for (const raw of messages) {
        const role = String(raw?.role || '').trim();
        if (!role) continue;
        const next: MimoOfficialChatMessage = { role, content: '' };
        const reasoning = String(raw?.reasoning_content || '').trim();
        if (reasoning) next.reasoning_content = reasoning;
        const name = String(raw?.name || '').trim();
        if (name) next.name = name;
        const toolCallId = String(raw?.tool_call_id || '').trim();
        if (toolCallId) next.tool_call_id = toolCallId;
        if (Array.isArray(raw?.tool_calls) && raw.tool_calls.length) next.tool_calls = raw.tool_calls;
        const keepTool = Boolean(next.tool_call_id || next.tool_calls);

        const content = raw?.content;
        if (typeof content === 'string') {
            if (!content.trim() && !next.reasoning_content && !keepTool) continue;
            next.content = content;
            out.push(next);
            continue;
        }
        if (!Array.isArray(content)) {
            if (next.reasoning_content || keepTool) out.push(next);
            continue;
        }
        const parts = content.filter((part) => part && typeof part === 'object') as MimoMessagePart[];
        const images = parts.filter((part) => part.type === 'image_url' && String(part.image_url?.url || '').trim());
        const videos = parts.filter((part) => part.type === 'video_url' && String(part.video_url?.url || '').trim());
        const audios = parts.filter((part) => part.type === 'input_audio' && String(part.input_audio?.data || '').trim());
        const texts = parts
            .filter((part) => part.type === 'text' && String(part.text || '').trim())
            .map((part) => String(part.text || ''));
        if (images.length === 0 && videos.length === 0 && audios.length === 0) {
            const text = texts.join('\n');
            if (!text.trim() && !next.reasoning_content && !keepTool) continue;
            next.content = text;
        } else {
            next.content = [
                ...texts.map((text) => ({ type: 'text', text })),
                ...images.map((part) => ({ type: 'image_url', image_url: { url: String(part.image_url?.url || '') } })),
                ...videos.map((part) => ({
                    type: 'video_url',
                    video_url: { url: String(part.video_url?.url || '') },
                    ...(Number.isFinite(part.fps) ? { fps: part.fps } : {}),
                    ...(part.media_resolution ? { media_resolution: part.media_resolution } : {}),
                })),
                ...audios.map((part) => ({
                    type: 'input_audio',
                    input_audio: { data: String(part.input_audio?.data || '') },
                })),
            ];
        }
        out.push(next);
    }
    return out;
}

export function parseMimoOfficialUsage(usage: unknown): MimoOfficialContextUsage | null {
    if (!usage || typeof usage !== 'object') return null;
    const u = usage as Record<string, unknown>;
    const prompt = Number(u.prompt_tokens);
    if (!Number.isFinite(prompt) || prompt < 0) return null;
    const details = u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
        ? u.prompt_tokens_details as Record<string, unknown>
        : null;
    const cached = Number(details?.cached_tokens ?? u.prompt_cache_hit_tokens);
    const hit = Number.isFinite(cached) && cached >= 0 ? cached : 0;
    return {
        promptTokens: prompt,
        cacheHitTokens: hit,
        cacheMissTokens: Math.max(0, prompt - hit),
    };
}

export function mimoOfficialAuthHeaders(apiKey: string): Record<string, string> {
    const key = String(apiKey || '').trim();
    return {
        Authorization: `Bearer ${key}`,
        'api-key': key,
        'Content-Type': 'application/json',
    };
}

/** 官方 Chat Completions：thinking.type + max_completion_tokens；思考态不传 temperature/top_p。 */
export function applyMimoOfficialChatMode(
    body: Record<string, unknown>,
    effort?: string | null,
): Record<string, unknown> {
    const enabled = isMimoOfficialThinkingOn(effort);
    const webSearch = isMimoOfficialWebSearchOn(effort);
    if (Array.isArray(body.messages)) {
        body.messages = toMimoOfficialMessages(body.messages as Array<{ role?: string; content?: unknown }>);
    }
    body.thinking = { type: enabled ? 'enabled' : 'disabled' };
    const maxTokens = Number(body.max_completion_tokens ?? body.max_tokens);
    if (Number.isFinite(maxTokens) && maxTokens > 0) {
        body.max_completion_tokens = maxTokens;
    }
    delete body.max_tokens;
    delete body.reasoning_effort;
    delete body.reasoning;
    if (enabled) {
        delete body.temperature;
        delete body.top_p;
    }
    if (webSearch) {
        const tools = Array.isArray(body.tools)
            ? (body.tools as Array<Record<string, unknown>>).filter((tool) => tool && typeof tool === 'object')
            : [];
        if (!tools.some((tool) => String(tool.type || '').toLowerCase() === 'web_search')) {
            tools.unshift({ ...MIMO_OFFICIAL_WEB_SEARCH_TOOL });
        }
        body.tools = tools;
        if (!body.tool_choice) body.tool_choice = 'auto';
    }
    if (body.stream === true) {
        body.stream_options = { include_usage: true };
    }
    return body;
}

/** 连视频时：默认发公网 URL，或 b64 内联 */
export type MimoOfficialVideoSendMode = 'url' | 'b64';

export const MIMO_OFFICIAL_VIDEO_SEND_STORAGE_KEY = 'qiaodoumayi_mimo_official_video_send_mode';
export const MIMO_OFFICIAL_VIDEO_SEND_CHANGED_EVENT = 'mimo-official-video-send-changed';

export const MIMO_OFFICIAL_VIDEO_SEND_OPTIONS: Array<{
    id: MimoOfficialVideoSendMode;
    label: string;
    shortLabel: string;
}> = [
    { id: 'url', label: '默认发送', shortLabel: '默认' },
    { id: 'b64', label: 'b64发送', shortLabel: 'b64' },
];

export function parseMimoOfficialVideoSendMode(raw: unknown): MimoOfficialVideoSendMode {
    return raw === 'b64' ? 'b64' : 'url';
}

export function loadMimoOfficialVideoSendMode(): MimoOfficialVideoSendMode {
    try {
        return parseMimoOfficialVideoSendMode(localStorage.getItem(MIMO_OFFICIAL_VIDEO_SEND_STORAGE_KEY));
    } catch {
        return 'url';
    }
}

export function saveMimoOfficialVideoSendMode(mode: MimoOfficialVideoSendMode): void {
    try {
        localStorage.setItem(MIMO_OFFICIAL_VIDEO_SEND_STORAGE_KEY, mode);
    } catch {
        /* ignore */
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MIMO_OFFICIAL_VIDEO_SEND_CHANGED_EVENT, { detail: mode }));
    }
}

export function shouldShowMimoOfficialVideoSendMode(opts: {
    modelId?: string | null;
    url?: string | null;
    hasVideo?: boolean;
}): boolean {
    return Boolean(opts.hasVideo && (isMimoOfficialChatModel(opts.modelId) || isMimoOfficialUrl(opts.url)));
}

export function mimoOfficialVideoShouldInline(mode?: MimoOfficialVideoSendMode | null): boolean {
    return parseMimoOfficialVideoSendMode(mode) === 'b64';
}
