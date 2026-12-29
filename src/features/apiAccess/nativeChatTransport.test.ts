import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNativeChatRequest, fetchNativeChatOrCompatible, nativeCompletion } from './nativeChatTransport';
import { fetchWithTauriProxy, fetchStreamingWithTauriProxy } from '../../utils/tauriProxy';
import { readAgentToolUsage } from '../../utils/chatCompletionStream';
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn(), fetchStreamingWithTauriProxy: vi.fn() }));
const fetchMock = vi.mocked(fetchWithTauriProxy);
it('opts only the requested coding call into the live transport', async () => {
    const response = new Response('data: [DONE]\n\n');
    vi.mocked(fetchStreamingWithTauriProxy).mockResolvedValue(response);
    expect(await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', { method: 'POST', body: '{}' }, undefined, true)).toBe(response);
    expect(fetchStreamingWithTauriProxy).toHaveBeenCalledOnce();
});
it('streams official OpenRouter and Soon OpenRouter chat without buffering', async () => {
    const response = new Response('data: [DONE]\n\n');
    const streaming = vi.mocked(fetchStreamingWithTauriProxy);
    streaming.mockReset();
    streaming.mockResolvedValue(response);
    const init = { method: 'POST', body: '{"stream":true}' };
    await fetchNativeChatOrCompatible('https://openrouter.ai/api/v1/chat/completions', init);
    await fetchNativeChatOrCompatible('https://api.soonstudio.ai/openrouter/v1/chat/completions', init);
    await fetchNativeChatOrCompatible('https://ai.comfly.org/v1/chat/completions', init);
    expect(streaming).toHaveBeenCalledTimes(2);
    expect(streaming.mock.calls.map(call => call[0])).toEqual([
        'https://openrouter.ai/api/v1/chat/completions',
        'https://api.soonstudio.ai/openrouter/v1/chat/completions',
    ]);
});
const input = { model: 'test-model', messages: [{ role: 'system', content: '规则' }, { role: 'user', content: [{ type: 'text', text: '图片' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,YQ==' } }] }], stream: true, max_tokens: 200 };
const init = { method: 'POST', headers: { Authorization: 'Bearer fixture-secret' }, body: JSON.stringify(input) };
function sse(events: unknown[]) {
    const bytes = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''));
    // 跨字节与事件边界分块，覆盖 UTF-8 增量解码。
    return new Response(new ReadableStream({ start(controller) { for (let n = 0; n < bytes.length; n += 7) controller.enqueue(bytes.slice(n, n + 7)); controller.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
}
beforeEach(() => fetchMock.mockReset());
describe('原生对话请求与流转换', () => {
    it('preserves Comfly adaptive effort when using its Messages endpoint', async () => {
        const request = await buildNativeChatRequest({ protocol: 'anthropic' }, 'https://ai.comfly.org', 'test-key', {
            ...input, model: 'claude-opus-5-5', thinking: { type: 'adaptive' }, output_config: { effort: 'low' },
        });
        expect(request.body).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'low' } });
        expect(request.body).not.toHaveProperty('reasoning_effort');
    });
    it('maps Opus 5.5 effort to the native output config without a thinking alias or unsupported controls', async () => {
        const request = await buildNativeChatRequest({ protocol: 'anthropic' }, 'https://fixture.invalid', 'test-key', {
            ...input, model: 'claude-opus-5-5-thinking', max_tokens: 32000, reasoning_effort: 'low', temperature: 0.7,
            tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object' } } }], tool_choice: 'required',
        });
        expect(request.body).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 32000, output_config: { effort: 'low' }, tool_choice: { type: 'auto' } });
        expect(request.body).not.toHaveProperty('temperature');
        expect(request.body).not.toHaveProperty('reasoning_effort');
        expect(request.body).not.toHaveProperty('thinking');
    });
    it('preserves unknown cache usage and a provider-reported zero separately', () => {
        expect(readAgentToolUsage({ usageMetadata: {} })).toBeNull();
        expect(nativeCompletion('gemini', { usageMetadata: {} }).usage).toBeUndefined();
        for (const protocol of ['gemini', 'anthropic'] as const) {
            const absent = protocol === 'gemini' ? { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 } } : { usage: { input_tokens: 10, output_tokens: 3 } };
            const zero = protocol === 'gemini' ? { usageMetadata: { ...absent.usageMetadata, cachedContentTokenCount: 0 } } : { usage: { ...absent.usage, cache_read_input_tokens: 0 } };
            expect(readAgentToolUsage(nativeCompletion(protocol, absent))?.cacheReported).toBe(false);
            expect(readAgentToolUsage(nativeCompletion(protocol, zero))?.cacheReported).toBe(true);
        }
    });
    it('counts Anthropic cache read/write once and Gemini reasoning inside output tokens', () => {
        expect(readAgentToolUsage(nativeCompletion('anthropic', { usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 3, output_tokens: 7 } })))
            .toMatchObject({ inputTokens: 18, cachedInputTokens: 5, cacheWriteTokens: 3, outputTokens: 7, cacheReported: true });
        expect(readAgentToolUsage(nativeCompletion('gemini', { usageMetadata: { promptTokenCount: 20, cachedContentTokenCount: 6, candidatesTokenCount: 3, thoughtsTokenCount: 5 } })))
            .toMatchObject({ inputTokens: 20, cachedInputTokens: 6, outputTokens: 8, reasoningOutputTokens: 5, cacheReported: true });
        expect(readAgentToolUsage({ usageMetadata: { promptTokenCount: 20, cachedContentTokenCount: 6, candidatesTokenCount: 3, thoughtsTokenCount: 5 } }))
            .toMatchObject({ inputTokens: 20, outputTokens: 8, reasoningOutputTokens: 5 });
        expect(nativeCompletion('gemini', { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ functionCall: { name: 'write_file', args: {} } }] } }] }).choices[0].finish_reason).toBe('length');
    });
    it('Gemini 使用原生鉴权、systemInstruction 和图片结构，工具签名完整回传', async () => {
        const response = nativeCompletion('gemini', { candidates: [{ content: { parts: [{ functionCall: { name: 'inspect', args: { id: '节点' }, id: 'call-1' }, thoughtSignature: 'opaque-signature' }] }, finishReason: 'STOP' }] });
        const call = response.choices[0].message.tool_calls[0];
        const request = await buildNativeChatRequest({ protocol: 'gemini' }, 'https://fixture.invalid/v1beta', 'secret', { ...input, messages: [...input.messages, response.choices[0].message, { role: 'tool', tool_call_id: call.id, content: '完成' }], tools: [{ type: 'function', function: { name: 'inspect', parameters: { type: 'object', properties: {} } } }] });
        expect(request.url).toBe('https://fixture.invalid/v1beta/models/test-model:streamGenerateContent?alt=sse');
        expect(request.headers).toEqual({ 'Content-Type': 'application/json', 'x-goog-api-key': 'secret' });
        expect(request.body.systemInstruction.parts[0].text).toBe('规则');
        expect(request.body.contents[0].parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: 'YQ==' } });
        expect(request.body.contents[1].parts[0].thoughtSignature).toBe('opaque-signature');
        expect(request.body.contents[2].parts[0].functionResponse).toEqual({ name: 'inspect', id: 'call-1', response: { result: '完成' } });
        expect(request.body.tools[0].functionDeclarations[0].parametersJsonSchema.type).toBe('object');
        expect(request.body.messages).toBeUndefined();
    });
    it('Anthropic 使用 Messages 结构并关联工具结果', async () => {
        const request = await buildNativeChatRequest({ protocol: 'anthropic' }, 'https://fixture.invalid/v1', 'secret', { ...input, messages: [...input.messages, { role: 'assistant', content: null, tool_calls: [{ id: 'tool1', function: { name: 'inspect', arguments: '{"id":1}' } }] }, { role: 'tool', tool_call_id: 'tool1', content: 'result' }] });
        expect(request.url).toBe('https://fixture.invalid/v1/messages'); expect(request.headers['x-api-key']).toBe('secret'); expect(request.headers.Authorization).toBeUndefined();
        expect(request.body.system).toBe('规则'); expect(request.body.max_tokens).toBe(200);
        expect(request.body.messages[0].content[1].source).toEqual({ type: 'base64', media_type: 'image/png', data: 'YQ==' });
        expect(request.body.messages[1].content[0]).toMatchObject({ type: 'tool_use', id: 'tool1', input: { id: 1 } });
        expect(request.body.messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tool1', content: 'result' });
    });
    it('replays a rejected malformed historical call as an empty object while retaining its tool receipt', async () => {
        const malformed = '{"path":"a.html","content":"truncated';
        const request = await buildNativeChatRequest({ protocol: 'anthropic' }, 'https://fixture.invalid/v1', 'secret', { ...input, messages: [
            { role: 'user', content: '创建 HTML' },
            { role: 'assistant', content: null, tool_calls: [{ id: 'bad', function: { name: 'write_file', arguments: malformed } }] },
            { role: 'tool', tool_call_id: 'bad', content: '参数不完整，写入没有执行' },
        ] });
        expect(request.body.messages[1].content[0]).toEqual({ type: 'tool_use', id: 'bad', name: 'write_file', input: {} });
        expect(request.body.messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'bad', content: '参数不完整，写入没有执行' });
    });
    it('Azure 支持 v1 与日期版本部署路径，始终使用 api-key', async () => {
        const modern = await buildNativeChatRequest({ protocol: 'azure' }, 'https://azure.invalid/openai/v1', 'secret', input);
        expect(modern.url).toBe('https://azure.invalid/openai/v1/chat/completions'); expect(modern.headers['api-key']).toBe('secret'); expect(modern.body).toEqual(input);
        const legacy = await buildNativeChatRequest({ protocol: 'azure', apiVersion: '2024-10-21' }, 'https://azure.invalid', 'secret', { ...input, model: 'deployment one' });
        expect(legacy.url).toBe('https://azure.invalid/openai/deployments/deployment%20one/chat/completions?api-version=2024-10-21');
    });
    it('Gemini SSE 统一为已有 Chat 输出与真实缓存计数', async () => {
        fetchMock.mockResolvedValue(sse([{ candidates: [{ content: { parts: [{ text: '中文' }] } }] }, { candidates: [{ finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, cachedContentTokenCount: 4 } }]));
        const controller = new AbortController();
        const response = await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', { ...init, signal: controller.signal }, { protocol: 'gemini' });
        const text = await response.text(); expect(text).toContain('中文'); expect(text).toContain('"cached_tokens":4'); expect(text).toContain('[DONE]');
        expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal); expect(fetchMock.mock.calls[0][0]).not.toContain('secret');
    });
    it('Anthropic SSE 保留工具分块参数与终止原因', async () => {
        fetchMock.mockResolvedValue(sse([{ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 5 } } }, { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tool1', name: 'inspect' } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"id":1}' } }, { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 7 } }, { type: 'message_stop' }]));
        const response = await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', init, { protocol: 'anthropic' });
        const text = await response.text(); expect(text).toContain('tool1'); expect(text).toContain('inspect'); expect(text).toContain('"finish_reason":"tool_calls"'); expect(text).toContain('"total_tokens":22');
    });
    it('JSON、HTTP 错误、SSE 错误和中断不能伪装为成功', async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: 'text', text: '完成' }], stop_reason: 'end_turn' }), { headers: { 'Content-Type': 'application/json' } }));
        expect((await (await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', init, { protocol: 'anthropic' })).json()).choices[0].message.content).toBe('完成');
        fetchMock.mockResolvedValueOnce(new Response('invalid key', { status: 401 }));
        expect((await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', init, { protocol: 'gemini' })).status).toBe(401);
        fetchMock.mockResolvedValueOnce(sse([{ type: 'error', error: { message: 'overloaded' } }]));
        await expect((await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', init, { protocol: 'anthropic' })).text()).rejects.toThrow('overloaded');
        fetchMock.mockResolvedValueOnce(sse([{ candidates: [{ content: { parts: [{ text: 'partial' }] } }] }]));
        await expect((await fetchNativeChatOrCompatible('https://fixture.invalid/v1/chat/completions', init, { protocol: 'gemini' })).text()).rejects.toThrow('未完整结束');
    });
    it('HTTP 参考图先读取为 inlineData，图片请求不携带服务商密钥', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array([97]), { headers: { 'Content-Type': 'image/png' } }));
        const request = await buildNativeChatRequest({ protocol: 'gemini' }, 'https://fixture.invalid', 'secret', { ...input, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://image.invalid/a.png' } }] }] });
        expect(request.body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: 'image/png', data: 'YQ==' } }); expect(fetchMock.mock.calls[0][1]?.headers).toBeUndefined();
    });
});
