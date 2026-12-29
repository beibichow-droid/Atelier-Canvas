import type { AgentChatMessage } from './geminiChatApi';
import {
    isDeepSeekChatModel,
    isDeepSeekOfficialChatModel,
    isDeepSeekOfficialUrl,
    resolveDeepSeekOfficialReasoningEffort,
} from './deepseekOfficial';

/**
 * DeepSeek 官方 Anthropic 兼容接口（/anthropic/v1/messages）。
 * 只有它支持服务端联网工具 deepseek_web_search / deepseek_read_url；
 * 第三方网关不认这些扩展字段，所以只在官方模型 + 官方地址同时满足时启用。
 */
export function shouldUseDeepSeekAnthropicSearch(args: {
    modelId?: string | null;
    modelName?: string | null;
    baseUrl?: string | null;
    webSearchEnabled?: boolean;
}): boolean {
    return Boolean(args.webSearchEnabled) && supportsDeepSeekOfficialWebSearch(args.modelId, args.baseUrl, args.modelName);
}

/** 地址必须是 api.deepseek.com；官渠下拉的配置 id 不一定带 -official，所以也认 DeepSeek 模型名。 */
export function supportsDeepSeekOfficialWebSearch(modelId?: string | null, baseUrl?: string | null, modelName?: string | null): boolean {
    return isDeepSeekOfficialUrl(baseUrl) && (isDeepSeekOfficialChatModel(modelId) || isDeepSeekChatModel(modelId, modelName));
}

export function resolveDeepSeekAnthropicMessagesUrl(baseUrl: string): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '').replace(/\/anthropic$/i, '');
    return `${base}/anthropic/v1/messages`;
}

type AnthropicContentBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } | { type: 'url'; url: string } };

type AnthropicMessage = { role: 'user' | 'assistant'; content: AnthropicContentBlock[] };

function toAnthropicBlocks(content: AgentChatMessage['content'], role: 'user' | 'assistant'): AnthropicContentBlock[] {
    if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
    const blocks: AnthropicContentBlock[] = [];
    for (const part of content || []) {
        if (part?.type === 'text') {
            if (part.text) blocks.push({ type: 'text', text: part.text });
        } else if (part?.type === 'image_url' && role === 'user') {
            // assistant 消息里带图会返回 400，只转换 user 的图片
            const url = String(part.image_url?.url || '');
            const match = /^data:([^;,]+);base64,(.*)$/s.exec(url);
            if (match) blocks.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
            else if (/^https?:\/\//i.test(url)) blocks.push({ type: 'image', source: { type: 'url', url } });
        }
    }
    return blocks;
}

/** OpenAI 风格消息 → Anthropic Messages：system 单独提出，连续同角色合并。 */
export function convertAgentMessagesToDeepSeekAnthropic(messages: AgentChatMessage[]): { system: string; messages: AnthropicMessage[] } {
    const system: string[] = [];
    const out: AnthropicMessage[] = [];
    for (const message of messages) {
        if (message.role === 'system' || message.role === 'developer') {
            const text = typeof message.content === 'string'
                ? message.content
                : message.content.map(part => (part.type === 'text' ? part.text : '')).join('');
            if (text.trim()) system.push(text);
            continue;
        }
        if (message.role !== 'user' && message.role !== 'assistant') continue;
        const blocks = toAnthropicBlocks(message.content, message.role);
        if (!blocks.length) continue;
        const last = out[out.length - 1];
        if (last?.role === message.role) last.content.push(...blocks);
        else out.push({ role: message.role, content: blocks });
    }
    return { system: system.join('\n\n'), messages: out };
}

export function buildDeepSeekAnthropicSearchBody(args: {
    modelName: string;
    messages: AgentChatMessage[];
    maxTokens: number;
    temperature?: number;
    reasoningEffort?: string | null;
}): Record<string, unknown> {
    const { system, messages } = convertAgentMessagesToDeepSeekAnthropic(args.messages);
    const effort = resolveDeepSeekOfficialReasoningEffort(args.reasoningEffort);
    return {
        model: args.modelName,
        ...(system ? { system } : {}),
        messages,
        max_tokens: args.maxTokens,
        // 思考开启时服务端固定 temperature=1.0，这里只在关闭思考时传
        ...(effort === 'none'
            ? { thinking: { type: 'disabled' }, ...(args.temperature != null ? { temperature: args.temperature } : {}) }
            : { thinking: { type: 'enabled' }, output_config: { effort } }),
        tools: [
            { type: 'deepseek_web_search', name: 'deepseek_web_search' },
            { type: 'deepseek_read_url', name: 'deepseek_read_url' },
        ],
        stream: true,
    };
}

const STOP_REASON_MAP: Record<string, string> = {
    end_turn: 'stop',
    max_tokens: 'length',
    refusal: 'content_filter',
    tool_use: 'tool_calls',
};

type Citation = { url: string; title: string };

/** Anthropic usage → 现有统计用的 OpenAI 字段（含 DeepSeek 缓存命中字段）。 */
function toOpenAiUsage(usage: Record<string, unknown> | undefined) {
    if (!usage) return undefined;
    const miss = Number(usage.input_tokens) || 0;
    const hit = Number(usage.cache_read_input_tokens) || 0;
    const write = Number(usage.cache_creation_input_tokens) || 0;
    const output = Number(usage.output_tokens) || 0;
    const prompt = miss + hit + write;
    return {
        prompt_tokens: prompt,
        completion_tokens: output,
        total_tokens: prompt + output,
        prompt_cache_hit_tokens: hit,
        prompt_cache_miss_tokens: prompt - hit,
    };
}

export function formatDeepSeekCitations(citations: Citation[]): string {
    if (!citations.length) return '';
    return `\n\n参考来源：\n${citations.map((item, index) => `${index + 1}. [${item.title || item.url}](${item.url})`).join('\n')}`;
}

/**
 * 把 Anthropic 流式事件改写成 OpenAI Chat Completions SSE，
 * 让 readAgentChatStream 等现有读取逻辑不用改。引用来源在结尾追加成 Markdown 列表。
 */
export function translateDeepSeekAnthropicStream(source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder('utf-8');
    const citations: Citation[] = [];
    const seen = new Set<string>();
    let usage: Record<string, unknown> = {};
    let buffer = '';
    let finished = false;

    const addCitation = (url: unknown, title: unknown) => {
        if (typeof url !== 'string' || !url || seen.has(url)) return;
        seen.add(url);
        citations.push({ url, title: typeof title === 'string' ? title : '' });
    };

    return new ReadableStream<Uint8Array>({
        async start(controller) {
            const emit = (payload: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
            const emitDelta = (delta: Record<string, unknown>) => emit({ choices: [{ index: 0, delta }] });
            const finish = (stopReason: string) => {
                if (finished) return;
                finished = true;
                const sources = formatDeepSeekCitations(citations);
                if (sources) emitDelta({ content: sources });
                emit({ choices: [{ index: 0, delta: {}, finish_reason: STOP_REASON_MAP[stopReason] || 'stop' }], usage: toOpenAiUsage(usage) });
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            };
            const handle = (payload: any) => {
                if (!payload || typeof payload !== 'object') return;
                if (payload.type === 'error' || payload.error) {
                    emit({ error: { message: payload.error?.message || '模型接口返回错误，请重试' } });
                    return;
                }
                switch (payload.type) {
                    case 'message_start':
                        if (payload.message?.usage) usage = { ...usage, ...payload.message.usage };
                        break;
                    case 'content_block_start': {
                        const block = payload.content_block;
                        if (block?.type === 'text') {
                            if (block.text) emitDelta({ content: block.text });
                            for (const citation of block.citations || []) addCitation(citation?.url, citation?.title);
                        } else if (block?.type === 'thinking' && block.thinking) {
                            emitDelta({ reasoning_content: block.thinking });
                        }
                        // 搜索结果块不直接列出，只有正文实际引用的网页进入来源列表
                        break;
                    }
                    case 'content_block_delta': {
                        const delta = payload.delta;
                        if (delta?.type === 'text_delta' && delta.text) emitDelta({ content: delta.text });
                        else if (delta?.type === 'thinking_delta' && delta.thinking) emitDelta({ reasoning_content: delta.thinking });
                        else if (delta?.type === 'citations_delta') addCitation(delta.citation?.url, delta.citation?.title);
                        break;
                    }
                    case 'message_delta':
                        if (payload.usage) usage = { ...usage, ...payload.usage };
                        if (payload.delta?.stop_reason) finish(payload.delta.stop_reason);
                        break;
                    case 'message_stop':
                        finish('end_turn');
                        break;
                }
            };
            const processEvent = (raw: string) => {
                const data = raw.split(/\r?\n/)
                    .filter(line => line.startsWith('data:'))
                    .map(line => line.slice(5).replace(/^ /, ''))
                    .join('\n');
                if (!data) return;
                try { handle(JSON.parse(data)); } catch { /* ping / 注释等非 JSON 内容忽略 */ }
            };
            const reader = source.getReader();
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const events = buffer.split(/\r?\n\r?\n/);
                    buffer = events.pop() || '';
                    for (const event of events) processEvent(event);
                }
                buffer += decoder.decode();
                if (buffer.trim()) processEvent(buffer);
                // 没收到 message_stop 时不补 [DONE]，让上层按断流处理
                controller.close();
            } catch (error) {
                controller.error(error);
            } finally {
                reader.releaseLock();
            }
        },
    });
}

/** 非流式错误响应原样返回；成功的 SSE 响应改写成 OpenAI 格式。 */
export function adaptDeepSeekAnthropicResponse(response: Response): Response {
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !response.body || !type.includes('text/event-stream')) return response;
    const headers = new Headers(response.headers);
    headers.set('content-type', 'text/event-stream; charset=utf-8');
    return new Response(translateDeepSeekAnthropicStream(response.body), { status: response.status, statusText: response.statusText, headers });
}
