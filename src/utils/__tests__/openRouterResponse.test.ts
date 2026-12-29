import { expect, it } from 'vitest';
import { consumeOpenAiAgentToolCompletionStream, readAgentToolUsage } from '../chatCompletionStream';
import { readAgentChatStream } from '../agentChatStream';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from '../openRouterResponse';

const usage = { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200,
    prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 },
    completion_tokens_details: { reasoning_tokens: 50 }, cost: 0.00123, server_tool_use: { web_search_requests: 1 } };
const annotation = { type: 'url_citation', url_citation: { url: 'https://example.com/source', title: '来源' } };
const sse = (events: unknown[]) => new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });

it('reads actual provider cache/write/reasoning/cost/search fields, distinguishing missing from zero cache', () => {
    expect(readAgentToolUsage({ usage })).toEqual({ inputTokens: 1000, outputTokens: 200, cachedInputTokens: 800, cacheWriteTokens: 100,
        cacheReported: true, reasoningOutputTokens: 50, cost: 0.00123, webSearchRequests: 1 });
    expect(readAgentToolUsage({ usage: { prompt_tokens: 10, completion_tokens: 5 } })).toMatchObject({ cacheReported: false, cachedInputTokens: 0 });
    expect(readAgentToolUsage({ usage: { prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 0 } } })).toMatchObject({ cacheReported: true, cachedInputTokens: 0 });
    expect(readAgentToolUsage({ usage: { prompt_tokens: 10, cost: -1 } })?.cost).toBeUndefined();
});

it('collects usage after the content/finish chunk and retains source annotations in shared chat streaming', async () => {
    let info: OpenRouterReplyInfo | undefined;
    const result = await readAgentChatStream({ response: sse([
        { choices: [{ delta: { content: '答复' }, finish_reason: 'stop' }] },
        { choices: [{ delta: { annotations: [annotation] } }], usage },
    ]), format: 'openai', onDelta: () => {}, onOpenRouterInfo: next => { info = next; } });
    expect(result).toBe('答复');
    expect(info?.usage).toMatchObject({ cachedInputTokens: 800, cacheWriteTokens: 100, cost: 0.00123 });
    expect(info?.sources).toEqual([{ url: 'https://example.com/source', title: '来源' }]);
});

it('deduplicates annotations, ignores unsafe links and avoids updates on plain text deltas', () => {
    const first = mergeOpenRouterReplyInfo(undefined, { choices: [{ message: { annotations: [annotation, annotation,
        { type: 'url_citation', url_citation: { url: 'javascript:alert(1)' } }] } }], usage });
    expect(first?.sources).toHaveLength(1);
    expect(mergeOpenRouterReplyInfo(first, { choices: [{ delta: { content: 'more' } }] })).toBe(first);
    expect(mergeOpenRouterReplyInfo(first, { choices: [{ delta: { annotations: [annotation] } }], usage })).toBe(first);
});

it.each(['stream', 'json'])('retains structured reasoning and citations for a following tool turn (%s)', async mode => {
    const detail = { type: 'reasoning.encrypted', id: 'r1', index: 0, format: 'google-gemini-v1', data: 'opaque-signature' };
    const tool = { index: 0, id: 'call1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } };
    const response = mode === 'json'
        ? new Response(JSON.stringify({ choices: [{ message: { content: null, reasoning_details: [detail], annotations: [annotation], tool_calls: [tool] }, finish_reason: 'tool_calls' }], usage }), { headers: { 'Content-Type': 'application/json' } })
        : sse([
            { choices: [{ delta: { reasoning_details: [{ ...detail, data: 'opaque-' }] } }] },
            { choices: [{ delta: { reasoning_details: [{ type: detail.type, index: 0, data: 'signature' }], tool_calls: [tool] } }] },
            { choices: [{ delta: { annotations: [annotation] }, finish_reason: 'tool_calls' }] },
            { choices: [], usage },
        ]);
    const result = await consumeOpenAiAgentToolCompletionStream(response);
    expect(result.message.reasoning_details).toEqual([detail]);
    expect(result.message.annotations).toEqual([annotation]);
    expect(result.message.tool_calls).toHaveLength(1);
    expect(result.content).toBe('');
    expect(result.reasoning).not.toContain('opaque');
    expect(result.usage?.cachedInputTokens).toBe(800);
});

it('preserves streamed Claude thinking signatures for the next tool round', async () => {
    const result = await consumeOpenAiAgentToolCompletionStream(sse([
        { choices: [{ delta: { reasoning_details: [{ type: 'reasoning.text', index: 0, text: '公开', signature: 'sig-' }] } }] },
        { choices: [{ delta: { reasoning_details: [{ type: 'reasoning.text', index: 0, text: '摘要', signature: 'tail' }] } }] },
    ]));
    expect(result.message.reasoning_details).toEqual([{ type: 'reasoning.text', index: 0, text: '公开摘要', signature: 'sig-tail' }]);
    expect(result.reasoning).toBe('公开摘要');
    expect(result.content).toBe('');
    expect(JSON.stringify(result.reasoning)).not.toContain('sig-');
});
