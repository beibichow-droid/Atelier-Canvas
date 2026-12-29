import { describe, expect, it } from 'vitest';
import { localSkillCodeDrafts, partialCodeArguments, type LocalSkillCodeDraft } from '../localSkillCodeStream';
import { consumeOpenAiAgentToolCompletionStream } from '../chatCompletionStream';

describe('real streamed code drafts', () => {
    it('decodes incomplete JSON strings without interpreting code as arguments', () => {
        expect(partialCodeArguments('{"path":"src/a.ts","content":"const text = \\"path\\";\\n\\u4e2d\\u65')).toEqual({ path: 'src/a.ts', content: 'const text = "path";\n中' });
        expect(localSkillCodeDrafts([{ id: 'a', type: 'function', function: { name: 'run_command', arguments: '{"path":"a","content":"bad"}' } }], 0)).toEqual([]);
        expect(localSkillCodeDrafts([{ id: 'a', type: 'function', function: { name: 'edit_file', arguments: '{"path":"a.ts","old_string":"old","new_string":"new' } }], 2)[0]).toMatchObject({ id: '2-a', content: 'new' });
    });
    it.each(['chat', 'responses'])('exposes code before the %s stream closes and keeps its final call id', async protocol => {
        let controller!: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
        const encoder = new TextEncoder();
        const send = (data: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        const drafts: LocalSkillCodeDraft[] = [];
        const consuming = consumeOpenAiAgentToolCompletionStream(new Response(body), delta => drafts.push(...localSkillCodeDrafts(delta.toolCalls || [], 0)));
        if (protocol === 'chat') send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-a', type: 'function', function: { name: 'write_file', arguments: '{"path":"a.ts","content":"const a' } }] } }] });
        else {
            send({ type: 'response.output_item.added', output_index: 0, item: { id: 'fc-a', call_id: 'call-a', type: 'function_call', name: 'write_file', arguments: '' } });
            send({ type: 'response.function_call_arguments.delta', output_index: 0, item_id: 'fc-a', delta: '{"path":"a.ts","content":"const a' });
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(drafts.at(-1)).toMatchObject({ id: '0-call-a', path: 'a.ts', content: 'const a' });
        if (protocol === 'chat') send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ' = 1;"}' } }] } }] });
        else send({ type: 'response.function_call_arguments.delta', output_index: 0, item_id: 'fc-a', delta: ' = 1;"}' });
        controller.close();
        const result = await consuming;
        expect(drafts.at(-1)?.content).toBe('const a = 1;');
        expect(result.message.tool_calls).toMatchObject([{ id: 'call-a', function: { arguments: '{"path":"a.ts","content":"const a = 1;"}' } }]);
    });
});
