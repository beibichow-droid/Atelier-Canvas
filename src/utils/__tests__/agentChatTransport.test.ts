import { expect, it, vi } from 'vitest';
vi.mock('../../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn(async () => new Response('data: [DONE]\n\n')) }));
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import { postAgentChatRequest } from '../agentChatStream';

it('routes official OpenAI image input and web search through Responses despite previous protocol selections', async () => {
    await postAgentChatRequest({ apiProtocol: 'chat', format: 'gemini-official', baseUrl: 'https://api.openai.com', apiKey: 'official-fixture',
        modelId: 'openai:gpt-5.5-pro', modelName: 'gpt-5.5-pro', reasoningEffort: 'max', webSearchEnabled: true,
        messages: [{ role: 'user', content: [{ type: 'text', text: '检查图片' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,fixture' } }] }] });
    const [url, init, , streaming] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer official-fixture');
    expect(streaming).toBe(true);
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'gpt-5.5-pro', reasoning: { effort: 'xhigh' }, tools: [{ type: 'web_search' }],
        input: [{ role: 'user', content: [{ type: 'input_text', text: '检查图片' }, { type: 'input_image', image_url: 'data:image/png;base64,fixture' }] }] });
    expect(JSON.parse(String(init.body))).not.toHaveProperty('temperature');
});

it('keeps the exact free model on a rate limit without retrying a paid model or another key', async () => {
    const before = vi.mocked(fetchNativeChatOrCompatible).mock.calls.length;
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(new Response('{"error":{"message":"rate limit"}}', { status: 429 }));
    const result = await postAgentChatRequest({ apiProtocol: 'responses', format: 'openai', baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-free-fixture',
        modelId: 'openrouter:liquid/lfm-2.5-24b-a2b', modelName: 'liquid/lfm-2.5-24b-a2b', reasoningEffort: 'max',
        messages: [{ role: 'user', content: 'fixture' }] });
    expect(result.status).toBe(429);
    expect(vi.mocked(fetchNativeChatOrCompatible).mock.calls.length).toBe(before + 1);
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-or-free-fixture');
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'liquid/lfm-2.5-24b-a2b', max_tokens: 8192 });
    expect(JSON.parse(String(init.body)).reasoning).toBeUndefined();
});

it.each([true, false])('OpenRouter uses platform web search only when enabled: %s', async webSearchEnabled => {
    await postAgentChatRequest({ apiProtocol: 'responses', format: 'gemini-official', baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-fixture',
        modelId: 'openrouter:google/gemini-3.1-flash-lite', modelName: 'google/gemini-3.1-flash-lite', reasoningEffort: 'none', webSearchEnabled,
        messages: [{ role: 'user', content: 'fixture' }] });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.reasoning).toEqual({ effort: 'none' });
    expect(body.plugins).toEqual(webSearchEnabled ? [{ id: 'web' }] : undefined);
    expect(body.tools).toBeUndefined();
    expect(init.body).not.toMatch(/cache_control|thinkingBudget|:online/);
});

it('OpenRouter ignores previous native Gemini and Responses selections', async () => {
    await postAgentChatRequest({ apiProtocol: 'responses', format: 'gemini-official', baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-fixture',
        modelId: 'openrouter:google/gemini-3.1-pro-preview', modelName: 'google/gemini-3.1-pro-preview', reasoningEffort: 'low',
        messages: [{ role: 'user', content: 'fixture' }] });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'google/gemini-3.1-pro-preview', reasoning: { effort: 'low' }, messages: [{ role: 'user', content: 'fixture' }] });
});

it.each(['chat', 'responses'] as const)('uses real streaming and includes document text in %s requests', async apiProtocol => {
    const response = await postAgentChatRequest({ apiProtocol, format: 'openai', baseUrl: 'https://example.invalid/v1', apiKey: 'test', modelName: 'test',
        messages: [{ role: 'user', content: '【附件 合同.docx】服务期限三个月' }], stream: true });
    await response.text();
    const [url, init, , streaming] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(streaming).toBe(true);
    expect(url).toContain(apiProtocol === 'chat' ? '/chat/completions' : '/responses');
    expect(init.body).toContain('服务期限三个月');
    expect(JSON.parse(String(init.body))).toHaveProperty(apiProtocol === 'chat' ? 'messages' : 'input');
});

it.each(['chat', 'responses'] as const)('disables DeepSeek thinking explicitly without dropping images in %s requests', async apiProtocol => {
    await postAgentChatRequest({ apiProtocol, format: 'openai', baseUrl: 'https://api.deepseek.com', apiKey: 'test',
        modelId: 'deepseek-v4-flash-official', modelName: 'deepseek-flash', stream: true, maxTokens: 700, reasoningEffort: 'none',
        messages: [{ role: 'user', content: [{ type: 'text', text: '检查图片并返回 JSON' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,fixture' } }] }] });
    const [, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('deepseek-flash');
    expect(body[apiProtocol === 'chat' ? 'max_tokens' : 'max_output_tokens']).toBe(700);
    if (apiProtocol === 'chat') {
        expect(body.thinking).toEqual({ type: 'disabled' });
        expect(body.reasoning_effort).toBeUndefined();
    } else expect(body.reasoning).toEqual({ effort: 'none' });
    expect(init.body).toContain('data:image/png;base64,fixture');
});
