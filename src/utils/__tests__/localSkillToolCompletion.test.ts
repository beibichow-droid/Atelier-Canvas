import { describe, expect, it } from 'vitest';
import { consumeOpenAiAgentToolCompletionStream } from '../chatCompletionStream';

const stream = (events: object[]) => new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
const fn = { id: 'fc-write', call_id: 'call-write', type: 'function_call', name: 'write_file', arguments: '{"path":"pelican.html","content":"<html>动画</html>"}' };

describe('complete model tool arguments', () => {
    it('retains reasoning-only JSON messages with null content for diagnosis and recovery', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(new Response(JSON.stringify({ choices: [{ message: { content: null, reasoning_content: '准备写入文件' }, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } }));
        expect(result.reasoning).toBe('准备写入文件');
        expect(result.content).toBe('');
        expect(result.message.tool_calls ?? []).toHaveLength(0);
        expect(result.streamComplete).toBe(true);
    });
    it.each(['', 'data: [DONE]', 'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n'])('distinguishes bare EOF from a completed tool response: %s', async ending => {
        const chunk = { choices: [{ delta: { tool_calls: [{ index: 0, id: 'write', type: 'function', function: { name: 'write_file', arguments: '{"path":"a.html","content":"ok"}' } }] } }] };
        const result = await consumeOpenAiAgentToolCompletionStream(new Response(`data: ${JSON.stringify(chunk)}\n\n${ending}`, { headers: { 'Content-Type': 'text/event-stream' } }));
        expect(result.streamComplete).toBe(Boolean(ending));
        expect(result.message.tool_calls).toHaveLength(1);
    });
    it.each(['application/json', 'text/plain'])('accepts a whole JSON completion without SSE markers (%s)', async type => {
        const result = await consumeOpenAiAgentToolCompletionStream(new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '完整回复' } }] }), { headers: { 'Content-Type': type } }));
        expect(result.streamComplete).toBe(true);
        expect(result.content).toBe('完整回复');
    });
    it('retains a gateway full message using flat tool names and object input', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'flat', type: 'function', name: 'write_file', input: { path: 'a.html', content: '<html></html>' } }] } }] }), { headers: { 'Content-Type': 'application/json' } }));
        expect(result.message.tool_calls).toMatchObject([{ id: 'flat', function: { name: 'write_file', arguments: '{"path":"a.html","content":"<html></html>"}' } }]);
    });
    it('uses the authoritative Responses arguments.done payload', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { type: 'response.output_item.added', output_index: 0, item: { ...fn, arguments: '' } },
            { type: 'response.function_call_arguments.delta', output_index: 0, item_id: fn.id, delta: '{"path":' },
            { type: 'response.function_call_arguments.done', output_index: 0, item_id: fn.id, arguments: fn.arguments },
            { type: 'response.completed', response: { output: [fn], usage: { input_tokens: 11, output_tokens: 9 } } },
        ]));
        expect(result.message.tool_calls).toEqual([{ id: fn.call_id, type: 'function', function: { name: fn.name, arguments: fn.arguments } }]);
        expect(result.usage).toMatchObject({ inputTokens: 11, outputTokens: 9 });
    });
    it('fills a gateway tool placeholder from the completed response even after prose streamed', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { type: 'response.output_item.added', output_index: 1, item: { ...fn, arguments: '' } },
            { type: 'response.output_text.delta', delta: '开始编写动画。' },
            { type: 'response.completed', response: { output: [{ type: 'message', content: [{ type: 'output_text', text: '开始编写动画。' }] }, fn] } },
        ]));
        expect(result.content).toBe('开始编写动画。');
        expect(result.message.tool_calls).toEqual([{ id: fn.call_id, type: 'function', function: { name: fn.name, arguments: fn.arguments } }]);
    });
    it('keeps distinct gateway calls without indices and ignores repeated complete names', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { choices: [{ delta: { tool_calls: [{ id: 'a', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }, { id: 'b', function: { name: 'write_file', arguments: '{"path":"b.ts",' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ id: 'b', function: { name: 'write_file', arguments: '"content":"b"}' } }] } }] },
            { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        ]));
        expect(result.message.tool_calls).toMatchObject([
            { id: 'a', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } },
            { id: 'b', function: { name: 'write_file', arguments: '{"path":"b.ts","content":"b"}' } },
        ]);
    });
    it('keeps separate call IDs when a gateway reuses index zero', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { choices: [{ delta: { tool_calls: [{ index: 0, id: 'todo', function: { name: 'todo_write', arguments: '{"todos":[]}' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, id: 'result', function: { name: 'task_result', arguments: '{"status":' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"completed"}' } }] } }] },
            { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        ]));
        expect(result.message.tool_calls).toEqual([
            { id: 'todo', type: 'function', function: { name: 'todo_write', arguments: '{"todos":[]}' } },
            { id: 'result', type: 'function', function: { name: 'task_result', arguments: '{"status":"completed"}' } },
        ]);
    });
    it('routes interleaved indexed fragments without colliding with recovered calls', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }, { index: 0, id: 'b', function: { name: 'read_', arguments: '{"path":' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c', function: { name: 'glob', arguments: '{"pattern":' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'file', arguments: '"b.ts"}' } }, { index: 1, function: { arguments: '"*.ts"}' } }] } }] },
        ]));
        expect(result.message.tool_calls).toMatchObject([
            { id: 'a', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } },
            { id: 'b', function: { name: 'read_file', arguments: '{"path":"b.ts"}' } },
            { id: 'c', function: { name: 'glob', arguments: '{"pattern":"*.ts"}' } },
        ]);
    });
    it('keeps thought content separate from the final answer and preserves truncation', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { choices: [{ delta: { reasoning_content: 'planning the SVG', content: [{ type: 'thinking', text: 'Still thinking' }, { type: 'text', text: '已保存' }] } }] },
            { choices: [{ delta: {}, finish_reason: 'length' }], usage: { prompt_tokens: 10, completion_tokens: 20 } },
        ]));
        expect(result.content).toBe('已保存');
        expect(result.reasoning).toBe('planning the SVG\nStill thinking');
        expect(result.finishReason).toBe('length');
    });
    it('keeps a cumulative third-party reasoning snapshot without repeating earlier text', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { choices: [{ delta: { reasoning_content: '先看网页' } }] },
            { choices: [{ delta: { reasoning_content: '先看网页，再整理冠军记录' } }] },
            { choices: [{ delta: { thinking: '。核对来源。', content: '已整理' }, finish_reason: 'stop' }] },
        ]));
        expect(result.reasoning).toBe('先看网页，再整理冠军记录。核对来源。');
        expect(result.content).toBe('已整理');
    });
    it('repairs public reasoning from done snapshots without duplicating streamed text', async () => {
        const result = await consumeOpenAiAgentToolCompletionStream(stream([
            { type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 0, delta: '检查' },
            { type: 'response.reasoning_summary_text.done', output_index: 0, summary_index: 0, text: '检查代码' },
            { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', summary: [{ type: 'summary_text', text: '检查代码' }, { type: 'summary_text', text: '准备验证' }] } },
            { type: 'response.completed', response: { output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: '检查代码' }, { type: 'summary_text', text: '准备验证' }], encrypted_content: 'not-public' }, { type: 'message', content: [{ type: 'output_text', text: '已完成' }] }] } },
        ]));
        expect(result.reasoning).toBe('检查代码\n\n准备验证');
        expect(result.message.reasoning_content).toBe(result.reasoning);
        expect(result.content).toBe('已完成');
    });
    it.each(['response.completed', 'json'])('retains public summaries when a gateway only returns the %s snapshot', async mode => {
        const output = [{ type: 'reasoning', summary: [{ type: 'summary_text', text: '公开摘要' }], encrypted_content: 'never-display' }, { type: 'message', content: [{ type: 'output_text', text: '正文' }] }];
        const response = mode === 'json' ? new Response(JSON.stringify({ output }), { headers: { 'Content-Type': 'application/json' } }) : stream([{ type: mode, response: { output } }]);
        const result = await consumeOpenAiAgentToolCompletionStream(response);
        expect(result.reasoning).toBe('公开摘要');
        expect(result.content).toBe('正文');
        expect(JSON.stringify(result)).not.toContain('never-display');
    });
});
