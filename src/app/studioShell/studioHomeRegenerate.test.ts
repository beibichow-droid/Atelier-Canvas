import { expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('../../config', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://example.test', getGlobalBaseUrl: () => 'https://example.test', getGlobalApiKey: () => 'test' } }));
vi.mock('../../utils/promptEnhance', () => ({ listEnhanceChatModels: () => [{ id: 'test', url: 'https://example.test', key: 'test' }], resolveEnhanceChatModelId: () => 'test' }));
vi.mock('../../utils/codexChat', () => ({ isCodexChatModel: () => false, withCodexChatModels: (models: unknown) => models }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'test' }));
vi.mock('../../services/codexChat.service', () => ({ runCodexConversation: vi.fn() }));
vi.mock('../../utils/chatLocalMedia', async () => {
    const actual = await vi.importActual<typeof import('../../utils/chatLocalMedia')>('../../utils/chatLocalMedia');
    return { ...actual, fetchMediaUrlAsBlobForChat: vi.fn() };
});
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: request, readAgentChatStream: async () => '新的回复' }));
import { getStudioHomeChat, regenerateStudioHomeChat } from './studioHomeChat';

it('replaces only the latest answer and requests the original question without its old answer', async () => {
    const state = getStudioHomeChat();
    state.messages = [
        { id: 'u1', role: 'user', content: '前一个问题', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '前一个回答', timestamp: 2 },
        { id: 'u2', role: 'user', content: '请再解释', timestamp: 3,
            files: [{ name: '测试协议.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 123,
                content: '合同条款：每月核对', _documentAssetId: 'chat_document_test' }] },
        { id: 'a2', role: 'assistant', content: '原来的回答', timestamp: 4 },
    ];
    await regenerateStudioHomeChat('a1');
    expect(request).not.toHaveBeenCalled();
    await regenerateStudioHomeChat('a2');
    expect(request).toHaveBeenCalledTimes(1);
    expect(getStudioHomeChat().messages.map(m => m.content)).toEqual(['前一个问题', '前一个回答', '请再解释', '新的回复']);
    expect(getStudioHomeChat().messages[2].id).toBe('u2');
    const payload = (request.mock.calls[0] as unknown as [{ messages: Array<{ content: string }> }])[0];
    expect(payload.messages.map(m => m.content)).not.toContain('原来的回答');
    expect(payload.messages.filter(m => m.content.includes('请再解释'))).toHaveLength(1);
    expect(payload.messages.at(-1)?.content).toContain('合同条款：每月核对');
    expect(getStudioHomeChat().messages[2].files?.[0]._documentAssetId).toBe('chat_document_test');
});
