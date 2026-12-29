import { localSkillModelError, modelResponseDiagnostics } from './localSkillRetry';
import { recordCreatorResponseUsage } from './creatorStatsStore';
/** OpenAI 兼容 Chat 流式解析（与 TextNode / useChat 对齐） */

export function normalizeAssistantContent(raw: unknown): string {
    if (raw == null) return '';
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
        return raw
            .map((part) => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object') {
                    const o = part as Record<string, unknown>;
                    if (typeof o.text === 'string') return o.text;
                    if (typeof o.content === 'string') return o.content;
                }
                return '';
            })
            .join('');
    }
    return String(raw);
}

export function extractDeltaTextFromChunk(json: Record<string, unknown>): string {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    let c: unknown =
        deltaObj?.content ??
        d0?.text ??
        json.content ??
        deltaObj?.text;
    if (c == null || c === '') {
        const rc = deltaObj?.reasoning_content;
        if (rc != null && rc !== '') c = rc;
    }
    return normalizeAssistantContent(c);
}

export function extractMessageTextFromChunk(json: Record<string, unknown>): string {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const msg = d0?.message as Record<string, unknown> | undefined;
    const nested = json.data as Record<string, unknown> | undefined;
    const nestedChoices = nested?.choices as unknown[] | undefined;
    const nd0 = (nestedChoices?.[0] ?? null) as Record<string, unknown> | null;
    const nmsg = nd0?.message as Record<string, unknown> | undefined;
    const topMsg = json.message;
    const raw =
        msg?.content ??
        (typeof topMsg === 'string' ? topMsg : (topMsg as Record<string, unknown> | undefined)?.content) ??
        nmsg?.content;
    return normalizeAssistantContent(raw);
}

function appendFromParsedJson(
    json: Record<string, unknown>,
    onPiece: (piece: string) => void,
): void {
    const piece = extractDeltaTextFromChunk(json) || extractMessageTextFromChunk(json);
    if (piece) onPiece(piece);
}

function parseSseLine(trimmed: string, onPiece: (piece: string) => void): void {
    if (!trimmed || trimmed === 'data: [DONE]') return;
    if (trimmed.startsWith('data: ')) {
        try {
            const jsonStr = trimmed.slice(6);
            if (jsonStr === '[DONE]' || !jsonStr.trim()) return;
            appendFromParsedJson(JSON.parse(jsonStr) as Record<string, unknown>, onPiece);
        } catch {
            /* ignore */
        }
        return;
    }
    if (trimmed.startsWith('{')) {
        try {
            appendFromParsedJson(JSON.parse(trimmed) as Record<string, unknown>, onPiece);
        } catch {
            /* ignore */
        }
    }
}

/** 消费 OpenAI 兼容 SSE 流，返回完整文本 */
export async function consumeOpenAiChatCompletionStream(
    response: Response,
    onDelta?: (accumulated: string) => void,
): Promise<string> {
    let aiResponse = '';

    const appendPiece = (piece: string) => {
        aiResponse += piece;
        onDelta?.(aiResponse);
    };

    if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let rawStream = '';

        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    if (buffer.trim()) {
                        for (const line of buffer.split('\n')) {
                            parseSseLine(line.trim(), appendPiece);
                        }
                    }
                    break;
                }
                const decoded = decoder.decode(value, { stream: true });
                rawStream += decoded;
                buffer += decoded;
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                for (const line of lines) {
                    parseSseLine(line.trim(), appendPiece);
                }
            }
        } finally {
            reader.releaseLock();
        }

        if (!aiResponse.trim() && rawStream.trim()) {
            try {
                const data = JSON.parse(rawStream.trim()) as Record<string, unknown>;
                const fallback =
                    extractMessageTextFromChunk(data) ||
                    normalizeAssistantContent(data.content) ||
                    normalizeAssistantContent(data.text);
                if (fallback) {
                    aiResponse = fallback;
                    onDelta?.(aiResponse);
                }
            } catch {
                /* ignore */
            }
        }
    } else {
        const data = (await response.json()) as Record<string, unknown>;
        aiResponse =
            extractMessageTextFromChunk(data) ||
            normalizeAssistantContent(data.content) ||
            normalizeAssistantContent(data.text) ||
            '';
        if (aiResponse) onDelta?.(aiResponse);
    }

    return aiResponse;
}

/** Agent 工具循环：流式增量（正文 / 推理 / tool_calls） */
export type AgentToolStreamDelta = {
    content: string;
    reasoning: string;
    /** Provider adapters may send incremental public reasoning; parsers normally send snapshots. */
    reasoningMode?: 'delta' | 'snapshot';
    toolCallCount: number;
    /** Accumulated arguments; read lazily by code-preview consumers only. */
    toolCalls?: AgentToolStreamToolCall[];
    finishReason?: string | null;
};

export type AgentToolStreamToolCall = {
    id: string;
    type: string;
    function: { name: string; arguments: string };
};

export type AgentToolStreamUsage = {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    cacheWriteTokens?: number;
    cacheReported?: boolean;
    reasoningOutputTokens?: number;
    cost?: number;
    webSearchRequests?: number;
};

export type AgentToolStreamResult = {
    message: Record<string, unknown>;
    content: string;
    reasoning: string;
    finishReason: string | null;
    /** EOF alone is not proof that an SSE model response finished. */
    streamComplete: boolean;
    usage?: AgentToolStreamUsage;
};

export function readAgentToolUsage(json: Record<string, unknown>): AgentToolStreamUsage | null {
    const raw = json.usage;
    const metadata = json.usageMetadata && typeof json.usageMetadata === 'object'
        ? json.usageMetadata as Record<string, unknown>
        : null;
    if ((!raw || typeof raw !== 'object') && !metadata) return null;
    const usage = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const input = Number(usage.prompt_tokens ?? usage.input_tokens ?? metadata?.promptTokenCount);
    const output = Number(usage.completion_tokens ?? usage.output_tokens ?? (metadata && (metadata.candidatesTokenCount != null || metadata.thoughtsTokenCount != null) ? Number(metadata.candidatesTokenCount || 0) + Number(metadata.thoughtsTokenCount || 0) : undefined));
    if (!Number.isFinite(input) && !Number.isFinite(output)) return null;
    const details = usage.prompt_tokens_details && typeof usage.prompt_tokens_details === 'object'
        ? usage.prompt_tokens_details as Record<string, unknown>
        : {};
    const inputDetails = usage.input_tokens_details && typeof usage.input_tokens_details === 'object'
        ? usage.input_tokens_details as Record<string, unknown>
        : {};
    const rawCache = details.cached_tokens ?? inputDetails.cached_tokens
        ?? usage.prompt_cache_hit_tokens ?? usage.cache_read_input_tokens
        ?? usage.cached_tokens ?? metadata?.cachedContentTokenCount;
    const rawWrite = details.cache_write_tokens ?? usage.cache_creation_input_tokens ?? inputDetails.cache_write_tokens;
    const cached = Number(rawCache ?? 0), cacheWrite = Number(rawWrite ?? 0);
    if ((rawCache !== undefined && !Number.isFinite(cached)) || (rawWrite !== undefined && !Number.isFinite(cacheWrite))) return null;
    if ([input, output, cached, cacheWrite].some(value => Number.isFinite(value) && (value < 0 || !Number.isSafeInteger(value)))) return null;
    // Anthropic input_tokens excludes cache traffic; normalize to inclusive prompt tokens.
    const anthropic = usage.cache_read_input_tokens !== undefined || usage.cache_creation_input_tokens !== undefined;
    const prompt = (Number.isFinite(input) ? input : 0) + (anthropic ? cached + cacheWrite : 0);
    const outputDetails = usage.completion_tokens_details ?? usage.output_tokens_details;
    const reasoning = Number((outputDetails && typeof outputDetails === 'object' ? (outputDetails as Record<string, unknown>).reasoning_tokens : undefined) ?? metadata?.thoughtsTokenCount);
    return {
        inputTokens: prompt,
        outputTokens: Number.isFinite(output) ? output : 0,
        cachedInputTokens: Number.isFinite(cached) ? cached : 0,
        cacheWriteTokens: rawWrite !== undefined && Number.isFinite(cacheWrite) ? cacheWrite : undefined,
        cacheReported: rawCache !== undefined && Number.isFinite(cached),
        reasoningOutputTokens: Number.isSafeInteger(reasoning) && reasoning >= 0 ? reasoning : undefined,
        ...(typeof usage.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0 ? { cost: usage.cost } : {}),
        ...(usage.server_tool_use && typeof usage.server_tool_use === 'object'
            && Number.isSafeInteger((usage.server_tool_use as Record<string, unknown>).web_search_requests)
            && Number((usage.server_tool_use as Record<string, unknown>).web_search_requests) >= 0
            ? { webSearchRequests: Number((usage.server_tool_use as Record<string, unknown>).web_search_requests) } : {}),
    };
}

type ToolCallAcc = {
    id: string;
    type: string;
    name: string;
    arguments: string;
    streamIndex?: number;
};

function extractDeltaContentOnly(json: Record<string, unknown>): string {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    const c = deltaObj?.content ?? d0?.text ?? deltaObj?.text;
    return normalizeAgentTextContent(c);
}

function normalizeAgentTextContent(raw: unknown): string {
    return normalizeAssistantContent(Array.isArray(raw) ? raw.filter(part => {
        if (!part || typeof part !== 'object') return true;
        const row = part as Record<string, unknown>;
        return row.thought !== true && !['thinking', 'reasoning', 'reasoning_text'].includes(String(row.type || ''));
    }) : raw);
}

function extractDeltaReasoningOnly(json: Record<string, unknown>): string {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    const msg = d0?.message as Record<string, unknown> | undefined;
    const raw =
        deltaObj?.reasoning_content ??
        deltaObj?.reasoningContent ??
        deltaObj?.reasoning ??
        deltaObj?.thinking ??
        deltaObj?.thinking_content ??
        msg?.reasoning_content ??
        msg?.reasoningContent ??
        msg?.reasoning ??
        msg?.thinking ??
        msg?.thinking_content;
    return coerceReasoningField(raw);
}

function coerceReasoningField(raw: unknown): string {
    if (raw == null) return '';
    if (typeof raw === 'string' || Array.isArray(raw)) return normalizeAssistantContent(raw);
    if (typeof raw !== 'object') return '';
    const row = raw as Record<string, unknown>;
    if (/encrypt|redacted/i.test(String(row.type || ''))) return '';
    if (typeof row.text === 'string') return row.text;
    if (typeof row.content === 'string') return row.content;
    if (typeof row.summary === 'string') return row.summary;
    return '';
}

function extractContentThinking(raw: unknown): string {
    if (!Array.isArray(raw)) return '';
    return raw.map(part => {
        if (!part || typeof part !== 'object') return '';
        const row = part as Record<string, unknown>;
        const type = String(row.type || '');
        if (row.thought !== true && type !== 'thinking' && type !== 'reasoning' && type !== 'reasoning_text') return '';
        if (typeof row.text === 'string') return row.text;
        if (typeof row.thinking === 'string') return row.thinking;
        if (typeof row.reasoning === 'string') return row.reasoning;
        return '';
    }).filter(Boolean).join('\n');
}

function publicDetailText(detail: unknown): string {
    if (!detail || typeof detail !== 'object') return '';
    const row = detail as Record<string, unknown>;
    if (/encrypt|redacted/i.test(String(row.type || ''))) return '';
    if (typeof row.text === 'string') return row.text;
    if (typeof row.summary === 'string') return row.summary;
    if (!Array.isArray(row.summary)) return '';
    return row.summary.map(part => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') return (part as { text: string }).text;
        return '';
    }).join('');
}

/** 第三方网关会重发「截至目前的全文」。比已有内容更长且以其开头时，用新快照替换，避免思考被重复拼接。 */
export function appendStreamReasoning(current: string, piece: string): string {
    if (!piece) return current;
    if (!current) return piece;
    if (piece.startsWith(current)) {
        if (piece.length === current.length && piece.length <= 2) return current + piece;
        return piece;
    }
    if (current.startsWith(piece) && current.length > piece.length) return current;
    return current + piece;
}

function appendReasoningBlock(current: string, piece: string): string {
    const merged = appendStreamReasoning(current, piece);
    if (merged === current + piece && current && piece && !current.endsWith('\n') && !piece.startsWith('\n')) return `${current}\n${piece}`;
    return merged;
}

/** 一个 SSE / JSON 包里可供界面展示的公开思考。签名和加密载荷不进入这里。 */
export function reasoningTextFromChatPayload(payload: unknown): string {
    if (!payload || typeof payload !== 'object') return '';
    const json = payload as Record<string, unknown>;
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    const msg = d0?.message as Record<string, unknown> | undefined;
    let text = extractDeltaReasoningOnly(json);
    text = appendReasoningBlock(text, extractContentThinking(deltaObj?.content) || extractContentThinking(msg?.content));
    const details = deltaObj?.reasoning_details ?? msg?.reasoning_details;
    if (Array.isArray(details)) {
        for (const detail of details) text = appendStreamReasoning(text, publicDetailText(detail));
    }
    return text;
}

function extractFinishReason(json: Record<string, unknown>): string | null {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const reason = d0?.finish_reason ?? json.finish_reason;
    return typeof reason === 'string' && reason ? reason : null;
}

function mergeToolCallDeltas(acc: Map<number, ToolCallAcc>, rawCalls: unknown): void {
    if (!Array.isArray(rawCalls)) return;
    for (const item of rawCalls) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const explicitIndex = row.index == null ? NaN : Number(row.index);
        const hasIndex = Number.isSafeInteger(explicitIndex) && explicitIndex >= 0;
        const sameId = typeof row.id === 'string' && row.id ? [...acc].find(([, call]) => call.id === row.id)?.[0] : undefined;
        const lastIndex = Math.max(-1, ...acc.keys());
        // Some gateways restart indices for each call. Keep IDs distinct and route
        // later ID-less fragments to the most recently used call at that index.
        const sameIndex = hasIndex ? [...acc].reverse().find(([key, call]) => (call.streamIndex ?? key) === explicitIndex)?.[0] : undefined;
        let index = sameId ?? (hasIndex
            ? sameIndex ?? (acc.has(explicitIndex) ? lastIndex + 1 : explicitIndex)
            : row.id ? lastIndex + 1 : Math.max(0, lastIndex));
        if (row.id && acc.get(index)?.id && acc.get(index)!.id !== row.id) index = lastIndex + 1;
        const cur = acc.get(index) ?? { id: '', type: 'function', name: '', arguments: '' };
        if (hasIndex) cur.streamIndex = explicitIndex;
        if (typeof row.id === 'string' && row.id) cur.id = row.id;
        if (typeof row.type === 'string' && row.type) cur.type = row.type;
        const fn =
            row.function && typeof row.function === 'object'
                ? (row.function as Record<string, unknown>)
                : null;
        if (fn) {
            if (typeof fn.name === 'string' && fn.name && fn.name !== cur.name) cur.name += fn.name;
            if (typeof fn.arguments === 'string') cur.arguments += fn.arguments;
            else if (fn.arguments != null && typeof fn.arguments !== 'string') {
                try {
                    cur.arguments = JSON.stringify(fn.arguments);
                } catch {
                    /* ignore */
                }
            }
        }
        acc.delete(index);
        acc.set(index, cur);
    }
}

function toolCallsFromAcc(acc: Map<number, ToolCallAcc>): AgentToolStreamToolCall[] {
    return [...acc.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([index, call], i) => ({
            id: call.id.trim() || `call_stream_${index}_${i}`,
            type: call.type || 'function',
            function: {
                name: call.name,
                arguments: call.arguments || '{}',
            },
        }))
        .filter((c) => c.function.name.trim());
}

function buildAssistantMessageFromParts(args: {
    content: string;
    toolCalls: AgentToolStreamToolCall[];
    reasoning: string;
}): Record<string, unknown> {
    const message: Record<string, unknown> = {
        role: 'assistant',
        content: args.content || null,
    };
    if (args.toolCalls.length > 0) {
        message.tool_calls = args.toolCalls;
    }
    if (args.reasoning) {
        message.reasoning_content = args.reasoning;
    }
    return message;
}

function upsertResponsesFunctionCall(
    state: { toolAcc: Map<number, ToolCallAcc> },
    outputIndex: number,
    patch: Partial<ToolCallAcc> & { callId?: string },
): void {
    const cur = state.toolAcc.get(outputIndex) ?? {
        id: '',
        type: 'function',
        name: '',
        arguments: '',
    };
    if (patch.callId) cur.id = patch.callId;
    if (patch.id) cur.id = patch.id;
    if (patch.type) cur.type = patch.type;
    if (patch.name) cur.name = patch.name;
    if (typeof patch.arguments === 'string') {
        // done 事件带完整 arguments 时覆盖；delta 场景由调用方追加
        cur.arguments = patch.arguments;
    }
    state.toolAcc.set(outputIndex, cur);
}

function responsesIncompleteReason(response?: Record<string, unknown>): string {
    const reason = (response?.incomplete_details as { reason?: string } | null)?.reason;
    return !reason || reason === 'max_output_tokens' ? 'length' : reason;
}

function ingestResponsesAgentEvents(
    json: Record<string, unknown>,
    state: {
        content: string;
        reasoning: string;
        reasoningParts?: Map<string, string>;
        toolAcc: Map<number, ToolCallAcc>;
        finishReason: string | null;
        streamError?: Error;
    },
): boolean {
    const type = String(json.type || '');
    if (!type.startsWith('response.') && !Array.isArray(json.output)) return false;

    // Summary text is public provider output. Do not read encrypted reasoning payloads.
    const summaryPart = (outputIndex: unknown, summaryIndex: unknown, text: string, append = false) => {
        const parts = state.reasoningParts ??= new Map();
        const key = `${Number(outputIndex) || 0}:${Number(summaryIndex) || 0}`;
        parts.set(key, append ? (parts.get(key) || '') + text : text);
        state.reasoning = [...parts.values()].filter(Boolean).join('\n\n');
    };
    const summaryItem = (item: Record<string, unknown>, outputIndex: unknown) => {
        if (item.type !== 'reasoning' || !Array.isArray(item.summary)) return;
        item.summary.forEach((part, summaryIndex) => {
            if (part && typeof part === 'object' && typeof part.text === 'string') summaryPart(outputIndex, summaryIndex, part.text);
        });
    };

    if (type === 'response.failed') {
        const response = json.response as { error?: { message?: string } } | undefined;
        state.streamError = localSkillModelError(JSON.stringify(response || { error: '模型接口返回失败，请重试' }));
        return true;
    }

    if (type === 'response.output_text.delta' && typeof json.delta === 'string') {
        state.content += json.delta;
        return true;
    }

    if (
        (type === 'response.reasoning_summary_text.delta' ||
            type === 'response.reasoning.delta' ||
            type === 'response.reasoning_text.delta') &&
        typeof json.delta === 'string'
    ) {
        summaryPart(json.output_index, json.summary_index, json.delta, true);
        return true;
    }

    if (['response.reasoning_summary_text.done', 'response.reasoning_text.done'].includes(type) && typeof json.text === 'string') {
        summaryPart(json.output_index, json.summary_index, json.text);
        return true;
    }

    if (type === 'response.function_call_arguments.delta' && typeof json.delta === 'string') {
        const outputIndex =
            typeof json.output_index === 'number' ? json.output_index : Number(json.output_index) || 0;
        const cur = state.toolAcc.get(outputIndex) ?? {
            id: typeof json.item_id === 'string' ? json.item_id : '',
            type: 'function',
            name: '',
            arguments: '',
        };
        if (!cur.id && typeof json.item_id === 'string') cur.id = json.item_id;
        cur.arguments += json.delta;
        state.toolAcc.set(outputIndex, cur);
        return true;
    }

    if (type === 'response.function_call_arguments.done' && typeof json.arguments === 'string') {
        const index = json.output_index == null ? [...state.toolAcc].find(([, call]) => call.id === json.call_id || call.id === json.item_id)?.[0] ?? 0 : Number(json.output_index);
        upsertResponsesFunctionCall(state, index, {
            arguments: json.arguments,
            name: typeof json.name === 'string' ? json.name : undefined,
            callId: typeof json.call_id === 'string' ? json.call_id : undefined,
        });
        return true;
    }

    if (type === 'response.output_item.added' || type === 'response.output_item.done') {
        const item = (json.item && typeof json.item === 'object'
            ? json.item
            : null) as Record<string, unknown> | null;
        if (item && type === 'response.output_item.done') summaryItem(item, json.output_index);
        if (item && String(item.type || '') === 'function_call') {
            const outputIndex = json.output_index == null ? state.toolAcc.size : Number(json.output_index);
            upsertResponsesFunctionCall(state, outputIndex, {
                callId: String(item.call_id || item.id || ''),
                name: String(item.name || ''),
                arguments:
                    typeof item.arguments === 'string'
                        ? item.arguments
                        : item.arguments != null
                          ? JSON.stringify(item.arguments)
                          : undefined,
            });
        } else if (item && String(item.type || '') === 'message' && type === 'response.output_item.done') {
            // done 事件带完整正文；若前面已收过 output_text.delta，再拼接会整段翻倍
            if (!state.content) {
                const content = Array.isArray(item.content) ? item.content : [];
                const parts: string[] = [];
                for (const part of content) {
                    if (!part || typeof part !== 'object') continue;
                    const p = part as Record<string, unknown>;
                    if (typeof p.text === 'string' && p.text) parts.push(p.text);
                }
                if (parts.length) state.content = parts.join('\n');
            }
        }
        return true;
    }

    if (type === 'response.completed' || type === 'response.done' || type === 'response.incomplete') {
        const response = json.response as Record<string, unknown> | undefined;
        if (response && Array.isArray(response.output)) {
            response.output.forEach((raw, outputIndex) => {
                if (!raw || typeof raw !== 'object') return;
                const item = raw as Record<string, unknown>;
                summaryItem(item, outputIndex);
                if (item.type === 'function_call') {
                    const callId = String(item.call_id || item.id || '');
                    const previousIndex = [...state.toolAcc].find(([, call]) => call.id === callId || call.id === item.id)?.[0];
                    upsertResponsesFunctionCall(state, previousIndex ?? outputIndex, {
                        callId, name: String(item.name || ''),
                        arguments: typeof item.arguments === 'string' ? item.arguments : item.arguments != null ? JSON.stringify(item.arguments) : undefined,
                    });
                }
            });
            if (!state.content) state.content = response.output.filter(raw => raw && typeof raw === 'object' && (raw as Record<string, unknown>).type === 'message')
                .map(raw => normalizeAgentTextContent((raw as Record<string, unknown>).content)).join('');
        }
        state.finishReason = type === 'response.incomplete' || response?.status === 'incomplete' ? responsesIncompleteReason(response) : 'stop';
        return true;
    }

    // 非流式整包 Responses
    if (Array.isArray(json.output)) {
        if (json.status === 'incomplete') state.finishReason = responsesIncompleteReason(json);
        let toolIndex = 0;
        for (const [outputIndex, raw] of json.output.entries()) {
            if (!raw || typeof raw !== 'object') continue;
            const item = raw as Record<string, unknown>;
            summaryItem(item, outputIndex);
            const itemType = String(item.type || '');
            if (itemType === 'function_call') {
                upsertResponsesFunctionCall(state, toolIndex, {
                    callId: String(item.call_id || item.id || ''),
                    name: String(item.name || ''),
                    arguments:
                        typeof item.arguments === 'string'
                            ? item.arguments
                            : item.arguments != null
                              ? JSON.stringify(item.arguments)
                              : '{}',
                });
                toolIndex += 1;
            } else if (itemType === 'message') {
                const content = Array.isArray(item.content) ? item.content : [];
                for (const part of content) {
                    if (!part || typeof part !== 'object') continue;
                    const p = part as Record<string, unknown>;
                    if (typeof p.text === 'string' && p.text) state.content += p.text;
                }
            }
        }
        if (typeof json.output_text === 'string' && json.output_text && !state.content) {
            state.content = json.output_text;
        }
        return true;
    }

    return type.startsWith('response.');
}

function ingestAgentToolChunk(
    json: Record<string, unknown>,
    state: {
        content: string;
        reasoning: string;
        toolAcc: Map<number, ToolCallAcc>;
        finishReason: string | null;
        streamError?: Error;
        usage?: AgentToolStreamUsage;
        reasoningDetails?: Record<string, unknown>[];
        annotations?: unknown[];
    },
    onDelta?: (delta: AgentToolStreamDelta) => void,
): void {
    const usage = readAgentToolUsage(json) || (json.response && typeof json.response === 'object' ? readAgentToolUsage(json.response as Record<string, unknown>) : null);
    if (usage) { state.usage = usage; recordCreatorResponseUsage(state, usage); }
    if (json.error) {
        state.streamError = localSkillModelError(JSON.stringify(json));
        return;
    }

    if (ingestResponsesAgentEvents(json, state)) {
        onDelta?.({
            content: state.content,
            reasoning: state.reasoning,
            toolCallCount: state.toolAcc.size,
            get toolCalls() { return toolCallsFromAcc(state.toolAcc); },
            finishReason: state.finishReason,
        });
        return;
    }

    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;

    // 非流式整包 message（网关忽略 stream 时）
    const fullMsg = (d0?.message ?? (json.message as Record<string, unknown> | undefined)) as
        | Record<string, unknown>
        | undefined;
    if (fullMsg && typeof fullMsg === 'object') {
        if (Array.isArray(fullMsg.reasoning_details)) state.reasoningDetails = fullMsg.reasoning_details;
        if (Array.isArray(fullMsg.annotations)) state.annotations = fullMsg.annotations;
        const fullContent = normalizeAgentTextContent(fullMsg.content);
        if (fullContent) state.content = fullContent;
        if (Array.isArray(fullMsg.tool_calls)) {
            state.toolAcc.clear();
            fullMsg.tool_calls.forEach((call, index) => {
                if (!call || typeof call !== 'object') return;
                const row = call as Record<string, unknown>;
                const fn =
                    row.function && typeof row.function === 'object'
                        ? (row.function as Record<string, unknown>)
                        : {};
                state.toolAcc.set(index, {
                    id: String(row.id || ''),
                    type: String(row.type || 'function'),
                    name: String(fn.name || row.name || ''),
                    arguments:
                        typeof (fn.arguments ?? row.arguments ?? row.input) === 'string'
                            ? String(fn.arguments ?? row.arguments ?? row.input)
                            : (fn.arguments ?? row.arguments ?? row.input) != null
                              ? JSON.stringify(fn.arguments ?? row.arguments ?? row.input)
                              : '',
                });
            });
        }
    }

    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    if (deltaObj) {
        if (Array.isArray(deltaObj.reasoning_details)) {
            state.reasoningDetails ??= [];
            for (const detail of deltaObj.reasoning_details) {
                if (!detail || typeof detail !== 'object') continue;
                const previous = state.reasoningDetails.find(item =>
                    item.type === detail.type && (detail.index != null ? item.index === detail.index : detail.id ? item.id === detail.id : true));
                if (!previous) state.reasoningDetails.push({ ...detail });
                else {
                    for (const [key, value] of Object.entries(detail)) {
                        previous[key] = ['text', 'summary', 'data', 'signature'].includes(key) && typeof value === 'string'
                            ? String(previous[key] || '') + value : value;
                    }
                }
            }
        }
        if (Array.isArray(deltaObj.annotations)) state.annotations = [...(state.annotations || []), ...deltaObj.annotations];
        const piece = extractDeltaContentOnly(json);
        if (piece) state.content += piece;
        if (deltaObj.tool_calls) mergeToolCallDeltas(state.toolAcc, deltaObj.tool_calls);
    }

    const reasoningPiece = reasoningTextFromChatPayload(json);
    if (reasoningPiece) state.reasoning = appendStreamReasoning(state.reasoning, reasoningPiece);

    const finish = extractFinishReason(json);
    if (finish) state.finishReason = finish;

    onDelta?.({
        content: state.content,
        reasoning: state.reasoning,
        toolCallCount: state.toolAcc.size,
        get toolCalls() { return toolCallsFromAcc(state.toolAcc); },
        finishReason: state.finishReason,
    });
}

function parseAgentToolSseLine(
    trimmed: string,
    state: {
        content: string;
        reasoning: string;
        toolAcc: Map<number, ToolCallAcc>;
        finishReason: string | null;
        streamError?: Error;
    },
    onDelta?: (delta: AgentToolStreamDelta) => void,
): boolean {
    if (/^data:\s*\[DONE\]$/.test(trimmed)) return true;
    if (!trimmed) return false;
    const tryParse = (jsonStr: string) => {
        if (!jsonStr.trim()) return false;
        try {
            const data = JSON.parse(jsonStr) as Record<string, unknown>;
            ingestAgentToolChunk(data, state, onDelta);
            return data.type === 'response.completed' || data.type === 'response.done' || data.type === 'response.incomplete';
        } catch {
            return false;
        }
    };
    if (trimmed.startsWith('data:')) return tryParse(trimmed.slice(5).trimStart());
    return trimmed.startsWith('{') ? tryParse(trimmed) : false;
}

/**
 * 消费 OpenAI 兼容 SSE（含 tools / tool_calls），组装成完整 assistant message。
 * 网关若忽略 stream 返回整包 JSON，也会兜底解析。
 */
export async function consumeOpenAiAgentToolCompletionStream(
    response: Response,
    onDelta?: (delta: AgentToolStreamDelta) => void,
): Promise<AgentToolStreamResult> {
    const state: {
        content: string;
        reasoning: string;
        toolAcc: Map<number, ToolCallAcc>;
        finishReason: string | null;
        streamError?: Error;
        usage?: AgentToolStreamUsage;
        reasoningDetails?: Record<string, unknown>[];
        annotations?: unknown[];
    } = {
        content: '',
        reasoning: '',
        toolAcc: new Map<number, ToolCallAcc>(),
        finishReason: null,
    };

    const pack = (streamComplete: boolean) => ({
        message: { ...buildAssistantMessageFromParts({
            content: state.content,
            toolCalls: toolCallsFromAcc(state.toolAcc),
            reasoning: state.reasoning,
        }), ...(state.reasoningDetails?.length ? { reasoning_details: state.reasoningDetails } : {}),
            ...(state.annotations?.length ? { annotations: state.annotations } : {}) },
        content: state.content,
        reasoning: state.reasoning,
        finishReason: state.finishReason,
        streamComplete,
        usage: state.usage,
    });

    if (!response.body || response.headers.get('content-type')?.includes('application/json')) {
        const data = (await response.json()) as Record<string, unknown>;
        ingestAgentToolChunk(data, state, onDelta);
        if (state.streamError) throw Object.assign(state.streamError, modelResponseDiagnostics(response.headers), { phase: 'stream', usage: state.usage });
        return pack(true);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let rawStream = '';
    let ended = false;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                if (buffer.trim()) {
                    for (const line of buffer.split('\n')) {
                        ended = parseAgentToolSseLine(line.trim(), state, onDelta) || ended;
                    }
                }
                break;
            }
            const decoded = decoder.decode(value, { stream: true });
            rawStream += decoded;
            buffer += decoded;
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
                ended = parseAgentToolSseLine(line.trim(), state, onDelta);
                if (ended) break;
            }
            if (state.streamError) throw Object.assign(state.streamError, modelResponseDiagnostics(response.headers), { phase: 'stream', usage: state.usage });
            if (ended) break;
        }
    } catch (error) {
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), modelResponseDiagnostics(response.headers), { phase: 'stream', usage: state.usage });
    } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }

    // 非 SSE 整包 JSON 兜底
    let jsonComplete = false;
    if (rawStream.trimStart().startsWith('{')) {
        try {
            const data = JSON.parse(rawStream.trim()) as Record<string, unknown>;
            if (!state.content && state.toolAcc.size === 0) ingestAgentToolChunk(data, state, onDelta);
            jsonComplete = true;
        } catch {
            /* ignore */
        }
    }

    if (state.streamError) throw Object.assign(state.streamError, modelResponseDiagnostics(response.headers), { phase: 'stream', usage: state.usage });

    return pack(ended || state.finishReason !== null || jsonComplete);
}
