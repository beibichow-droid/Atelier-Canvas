import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../../services/codexChat.service', () => ({ runCodexConversation: vi.fn() }));
import { runCodexConversation } from '../../services/codexChat.service';
import { beginNewStudioHomeChat, cancelStudioHomeChat, clearStudioHomeChat, getStudioHomeChat, openStudioHomeChat, sendStudioHomeChat, setStudioHomeChatModel, startStudioHomeChat, STUDIO_HOME_CHAT_LS_KEY } from './studioHomeChat';
import { archiveStudioHomeThread, getStudioHomeThreads, upsertStudioHomeThread } from './studioHomeThreads';

afterEach(() => vi.unstubAllGlobals());

it('restores persisted history after starting a blank chat without erasing its saved messages', () => {
    const saved = [{ id: 'u1', role: 'user', content: '历史问题', timestamp: 1 }, { id: 'a1', role: 'assistant', content: '历史回复', timestamp: 2 }];
    const storage = new Map([[STUDIO_HOME_CHAT_LS_KEY, JSON.stringify(saved)]]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    startStudioHomeChat();
    expect(getStudioHomeChat().messages).toEqual([]);
    expect(JSON.parse(storage.get(STUDIO_HOME_CHAT_LS_KEY)!)).toEqual(saved);
    openStudioHomeChat();
    expect(getStudioHomeChat().messages.map(message => message.content)).toEqual(['历史问题', '历史回复']);
    getStudioHomeChat().messages[1].content = '内存中的最新回复';
    openStudioHomeChat();
    expect(getStudioHomeChat().messages[1].content).toBe('内存中的最新回复');
    clearStudioHomeChat();
    expect(JSON.parse(storage.get(STUDIO_HOME_CHAT_LS_KEY)!)).toEqual([]);
});

it('starts a second homepage chat without overwriting the saved one', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    getStudioHomeChat().messages = [{ id: 'u1', role: 'user', content: '你是什么模型', timestamp: 1 }];
    beginNewStudioHomeChat();
    expect(getStudioHomeChat().messages).toEqual([]);
    expect(getStudioHomeChat().threadId).not.toBe('studio-home-chat');
    expect(JSON.parse(storage.get(STUDIO_HOME_CHAT_LS_KEY)!)[0].content).toBe('你是什么模型');
    expect(getStudioHomeThreads().some((thread) => thread.id === 'studio-home-chat' && thread.title === '你是什么模型')).toBe(true);
    openStudioHomeChat('studio-home-chat');
    expect(getStudioHomeChat().messages[0].content).toBe('你是什么模型');
    clearStudioHomeChat();
});

it('stops the requested background chat without interrupting the active chat', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    startStudioHomeChat();
    setStudioHomeChatModel('codex-chat:gpt-6-sol');
    const runs: Array<Parameters<typeof runCodexConversation>[0]> = [];
    const finish: Array<() => void> = [];
    vi.mocked(runCodexConversation).mockImplementation(args => {
        runs.push(args);
        return new Promise(resolve => finish.push(() => resolve({ ...args.placeholder, content: 'done' })));
    });
    const owner = getStudioHomeChat().threadId;
    const first = sendStudioHomeChat('后台问题');
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    beginNewStudioHomeChat();
    const activeId = getStudioHomeChat().threadId;
    const second = sendStudioHomeChat('当前问题');
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    cancelStudioHomeChat('missing');
    expect(runs.every(run => !run.signal.aborted)).toBe(true);
    cancelStudioHomeChat(owner);
    expect(runs[0].signal.aborted).toBe(true);
    expect(runs[1].signal.aborted).toBe(false);
    expect(getStudioHomeChat()).toMatchObject({ threadId: activeId, sending: true });
    cancelStudioHomeChat();
    expect(runs[1].signal.aborted).toBe(true);
    finish.forEach(resolve => resolve());
    await Promise.all([first, second]);
    expect(getStudioHomeChat().sending).toBe(false);
});

it('rejects sending to an archived chat without creating messages or calling the model', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    beginNewStudioHomeChat();
    const threadId = getStudioHomeChat().threadId;
    upsertStudioHomeThread({ id: threadId, kind: 'chat', title: '已归档问题' });
    archiveStudioHomeThread(threadId);
    const before = getStudioHomeChat().messages;
    vi.mocked(runCodexConversation).mockClear().mockResolvedValue({ id: 'unexpected', role: 'assistant', content: 'unexpected', timestamp: 1 });
    await sendStudioHomeChat('不应发送');
    expect(getStudioHomeChat()).toMatchObject({ threadId, sending: false });
    expect(getStudioHomeChat().messages).toBe(before);
    expect(runCodexConversation).not.toHaveBeenCalled();
    archiveStudioHomeThread(threadId, false);
});

it('keeps conversation order and activity times when switching saved chats', () => {
    const storage = new Map<string, string>([['qiaodoumayi_studio_home_chat_threads', JSON.stringify({
        'order-older': [{ id: 'older-message', role: 'user', content: '旧对话', timestamp: 10 }],
        'order-newer': [{ id: 'newer-message', role: 'user', content: '新对话', timestamp: 20 }],
    })]]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    startStudioHomeChat();
    upsertStudioHomeThread({ id: 'order-older', kind: 'chat', title: '旧对话' });
    upsertStudioHomeThread({ id: 'order-newer', kind: 'chat', title: '新对话' });
    const rows = () => getStudioHomeThreads().filter(thread => thread.id.startsWith('order-')).map(({ id, updatedAt }) => ({ id, updatedAt }));
    const before = rows();
    openStudioHomeChat('order-older');
    openStudioHomeChat('order-newer');
    openStudioHomeChat('order-older');
    expect(rows()).toEqual(before);
    clearStudioHomeChat();
});
