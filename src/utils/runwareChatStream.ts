type Json = Record<string, any>;

/** Translate native SSE; preserve compatible Chat events and prevent replay after a partial stream. */
export function runwareChatStream(response: Response, model: string, responses: boolean, compatible?: { requestId: string; lookup: string }): Response {
    if (!response.body) throw new Error('Runware 返回了空流式响应');
    const reader = response.body.getReader(), decoder = new TextDecoder(), encoder = new TextEncoder();
    let buffer = '', id = compatible?.requestId || response.headers.get('x-runware-task-id') || '', text = '', finish: string | null = null, ended = false;
    let usage: Json | undefined;
    const calls: Json[] = [];
    const failure = (message: string) => Object.assign(new Error(`${message}${compatible?.lookup || (id ? `，请查询原任务 ${id}` : '')}；未自动重发`), { retryable: false, requestId: id });
    const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
            const emit = (data: Json | string) => controller.enqueue(encoder.encode(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`));
            const line = (raw: string) => {
                if (!raw.startsWith('data:') || ended) return;
                const data = raw.slice(5).trim();
                if (!data) return;
                if (data === '[DONE]') {
                    if (!compatible && !finish) throw failure('Runware 流式响应缺少结束状态');
                    if (responses) emit({ type: finish === 'length' ? 'response.incomplete' : 'response.completed', response: {
                        id, status: finish === 'length' ? 'incomplete' : 'completed',
                        ...(finish === 'length' ? { incomplete_details: { reason: 'max_output_tokens' } } : {}),
                        output: [...(text ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] : []), ...calls],
                        ...(usage ? { usage: { input_tokens: usage.promptTokens, output_tokens: usage.completionTokens, total_tokens: usage.totalTokens } } : {}),
                    } });
                    emit('[DONE]');
                    ended = true;
                    return;
                }
                const row = JSON.parse(data);
                id = row.taskUUID || id;
                if (row.errors?.length || row.error) throw failure(row.errors?.[0]?.message || row.error?.message || 'Runware 流式生成失败');
                if (compatible) { emit(row); return; }
                const delta: Json = {};
                if (typeof row.delta?.text === 'string') { delta.content = row.delta.text; text += row.delta.text; }
                if (typeof row.delta?.reasoningContent === 'string') delta.reasoning_content = row.delta.reasoningContent;
                if (row.tools?.length) delta.tool_calls = row.tools.map((tool: Json) => {
                    const call = { type: 'function_call', call_id: tool.id, name: tool.name, arguments: typeof tool.input === 'string' ? tool.input : JSON.stringify(tool.input || {}) };
                    const index = calls.length; calls.push(call);
                    if (responses) emit({ type: 'response.output_item.done', output_index: index + 1, item: call });
                    return { index, id: tool.id, type: 'function', function: { name: call.name, arguments: call.arguments } };
                });
                if (row.finishReason) finish = row.finishReason === 'tool_use' ? 'tool_calls' : row.finishReason;
                if (row.usage) usage = row.usage;
                if (responses) {
                    if (delta.content) emit({ type: 'response.output_text.delta', output_index: 0, delta: delta.content });
                    if (delta.reasoning_content) emit({ type: 'response.reasoning_summary_text.delta', output_index: 0, summary_index: 0, delta: delta.reasoning_content });
                } else emit({ id, model, choices: [{ index: 0, delta, finish_reason: row.finishReason ? finish : null }],
                    ...(row.usage ? { usage: { prompt_tokens: usage!.promptTokens, completion_tokens: usage!.completionTokens, total_tokens: usage!.totalTokens } } : {}),
                });
            };
            try {
                const { value, done } = await reader.read();
                buffer += decoder.decode(value, { stream: !done });
                const lines = buffer.split(/\r?\n/); buffer = lines.pop() || '';
                for (const raw of lines) line(raw);
                if (done && buffer) { line(buffer); buffer = ''; }
                if (ended) {
                    controller.close();
                    void reader.cancel().catch(() => {});
                } else if (done) throw failure('Runware 流式连接提前结束，生成状态尚未确认');
            } catch (error) {
                controller.error(error instanceof Error && (error.name === 'AbortError' || 'retryable' in error) ? error : failure(error instanceof Error ? error.message : String(error)));
                void reader.cancel().catch(() => {});
            }
        },
        cancel(reason) { return reader.cancel(reason); },
    });
    const headers = new Headers(response.headers);
    headers.set('Content-Type', 'text/event-stream');
    headers.delete('Content-Length');
    headers.delete('Content-Encoding');
    return new Response(body, { headers });
}
