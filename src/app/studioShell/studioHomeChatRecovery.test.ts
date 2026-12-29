import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { completeAntigravityHarnessTurn } from '../../services/antigravityChat';
import { generateGeminiWebText } from '../workspaceBrowser/geminiWebChat';
import * as desktop from '../../utils/tauriProxy';
import { runCodexConversation } from '../../services/codexChat.service';
import {
    clearStudioHomeChat, getStudioHomeChat, importStudioHomeChat, openStudioHomeChat,
    regenerateStudioHomeChat, removeStudioHomeChatMessage, sendStudioHomeChat,
    setStudioHomeChatModel, startStudioHomeChat, STUDIO_HOME_CHAT_LS_KEY,
} from './studioHomeChat';
import { buildStudioHomeApiMessages, type StudioHomeChatMessage } from './studioHomeChatMessages';

vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(), readAgentChatStream: vi.fn() }));
vi.mock('../../services/antigravityChat', () => ({ completeAntigravityHarnessTurn: vi.fn() }));
vi.mock('../workspaceBrowser/geminiWebChat', () => ({ generateGeminiWebText: vi.fn() }));
vi.mock('../../services/codexChat.service', () => ({ runCodexConversation: vi.fn() }));
vi.mock('../../utils/agentAliyunOssMedia', async original => ({
    ...await original<typeof import('../../utils/agentAliyunOssMedia')>(),
    resolveAgentImageUrlForApi: vi.fn(async (url: string) => url),
}));
vi.mock('../../utils/promptEnhance', () => ({
    listEnhanceChatModels: () => ['vision-fixture', 'text-fixture'].map(id => ({ id, modelName: id, type: 'Chat', provider: 'fixture', key: 'fixture', url: 'https://fixture.invalid/v1' })),
    resolveEnhanceChatModelId: (id: string) => id || 'vision-fixture',
}));

it('retains image receipts from earlier Chat conversations when reopening them', () => {
    const ref = { requestId: 'image-qa', historyIds: ['image-qa-0'] };
    const message = { id: 'old-image', role: 'assistant' as const, content: '已提交生图', timestamp: 1, imageSourceScope: 'studio-chat:original', imageGenerations: [ref] };
    importChat([message]);
    expect(getStudioHomeChat().messages[0]).toMatchObject(message);
});

let storage: Map<string, string>;
const savedMessages = (): StudioHomeChatMessage[] => [
    { id: 'image-question', role: 'user', content: '看图', timestamp: 1, files: [{ name: 'photo.png', isImage: true, url: 'https://fixture.invalid/photo.png' }] },
    { id: 'good-answer', role: 'assistant', content: '这是快照美学', timestamp: 2 },
    { id: 'followup', role: 'user', content: '我很喜欢', timestamp: 3 },
    { id: 'old-error', role: 'assistant', content: '发送失败：图片输入格式/解析错误', timestamp: 4 },
    { id: 'partial-error', role: 'assistant', content: '未完成的回答\n\n发送失败：网络异常', timestamp: 5 },
];
const importChat = (messages = savedMessages()) => importStudioHomeChat({
    kind: 'chat', threadId: 'source', messages, modelId: 'vision-fixture', effort: 'medium', platformGroup: 'auto', historyCount: 10,
}, '恢复测试');

beforeEach(() => {
    storage = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    clearStudioHomeChat();
    vi.spyOn(apiConfigManager, 'getResolvedModelBaseUrl').mockReturnValue('https://fixture.invalid/v1');
    vi.mocked(postAgentChatRequest).mockResolvedValue(new Response('ok'));
    vi.mocked(readAgentChatStream).mockResolvedValue('恢复成功');
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('sends Gemini through the web account with history, without API fallback', async () => {
    importChat();
    setStudioHomeChatModel('gemini-web:neon');
    const image = new File(['image'], 'photo.png', { type: 'image/png' });
    const note = Object.assign(new File([], 'note.txt', { type: 'text/plain' }), { content: '附件内容' });
    vi.mocked(generateGeminiWebText).mockResolvedValueOnce('已收到');
    await sendStudioHomeChat('继续', [image, note]);
    expect(generateGeminiWebText).toHaveBeenCalledWith(expect.objectContaining({ mode: 'neon', effort: 'medium' }));
    const { prompt, references } = vi.mocked(generateGeminiWebText).mock.calls[0][0];
    expect(await references()).toEqual([image]);
    expect(prompt).toContain('附件内容');
    expect(prompt).toContain('这是快照美学');
    expect(prompt).not.toContain('发送失败');
    expect(prompt).toContain('继续');
    expect(getStudioHomeChat().messages.at(-1)?.content).toBe('已收到');
    expect(postAgentChatRequest).not.toHaveBeenCalled();
});

it('keeps the chosen Gemini account model on login errors without retrying through a gateway', async () => {
    setStudioHomeChatModel('gemini-web:auto');
    vi.mocked(generateGeminiWebText).mockRejectedValueOnce(new Error('请先登录 Gemini'));
    await sendStudioHomeChat('你好');
    expect(getStudioHomeChat().messages.at(-1)).toMatchObject({ failed: true, content: '发送失败：请先登录 Gemini' });
    expect(getStudioHomeChat()).toMatchObject({ sending: false, modelId: 'gemini-web:auto' });
    expect(postAgentChatRequest).not.toHaveBeenCalled();
});

it('continues a Chat with its saved Antigravity effort and history over the account transport', async () => {
    vi.spyOn(desktop, 'isTauriEnvironment').mockReturnValue(true);
    importChat(savedMessages().slice(1, 3));
    const model = 'antigravity:claude-opus-5-5-low';
    setStudioHomeChatModel(model);
    vi.mocked(completeAntigravityHarnessTurn).mockImplementationOnce(async args => {
        expect(args.modelName).toBe(model);
        expect(args.messages).toContainEqual({ role: 'assistant', content: '这是快照美学' });
        expect(args.tools).toEqual([]);
        args.onStreamDelta?.({ content: '收到', reasoning: '', toolCallCount: 0 });
        return { message: { role: 'assistant', content: '收到了', tool_calls: [] } };
    });
    await sendStudioHomeChat('继续');
    expect(getStudioHomeChat().messages.at(-1)?.content).toBe('收到了');
    expect(getStudioHomeChat().modelId).toBe(model);
    expect(postAgentChatRequest).not.toHaveBeenCalled();
});

it('deletes only the requested message, persists it, and keeps other threads intact', () => {
    const first = importChat();
    removeStudioHomeChatMessage('old-error');
    removeStudioHomeChatMessage('old-error');
    expect(getStudioHomeChat().messages.map(message => message.id)).toEqual(['image-question', 'good-answer', 'followup', 'partial-error']);
    const second = importChat([{ id: 'other', role: 'user', content: '另一个对话', timestamp: 1 }]);
    removeStudioHomeChatMessage('image-question');
    expect(getStudioHomeChat().messages[0].id).toBe('other');
    openStudioHomeChat(first);
    expect(getStudioHomeChat().messages.some(message => message.id === 'old-error')).toBe(false);
    expect(getStudioHomeChat().messages[0].files).toHaveLength(1);
    const persisted = JSON.parse(storage.get('qiaodoumayi_studio_home_chat_threads')!);
    expect(persisted[first].some((message: StudioHomeChatMessage) => message.id === 'old-error')).toBe(false);
    expect(persisted[second][0].id).toBe('other');
});

it('deletes messages in the original default storage bucket too', () => {
    storage.set(STUDIO_HOME_CHAT_LS_KEY, JSON.stringify(savedMessages()));
    startStudioHomeChat();
    openStudioHomeChat('studio-home-chat');
    removeStudioHomeChatMessage('image-question');
    expect(JSON.parse(storage.get(STUDIO_HOME_CHAT_LS_KEY)!)[0].id).toBe('good-answer');
});

it('excludes legacy errors and deleted media when continuing with another model', async () => {
    importChat();
    await sendStudioHomeChat('继续看图');
    expect(JSON.stringify(vi.mocked(postAgentChatRequest).mock.calls[0][0].messages)).toContain('image_url');
    removeStudioHomeChatMessage('image-question');
    setStudioHomeChatModel('text-fixture');
    await sendStudioHomeChat('只讨论风格');
    const request = vi.mocked(postAgentChatRequest).mock.calls[1][0];
    expect(request.modelName).toBe('text-fixture');
    const payload = JSON.stringify(request.messages);
    expect(payload).not.toContain('image_url');
    expect(payload).not.toContain('发送失败');
    expect(payload).toContain('这是快照美学');
    expect(getStudioHomeChat().messages.at(-1)?.content).toBe('恢复成功');
    expect(getStudioHomeChat().messages.some(message => message.id === 'old-error')).toBe(true);
});

it('persists a failed partial response and skips it after reload, including for Codex', async () => {
    const threadId = importChat([]);
    vi.mocked(readAgentChatStream).mockImplementationOnce(async args => { args.onDelta('部分内容'); throw new Error('连接中断'); });
    await sendStudioHomeChat('问题');
    expect(getStudioHomeChat().messages.at(-1)).toMatchObject({ failed: true, content: '部分内容\n\n发送失败：连接中断' });
    startStudioHomeChat();
    openStudioHomeChat(threadId);
    expect(getStudioHomeChat().messages.at(-1)?.failed).toBe(true);
    setStudioHomeChatModel('codex-chat:gpt-6-sol');
    vi.mocked(runCodexConversation).mockImplementationOnce(async args => ({ ...args.placeholder, content: 'Codex 已恢复' }));
    await sendStudioHomeChat('换个模型继续');
    expect(JSON.stringify(vi.mocked(runCodexConversation).mock.calls[0][0].messages)).not.toContain('连接中断');
    expect(getStudioHomeChat().messages.at(-1)?.content).toBe('Codex 已恢复');
});

it('guards deletion during streaming and keeps retry working after a failed request', async () => {
    importChat([]);
    vi.mocked(postAgentChatRequest).mockResolvedValueOnce(new Response('图片格式不支持', { status: 400 }));
    await sendStudioHomeChat('请回答');
    const failedId = getStudioHomeChat().messages.at(-1)!.id;
    let finish!: (value: string) => void;
    vi.mocked(readAgentChatStream).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const retry = regenerateStudioHomeChat(failedId);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const before = getStudioHomeChat().messages;
    removeStudioHomeChatMessage(before[0].id);
    expect(getStudioHomeChat().messages).toBe(before);
    finish('重新回答成功');
    await retry;
    expect(getStudioHomeChat().messages).toHaveLength(2);
    expect(getStudioHomeChat().messages.at(-1)).toMatchObject({ content: '重新回答成功', failed: false });
    for (const message of [...getStudioHomeChat().messages]) removeStudioHomeChatMessage(message.id);
    await sendStudioHomeChat('清空后继续');
    expect(getStudioHomeChat().messages).toHaveLength(2);
});

it('filters errors before the history limit without hiding user text or successful explanations', () => {
    const history: StudioHomeChatMessage[] = [
        { id: 'u', role: 'user', content: '发送失败：这个报错是什么意思？', timestamp: 1 },
        { id: 'a', role: 'assistant', content: '发送失败：是请求未成功的提示', failed: false, timestamp: 2 },
        ...savedMessages().slice(-2),
    ];
    expect(buildStudioHomeApiMessages({ history, text: '继续', historyLimit: 3 }).slice(1).map(message => message.content))
        .toEqual([history[0].content, history[1].content, '继续']);
});
