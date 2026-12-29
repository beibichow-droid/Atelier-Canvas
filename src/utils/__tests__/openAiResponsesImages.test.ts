import { expect, it } from 'vitest';
import { buildResponsesBody, convertAgentMessagesToResponsesInput } from '../webSearchChat';

it('references uploaded official images by file ID after a Harness view_image tool round', () => {
    const input = convertAgentMessagesToResponsesInput([
        { role: 'user', content: '查看参考图' },
        { role: 'assistant', tool_calls: [{ id: 'call_view', function: { name: 'view_image', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'call_view', content: '已读取参考图' },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://api.openai.com/v1/files/file-reference_123/content', detail: 'high' } }] },
    ]);
    const original = JSON.stringify(input);
    const body = buildResponsesBody({ modelName: 'gpt-6-luna', baseUrl: 'https://api.openai.com', input, stream: true });
    expect(body.input).toEqual([
        input[0], input[1], input[2],
        { role: 'user', content: [{ type: 'input_image', file_id: 'file-reference_123', detail: 'high' }] },
    ]);
    expect(JSON.stringify(input)).toBe(original);
    expect(body.stream).toBe(true);
});

it('preserves public OSS, inline data, existing file IDs and third-party gateway requests', () => {
    const input = [{ role: 'user', content: [
        { type: 'input_image', image_url: 'https://assets.example.com/reference.jpg' },
        { type: 'input_image', image_url: 'data:image/png;base64,cGl4ZWw=' },
        { type: 'input_image', file_id: 'file-existing' },
        { type: 'input_image', image_url: 'https://other.example.com/v1/files/file-thirdparty/content' },
        { type: 'input_image', image_url: 'https://api.openai.com.evil.example/v1/files/file-evil/content' },
    ] }];
    expect(buildResponsesBody({ modelName: 'gpt-6-luna', baseUrl: 'https://api.openai.com', input }).input).toEqual(input);
    const uploaded = [{ role: 'user', content: [{ type: 'input_image', image_url: 'https://api.openai.com/v1/files/file-reference/content' }] }];
    expect(buildResponsesBody({ modelName: 'other', baseUrl: 'https://gateway.example.com', input: uploaded }).input).toEqual(uploaded);
});
