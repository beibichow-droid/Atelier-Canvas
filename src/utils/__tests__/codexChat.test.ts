import { describe, expect, it, vi, beforeEach } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => true }));
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { CODEX_CHAT_MODELS, withCodexChatModels, codexEffortOptions, codexHistoryHash, invokeCodexChat, resolveCodexCheckpoint } from '../codexChat';
import type { ChatMessage } from '../../types';

describe('Codex Chat context and transport', () => {
    beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('window', {}); });
    it('puts Codex first without duplicating saved models or changing other providers', () => {
        const original = { id: 'gemini', provider: 'Gemini' };
        const models = withCodexChatModels([original, CODEX_CHAT_MODELS[0]]);
        expect(models).toEqual([...CODEX_CHAT_MODELS, original]);
    });
    it('offers the supported models and only server-advertised efforts', () => {
        expect(CODEX_CHAT_MODELS.map((m) => m.modelName)).toEqual(['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-5.6-luna']);
        expect(codexEffortOptions({ model: 'gpt-6-sol', defaultReasoningEffort: 'high', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] }).map((o) => o.value)).toEqual(['low', 'high']);
    });
    it('shows persistent only when advertised and respects models capped at ultra or max', () => {
        const supportedReasoningEfforts = (['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const).map(reasoningEffort => ({ reasoningEffort }));
        expect(codexEffortOptions({ model: 'gpt-6.3-astra', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [...supportedReasoningEfforts, { reasoningEffort: 'persistent' }] }).at(-1)).toEqual({ value: 'persistent', label: '持续' });
        expect(codexEffortOptions({ model: 'gpt-6.1-terra', defaultReasoningEffort: 'low', supportedReasoningEfforts }).map(option => option.label)).toEqual(['轻度', '中', '高', '极高', '最大', '超强']);
        expect(codexEffortOptions({ model: 'gpt-6-luna', defaultReasoningEffort: 'medium', supportedReasoningEfforts: supportedReasoningEfforts.slice(0, 5) }).map(option => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
        expect(codexEffortOptions()).toEqual([]);
    });
    it('resumes after JSON persistence but rebuilds after deletion, edits, or another provider', async () => {
        const messages: ChatMessage[] = [{ id: 'u', role: 'user', content: '记住青色' }, { id: 'a', role: 'assistant', content: '好的' }];
        messages[1].codexChat = { threadId: 'thread', turnId: 'turn', historyHash: await codexHistoryHash(messages) };
        const restored = JSON.parse(JSON.stringify(messages));
        expect((await resolveCodexCheckpoint(restored))?.threadId).toBe('thread');
        restored[1].agentMindCollapsed = true;
        expect((await resolveCodexCheckpoint(restored))?.threadId).toBe('thread');
        restored[0].content = '记住红色';
        expect(await resolveCodexCheckpoint(restored)).toBeUndefined();
        expect(await resolveCodexCheckpoint(messages.slice(1))).toBeUndefined();
        expect(await resolveCodexCheckpoint([...messages, { id: 'other', role: 'assistant', content: '其它通道的回复' }])).toBeUndefined();
    });
    it('does not invalidate history for temporary URLs when a stable asset ID exists', async () => {
        const m: ChatMessage = { id: 'u', role: 'user', content: '', files: [{ name: 'a.png', type: 'image/png', _assetId: 'stable', url: 'blob:old' }] };
        const before = await codexHistoryHash([m]);
        m.files![0].url = 'blob:new';
        expect(await codexHistoryHash([m])).toBe(before);
        m.files![0]._assetId = 'different';
        expect(await codexHistoryHash([m])).not.toBe(before);
    });
    it('subscribes before invoking, cancels early startup, and releases the event listener', async () => {
        const controller = new AbortController();
        const unlisten = vi.fn();
        let receive: (event: any) => void = () => {};
        vi.mocked(listen).mockImplementation(async (_name, callback) => { receive = callback; return unlisten; });
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'run_codex_chat') { controller.abort(); receive({ payload: { type: 'started' } }); return {}; }
            return undefined as any;
        });
        await expect(invokeCodexChat({ action: 'chat' }, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(invoke).toHaveBeenCalledWith('cancel_codex_chat', expect.any(Object));
        expect(unlisten).toHaveBeenCalledOnce();
    });
    it('uses the Electron stream bridge without requiring Tauri event support', async () => {
        const update = vi.fn();
        const run = vi.fn(async (_id, _request, callback) => { callback({ type: 'text', delta: '你好' }); return { text: '你好' }; });
        vi.stubGlobal('window', { __LINGO_CODEX_CHAT__: { run, cancel: vi.fn() } });
        await expect(invokeCodexChat({ action: 'chat' }, update)).resolves.toEqual({ text: '你好' });
        expect(update).toHaveBeenCalledWith({ type: 'text', delta: '你好' });
        expect(listen).not.toHaveBeenCalled();
        expect(invoke).not.toHaveBeenCalled();
    });
    it('explains when the running Tauri binary still lacks Chat command permissions', async () => {
        const unlisten = vi.fn();
        vi.mocked(listen).mockResolvedValue(unlisten);
        vi.mocked(invoke).mockRejectedValue('run_codex_chat not allowed. Command not found');
        await expect(invokeCodexChat({ action: 'models' })).rejects.toThrow('重新运行 npm run tauri dev');
        expect(unlisten).toHaveBeenCalledOnce();
    });
    it('routes a dynamic tool response back to the same Tauri request', async () => {
        let receive: (event: any) => void = () => {};
        vi.mocked(listen).mockImplementation(async (_event, callback) => { receive = callback; return vi.fn(); });
        let response: Promise<void> | undefined;
        const result = { success: true, contentItems: [{ type: 'inputText' as const, text: 'written' }] };
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'run_codex_chat') { receive({ payload: { type: 'toolRequest', callId: 'write' } }); await response; return {} as any; }
            return undefined as any;
        });
        await invokeCodexChat({ action: 'studio-agent' }, event => { response = event.respond!(result); });
        const start = vi.mocked(invoke).mock.calls.find(call => call[0] === 'run_codex_chat')!;
        expect(invoke).toHaveBeenCalledWith('respond_codex_chat_tool', { requestId: start[1]!.requestId, callId: 'write', result });
    });
});
