import { afterEach, expect, it, vi } from 'vitest';
import { postAgentChatRequest, readAgentChatStream } from '../utils/agentChatStream';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import { createProvider, createProviderModel } from '../features/apiAccess/providerConfig';
import { syncCustomModelTemplates } from '../config/customModelTemplates';
vi.mock('../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn() }));
afterEach(() => { vi.clearAllMocks(); syncCustomModelTemplates([]); });
it('本地对话发送真实模型 ID、省略认证、遵守输出预算并读取流式结果', async () => {
    const provider = { ...createProvider(), url: 'http://127.0.0.1:8080/v1', localNoAuth: true };
    const model = createProviderModel(provider, 'Chat', 'qwen-local'); syncCustomModelTemplates([model]);
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"本地连接成功"}}]}\n\ndata: [DONE]\n\n'));
    const response = await postAgentChatRequest({ format: 'openai', baseUrl: provider.url, modelId: model.id, modelName: model.modelName, apiKey: '', messages: [{ role: 'user', content: '测试' }], maxTokens: 16000 });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8080/v1/chat/completions');
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'qwen-local', max_tokens: 1024, stream: true });
    expect(await readAgentChatStream({ response, format: 'openai', onDelta: () => {} })).toBe('本地连接成功');
});
