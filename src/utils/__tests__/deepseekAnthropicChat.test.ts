import { describe, expect, it } from 'vitest';
import {
    adaptDeepSeekAnthropicResponse,
    buildDeepSeekAnthropicSearchBody,
    convertAgentMessagesToDeepSeekAnthropic,
    resolveDeepSeekAnthropicMessagesUrl,
    shouldUseDeepSeekAnthropicSearch,
} from '../deepseekAnthropicChat';
import { readAgentChatStream } from '../agentChatStream';

const sse = (events: unknown[]) => events.map(event => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

describe('DeepSeek official Anthropic search', () => {
    it('only routes official DeepSeek models on the official host', () => {
        expect(shouldUseDeepSeekAnthropicSearch({ modelId: 'deepseek-v4-flash-official', baseUrl: 'https://api.deepseek.com', webSearchEnabled: true })).toBe(true);
        expect(shouldUseDeepSeekAnthropicSearch({ modelId: 'deepseek-v4-flash-official', baseUrl: 'https://api.deepseek.com', webSearchEnabled: false })).toBe(false);
        expect(shouldUseDeepSeekAnthropicSearch({ modelId: 'deepseek-v4-flash', baseUrl: 'https://api.deepseek.com', webSearchEnabled: true })).toBe(true);
        expect(shouldUseDeepSeekAnthropicSearch({ modelId: 'deepseek-v4-flash', baseUrl: 'https://gateway.example.com', webSearchEnabled: true })).toBe(false);
        expect(shouldUseDeepSeekAnthropicSearch({ modelId: 'deepseek-v4-flash-official', baseUrl: 'https://gateway.example.com', webSearchEnabled: true })).toBe(false);
    });

    it('builds the messages URL from any official base form', () => {
        for (const base of ['https://api.deepseek.com', 'https://api.deepseek.com/', 'https://api.deepseek.com/v1', 'https://api.deepseek.com/anthropic']) {
            expect(resolveDeepSeekAnthropicMessagesUrl(base)).toBe('https://api.deepseek.com/anthropic/v1/messages');
        }
    });

    it('moves system text out and merges adjacent roles', () => {
        const converted = convertAgentMessagesToDeepSeekAnthropic([
            { role: 'system', content: 'S' },
            { role: 'user', content: 'a' },
            { role: 'user', content: [{ type: 'text', text: 'b' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } }] },
            { role: 'assistant', content: [{ type: 'image_url', image_url: { url: 'https://x/y.png' } }, { type: 'text', text: 'c' }] },
        ]);
        expect(converted.system).toBe('S');
        expect(converted.messages).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } }] },
            { role: 'assistant', content: [{ type: 'text', text: 'c' }] },
        ]);
    });

    it('declares both server tools and maps thinking effort', () => {
        const on = buildDeepSeekAnthropicSearchBody({ modelName: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, temperature: 0.7, reasoningEffort: 'medium' });
        expect(on.tools).toEqual([
            { type: 'deepseek_web_search', name: 'deepseek_web_search' },
            { type: 'deepseek_read_url', name: 'deepseek_read_url' },
        ]);
        expect(on.thinking).toEqual({ type: 'enabled' });
        expect(on.output_config).toEqual({ effort: 'high' });
        expect(on.temperature).toBeUndefined();
        const off = buildDeepSeekAnthropicSearchBody({ modelName: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, temperature: 0.7, reasoningEffort: 'none' });
        expect(off.thinking).toEqual({ type: 'disabled' });
        expect(off.temperature).toBe(0.7);
    });

    it('translates the Anthropic stream for the existing reader, with cited sources', async () => {
        const body = sse([
            { type: 'message_start', message: { id: '1', model: 'deepseek-flash', usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 0 } } },
            { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '想一下' } },
            { type: 'content_block_start', index: 1, content_block: { type: 'server_tool_use', id: 't', name: 'deepseek_web_search', kind: 'search', input: { action: 'search', queries: ['q'] } } },
            { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '', citations: [{ type: 'web_search_result_location', url: 'https://a.com', title: 'A' }] } },
            { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: '结果' } },
            { type: 'content_block_delta', index: 2, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', url: 'https://a.com', title: 'A' } } },
            { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 90, output_tokens: 5 } },
            { type: 'message_stop' },
        ]);
        const response = adaptDeepSeekAnthropicResponse(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
        let reasoning = '';
        let truncated: boolean | undefined;
        const text = await readAgentChatStream({ response, format: 'openai', onDelta: () => {}, onReasoningText: value => { reasoning = value; }, onTruncated: value => { truncated = value; } });
        expect(reasoning).toBe('想一下');
        expect(text).toBe('结果\n\n参考来源：\n1. [A](https://a.com)');
        expect(truncated).toBe(false);
    });

    it('passes error responses through untouched', async () => {
        const error = new Response('{"error":{"message":"bad"}}', { status: 400, headers: { 'content-type': 'application/json' } });
        expect(adaptDeepSeekAnthropicResponse(error)).toBe(error);
    });
});
