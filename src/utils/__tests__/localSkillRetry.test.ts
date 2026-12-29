import { expect, it, vi } from 'vitest';
import { classifyLocalSkillModelFailure, localSkillModelError, retryLocalSkillModel } from '../localSkillRetry';

it('does not replay an upstream generation whose task status must be checked, even with HTTP 500', async () => {
    const message = 'Generation failed. Please check the task status before retrying.';
    for (const failure of [new Error(message), localSkillModelError(JSON.stringify({ error: { message } }), 500)]) {
        const run = vi.fn().mockRejectedValue(failure);
        await expect(retryLocalSkillModel(run)).rejects.toMatchObject({ code: 'UPSTREAM_GENERATION_FAILED', retryable: false });
        expect(run).toHaveBeenCalledOnce();
        const normalized = classifyLocalSkillModelFailure(failure);
        expect(normalized.message).toContain('先检查工作区及任务记录');
        expect(normalized.message).toContain(message);
        expect(normalized.message.match(/模型服务返回生成失败/g)).toHaveLength(1);
    }
});

it.each([
    '`temperature` is deprecated for this model.',
    'Your Grok CLI version (0.2.119) is outdated. Please update to version 1.0.13 or later via `grok update` or the installation documentation.',
])('does not retry a permanent gateway rejection even with HTTP 500: %s', async message => {
    const run = vi.fn().mockRejectedValue(localSkillModelError(JSON.stringify({ error: { message, code: 'upstream_error' } }), 500));
    await expect(retryLocalSkillModel(run)).rejects.toThrow(message);
    expect(run).toHaveBeenCalledOnce();
    if (message.includes('Grok')) await expect(run.mock.results[0].value).rejects.toThrow('API 服务端');
});

it('classifies permanent errors inside an SSE response without discarding provider details', async () => {
    const run = vi.fn().mockRejectedValue(new Error('Your Grok CLI version (0.2.119) is outdated.'));
    await expect(retryLocalSkillModel(run)).rejects.toThrow('请联系该提供商升级上游');
    expect(run).toHaveBeenCalledOnce();
});

it.each([402, 500])('stops retrying an insufficient balance response and keeps its request ID (HTTP %s)', async status => {
    const requestId = 'billing-request-123';
    const error = localSkillModelError(JSON.stringify({
        error: { message: `Insufficient Balance (request_id: ${requestId})`, code: 'upstream_error' },
    }), status);
    const run = vi.fn().mockRejectedValue(error);
    await expect(retryLocalSkillModel(run)).rejects.toMatchObject({
        code: 'INSUFFICIENT_BALANCE', retryable: false, requestId,
    });
    expect(run).toHaveBeenCalledOnce();
});

it('bounds transient retries and does not retry credential errors', async () => {
    vi.useFakeTimers();
    try {
        const run = vi.fn().mockRejectedValueOnce({ status: 503 }).mockResolvedValue('ok');
        const result = retryLocalSkillModel(run);
        await vi.runAllTimersAsync();
        await expect(result).resolves.toBe('ok');
        expect(run).toHaveBeenCalledTimes(2);
        const denied = vi.fn().mockRejectedValue({ status: 401 });
        await expect(retryLocalSkillModel(denied)).rejects.toMatchObject({ status: 401 });
        expect(denied).toHaveBeenCalledOnce();
        const controller = new AbortController();
        const busy = vi.fn().mockRejectedValue({ status: 429 });
        const waiting = retryLocalSkillModel(busy, controller.signal);
        const rejection = expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
        await Promise.resolve();
        controller.abort();
        await rejection;
        expect(busy).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
});

it('cancels empty-response recovery before sending another request', async () => {
    const controller = new AbortController();
    const error = Object.assign(new Error('No answer'), { code: 'EMPTY_RESPONSE' });
    const run = vi.fn().mockRejectedValue(error);
    const onRetry = vi.fn(() => controller.abort());
    await expect(retryLocalSkillModel(run, controller.signal, onRetry)).rejects.toMatchObject({ name: 'AbortError' });
    expect(onRetry).toHaveBeenCalledWith(error, 1, 500);
    expect(run).toHaveBeenCalledOnce();
});

it.each(['MODEL_TIMEOUT', 'MODEL_NETWORK_ERROR', 'INCOMPLETE_MODEL_STREAM', 'overloaded_error'])('retries recoverable %s only up to the fixed budget', async code => {
    vi.useFakeTimers();
    try {
        const run = vi.fn().mockRejectedValue(Object.assign(new Error('temporary'), { code }));
        const rejection = expect(retryLocalSkillModel(run)).rejects.toMatchObject({ code });
        await vi.runAllTimersAsync(); await rejection;
        expect(run).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
});
it('preserves Retry-After and request attribution across SSE failures', async () => {
    const { consumeOpenAiAgentToolCompletionStream } = await import('../chatCompletionStream');
    vi.useFakeTimers();
    try {
        const response = new Response('data: {"error":{"type":"overloaded_error","message":"Busy"}}\n\n', { headers: { 'Content-Type': 'text/event-stream', 'Retry-After': '2', 'X-Request-ID': 'upstream-123' } });
        const run = vi.fn().mockImplementationOnce(() => consumeOpenAiAgentToolCompletionStream(response)).mockResolvedValue('ok');
        const onRetry = vi.fn(); const result = retryLocalSkillModel(run, undefined, onRetry);
        await vi.advanceTimersByTimeAsync(1999); expect(run).toHaveBeenCalledOnce();
        expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ code: 'overloaded_error', requestId: 'upstream-123', phase: 'stream' }), 1, 2000);
        await vi.advanceTimersByTimeAsync(1); await expect(result).resolves.toBe('ok');
    } finally { vi.useRealTimers(); }
});
it('does not retry cancellation, output limits or malformed tool history', async () => {
    for (const failure of [new DOMException('cancel', 'AbortError'), Object.assign(new Error('output limit'), { code: 'MODEL_OUTPUT_LIMIT', retryable: false }), localSkillModelError('{"error":{"type":"invalid_request_error","message":"unexpected tool_use_id"}}', 500)]) {
        const run = vi.fn().mockRejectedValue(failure);
        await expect(retryLocalSkillModel(run)).rejects.toThrow(); expect(run).toHaveBeenCalledOnce();
    }
});
