import { appendRequestHeaders } from '../../config/providerHeaders';
import { localSkillModelError } from '../../utils/localSkillRetry';
import { fetchStreamingWithTauriProxy, fetchWithTauriProxy } from '../../utils/tauriProxy';
import { mediaUrlToGeminiPart } from '../../utils/geminiChatApi';
import { rewriteJevChatRequest, systemoneResultToChatCompletion } from '../../utils/typesafeSystemone';
import { normalizeReasoningEffortForModel, usesClaudeAdaptiveThinking } from '../../utils/reasoningEffort';
import { isRunwareApiUrl } from '../../utils/runwareSoon';
import {
    prepareGoogleOfficialVideoInput,
    resolveCanvasMediaBlobForGoogleOfficial,
} from '../../utils/googleOfficialFilesApi';
import { isGoogleChatOfficialModel } from '../../config/googleOfficialModels';
import { stripUnsupportedChatToolSchema } from '../../utils/webSearchChat';

export type NativeChatConfig = { protocol: 'gemini' | 'anthropic' | 'azure'; apiVersion?: string };
type Json = Record<string, any>;
const encodeCall = (part: Json) => `gemini_${btoa(unescape(encodeURIComponent(JSON.stringify(part))))}`;
const decodeCall = (id: string): Json => { try { return JSON.parse(decodeURIComponent(escape(atob(id.replace(/^gemini_/, ''))))); } catch { return {}; } };
const textOf = (value: any) => typeof value === 'string' ? value : Array.isArray(value) ? value.filter((p) => p.type === 'text').map((p) => p.text).join('\n') : '';
const parseArgs = (value: unknown) => { try { const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value; return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } };

const GOOGLE_GEMINI_THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh']);

function encodeBytesBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(binary);
}

function inferGeminiAttachmentMime(url: string, fallback: string): string {
    const lower = url.toLowerCase();
    if (/\.jpe?g(\?|#|$)/.test(lower)) return 'image/jpeg';
    if (/\.png(\?|#|$)/.test(lower)) return 'image/png';
    if (/\.webp(\?|#|$)/.test(lower)) return 'image/webp';
    if (/\.gif(\?|#|$)/.test(lower)) return 'image/gif';
    if (/\.webm(\?|#|$)/.test(lower)) return 'video/webm';
    if (/\.mov(\?|#|$)/.test(lower)) return 'video/quicktime';
    if (/\.(mp4|m4v)(\?|#|$)/.test(lower)) return 'video/mp4';
    if (/\.wav(\?|#|$)/.test(lower)) return 'audio/wav';
    if (/\.mp3(\?|#|$)/.test(lower)) return 'audio/mpeg';
    if (/\.ogg(\?|#|$)/.test(lower)) return 'audio/ogg';
    return fallback;
}

async function nativeParts(
    content: any,
    protocol: 'gemini' | 'anthropic',
    signal?: AbortSignal,
    geminiAuth?: { apiKey: string; baseUrl: string },
): Promise<Json[]> {
    const parts: Json[] = [];
    for (const p of typeof content === 'string' ? [{ type: 'text', text: content }] : content || []) {
        if (p.type === 'text') { if (p.text) parts.push(protocol === 'gemini' ? { text: p.text } : { type: 'text', text: p.text }); }
        else if (protocol === 'gemini' && p.type === 'input_audio' && p.input_audio?.data) {
            const fmt = String(p.input_audio.format || 'wav').toLowerCase();
            const mimeType = fmt === 'mp3' ? 'audio/mpeg' : `audio/${fmt}`;
            parts.push({ inlineData: { mimeType, data: String(p.input_audio.data) } });
        } else if (
            p.type === 'image_url' ||
            (protocol === 'gemini' && (p.type === 'video_url' || p.type === 'audio_url'))
        ) {
            const rawField = p.type === 'video_url' ? p.video_url : p.type === 'audio_url' ? p.audio_url : p.image_url;
            const url = String(typeof rawField === 'string' ? rawField : rawField?.url || '').trim();
            const fallbackMime =
                p.type === 'video_url' ? 'video/mp4' : p.type === 'audio_url' ? 'audio/mpeg' : 'image/jpeg';
            if (protocol === 'gemini') {
                if (url.startsWith('data:')) {
                    parts.push(await mediaUrlToGeminiPart(url));
                } else if (
                    /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/files\//i.test(url) ||
                    /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)
                ) {
                    const explicitMime = String(rawField?.mime_type || p.mime_type || '').trim();
                    const mimeType =
                        explicitMime ||
                        (/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(url)
                            ? 'video/mp4'
                            : inferGeminiAttachmentMime(url, p.type === 'image_url' ? 'video/mp4' : fallbackMime));
                    parts.push({ fileData: { mimeType, fileUri: url } });
                } else if (p.type === 'video_url' && geminiAuth?.apiKey) {
                    const prepared = await prepareGoogleOfficialVideoInput({
                        rawUrl: url,
                        apiKey: geminiAuth.apiKey,
                        baseUrl: geminiAuth.baseUrl,
                        signal,
                    });
                    if (prepared.kind === 'inline') {
                        parts.push({ inlineData: { mimeType: prepared.mimeType, data: prepared.base64 } });
                    } else {
                        parts.push({ fileData: { mimeType: prepared.mimeType, fileUri: prepared.uri } });
                    }
                } else if (/^https?:\/\//i.test(url)) {
                    const response = await fetchWithTauriProxy(url, { signal });
                    if (!response.ok) throw new Error(`无法读取参考图片（HTTP ${response.status}）`);
                    const bytes = new Uint8Array(await response.arrayBuffer());
                    const mimeType = response.headers.get('content-type')?.split(';')[0] || inferGeminiAttachmentMime(url, fallbackMime);
                    if (!/^(image|video|audio)\//.test(mimeType)) throw new Error('参考素材地址未返回媒体');
                    parts.push({ inlineData: { mimeType, data: encodeBytesBase64(bytes) } });
                } else if (/^(?:blob:|local-asset:\/\/|asset:\/\/)/i.test(url)) {
                    const mediaKind = p.type === 'video_url' ? 'video' : 'image';
                    const resolved = await resolveCanvasMediaBlobForGoogleOfficial(url, mediaKind, signal);
                    const mimeType = resolved.mimeType || inferGeminiAttachmentMime(url, fallbackMime);
                    parts.push({
                        inlineData: {
                            mimeType,
                            data: encodeBytesBase64(new Uint8Array(await resolved.blob.arrayBuffer())),
                        },
                    });
                } else {
                    parts.push(await mediaUrlToGeminiPart(url));
                }
            }
            else {
                const data = url.match(/^data:(image\/[^;]+);base64,(.+)$/s);
                if (!data && !/^https?:\/\//.test(url)) throw new Error('原生对话图片需要 HTTP 地址或 Base64 数据');
                parts.push({ type: 'image', source: data ? { type: 'base64', media_type: data[1], data: data[2] } : { type: 'url', url } });
            }
        } else if (p.type) throw new Error(`此原生对话暂不支持附件格式：${p.type}`);
    }
    return parts;
}

export async function buildNativeChatRequest(config: NativeChatConfig, baseUrl: string, key: string, body: Json, signal?: AbortSignal) {
    const base = baseUrl.replace(/\/+$/, ''), headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.protocol === 'azure') {
        headers['api-key'] = key;
        const root = base.replace(/\/openai(?:\/v1)?$/, '');
        const version = config.apiVersion || 'v1';
        return { url: version === 'v1' ? `${root}/openai/v1/chat/completions` : `${root}/openai/deployments/${encodeURIComponent(body.model)}/chat/completions?api-version=${encodeURIComponent(version)}`, headers, body };
    }
    const messages: Json[] = [], system: string[] = [], calls = new Map<string, string>();
    for (const m of body.messages || []) {
        if (m.role === 'system' || m.role === 'developer') { system.push(textOf(m.content)); continue; }
        const parts = await nativeParts(
            m.content,
            config.protocol,
            signal,
            config.protocol === 'gemini' ? { apiKey: key, baseUrl: base } : undefined,
        );
        for (const call of m.tool_calls || []) {
            calls.set(call.id, call.function.name);
            if (config.protocol === 'gemini') {
                const original = decodeCall(call.id || '');
                parts.push({ ...original, functionCall: { ...original.functionCall, name: call.function.name, args: parseArgs(call.function.arguments) } });
            } else parts.push({ type: 'tool_use', id: call.id, name: call.function.name, input: parseArgs(call.function.arguments) });
        }
        if (m.role === 'tool') {
            parts.length = 0;
            if (config.protocol === 'gemini') {
                const original = decodeCall(m.tool_call_id || '');
                const name = calls.get(m.tool_call_id) || original.functionCall?.name;
                if (!name) throw new Error('工具结果缺少对应的 Gemini 函数调用');
                parts.push({ functionResponse: { name, ...(original.functionCall?.id ? { id: original.functionCall.id } : {}), response: { result: textOf(m.content) } } });
            } else parts.push({ type: 'tool_result', tool_use_id: m.tool_call_id, content: textOf(m.content) });
        }
        if (!parts.length) continue;
        const role = m.role === 'assistant' ? config.protocol === 'gemini' ? 'model' : 'assistant' : 'user';
        const field = config.protocol === 'gemini' ? 'parts' : 'content';
        if (messages[messages.length - 1]?.role === role) messages[messages.length - 1]![field].push(...parts);
        else messages.push({ role, [field]: parts });
    }
    const tools = (body.tools || []).filter((t: Json) => t.type === 'function').map((t: Json) => t.function);
    if (config.protocol === 'gemini') {
        headers['x-goog-api-key'] = key;
        const rawModel = String(body.model || '').replace(/^models\//, '').trim();
        const generationConfig: Json = {};
        if (body.max_tokens || body.max_completion_tokens) generationConfig.maxOutputTokens = body.max_tokens || body.max_completion_tokens;
        if (body.temperature != null) generationConfig.temperature = body.temperature;
        if (body.response_format?.type === 'json_object') {
            generationConfig.responseMimeType = 'application/json';
        } else if (body.response_format?.type === 'json_schema' && body.response_format?.json_schema?.schema) {
            generationConfig.responseMimeType = 'application/json';
            generationConfig.responseJsonSchema = stripUnsupportedChatToolSchema(body.response_format.json_schema.schema);
        }
        const rawEffort = body.reasoning_effort ?? body.reasoning?.effort;
        if (rawEffort === 'none') {
            generationConfig.thinkingConfig = { thinkingBudget: 0 };
        } else if (typeof rawEffort === 'string' && rawEffort.trim()) {
            const googleModelId = `google:${rawModel}`;
            const clamped = isGoogleChatOfficialModel(googleModelId)
                ? normalizeReasoningEffortForModel(googleModelId, rawEffort, rawModel)
                : rawEffort.trim().toLowerCase();
            if (GOOGLE_GEMINI_THINKING_LEVELS.has(String(clamped).toLowerCase())) {
                generationConfig.thinkingConfig = {
                    thinkingLevel: String(clamped).toUpperCase(),
                    includeThoughts: true,
                };
            }
        }
        const payload: Json = { contents: messages, generationConfig };
        if (system.length) payload.systemInstruction = { parts: [{ text: system.join('\n\n') }] };
        if (tools.length) {
            payload.tools = [{ functionDeclarations: tools.map((t: Json) => ({ name: t.name, description: t.description, parametersJsonSchema: stripUnsupportedChatToolSchema(t.parameters) })) }];
        } else if (body.google_search) {
            payload.tools = [{ google_search: {} }];
        }
        if (tools.length && body.tool_choice) payload.toolConfig = { functionCallingConfig: { mode: body.tool_choice === 'none' ? 'NONE' : body.tool_choice === 'required' || typeof body.tool_choice === 'object' ? 'ANY' : 'AUTO', ...(body.tool_choice?.function?.name ? { allowedFunctionNames: [body.tool_choice.function.name] } : {}) } };
        const modelPath = base.match(/^(.*\/models\/)[^/]+:(?:generateContent|streamGenerateContent)$/)?.[1]
            || `${base.replace(/\/v1(?:beta)?$/, '')}/v1beta/models/`;
        return { url: `${modelPath}${encodeURIComponent(rawModel)}:${body.stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, headers, body: payload };
    }
    headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; headers['anthropic-dangerous-direct-browser-access'] = 'true';
    const payload: Json = { model: body.model, messages, max_tokens: body.max_tokens || body.max_completion_tokens || 8192, stream: !!body.stream };
    if (system.length) payload.system = system.join('\n\n');
    if (body.temperature != null) payload.temperature = body.temperature;
    if (tools.length) payload.tools = tools.map((t: Json) => ({ name: t.name, description: t.description, input_schema: t.parameters || { type: 'object', properties: {} } }));
    if (tools.length && body.tool_choice) payload.tool_choice = typeof body.tool_choice === 'object' ? { type: 'tool', name: body.tool_choice.function.name } : { type: body.tool_choice === 'required' ? 'any' : body.tool_choice === 'none' ? 'none' : 'auto' };
    if (usesClaudeAdaptiveThinking(undefined, body.model)) {
        payload.model = String(body.model).replace(/-thinking$/i, '');
        payload.output_config = { effort: normalizeReasoningEffortForModel(undefined, body.output_config?.effort ?? body.reasoning_effort ?? body.reasoning?.effort, body.model) };
        if (body.thinking?.type === 'adaptive') payload.thinking = { type: 'adaptive' };
        delete payload.temperature;
        if (payload.tool_choice?.type === 'any' || payload.tool_choice?.type === 'tool') payload.tool_choice = { type: 'auto' };
    }
    return { url: base.endsWith('/messages') ? base : `${base.replace(/\/v1$/, '')}/v1/messages`, headers, body: payload };
}

function nativeUsage(protocol: string, data: Json): Json | undefined {
    const usage = protocol === 'gemini' ? data.usageMetadata : data.usage;
    if (!usage) return;
    if (!(protocol === 'gemini' ? [usage.promptTokenCount, usage.candidatesTokenCount, usage.thoughtsTokenCount] : [usage.input_tokens, usage.output_tokens]).some(value => value != null)) return;
    const prompt = protocol === 'gemini' ? usage.promptTokenCount || 0 : (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
    const output = protocol === 'gemini' ? (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0) : usage.output_tokens || 0;
    const cached = protocol === 'gemini' ? usage.cachedContentTokenCount : usage.cache_read_input_tokens;
    return {
        prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output,
        ...(cached != null ? { prompt_tokens_details: { cached_tokens: cached } } : {}),
        ...(protocol === 'anthropic' && usage.cache_creation_input_tokens != null ? { input_tokens_details: { cache_write_tokens: usage.cache_creation_input_tokens } } : {}),
        ...(protocol === 'gemini' && usage.thoughtsTokenCount != null ? { completion_tokens_details: { reasoning_tokens: usage.thoughtsTokenCount } } : {}),
    };
}
export function nativeCompletion(protocol: 'gemini' | 'anthropic', data: Json): Json {
    if (data.error) throw new Error(data.error.message || '原生对话接口返回错误');
    const candidate = data.candidates?.[0];
    if (protocol === 'gemini' && data.promptFeedback?.blockReason) throw new Error(`Gemini 未生成内容：${data.promptFeedback.blockReason}`);
    const parts: Json[] = protocol === 'gemini' ? candidate?.content?.parts || [] : data.content || [];
    const content = parts.filter((p) => protocol === 'gemini' ? !p.thought && p.text : p.type === 'text').map((p) => p.text).join('');
    const reasoning = parts.filter((p) => p.thought || p.type === 'thinking').map((p) => p.text || p.thinking || '').join('');
    const tool_calls = parts.filter((p) => p.functionCall || p.type === 'tool_use').map((p) => ({ id: protocol === 'gemini' ? encodeCall(p) : p.id, type: 'function', function: { name: p.functionCall?.name || p.name, arguments: JSON.stringify(p.functionCall?.args || p.input || {}) } }));
    const finish = candidate?.finishReason || data.stop_reason;
    return { choices: [{ index: 0, message: { role: 'assistant', content, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(tool_calls.length ? { tool_calls } : {}) }, finish_reason: /MAX_TOKENS|max_tokens/.test(finish || '') ? 'length' : tool_calls.length ? 'tool_calls' : finish ? 'stop' : null }], usage: nativeUsage(protocol, data) };
}

/** 官库 openrouter.ai、Soon /openrouter/v1 与 Google 官方 Gemini SSE 的 LLM 回答要边收边显示，不能等 proxy_fetch_raw 缓冲完整包。 */
function isLiveOpenRouterChatUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (host === 'openrouter.ai' || host === 'eu.openrouter.ai' || host === 'generativelanguage.googleapis.com') return true;
        return parsed.pathname.includes('/openrouter/v1/');
    } catch {
        return false;
    }
}

/** 转换为画布已有的 Chat JSON/SSE；权限、工具执行与取消仍由现有调用方负责。 */
export async function fetchNativeChatOrCompatible(url: string, init: RequestInit, config?: NativeChatConfig, liveStream = false): Promise<Response> {
    if (isRunwareApiUrl(url)) return fetchWithTauriProxy(url, init);
    const nonStreamExplicit = /"stream"\s*:\s*false/.test(String(init.body || ''));
    const send = (liveStream || (isLiveOpenRouterChatUrl(url) && !nonStreamExplicit)) ? fetchStreamingWithTauriProxy : fetchWithTauriProxy;
    if (!config) {
        const rewritten = rewriteJevChatRequest(url, init);
        if (!rewritten) return send(url, init);
        const response = await send(rewritten.url, rewritten.init);
        if (!response.ok) return response;
        return new Response(JSON.stringify(systemoneResultToChatCompletion(await response.json())), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    }
    const body = JSON.parse(String(init.body || '{}'));
    if (!Array.isArray(body.messages)) throw new Error('原生对话需要 messages 请求格式');
    const key = new Headers(init.headers).get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
    const base = url.replace(/\/(?:v1\/)?(?:chat\/completions|responses)\/?$/, '');
    const request = await buildNativeChatRequest(config, base, key, body, init.signal || undefined);
    appendRequestHeaders(request.headers, Object.fromEntries(new Headers(init.headers).entries()));
    const response = await send(request.url, { ...init, headers: request.headers, body: JSON.stringify(request.body) });
    if (!response.ok || config.protocol === 'azure') return response;
    if (!response.headers.get('content-type')?.includes('text/event-stream')) return new Response(JSON.stringify(nativeCompletion(config.protocol, await response.json())), { headers: { 'Content-Type': 'application/json' } });
    if (!response.body) throw new Error('原生对话返回了空响应');
    const protocol = config.protocol, decoder = new TextDecoder(), encoder = new TextEncoder();
    let buffer = '', toolIndex = 0, finished = false;
    let usage: Json = {};
    const transform = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            buffer += decoder.decode(chunk, { stream: true });
            const events = buffer.split(/\r?\n\r?\n/); buffer = events.pop() || '';
            for (const event of events) {
                const raw = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
                if (!raw || raw === '[DONE]') continue;
                const data = JSON.parse(raw);
                if (data.error || data.type === 'error') throw localSkillModelError(JSON.stringify(data));
                let delta: Json = {}, finish: string | null = null;
                if (protocol === 'gemini') {
                    const completion = nativeCompletion(protocol, data), message = completion.choices[0].message;
                    delta = { content: message.content, ...(message.reasoning_content ? { reasoning_content: message.reasoning_content } : {}), ...(message.tool_calls ? { tool_calls: message.tool_calls.map((call: Json) => ({ ...call, index: toolIndex++ })) } : {}) };
                    finish = completion.choices[0].finish_reason; if (finish) finished = true; usage = completion.usage || usage;
                } else {
                    if (data.type === 'message_stop') finished = true;
                    if (data.type === 'content_block_start' && data.content_block.type === 'text') delta.content = data.content_block.text;
                    if (data.type === 'message_start') usage = nativeUsage(protocol, data.message) || usage;
                    if (data.type === 'content_block_start' && data.content_block.type === 'tool_use') delta.tool_calls = [{ index: data.index, id: data.content_block.id, type: 'function', function: { name: data.content_block.name, arguments: '' } }];
                    if (data.type === 'content_block_delta') {
                        if (data.delta.type === 'text_delta') delta.content = data.delta.text;
                        if (data.delta.type === 'thinking_delta') delta.reasoning_content = data.delta.thinking;
                        if (data.delta.type === 'input_json_delta') delta.tool_calls = [{ index: data.index, function: { arguments: data.delta.partial_json } }];
                    }
                    if (data.type === 'message_delta') {
                        finish = data.delta.stop_reason === 'tool_use' ? 'tool_calls' : data.delta.stop_reason === 'max_tokens' ? 'length' : 'stop';
                        if (data.usage) usage = { ...usage, completion_tokens: data.usage.output_tokens, total_tokens: (usage.prompt_tokens || 0) + (data.usage.output_tokens || 0) };
                    }
                }
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }], ...(Object.keys(usage).length ? { usage } : {}) })}\n\n`));
            }
        },
        flush(controller) { if (buffer.trim() || !finished) throw Object.assign(new Error('原生流式响应未完整结束，请重试'), { code: 'INCOMPLETE_MODEL_STREAM' }); controller.enqueue(encoder.encode('data: [DONE]\n\n')); },
    });
    return new Response(response.body.pipeThrough(transform), { headers: { ...Object.fromEntries(response.headers), 'Content-Type': 'text/event-stream' } });
}
