import { stripChatAgentReasoningMarkup } from './chatAgentReferenceSemantics';
import { soonDirectChatProtocol } from './soonDirectChat';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isOpenAiOfficialModel, isOpenAiOfficialUrl, getOpenAiOfficialEfforts } from '../config/openAiOfficialModels';
import { isGoogleChatOfficialModel, isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { isRunwareModel } from './runwareSoon';
import { isRunningHubModel } from './runningHubApi';
import { applyReasoningEffortToResponsesBody, type ReasoningEffort } from './reasoningEffort';

/** Chat 侧栏接口协议：Chat Completions vs Responses */
export type ChatApiProtocol = 'chat' | 'responses';

export const CHAT_API_PROTOCOL_LS_KEY = 'qiaodoumayi_chat_api_protocol';

export function normalizeChatApiProtocol(value: unknown): ChatApiProtocol {
    return value === 'responses' ? 'responses' : 'chat';
}

export function loadChatApiProtocol(): ChatApiProtocol {
    try {
        return normalizeChatApiProtocol(localStorage.getItem(CHAT_API_PROTOCOL_LS_KEY));
    } catch {
        return 'chat';
    }
}

export function saveChatApiProtocol(protocol: ChatApiProtocol): void {
    try {
        localStorage.setItem(CHAT_API_PROTOCOL_LS_KEY, protocol);
    } catch {
        /* ignore */
    }
}

const WEB_SEARCH_MODEL_IDS = new Set<string>([
    'gpt-5-4',
    'gpt-5.5',
    'gpt-5.6-terra',
    'gpt-5.6-luna',
    'gpt-5.6-sol',
    'gpt-6-astra',
    'gpt-6-luna',
    'gpt-6-sol',
    'gpt-6.1-sol',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-6.3-astra',
    // 兼容少量历史写法
    'gpt-5.4',
    'gpt-5-5',
]);

const WEB_SEARCH_MODEL_NAME_RE = /gpt-5(\.|-)?[45]|gpt-5\.6-(terra|luna|sol)|gpt-6\.1-sol|gpt-6-(astra|luna|sol)/i;

export function supportsWebSearchForModel(
    modelId: string | undefined | null,
    modelName?: string | null,
): boolean {
    if (isOpenAiOfficialModel(modelId) || isGoogleChatOfficialModel(modelId)) return true;
    if (isRunwareModel(modelId) || isRunningHubModel(modelId)) return false;
    if (isOpenRouterModel(modelId)) return true;
    const id = String(modelId || '').trim().toLowerCase();
    const name = String(modelName || '').trim().toLowerCase();
    if (WEB_SEARCH_MODEL_IDS.has(id) || (name && WEB_SEARCH_MODEL_IDS.has(name))) return true;
    return WEB_SEARCH_MODEL_NAME_RE.test(id) || WEB_SEARCH_MODEL_NAME_RE.test(name);
}

export type ResponsesInputRole = 'system' | 'user' | 'assistant' | 'developer';

export type ResponsesInputContentPart =
    | { type: 'input_text'; text: string }
    | { type: 'input_image'; image_url: string; detail?: 'auto' | 'low' | 'high' | 'original' };

export type ResponsesInputItem = {
    role: ResponsesInputRole;
    content: string | ResponsesInputContentPart[];
};

export type WebSearchToolType = 'web_search_preview' | 'web_search';

type ChatCompletionsPart = {
    type?: string;
    text?: string;
    image_url?: { url?: string; detail?: string };
};

type ChatCompletionsMessage = {
    role: string;
    content: string | ChatCompletionsPart[];
};

/** 将 Chat Completions messages 转为 Responses API input（支持多模态） */
export function convertChatMessagesToResponsesInput(
    messages: ChatCompletionsMessage[],
): ResponsesInputItem[] {
    const out: ResponsesInputItem[] = [];
    for (const msg of messages) {
        const roleRaw = String(msg.role || 'user').toLowerCase();
        const role: ResponsesInputRole =
            roleRaw === 'assistant' || roleRaw === 'system' || roleRaw === 'developer'
                ? roleRaw
                : 'user';

        if (typeof msg.content === 'string') {
            out.push({ role, content: msg.content });
            continue;
        }

        if (!Array.isArray(msg.content)) {
            out.push({ role, content: '' });
            continue;
        }

        const parts: ResponsesInputContentPart[] = [];
        for (const part of msg.content) {
            if (part?.type === 'text' && typeof part.text === 'string' && part.text) {
                parts.push({ type: 'input_text', text: part.text });
                continue;
            }
            const imageUrl = part?.image_url?.url;
            if (part?.type === 'image_url' && typeof imageUrl === 'string' && imageUrl.trim()) {
                const detail = part.image_url?.detail;
                parts.push({
                    type: 'input_image',
                    image_url: imageUrl.trim(),
                    ...(detail === 'low' || detail === 'high' || detail === 'auto' || detail === 'original'
                        ? { detail }
                        : {}),
                });
            }
        }

        if (parts.length === 0) {
            out.push({ role, content: '' });
        } else if (parts.length === 1 && parts[0].type === 'input_text') {
            out.push({ role, content: parts[0].text });
        } else {
            out.push({ role, content: parts });
        }
    }
    return out;
}

/** 各家 Chat / Agent 网关常拒的 JSON Schema 扩展字段，发送前统一剥掉 */
const UNSUPPORTED_CHAT_TOOL_SCHEMA_KEYS = new Set([
    'additionalProperties',
    'minItems',
    'maxItems',
    'minLength',
    'maxLength',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
]);

export function stripUnsupportedChatToolSchema<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((item) => stripUnsupportedChatToolSchema(item)) as T;
    }
    if (!value || typeof value !== 'object') return value;
    const next: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        if (UNSUPPORTED_CHAT_TOOL_SCHEMA_KEYS.has(key)) continue;
        next[key] = stripUnsupportedChatToolSchema(nested);
    }
    return next as T;
}

export type ResponsesTool =
    | { type: 'web_search_preview' | 'web_search' }
    | {
          type: 'function';
          name: string;
          description?: string;
          parameters?: unknown;
      };

/** Chat Completions tools → Responses flat function tools */
export function convertChatToolsToResponsesTools(
    tools: Array<{
        type?: string;
        function?: { name?: string; description?: string; parameters?: unknown };
    }>,
): ResponsesTool[] {
    return tools.map((t) => {
        if (t?.type === 'function' && t.function?.name) {
            return {
                type: 'function' as const,
                name: t.function.name,
                ...(t.function.description ? { description: t.function.description } : {}),
                ...(t.function.parameters != null
                    ? { parameters: stripUnsupportedChatToolSchema(t.function.parameters) }
                    : {}),
            };
        }
        return t as ResponsesTool;
    });
}

/**
 * Agent 多轮消息 → Responses input：
 * assistant.tool_calls → function_call；role=tool → function_call_output
 */
export function convertAgentMessagesToResponsesInput(
    messages: Array<{
        role: string;
        content?: unknown;
        tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        tool_call_id?: string;
    }>,
): unknown[] {
    const input: unknown[] = [];
    for (const msg of messages) {
        if (msg.role === 'tool') {
            input.push({
                type: 'function_call_output',
                call_id: String(msg.tool_call_id || ''),
                output:
                    typeof msg.content === 'string'
                        ? msg.content
                        : JSON.stringify(msg.content ?? ''),
            });
            continue;
        }

        if (msg.role === 'assistant' && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            let text = '';
            if (typeof msg.content === 'string') text = msg.content;
            else if (Array.isArray(msg.content)) {
                text = (msg.content as ChatCompletionsPart[])
                    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
                    .filter(Boolean)
                    .join('\n');
            }
            if (text.trim()) input.push({ role: 'assistant', content: text });
            for (const tc of msg.tool_calls) {
                input.push({
                    type: 'function_call',
                    call_id: String(tc.id || ''),
                    name: String(tc.function?.name || ''),
                    arguments: String(tc.function?.arguments || '{}'),
                });
            }
            continue;
        }

        input.push(
            ...convertChatMessagesToResponsesInput([
                {
                    role: msg.role,
                    content: msg.content as string | ChatCompletionsPart[],
                },
            ]),
        );
    }
    return input;
}

function normalizeOfficialImageFileInputs(input: unknown[]): unknown[] {
    return input.map(item => {
        if (!item || typeof item !== 'object' || !('content' in item) || !Array.isArray(item.content)) return item;
        return { ...item, content: item.content.map(part => {
            if (part?.type !== 'input_image' || typeof part.image_url !== 'string') return part;
            // Files API content requires authentication; it is not a public image URL.
            const match = /^https:\/\/api\.openai\.com\/v1\/files\/(file-[A-Za-z0-9_-]+)\/content\/?(?:\?[^#]*)?$/i.exec(part.image_url);
            if (!match) return part;
            const { image_url: _url, ...rest } = part;
            return { ...rest, file_id: match[1] };
        }) };
    });
}

export function buildResponsesBody(args: {
    modelName: string;
    baseUrl?: string;
    modelId?: string;
    input: unknown[];
    stream?: boolean;
    tools?: ResponsesTool[] | Array<{ type: string }>;
    toolChoice?: unknown;
    temperature?: number;
    reasoningEffort?: ReasoningEffort;
}) {
    const body: Record<string, unknown> = {
        model: args.modelName,
        input: isOpenAiOfficialUrl(args.baseUrl) ? normalizeOfficialImageFileInputs(args.input) : args.input,
    };
    if (args.stream) body.stream = true;
    if (args.tools && args.tools.length > 0) body.tools = args.tools;
    if (args.toolChoice != null) body.tool_choice = args.toolChoice;
    if (soonDirectChatProtocol(args.baseUrl, args.modelName, args.modelId) === 'responses') body.store = false;
    else if (typeof args.temperature === 'number') body.temperature = args.temperature;
    const officialId = isOpenAiOfficialUrl(args.baseUrl) && getOpenAiOfficialEfforts(`openai:${args.modelName}`).length
        ? `openai:${args.modelName}` : undefined;
    const modelId = args.modelId || officialId;
    if (isOpenAiOfficialModel(modelId) && args.tools?.length) {
        // Keep the existing optional tool fields optional on the official Responses API.
        body.tools = args.tools.map(tool => tool.type === 'function' ? { ...tool, strict: false } : tool);
    }
    applyReasoningEffortToResponsesBody(body, args.reasoningEffort, { baseUrl: args.baseUrl, modelId });
    return body;
}

export function buildResponsesWebSearchBody(
    modelName: string,
    input: ResponsesInputItem[],
    toolType: WebSearchToolType = 'web_search_preview',
    options?: { stream?: boolean; reasoningEffort?: ReasoningEffort; baseUrl?: string; modelId?: string },
) {
    return buildResponsesBody({
        modelName,
        input,
        stream: options?.stream,
        tools: [{ type: toolType }],
        reasoningEffort: options?.reasoningEffort,
        baseUrl: options?.baseUrl,
        modelId: options?.modelId,
    });
}

export function extractResponsesText(payload: any): string {
    if (!payload) return '';
    if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
        return stripChatAgentReasoningMarkup(payload.output_text);
    }

    const output = Array.isArray(payload.output) ? payload.output : [];
    const parts: string[] = [];
    for (const item of output) {
        const itemType = String(item?.type || '');
        if (itemType.includes('reasoning')) continue;
        const content = Array.isArray(item?.content) ? item.content : [];
        for (const c of content) {
            const partType = String(c?.type || '');
            if (partType.includes('reasoning')) continue;
            if (typeof c?.text === 'string' && c.text) parts.push(c.text);
            if (typeof c?.output_text === 'string' && c.output_text) parts.push(c.output_text);
        }
    }
    return stripChatAgentReasoningMarkup(parts.join('\n'));
}

/**
 * 判断 Responses SSE 事件是否为「完整快照」类（.done / .completed）。
 * 这类事件常带整段 `text`，若再按增量拼接会把正文精确翻倍。
 */
export function isResponsesStreamSnapshotEvent(type: string): boolean {
    const t = String(type || '');
    if (!t) return false;
    return (
        t.endsWith('.done') ||
        t.endsWith('.completed') ||
        t === 'response.completed' ||
        t === 'response.done'
    );
}

/**
 * 合并流式文本片：兼容「真增量」与「快照覆盖」。
 * - piece 以已有正文为前缀 → 视为快照，直接采用更长文本
 * - 已有正文以 piece 为前缀 → 忽略过期短快照
 * - piece 与已有正文相同 → 忽略
 * - 否则按增量追加
 */
export function mergeResponsesStreamText(previous: string, piece: string): string {
    const prev = previous || '';
    const next = piece || '';
    if (!next) return prev;
    if (!prev) return next;
    if (next === prev) return prev;
    if (next.startsWith(prev)) return next;
    if (prev.startsWith(next)) return prev;
    return prev + next;
}

/** 折叠「整段正文被精确拼接两次」的结果（流式 delta+done 翻倍的兜底） */
export function collapseExactDuplicatedText(text: string): string {
    const raw = String(text || '');
    if (raw.length < 32) return raw;

    const tryCollapse = (value: string): string | null => {
        if (value.length < 32) return null;
        if (value.length % 2 === 0) {
            const half = value.length / 2;
            const a = value.slice(0, half);
            const b = value.slice(half);
            if (a === b) return a;
        }
        // 中间夹了空白/换行：A + sep + A
        const mid = Math.floor(value.length / 2);
        for (let sep = 0; sep <= 8; sep++) {
            const leftLen = mid - Math.floor(sep / 2);
            const rightStart = leftLen + sep;
            if (leftLen < 16 || rightStart >= value.length) continue;
            const a = value.slice(0, leftLen);
            const sepText = value.slice(leftLen, rightStart);
            const b = value.slice(rightStart);
            if (a && a === b && /^\s*$/.test(sepText)) return a;
        }
        return null;
    };

    const collapsed = tryCollapse(raw);
    if (collapsed != null) return collapsed;

    const trimmed = raw.trim();
    if (trimmed !== raw) {
        const collapsedTrimmed = tryCollapse(trimmed);
        if (collapsedTrimmed != null) return collapsedTrimmed;
    }

    // 结构化列表常见起点（如「第一张｜」）出现两次且两半相等
    const markerMatch = trimmed.match(/第一张\s*[｜|]/);
    if (markerMatch && markerMatch.index != null) {
        const marker = markerMatch[0];
        const first = markerMatch.index;
        const second = trimmed.indexOf(marker, first + marker.length);
        if (second > first) {
            const a = trimmed.slice(first, second).trim();
            const b = trimmed.slice(second).trim();
            if (a.length >= 16 && a === b) {
                const prefix = trimmed.slice(0, first).trim();
                return prefix ? `${prefix}\n${a}` : a;
            }
        }
    }

    return raw;
}

/** 从 Responses SSE 事件中提取文本增量（不含 .done 整段快照） */
export function extractResponsesStreamTextDelta(event: any): string {
    if (!event || typeof event !== 'object') return '';
    const type = String(event.type || '');
    // .done / .completed 携带完整 text，禁止当作增量返回
    if (isResponsesStreamSnapshotEvent(type)) return '';
    // GPT-5.x Responses 会推 reasoning_summary_text.delta，不能写进文字节点
    if (type.includes('reasoning')) return '';

    if (
        (type === 'response.output_text.delta' || type.endsWith('output_text.delta')) &&
        typeof event.delta === 'string'
    ) {
        return event.delta;
    }
    // 部分网关：delta 事件用 text 字段承载增量片
    if (
        type.includes('delta') &&
        type.includes('text') &&
        typeof event.text === 'string' &&
        event.text
    ) {
        return event.text;
    }
    if (typeof event.delta === 'string' && type.includes('text')) return event.delta;
    return '';
}

export function isResponsesWebSearchUnsupportedError(status: number, errorText: string): boolean {
    const text = String(errorText || '').toLowerCase();
    if (!text) return false;
    if (status >= 500 && text.includes('not implemented')) return true;
    if (text.includes('unsupported tool type')) return true;
    if (text.includes('web_search_preview')) return true;
    if (text.includes('convert_request_failed')) return true;
    return false;
}

export function shouldRetryWithLegacyWebSearchTool(status: number, errorText: string): boolean {
    const text = String(errorText || '').toLowerCase();
    if (!text) return false;
    return status >= 400 && status < 500 && text.includes('unsupported tool type') && text.includes('web_search_preview');
}

/**
 * 是否走 Responses：侧栏选了 Responses，或 Chat 模式下「联网且无附件」旧自动路径。
 * Gemini 官方格式优先，不走 Responses。
 */
export function shouldUseResponsesApiProtocol(opts: {
    modelId?: string;
    modelName?: string;
    baseUrl?: string;
    useGeminiOfficial?: boolean;
    webSearchEnabled?: boolean;
    hasMedia?: boolean;
    /** 默认读侧栏 localStorage */
    protocol?: ChatApiProtocol;
}): boolean {
    if (isOpenAiOfficialModel(opts.modelId)) return true;
    if (isGoogleChatOfficialModel(opts.modelId) || isGoogleOfficialUrl(opts.baseUrl)) return false;
    if (opts.useGeminiOfficial) return false;
    const soon = soonDirectChatProtocol(opts.baseUrl, opts.modelName, opts.modelId);
    if (soon) return soon === 'responses';
    const protocol = opts.protocol ?? loadChatApiProtocol();
    if (protocol === 'responses') return true;
    return Boolean(opts.webSearchEnabled && !opts.hasMedia);
}

/** 跟随侧栏协议构建 Responses 请求体（支持多模态 + 可选联网工具） */
export function buildSidebarFollowedResponsesBody(args: {
    modelName: string;
    modelId?: string;
    baseUrl?: string;
    messages: ChatCompletionsMessage[];
    webSearch?: boolean;
    stream?: boolean;
    toolType?: WebSearchToolType;
    reasoningEffort?: ReasoningEffort;
}) {
    const input = convertChatMessagesToResponsesInput(args.messages);
    return buildResponsesBody({
        modelName: args.modelName,
        modelId: args.modelId,
        baseUrl: args.baseUrl,
        input,
        stream: args.stream,
        tools: args.webSearch ? [{ type: args.toolType || 'web_search_preview' }] : undefined,
        reasoningEffort: args.reasoningEffort,
    });
}

/** 消费 Responses 文本流（或非流式 JSON），供文字节点 / Agent 节点复用 */
export async function consumeResponsesApiTextStream(
    response: Response,
    onDelta?: (fullText: string) => void,
): Promise<string> {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
        const data = await response.json();
        const text = stripChatAgentReasoningMarkup(collapseExactDuplicatedText(extractResponsesText(data)));
        if (text) onDelta?.(text);
        return text;
    }

    if (!response.body) {
        const data = await response.json();
        const text = stripChatAgentReasoningMarkup(collapseExactDuplicatedText(extractResponsesText(data)));
        if (text) onDelta?.(text);
        return text;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let full = '';
    let buffer = '';
    let rawText = '';

    const applyPiece = (piece: string) => {
        if (!piece) return;
        const merged = mergeResponsesStreamText(full, piece);
        if (merged === full) return;
        full = merged;
        if (rawText) rawText = '';
        onDelta?.(stripChatAgentReasoningMarkup(full));
    };

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            buffer += chunk;
            if (!full) rawText += chunk;

            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed === 'data: [DONE]' || !trimmed.startsWith('data: ')) continue;
                try {
                    const jsonStr = trimmed.slice(6);
                    if (jsonStr === '[DONE]') continue;
                    applyPiece(extractResponsesStreamTextDelta(JSON.parse(jsonStr)));
                } catch {
                    /* ignore */
                }
            }
        }
        if (buffer.trim().startsWith('data: ') && buffer.trim() !== 'data: [DONE]') {
            try {
                applyPiece(extractResponsesStreamTextDelta(JSON.parse(buffer.trim().slice(6))));
            } catch {
                /* ignore */
            }
        }
    } finally {
        reader.releaseLock();
    }

    if (!full && rawText.trim()) {
        try {
            full = extractResponsesText(JSON.parse(rawText));
            if (full) onDelta?.(stripChatAgentReasoningMarkup(full));
        } catch {
            /* ignore */
        }
    }
    return stripChatAgentReasoningMarkup(collapseExactDuplicatedText(full));
}
