import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { RUNWARE_MODELS, runwareSchemaError, schemaOptions } from '../../config/runwareModels';
import { fetchWithTauriProxy } from '../tauriProxy';
import { runwareChatStream } from '../runwareChatStream';
import { consumeOpenAiAgentToolCompletionStream } from '../chatCompletionStream';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllGlobals(); });
const endpoint = 'https://api.soonstudio.ai/runware/v1/chat/completions';
const native = RUNWARE_MODELS.filter(model => model.type === 'Chat' && !model.compatibleOnly);
const encoder = new TextEncoder();
const sse = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
const request = (model: string, extra = {}) => ({ method: 'POST', body: JSON.stringify({ model, messages: [{ role: 'user', content: '你好' }], ...extra }) });

it.each(native)('validates sampling, numeric precision and reasoning options for $label', async model => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ data: [{ text: 'ok' }] })));
    for (const effort of ['high', 'none', 'invalid']) {
        for (const number of [0, 0.77777, 999999]) {
            await fetchWithTauriProxy(endpoint, request(model.air, { temperature: number, top_p: number, top_k: -1, frequency_penalty: 999,
                presence_penalty: 999, logprobs: true, seed: 1, max_tokens: number + 0.4, reasoning_effort: effort }));
            const [task] = JSON.parse(String(fetchSpy.mock.lastCall?.[1]?.body));
            expect(runwareSchemaError(model.request, task)).toBeUndefined();
            expect(task.settings).not.toHaveProperty('topK');
            expect(task.settings).not.toHaveProperty('seed');
            if (/^(anthropic:|openai:)/.test(model.air)) {
                expect(task.settings).not.toHaveProperty('temperature');
                expect(task.settings).not.toHaveProperty('topP');
            }
            if (model.air.startsWith('minimax:')) expect(task.settings.temperature).toBeGreaterThan(0);
            if (model.doc === 'zai-glm-5-1') expect(task.settings.topP).toBeGreaterThan(0);
        }
    }
});

it.each(RUNWARE_MODELS.filter(model => model.type === 'Chat' && (model.compatibleOnly || schemaOptions(model.request.properties.deliveryMethod).includes('stream'))))(
    'delivers $label text before the desktop upstream closes', async model => {
        vi.stubGlobal('window', { __TAURI__: {} });
        vi.mocked(invoke).mockResolvedValue(undefined);
        let upstream!: ReadableStreamDefaultController<Uint8Array>;
        const source = new ReadableStream<Uint8Array>({ start(controller) { upstream = controller; } });
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => String(url).endsWith('/health')
            ? new Response('ok') : new Response(source, { headers: { 'content-type': 'text/event-stream' } }));
        const abort = new AbortController();
        const response = await fetchWithTauriProxy(endpoint, { ...request(model.air, { stream: true, temperature: 0.7 }), signal: abort.signal });
        const reader = response.body!.getReader();
        const first = encoder.encode(model.compatibleOnly ? sse({ choices: [{ delta: { content: '你好🌟' } }] }) : sse({ taskUUID: 'task-id', delta: { text: '你好🌟' } }));
        upstream.enqueue(first.slice(0, first.length - 5));
        upstream.enqueue(first.slice(first.length - 5));
        let output = new TextDecoder().decode((await reader.read()).value);
        expect(output).toContain('你好🌟');
        // The first read completed while the producer was still open.
        upstream.enqueue(encoder.encode(model.compatibleOnly ? 'data: [DONE]\n\n'
            : sse({ taskUUID: 'task-id', delta: {}, finishReason: 'stop', usage: { promptTokens: 2, completionTokens: 3, totalTokens: 5 } }) + 'data: [DONE]\n\n'));
        upstream.close();
        for (;;) { const part = await reader.read(); if (part.done) break; output += new TextDecoder().decode(part.value); }
        expect(output).toContain('[DONE]');
        if (!model.compatibleOnly) expect(output).toContain('"total_tokens":5');
        const proxyCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/proxy'))!;
        const payload = JSON.parse(String(proxyCall[1]?.body));
        expect(payload.streamResponse).toBe(true);
        expect(proxyCall[1]?.signal).toBe(abort.signal);
        const body = JSON.parse(payload.body);
        expect(model.compatibleOnly ? body.stream : body[0].deliveryMethod).toBe(model.compatibleOnly ? true : 'stream');
        expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(['ensure_builtin_proxy']);
    });

it('keeps GPT-5.4 Pro async as required by its schema', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ data: [{ text: 'ok' }] })));
    const result = await fetchWithTauriProxy(endpoint, request('openai-gpt-5-4-pro', { stream: true }));
    expect((await result.json()).choices[0].message.content).toBe('ok');
    expect(JSON.parse(String(fetchSpy.mock.lastCall?.[1]?.body))[0].deliveryMethod).toBe('async');
});

it.each([false, true])('preserves reasoning, tool calls and usage in the existing consumer (Responses=%s)', async responses => {
    const source = ': ping\r\n' + sse({ taskUUID: 'id', delta: { reasoningContent: '分析' } })
        + sse({ delta: { text: '正文' } }) + sse({ tools: [{ id: 'call-1', name: 'read_file', input: { path: 'a.txt' } }], finishReason: 'tool_use' })
        + sse({ usage: { promptTokens: 2, completionTokens: 3, totalTokens: 5 } }) + 'data: [DONE]';
    const result = await consumeOpenAiAgentToolCompletionStream(runwareChatStream(new Response(source), 'model', responses));
    expect(result.content).toBe('正文');
    expect(result.reasoning).toBe('分析');
    expect(result.message.tool_calls).toMatchObject([{ id: 'call-1', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }]);
    expect(result.usage).toMatchObject({ inputTokens: 2, outputTokens: 3 });
});

it.each([
    sse({ taskUUID: 'id', errors: [{ message: 'unsupported parameter' }] }),
    sse({ taskUUID: 'id', delta: { text: 'partial' } }),
    'data: invalid JSON\n\n',
])('rejects stream errors and truncation without allowing automatic resubmission', async source => {
    await expect(runwareChatStream(new Response(source), 'model', false).text()).rejects.toMatchObject({ retryable: false });
});

it('shows reasoningContent while thinking tokens are still streaming', async () => {
    const source = sse({ choices: [{ delta: { reasoningContent: '先核对对阵' } }] })
        + sse({ delta: { reasoningContent: '，再整理比分' } })
        + sse({ choices: [{ delta: { content: '已核对' } }] })
        + 'data: [DONE]\n\n';
    const result = await consumeOpenAiAgentToolCompletionStream(new Response(source, { headers: { 'content-type': 'text/event-stream' } }));
    expect(result.reasoning).toBe('先核对对阵，再整理比分');
    expect(result.content).toBe('已核对');
});

it('cancels the upstream when the canvas stops reading', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({ cancel });
    const reader = runwareChatStream(new Response(source), 'model', false).body!.getReader();
    await reader.cancel('user stopped');
    expect(cancel).toHaveBeenCalledWith('user stopped');
});

it('retains the compatible lookup ID and disallows replay on a broken live connection', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockResolvedValue(undefined);
    let upstream!: ReadableStreamDefaultController<Uint8Array>;
    const source = new ReadableStream<Uint8Array>({ start(controller) { upstream = controller; } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => String(url).endsWith('/health')
        ? new Response('ok') : new Response(source, { headers: { 'content-type': 'text/event-stream' } }));
    const result = await fetchWithTauriProxy(endpoint, request('anthropic:claude@opus-5.5', { stream: true }));
    const reader = result.body!.getReader();
    upstream.enqueue(encoder.encode(sse({ choices: [{ delta: { content: 'partial' } }] })));
    await reader.read();
    upstream.error(new TypeError('network connection reset'));
    const payload = JSON.parse(String(fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/proxy'))![1]?.body));
    await expect(reader.read()).rejects.toMatchObject({ retryable: false, requestId: payload.headers['x-request-id'],
        message: expect.stringContaining(`/runware/compatible/requests/${payload.headers['x-request-id']}`) });
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/proxy'))).toHaveLength(1);
});
