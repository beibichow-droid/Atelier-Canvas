import { describe, expect, it, vi } from 'vitest';
import { readAgentChatStream } from '../agentChatStream';

function sseResponse(events: string[]): Response {
    const body = events.map((event) => `data: ${event}`).join('\n') + '\n';
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

describe('readAgentChatStream empty OpenAI chunks', () => {
    it('does not treat empty delta.content as a parse failure', async () => {
        const chunk = JSON.stringify({
            id: 'chatcmpl-empty',
            object: 'chat.completion.chunk',
            choices: [{ delta: { content: '', role: 'assistant' }, finish_reason: null, index: 0 }],
        });
        const done = JSON.stringify({
            id: 'chatcmpl-empty',
            object: 'chat.completion.chunk',
            choices: [{ delta: {}, finish_reason: 'stop', index: 0 }],
        });
        let meta: { parsedEventCount: number; hadReasoningDelta: boolean } | undefined;
        const text = await readAgentChatStream({
            response: sseResponse([chunk, done, '[DONE]']),
            format: 'openai',
            onDelta: () => undefined,
            logPrefix: '[test]',
            onComplete: (value) => {
                meta = value;
            },
        });
        expect(text).toBe('');
        expect(meta?.parsedEventCount).toBeGreaterThan(0);
        expect(meta?.hadReasoningDelta).toBe(false);
    });

    it('picks up output_text when content is an empty string', async () => {
        const chunk = JSON.stringify({
            choices: [{ delta: { content: '', output_text: '从备用字段取出的正文' } }],
        });
        const text = await readAgentChatStream({
            response: sseResponse([chunk, '[DONE]']),
            format: 'openai',
            onDelta: () => undefined,
            logPrefix: '[test]',
        });
        expect(text).toBe('从备用字段取出的正文');
    });
});

describe('readAgentChatStream truncation', () => {
    it('treats finish_reason=max_tokens as truncated', async () => {
        const chunk = JSON.stringify({
            choices: [{ delta: { content: '结合图片写提示词' }, finish_reason: null, index: 0 }],
        });
        const done = JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'max_tokens', index: 0 }],
        });
        const onTruncated = vi.fn();
        let meta: { finishReason?: string } | undefined;
        const text = await readAgentChatStream({
            response: sseResponse([chunk, done, '[DONE]']),
            format: 'openai',
            onDelta: () => undefined,
            onTruncated,
            logPrefix: '[test]',
            onComplete: (value) => {
                meta = value;
            },
        });
        expect(text).toBe('结合图片写提示词');
        expect(onTruncated).toHaveBeenCalledWith(true);
        expect(meta?.finishReason).toBe('max_tokens');
    });
});

describe('readAgentChatStream reasoning-only', () => {
    it('streams provider reasoning separately from structured scene output', async () => {
        const reasoning = vi.fn();
        const body = await readAgentChatStream({
            response: sseResponse([
                JSON.stringify({ choices: [{ delta: { reasoning_content: '先布置主体。' } }] }),
                JSON.stringify({ choices: [{ delta: { reasoning_content: '再规划环绕。' } }] }),
                JSON.stringify({ choices: [{ delta: { content: '{"cameraPlans":[]}' } }] }), '[DONE]',
            ]), format: 'openai', onDelta: () => undefined, onReasoningText: reasoning,
        });
        expect(reasoning).toHaveBeenLastCalledWith('先布置主体。再规划环绕。');
        expect(body).toBe('{"cameraPlans":[]}');
    });
    it('keeps Gemini thought parts out of scene JSON', async () => {
        const reasoning = vi.fn();
        const body = await readAgentChatStream({ response: sseResponse([
            JSON.stringify({ candidates: [{ content: { parts: [{ thought: true, text: '规划场景' }, { text: '{"objects":[]}' }] } }] }),
        ]), format: 'gemini-official', onDelta: () => undefined, onReasoningText: reasoning });
        expect(reasoning).toHaveBeenCalledWith('规划场景');
        expect(body).toBe('{"objects":[]}');
    });
    it('reports reasoning from buffered JSON responses too', async () => {
        const reasoning = vi.fn();
        const body = await readAgentChatStream({ response: new Response(JSON.stringify({ choices: [{ message: { reasoning_content: '已完成规划', content: '{}' } }] }), { headers: { 'Content-Type': 'application/json' } }),
            format: 'openai', onDelta: () => undefined, onReasoningText: reasoning });
        expect(reasoning).toHaveBeenCalledWith('已完成规划');
        expect(body).toBe('{}');
    });
    it('keeps visible body empty when the gateway only sent thinking fields', async () => {
        const thinking = JSON.stringify({
            choices: [{ delta: { reasoning_content: '先想镜头节奏', content: '' }, finish_reason: null, index: 0 }],
        });
        const done = JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'stop', index: 0 }],
        });
        const deltas: string[] = [];
        const onReasoning = vi.fn();
        const text = await readAgentChatStream({
            response: sseResponse([thinking, done, '[DONE]']),
            format: 'openai',
            onDelta: (value) => deltas.push(value),
            onReasoning,
            logPrefix: '[test]',
        });
        expect(text).toBe('');
        expect(deltas).toEqual([]);
        expect(onReasoning).toHaveBeenCalledOnce();
    });
});
