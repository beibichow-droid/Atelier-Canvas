import { describe, expect, it, vi, beforeEach } from 'vitest';
vi.mock('../utils/chatLocalMedia', async (original) => ({ ...await original<object>(), cacheChatMediaBlobPreviewLocally: vi.fn(), cacheChatMediaFileLocally: vi.fn(), fetchMediaUrlAsBlobForChat: vi.fn(async () => new Blob(['video'], { type: 'video/mp4' })), resolveChatFileMediaSource: (f: any) => Promise.resolve(f.content || f.url || '') }));
vi.mock('../utils/codexVideoFrames', () => ({ extractCodexVideoFrames: vi.fn(async () => [{ time: 1.5, url: 'data:image/jpeg;base64,AA==' }, { time: 4.5, url: 'data:image/jpeg;base64,BB==' }]) }));
vi.mock('../utils/tauriBinaryIpc', () => ({ readFileAsDataUrl: vi.fn() }));
vi.mock('../utils/codexChat', async (original) => ({ ...await original<object>(), loadCodexChatCatalog: vi.fn(), invokeCodexChat: vi.fn() }));
import { invokeCodexChat, loadCodexChatCatalog } from '../utils/codexChat';
import { runCodexConversation } from './codexChat.service';
import type { ChatMessage } from '../types';
import { cacheChatMediaFileLocally } from '../utils/chatLocalMedia';
import { extractCodexVideoFrames } from '../utils/codexVideoFrames';

describe('Codex Chat send adapter', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(cacheChatMediaFileLocally).mockReset();
        vi.mocked(loadCodexChatCatalog).mockResolvedValue({ connected: true, authMode: 'chatgpt', models: [{ model: 'gpt-5.6-sol', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }], inputModalities: ['text', 'image'] }] });
        vi.mocked(invokeCodexChat).mockResolvedValue({ threadId: 'thread', turnId: 'turn', text: '青色', reasoning: '摘要', usage: { inputTokens: 100, cachedInputTokens: 80, outputTokens: 5 } });
    });
    const base = () => ({ modelId: 'codex-chat:gpt-5.6-sol', effort: 'low' as const, instructions: '连续对话', webSearch: false,
        placeholder: { id: 'a', role: 'assistant', content: '' } as ChatMessage, signal: new AbortController().signal, onUpdate: vi.fn(), onFiles: vi.fn() });
    it('sends only the new input on the second turn and persists actual cache usage', async () => {
        const firstUser: ChatMessage = { id: 'u', role: 'user', content: '记住青色' };
        const first = await runCodexConversation({ ...base(), messages: [firstUser] });
        expect(first.codexUsage?.cachedInputTokens).toBe(80);
        await runCodexConversation({ ...base(), placeholder: { id: 'b', role: 'assistant', content: '' }, messages: [firstUser, first, { id: 'u2', role: 'user', content: '什么颜色？' }] });
        expect(vi.mocked(invokeCodexChat).mock.calls[1][0]).toMatchObject({ threadId: 'thread', turnId: 'turn', effort: 'low', input: [{ type: 'text', text: '什么颜色？' }] });
    });
    it('does not fake a zero cache hit when the server did not report usage', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValue({ threadId: 'thread', turnId: 'turn', text: '完成', reasoning: '' });
        const result = await runCodexConversation({ ...base(), messages: [{ id: 'u', role: 'user', content: '你好' }] });
        expect(result.codexUsage).toBeUndefined();
    });
    it('rejects image input for text-only models before calling generation', async () => {
        vi.mocked(loadCodexChatCatalog).mockResolvedValue({ connected: true, authMode: 'chatgpt', models: [{ model: 'gpt-5.6-sol', defaultReasoningEffort: 'low', supportedReasoningEfforts: [], inputModalities: ['text'] }] });
        await expect(runCodexConversation({ ...base(), messages: [{ id: 'u', role: 'user', content: '图片', files: [{ name: 'a.png', type: 'image/png', content: 'data:image/png;base64,AA==' }] }] })).rejects.toThrow('只支持文字');
        expect(invokeCodexChat).not.toHaveBeenCalled();
    });
    it('stores a cached image reference without retaining inline image strings in context', async () => {
        vi.mocked(cacheChatMediaFileLocally).mockResolvedValue('saved-image');
        const request = base();
        const user: ChatMessage = { id: 'image-user', role: 'user', content: '看图', files: [{ name:'ref.png', type:'image/png', content:'data:image/png;base64,AA==', preview:'data:image/png;base64,AA==' }] };
        await runCodexConversation({ ...request, messages:[user] });
        expect(JSON.stringify(vi.mocked(invokeCodexChat).mock.calls[0][0])).toContain('data:image/png;base64,AA==');
        expect(user.files![0]._assetId).toBe('saved-image');
        expect(JSON.stringify(user.files)).not.toContain('data:');
        expect(request.onFiles).toHaveBeenCalledWith('image-user', user.files);
    });
    it('keeps an OSS reference as a URL across frontend IPC even if an inline copy is present', async () => {
        const url = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/images/ref.png';
        vi.mocked(cacheChatMediaFileLocally).mockResolvedValue('saved-image');
        const user: ChatMessage = { id:'oss-user',role:'user',content:'看图',files:[{name:'ref.png',type:'image/png',content:'data:image/png;base64,AA==',_ossRemoteUrl:url}] };
        await runCodexConversation({...base(),messages:[user]});
        const payload = JSON.stringify(vi.mocked(invokeCodexChat).mock.calls[0][0]);
        expect(payload).toContain(url);
        expect(payload).not.toContain('data:');
        expect(JSON.stringify(user.files)).not.toContain('data:');
    });
    it('sends video as timestamped image frames while retaining the original attachment', async () => {
        const user: ChatMessage = { id: 'video-user', role: 'user', content: '分析画面', files: [{ name: 'clip.mp4', type: 'video/mp4', isVideo: true, url: 'blob:clip' }] };
        await runCodexConversation({ ...base(), messages: [user] });
        expect(extractCodexVideoFrames).toHaveBeenCalledOnce();
        expect(vi.mocked(invokeCodexChat).mock.calls[0][0]).toMatchObject({ input: [
            { type: 'text', text: '【用户消息】\n分析画面' },
            { type: 'text', text: expect.stringContaining('不含声音') },
            { type: 'text', text: '【1.5 秒】' }, { type: 'image', url: 'data:image/jpeg;base64,AA==' },
            { type: 'text', text: '【4.5 秒】' }, { type: 'image', url: 'data:image/jpeg;base64,BB==' },
        ] });
        expect(user.files?.[0].isVideo).toBe(true);
    });
});
