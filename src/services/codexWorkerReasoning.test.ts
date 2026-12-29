import { beforeEach, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { spawn } from 'node:child_process';
import { runCodexChat } from '../../electron/codex-chat-worker.mjs';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('node:fs', async original => ({ ...await original<typeof import('node:fs')>(), existsSync: () => true }));

let model = { model: 'fixture', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] };
let requests: Array<{ method: string; params: Record<string, unknown> }>;

beforeEach(() => {
    model = { model: 'fixture', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] };
    requests = [];
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(), stdin: undefined as unknown as Writable });
    child.stdin = new Writable({ write(chunk, _encoding, next) {
        const rpc = JSON.parse(String(chunk));
        requests.push(rpc);
        if (rpc.id == null) { next(); return; }
        const result = rpc.method === 'account/read' ? { account: {} }
            : rpc.method === 'model/list' ? { data: [model] }
            : rpc.method === 'thread/start' ? { thread: { id: 'thread' } }
            : rpc.method === 'skills/list' ? { data: [] } : {};
        queueMicrotask(() => {
            child.stdout.write(JSON.stringify({ id: rpc.id, result }) + '\n');
            if (rpc.method !== 'turn/start') return;
            for (const event of [
                { method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } },
                { method: 'item/reasoning/summaryTextDelta', params: { itemId: 'r1', summaryIndex: 0, delta: '先检查' } },
                { method: 'item/completed', params: { item: { id: 'r1', type: 'reasoning', summary: ['先检查源码'], content: ['private-raw-reasoning'] } } },
                { method: 'item/completed', params: { item: { id: 'r2', type: 'reasoning', summary: ['公开结果核对'], encrypted_content: 'private-encrypted' } } },
                { method: 'item/completed', params: { item: { id: 'answer', type: 'agentMessage', text: '完成' } } },
                { method: 'turn/completed', params: { turn: { id: 'turn', status: 'completed' } } },
            ]) child.stdout.write(JSON.stringify(event) + '\n');
        });
        next();
    } });
    vi.mocked(spawn).mockReturnValue(child as never);
});

it.each(['chat', 'agent', 'studio-agent'])('sends GPT-6.1 Terra and ultra unchanged through %s', async action => {
    model = { model: 'gpt-6.1-terra', defaultReasoningEffort: 'low', supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map(reasoningEffort => ({ reasoningEffort })) };
    await runCodexChat({ action, cwd: process.cwd(), permission: 'ask', model: model.model, effort: 'ultra', input: [] }, vi.fn());
    expect(requests.find(request => request.method === 'thread/start')?.params.model).toBe('gpt-6.1-terra');
    expect(requests.find(request => request.method === 'turn/start')?.params.effort).toBe('ultra');
});

it('uses the server default when switching from ultra to a Luna model', async () => {
    model = { model: 'gpt-6-luna', defaultReasoningEffort: 'medium', supportedReasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'].map(reasoningEffort => ({ reasoningEffort })) };
    await runCodexChat({ action: 'chat', model: model.model, effort: 'ultra', input: [] }, vi.fn());
    expect(requests.find(request => request.method === 'turn/start')?.params.effort).toBe('medium');
});

it('repairs homepage public summaries from completed native items without exposing raw reasoning', async () => {
    const events = vi.fn();
    const result = await runCodexChat({ action: 'studio-agent', cwd: process.cwd(), permission: 'ask', model: 'fixture', input: [] }, events);
    expect(result.reasoning).toBe('先检查源码\n\n公开结果核对');
    expect(events).toHaveBeenCalledWith(expect.objectContaining({ type: 'reasoning', itemId: 'r1', reasoningMode: 'snapshot', delta: '先检查源码' }));
    expect(JSON.stringify(events.mock.calls)).not.toContain('private-');
    expect(result.text).toBe('完成');
});

it('preserves the existing canvas agent delta behavior', async () => {
    const events = vi.fn();
    const result = await runCodexChat({ action: 'agent', model: 'fixture', input: [] }, events);
    expect(result.reasoning).toBe('先检查');
    expect(events).toHaveBeenCalledWith({ type: 'reasoning', delta: '先检查' });
    expect(events.mock.calls.some(([event]) => event.reasoningMode === 'snapshot')).toBe(false);
});
