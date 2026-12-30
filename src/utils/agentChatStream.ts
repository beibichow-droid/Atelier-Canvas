import { getCustomModelConfig, getEffectiveModelNativeChat } from '../config/customModelTemplates';
import { isOpenRouterModel, isOpenRouterUrl } from '../config/openRouterModels';
import { isOpenAiOfficialModel, isOpenAiOfficialUrl } from '../config/openAiOfficialModels';
import { isGoogleOfficialModel, isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from './openRouterResponse';
import { localChatOutputLimit } from './localApiAuth';
import { soonDirectChatProtocol } from './soonDirectChat';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import { isRunwareModel } from './runwareSoon';
import { isRunningHubModel } from './runningHubApi';
import {
    extractGeminiOfficialText,
    extractOpenAiFinishReason,
    extractOpenAiStreamDelta,
    getGeminiOfficialEndpoint,
    isGeminiOfficialTruncated,
    openAiMessagesToGeminiOfficialBody,
    openAiPayloadHasReasoningDelta,
    type AgentChatMessage,
    type GeminiChatApiFormat,
} from './geminiChatApi';
import { stripChatAgentReasoningMarkup } from './chatAgentReferenceSemantics';
import { fetchStreamingWithTauriProxy, fetchWithTauriProxy } from './tauriProxy';
import { fetchChatWithTimeout } from './chatResponseTimeout';
import { appendRequestHeaders } from '../config/providerHeaders';
import { apiConfigManager } from '../config/api.manager';
import { newApiGroupHeaders, resolveProviderChatGroup, withNewApiModelGroup } from '../features/apiAccess/providerModelGroup';
import { isSoonStudioOpenRouterSend, openRouterSoonChatHeaders, resolveOpenRouterSoonChatCompletionsUrl } from './openRouterSoon';
import { isDeepSeekOfficialUrl, resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from './deepseekOfficial';
import { buildResponsesBody, convertChatMessagesToResponsesInput } from './webSearchChat';
import {
    adaptDeepSeekAnthropicResponse,
    buildDeepSeekAnthropicSearchBody,
    resolveDeepSeekAnthropicMessagesUrl,
    shouldUseDeepSeekAnthropicSearch,
} from './deepseekAnthropicChat';
import { appendStreamReasoning, consumeOpenAiAgentToolCompletionStream, readAgentToolUsage, reasoningTextFromChatPayload } from './chatCompletionStream';
import { recordCreatorResponseUsage } from './creatorStatsStore';
import { isMimoOfficialChatModel, isMimoOfficialUrl, mimoOfficialAuthHeaders } from './mimoOfficial';
import {
    applyReasoningEffortToChatCompletionsBody,
    resolveChatMaxTokensForModel,
    resolveThinkingSendModelName,
    recommendedFirstByteTimeoutMs,
    recommendedStreamTimeoutMs,
    type ReasoningEffort,
} from './reasoningEffort';

export type PostAgentChatRequestParams = {
    format: GeminiChatApiFormat;
    apiProtocol?: 'chat' | 'responses';
    baseUrl: string;
    apiKey: string;
    modelName: string;
    /** 配置项 id；官方 DeepSeek 靠它写 thinking.type，开启时再写 reasoning_effort */
    modelId?: string;
    messages: AgentChatMessage[];
    signal?: AbortSignal;
    maxTokens?: number;
    temperature?: number;
    stream?: boolean;
    reasoningEffort?: ReasoningEffort;
    webSearchEnabled?: boolean;
    /** 仅显式请求时启用结构化 JSON 输出，普通对话保持原请求。 */
    jsonOutput?: boolean;
};

const soonReplyFormats = new WeakMap<Response, AgentStreamFormat>();

/** 按格式发起 Chat 请求（OpenAI 兼容 或 Gemini 官方 generateContent） */
export async function postAgentChatRequest(params: PostAgentChatRequestParams): Promise<Response> {
    const {
        format,
        baseUrl,
        apiKey,
        modelName,
        modelId,
        messages,
        signal,
        maxTokens = 16000,
        temperature = 0.7,
        stream = true,
        reasoningEffort,
    } = params;

    const headers: Record<string, string> =
        isMimoOfficialUrl(baseUrl) || isMimoOfficialChatModel(modelId)
            ? mimoOfficialAuthHeaders(apiKey)
            : {
                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                'Content-Type': 'application/json',
            };
    const openRouter = isOpenRouterModel(modelId) || isOpenRouterUrl(baseUrl);
    const sendModelName = openRouter ? modelName : resolveThinkingSendModelName(modelId, modelName, reasoningEffort);
    const soonProtocol = soonDirectChatProtocol(baseUrl, sendModelName, modelId);
    const effectiveMaxTokens = Math.min(localChatOutputLimit(getCustomModelConfig(modelId || ''), baseUrl) ?? Infinity, resolveChatMaxTokensForModel(
        modelId,
        sendModelName,
        reasoningEffort,
        maxTokens,
    ));

    const nativeChat =
        getEffectiveModelNativeChat(modelId) ??
        (modelId ? apiConfigManager.getConfigById(modelId)?.nativeChat : undefined) ??
        (isGoogleOfficialUrl(baseUrl) ? { protocol: 'gemini' as const } : undefined);
    // 第三方网关（Runware 等）常把整段回复缓冲到生成结束才下发：首包等得更久，避免前端超时而后台照常扣费。
    const thirdParty =
        !isOpenAiOfficialModel(modelId) &&
        !isOpenAiOfficialUrl(baseUrl) &&
        !isGoogleOfficialModel(modelId) &&
        !isGoogleOfficialUrl(baseUrl) &&
        !isDeepSeekOfficialUrl(baseUrl);
    const chatTimeouts = { signal, timeoutMs: recommendedFirstByteTimeoutMs(reasoningEffort, { thirdParty }), idleTimeoutMs: recommendedStreamTimeoutMs(reasoningEffort, { thirdParty }) };
    if (format === 'gemini-official' && soonProtocol !== 'responses' && !nativeChat && !isOpenAiOfficialModel(modelId) && !openRouter && !isRunwareModel(modelId) && !isRunningHubModel(modelId)) {
        const body = await openAiMessagesToGeminiOfficialBody(messages, sendModelName, {
            maxOutputTokens: effectiveMaxTokens,
            temperature,
            reasoningEffort,
        });
        const endpoint = getGeminiOfficialEndpoint(baseUrl, sendModelName, stream);
        return fetchChatWithTimeout(requestSignal => (stream ? fetchStreamingWithTauriProxy : fetchWithTauriProxy)(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: requestSignal,
        }), { signal, timeoutMs: recommendedStreamTimeoutMs(reasoningEffort) });
    }

    if (!nativeChat && stream && !params.jsonOutput && shouldUseDeepSeekAnthropicSearch({ modelId, modelName, baseUrl, webSearchEnabled: params.webSearchEnabled })) {
        const endpoint = resolveDeepSeekAnthropicMessagesUrl(baseUrl);
        const body = buildDeepSeekAnthropicSearchBody({ modelName: sendModelName, messages, maxTokens: effectiveMaxTokens, temperature, reasoningEffort });
        const response = await fetchChatWithTimeout(requestSignal => fetchStreamingWithTauriProxy(endpoint, {
            method: 'POST',
            headers: appendRequestHeaders({
                'x-api-key': apiKey,
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
            }, modelId ? apiConfigManager.getConfigById(modelId)?.requestHeaders : undefined),
            body: JSON.stringify(body),
            signal: requestSignal,
        }), chatTimeouts);
        return adaptDeepSeekAnthropicResponse(response);
    }

    const soonOpenRouter = openRouter && isSoonStudioOpenRouterSend();
    const channelGroups = modelId ? apiConfigManager.getConfigById(modelId)?.channelGroups : undefined;
    const group = soonOpenRouter ? undefined : resolveProviderChatGroup(baseUrl, channelGroups, sendModelName);
    const useResponses = (isOpenAiOfficialModel(modelId) || (soonProtocol ?? params.apiProtocol) === 'responses') && !nativeChat && !openRouter && !isRunwareModel(modelId) && !isRunningHubModel(modelId);
    const endpoint = soonOpenRouter
        ? resolveOpenRouterSoonChatCompletionsUrl()
        : useResponses ? resolveOpenAiCompatResponsesUrl(baseUrl) : resolveOpenAiCompatChatCompletionsUrl(baseUrl);
    const url = group
        ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}group=${encodeURIComponent(group)}`
        : endpoint;
    const response = await fetchChatWithTimeout(requestSignal => fetchNativeChatOrCompatible(url, {
        method: 'POST',
        headers: appendRequestHeaders({
            ...headers,
            ...(soonOpenRouter ? openRouterSoonChatHeaders(sendModelName) : newApiGroupHeaders(group)),
            Accept: stream ? 'text/event-stream, application/json' : 'application/json',
        }, modelId ? apiConfigManager.getConfigById(modelId)?.requestHeaders : undefined),
        body: JSON.stringify(
            withNewApiModelGroup(
                useResponses ? {
                    ...buildResponsesBody({ modelName: sendModelName, modelId, baseUrl, input: convertChatMessagesToResponsesInput(messages), stream, temperature, reasoningEffort }),
                    ...(params.webSearchEnabled && isOpenAiOfficialModel(modelId) ? { tools: [{ type: 'web_search' }] } : {}),
                    max_output_tokens: effectiveMaxTokens,
                    ...(params.jsonOutput ? { text: { format: { type: 'json_object' } } } : {}),
                } : applyReasoningEffortToChatCompletionsBody(
                    {
                        model: sendModelName,
                        messages,
                        max_tokens: effectiveMaxTokens,
                        temperature,
                        stream,
                        ...(params.jsonOutput && (!nativeChat || nativeChat.protocol === 'gemini') ? { response_format: { type: 'json_object' } } : {}),
                    },
                    reasoningEffort,
                    { modelId, baseUrl, webSearchEnabled: params.webSearchEnabled },
                ) as Record<string, unknown>,
                group,
            ),
        ),
        signal: requestSignal,
    }, nativeChat, stream), chatTimeouts);
    if (soonProtocol) soonReplyFormats.set(response, useResponses ? 'openai-responses' : 'openai');
    return response;
}

export type AgentStreamFormat = GeminiChatApiFormat | 'openai-responses';

export type AgentChatStreamMeta = {
    chunkCount: number;
    parsedEventCount: number;
    hadReasoningDelta: boolean;
    finishReason?: string;
};

export type ReadAgentChatStreamOptions = {
    response: Response;
    format: AgentStreamFormat;
    onDelta: (fullText: string) => void;
    onTruncated?: (truncated: boolean, finishReason?: string) => void;
    logPrefix?: string;
    onComplete?: (meta: AgentChatStreamMeta) => void;
    onReasoning?: () => void;
    /** Provider-returned reasoning/summary, separate from the result body. */
    onReasoningText?: (text: string) => void;
    onOpenRouterInfo?: (info: OpenRouterReplyInfo) => void;
};

function extractStreamDelta(payload: unknown, format: AgentStreamFormat): string {
    if (format === 'gemini-official') {
        return extractGeminiOfficialText(payload);
    }
    return extractOpenAiStreamDelta(payload);
}

function throwResponseError(payload: any, logPrefix?: string): void {
    if (payload?.error || payload?.type === 'error' || payload?.type === 'response.failed') {
        const error = payload.error || payload.response?.error;
        const message = typeof error === 'string' ? error : error?.message || '模型接口返回错误，请重试';
        if (logPrefix) {
            console.error(`${logPrefix} 流式错误:`, JSON.stringify(payload));
        }
        throw new Error(message);
    }
}

function payloadHasHiddenReasoning(payload: unknown, format: AgentStreamFormat): boolean {
    if (format === 'gemini-official') {
        if (!payload || typeof payload !== 'object') return false;
        const candidates = Array.isArray((payload as Record<string, unknown>).candidates)
            ? ((payload as Record<string, unknown>).candidates as unknown[])
            : [];
        for (const candidate of candidates) {
            if (!candidate || typeof candidate !== 'object') continue;
            const content = (candidate as Record<string, unknown>).content;
            if (!content || typeof content !== 'object') continue;
            const parts = Array.isArray((content as Record<string, unknown>).parts)
                ? ((content as Record<string, unknown>).parts as unknown[])
                : [];
            if (parts.some((part) => part && typeof part === 'object' && (part as Record<string, unknown>).thought === true)) {
                return true;
            }
        }
        return false;
    }
    return openAiPayloadHasReasoningDelta(payload);
}

function extractReasoningText(payload: any, format: AgentStreamFormat): string {
    if (format === 'gemini-official') {
        const parts = payload?.candidates?.[0]?.content?.parts;
        return Array.isArray(parts) ? parts.filter(part => part?.thought === true).map(part => typeof part.text === 'string' ? part.text : '').join('') : '';
    }
    return reasoningTextFromChatPayload(payload);
}

function handleFinish(payload: unknown, format: AgentStreamFormat, onTruncated?: ReadAgentChatStreamOptions['onTruncated']) {
    if (format === 'gemini-official') {
        if (isGeminiOfficialTruncated(payload)) onTruncated?.(true);
        return;
    }
    const reason = extractOpenAiFinishReason(payload);
    if (reason === 'length' || reason === 'max_tokens') onTruncated?.(true);
    else if (reason) onTruncated?.(false, reason);
}

function extractSseDataPayload(trimmed: string): string | null {
    if (!trimmed || trimmed === 'data: [DONE]' || trimmed === 'data:[DONE]') return null;
    // 兼容 `data: {...}` 与部分网关的 `data:{...}`（无空格）
    if (trimmed.startsWith('data:')) {
        const jsonStr = trimmed.slice(5).trimStart();
        if (!jsonStr || jsonStr === '[DONE]') return null;
        return jsonStr;
    }
    if (trimmed.startsWith('{')) return trimmed;
    return null;
}

function tryExtractFromRawBody(rawText: string, format: AgentStreamFormat, logPrefix?: string): string {
    const text = String(rawText || '').trim();
    if (!text) return '';

    // 整包 JSON（非 SSE / proxy_fetch_raw 缓冲后的完整 body）
    if (text.startsWith('{') || text.startsWith('[')) {
        let data;
        try {
            data = JSON.parse(text);
        } catch { /* fall through */ }
        if (data) {
            throwResponseError(data, logPrefix);
            if (format === 'gemini-official') return extractGeminiOfficialText(data);
            const fromDelta = extractOpenAiStreamDelta(data);
            if (fromDelta) return fromDelta;
            const choices = (data as { choices?: Array<{ message?: { content?: unknown } }> })?.choices;
            return extractOpenAiStreamDelta({
                choices: [{ message: { content: choices?.[0]?.message?.content } }],
            });
        }
    }

    // 多行 SSE 再扫一遍（含 data: 无空格）
    let acc = '';
    for (const line of text.split(/\r?\n/)) {
        const payload = extractSseDataPayload(line.trim());
        if (!payload) continue;
        try {
            const piece = extractStreamDelta(JSON.parse(payload), format);
            if (piece) acc += piece;
        } catch {
            /* ignore */
        }
    }
    return acc;
}

/**
 * 解析 Chat 流式响应（OpenAI SSE 或 Gemini streamGenerateContent SSE）。
 * Gemini 官方流每帧常为增量片段，与 OpenAI 一致做字符串累加。
 */
export async function readAgentChatStream(options: ReadAgentChatStreamOptions): Promise<string> {
    const { response, onDelta, onTruncated, logPrefix = '[AgentChatStream]', onComplete } = options;
    const format = soonReplyFormats.get(response) ?? options.format;
    let openRouterInfo: OpenRouterReplyInfo | undefined;
    const reportOpenRouter = (payload: any) => {
        if (!options.onOpenRouterInfo) return;
        const next = mergeOpenRouterReplyInfo(openRouterInfo, payload);
        if (next && next !== openRouterInfo) { openRouterInfo = next; options.onOpenRouterInfo(next); }
    };

    if (format === 'openai-responses') {
        let reasoning = false;
        const result = await consumeOpenAiAgentToolCompletionStream(response, delta => {
            if (delta.reasoning && !reasoning) { reasoning = true; options.onReasoning?.(); }
            if (delta.reasoning) options.onReasoningText?.(delta.reasoning);
            if (delta.content) onDelta(stripChatAgentReasoningMarkup(delta.content));
        });
        const visible = stripChatAgentReasoningMarkup(result.content);
        if (visible) onDelta(visible);
        const finishReason = result.finishReason ?? undefined;
        onTruncated?.(finishReason === 'length' || finishReason === 'max_tokens' || finishReason === 'content_filter', finishReason);
        return visible;
    }

    if (!response.body || response.headers.get('content-type')?.includes('application/json')) {
        const data = await response.json();
        reportOpenRouter(data);
        recordCreatorResponseUsage(response, readAgentToolUsage(data));
        throwResponseError(data, logPrefix);
        if (payloadHasHiddenReasoning(data, format)) options.onReasoning?.();
        const reasoningText = options.onReasoningText ? extractReasoningText(data, format) : '';
        if (reasoningText) options.onReasoningText?.(reasoningText);
        const text =
            format === 'gemini-official'
                ? extractGeminiOfficialText(data)
                : extractOpenAiStreamDelta(data) ||
                  (data as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]
                      ?.message?.content ||
                  '';
        const visible = stripChatAgentReasoningMarkup(typeof text === 'string' ? text : '');
        if (visible) onDelta(visible);
        handleFinish(data, format, onTruncated);
        onComplete?.({
            chunkCount: 0,
            parsedEventCount: 1,
            hadReasoningDelta: payloadHasHiddenReasoning(data, format),
            finishReason: format === 'gemini-official' ? undefined : extractOpenAiFinishReason(data),
        });
        return visible;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let aiResponse = '';
    let chunkCount = 0;
    let parsedEventCount = 0;
    let hadReasoningDelta = false;
    let reasoningText = '';
    let finishReason: string | undefined;
    let rawText = '';
    let ended = false;

    const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        if (/^data:\s*\[DONE\]$/.test(trimmed)) { ended = true; return; }
        const jsonStr = extractSseDataPayload(trimmed);
        if (!jsonStr) return;
        let json;
        try {
            json = JSON.parse(jsonStr);
        } catch {
            console.warn(`${logPrefix} 解析流式 JSON 失败:`, trimmed.substring(0, 120));
            return;
        }
        recordCreatorResponseUsage(response, readAgentToolUsage(json));
        reportOpenRouter(json);
        throwResponseError(json, logPrefix);
        parsedEventCount++;
        if (payloadHasHiddenReasoning(json, format) && !hadReasoningDelta) {
            hadReasoningDelta = true;
            options.onReasoning?.();
        }
        if (options.onReasoningText) {
            const delta = extractReasoningText(json, format);
            if (delta) {
                reasoningText = appendStreamReasoning(reasoningText, delta).slice(-32000);
                options.onReasoningText(reasoningText);
            }
        }
        const content = extractStreamDelta(json, format);
        if (content) {
            aiResponse += content;
            onDelta(stripChatAgentReasoningMarkup(aiResponse));
        }
        handleFinish(json, format, onTruncated);
        const reason = format === 'gemini-official' ? undefined : extractOpenAiFinishReason(json);
        if (reason) finishReason = reason;
        if (json?.type === 'response.completed' || json?.type === 'response.done') ended = true;
    };

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                if (buffer.trim()) {
                    for (const line of buffer.split(/\r?\n/)) processLine(line);
                }
                break;
            }

            const piece = decoder.decode(value, { stream: true });
            buffer += piece;
            // 仅在尚未解析出正文时保留 raw，供非 SSE / 空 delta 降级
            if (!aiResponse) rawText += piece;
            chunkCount++;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';
            for (const line of lines) { processLine(line); if (ended) break; }
            if (ended) break;
        }
    } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }

    if (!aiResponse.trim() && rawText.trim()) {
        const fallback = tryExtractFromRawBody(rawText, format, logPrefix);
        if (fallback.trim()) {
            console.warn(`${logPrefix} SSE delta 为空，已用整包 body 降级解析出 ${fallback.length} 字`);
            aiResponse = fallback;
            onDelta(stripChatAgentReasoningMarkup(aiResponse));
        } else if (parsedEventCount === 0) {
            console.warn(
                `${logPrefix} 流式为空且无法解析，原始 body 预览:`,
                (rawText + buffer).replace(/\s+/g, ' ').slice(0, 400),
            );
        } else {
            console.warn(
                `${logPrefix} 流式已结束但正文为空（${parsedEventCount} 个事件 / ${chunkCount} chunks${hadReasoningDelta ? '，仅有思考字段' : ''}）`,
                (rawText + buffer).replace(/\s+/g, ' ').slice(0, 400),
            );
        }
    }

    const visible = stripChatAgentReasoningMarkup(aiResponse);
    console.log(`${logPrefix} 流式完成: ${chunkCount} chunks, ${visible.length} chars`);
    onComplete?.({
        chunkCount,
        parsedEventCount,
        hadReasoningDelta,
        finishReason,
    });
    return visible;
}
