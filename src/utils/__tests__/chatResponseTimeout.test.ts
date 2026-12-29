import { afterEach, expect, it, vi } from 'vitest';
import { fetchChatWithTimeout } from '../chatResponseTimeout';
import { readAgentChatStream } from '../agentChatStream';
import { consumeOpenAiAgentToolCompletionStream } from '../chatCompletionStream';

afterEach(() => vi.useRealTimers());

it('times out before response headers and aborts the request', async () => {
    vi.useFakeTimers();
    let signal!: AbortSignal;
    const result = fetchChatWithTimeout(s => { signal = s; return new Promise(() => {}); }, { timeoutMs: 1000 });
    const rejected = expect(result).rejects.toThrow('接口响应超时');
    await vi.advanceTimersByTimeAsync(1001);
    await rejected;
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
});

it('waits longer for the first byte than for a later stall', async () => {
    vi.useFakeTimers();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const pending = fetchChatWithTimeout(async () => new Promise(() => {}), { timeoutMs: 5000, idleTimeoutMs: 1000 });
    const early = expect(pending).rejects.toThrow('未收到首个数据');
    await vi.advanceTimersByTimeAsync(4999);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(2);
    await early;
    const response = await fetchChatWithTimeout(async () => new Response(new ReadableStream({ start(c) { stream = c; } })), { timeoutMs: 5000, idleTimeoutMs: 1000 });
    const reader = response.body!.getReader();
    stream.enqueue(new TextEncoder().encode('data: {}\n\n'));
    expect((await reader.read()).done).toBe(false);
    const stalled = expect(reader.read()).rejects.toThrow('未收到新数据');
    await vi.advanceTimersByTimeAsync(1001);
    await stalled;
});

it('resets idle timeout on data, then cancels a stalled stream', async () => {
    vi.useFakeTimers();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const cancel = vi.fn();
    const response = await fetchChatWithTimeout(async () => new Response(new ReadableStream({ start(c) { stream = c; }, cancel })), { timeoutMs: 1000 });
    const reader = response.body!.getReader();
    await vi.advanceTimersByTimeAsync(800);
    stream.enqueue(new TextEncoder().encode('data: {}\n\n'));
    expect((await reader.read()).done).toBe(false);
    await vi.advanceTimersByTimeAsync(800);
    const rejected = expect(reader.read()).rejects.toThrow('接口响应超时');
    await vi.advanceTimersByTimeAsync(201);
    await rejected;
    expect(cancel).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it('stopping interrupts an idle reader immediately', async () => {
    const parent = new AbortController();
    const cancel = vi.fn();
    const response = await fetchChatWithTimeout(async () => new Response(new ReadableStream({ cancel })), { signal: parent.signal, timeoutMs: 300000 });
    const result = response.text();
    parent.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancel).toHaveBeenCalled();
});

it.each(['chat', 'tools', 'responses'])('%s finishes on terminal event without waiting for the server to close', async kind => {
    const cancel = vi.fn();
    const text = kind === 'responses'
        ? 'data:{"type":"response.output_text.delta","delta":"文档正文"}\n\ndata:{"type":"response.completed"}\n\n'
        : 'data:{"choices":[{"delta":{"content":"文档正文"}}]}\n\ndata:[DONE]\n\n';
    const response = await fetchChatWithTimeout(async () => new Response(new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode(text)); }, cancel,
    })), { timeoutMs: 1000 });
    const result = kind === 'tools' ? (await consumeOpenAiAgentToolCompletionStream(response)).content
        : await readAgentChatStream({ response, format: kind === 'responses' ? 'openai-responses' : 'openai', onDelta() {} });
    expect(result).toBe('文档正文');
    expect(cancel).toHaveBeenCalled();
});

it.each(['sse', 'json', 'responses'])('reports %s provider errors instead of displaying an empty reply', async format => {
    const data = format === 'responses' ? { type: 'response.failed', response: { error: { message: '额度不足' } } } : { error: { message: '额度不足' } };
    const response = new Response(format === 'json' ? JSON.stringify(data, null, 2) : `data: ${JSON.stringify(data)}\n\n`, { headers: { 'Content-Type': format === 'json' ? 'application/json' : 'text/event-stream' } });
    await expect(readAgentChatStream({ response, format: format === 'responses' ? 'openai-responses' : 'openai', onDelta() {} })).rejects.toThrow('额度不足');
});
