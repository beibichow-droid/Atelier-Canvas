import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../utils/codexChat', () => ({ invokeCodexChat: vi.fn() }));
import { invokeCodexChat, type CodexChatEvent } from '../utils/codexChat';
import { CodexStudioSession, type StudioCodexContext } from './codexStudioSession';

let emit: (event: CodexChatEvent) => void;
let finish: (result: unknown) => void;
let fail: (error: unknown) => void;
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(invokeCodexChat).mockImplementation((_request, callback, signal) => new Promise((resolve, reject) => {
        emit = callback!; finish = resolve; fail = reject;
        signal?.addEventListener('abort', () => reject(new DOMException('已停止', 'AbortError')), { once: true });
    }));
});
const context = (): StudioCodexContext => ({ rootPath: 'C:/project', permission: 'full', onThread: vi.fn(async () => {}) });
const request = { model: 'gpt-6-astra', input: [{ type: 'text', text: 'old history' }] };

it('returns real tool results within one native turn, including queued calls and images', async () => {
    const ctx = context(), session = new CodexStudioSession(ctx);
    const writeReply = vi.fn(async () => {}), readReply = vi.fn(async () => {});
    const first = session.next(request, [], []);
    emit({ type: 'thread', threadId: 'native-1' });
    emit({ type: 'text', itemId: 'before', delta: '开始写入' });
    emit({ type: 'toolRequest', callId: 'write', tool: 'write_file', arguments: { path: 'a.html' }, respond: writeReply });
    emit({ type: 'toolRequest', callId: 'read', tool: 'view_image', arguments: {}, respond: readReply });
    expect((await first).message.content).toBe('开始写入');
    expect(ctx.onThread).toHaveBeenCalledWith('native-1');
    const second = await session.next(request, [{ role: 'tool', tool_call_id: 'write', content: '{"ok":true}' }], []);
    expect(second.message.tool_calls).toMatchObject([{ id: 'read' }]);
    expect(writeReply).toHaveBeenCalledWith({ success: true, contentItems: [{ type: 'inputText', text: '{"ok":true}' }] });
    const last = session.next(request, [{ role: 'tool', tool_call_id: 'read', content: 'image ready' }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }], []);
    await vi.waitFor(() => expect(readReply).toHaveBeenCalled());
    expect(readReply.mock.calls[0][0].contentItems[1]).toEqual({ type: 'inputImage', imageUrl: 'data:image/png;base64,AA==' });
    emit({ type: 'text', itemId: 'final', delta: '已验证' });
    finish({ text: '开始写入\n已验证' });
    expect((await last).message.content).toBe('已验证');
    expect(invokeCodexChat).toHaveBeenCalledOnce();
    await session.close();
});

it('resumes the saved native thread with only new input and the selected permission', async () => {
    const ctx = { ...context(), threadId: 'saved', permission: 'ask' as const };
    const session = new CodexStudioSession(ctx);
    const input = [{ type: 'text', text: 'continue' }];
    const result = session.next(request, [], input);
    expect(vi.mocked(invokeCodexChat).mock.calls[0][0]).toMatchObject({ action: 'studio-agent', cwd: ctx.rootPath, permission: 'ask', threadId: 'saved', input });
    finish({ text: 'done' }); await result; await session.close();
});

it('never restarts or replays a write after native transport failure', async () => {
    const session = new CodexStudioSession(context());
    const first = session.next(request, [], []);
    emit({ type: 'toolRequest', callId: 'write', tool: 'write_file', respond: vi.fn() });
    await first;
    fail(new Error('connection lost'));
    await new Promise(resolve => setTimeout(resolve, 0));
    await expect(session.next(request, [{ role: 'tool', tool_call_id: 'write', content: 'written' }], [])).rejects.toThrow('connection lost');
    expect(invokeCodexChat).toHaveBeenCalledOnce();
    await session.close();
});

it('aborts a pending model request without accepting another tool', async () => {
    const controller = new AbortController(), session = new CodexStudioSession(context(), controller.signal);
    const result = session.next(request, [], []);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await expect(session.next(request, [], [])).rejects.toMatchObject({ name: 'AbortError' });
    await session.close();
});

it('streams cumulative public reasoning snapshots and returns the full block', async () => {
    const session = new CodexStudioSession(context()), delta = vi.fn();
    const result = session.next(request, [], [], delta);
    emit({ type: 'reasoning', delta: '第一段' });
    await vi.waitFor(() => expect(delta).toHaveBeenCalledWith(expect.objectContaining({ reasoning: '第一段' })));
    emit({ type: 'reasoning', delta: '第二段' });
    await vi.waitFor(() => expect(delta).toHaveBeenCalledWith(expect.objectContaining({ reasoning: '第一段第二段' })));
    finish({ text: 'answer' });
    expect((await result).message.reasoning_content).toBe('第一段第二段');
    await session.close();
});

it('replaces public summary snapshots and keeps separate tool-round reasoning blocks', async () => {
    const session = new CodexStudioSession(context()), delta = vi.fn();
    const first = session.next(request, [], [], delta);
    emit({ type: 'reasoning', itemId: 'r1', reasoningMode: 'snapshot', delta: '检查' });
    emit({ type: 'reasoning', itemId: 'r1', reasoningMode: 'snapshot', delta: '检查源码' });
    emit({ type: 'toolRequest', callId: 'read', tool: 'read_file', arguments: {}, respond: vi.fn(async () => {}) });
    expect((await first).message.reasoning_content).toBe('检查源码');
    const final = session.next({}, [{ role: 'tool', tool_call_id: 'read', content: 'file' }], [], delta);
    emit({ type: 'reasoning', itemId: 'r2', reasoningMode: 'snapshot', delta: '验证结果' });
    finish({ text: '完成' });
    expect((await final).message.reasoning_content).toBe('验证结果');
    expect(delta).toHaveBeenCalledWith(expect.objectContaining({ reasoning: '检查源码' }));
    expect(delta).toHaveBeenLastCalledWith(expect.objectContaining({ reasoning: '验证结果' }));
    await session.close();
});
