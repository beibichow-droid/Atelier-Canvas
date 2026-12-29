import { expect, it } from 'vitest';
import { compactLocalSkillApiMessages, clipLocalSkillOutput, type LocalSkillApiMessage } from '../localSkillContext';

it('never separates tool calls from results and fits the requested budget', () => {
    const messages: LocalSkillApiMessage[] = [{ role: 'system', content: 'rules' }];
    for (let i = 0; i < 30; i++) messages.push(
        { role: 'user', content: `request ${i}` },
        { role: 'assistant', content: null, tool_calls: [{ id: String(i), function: { name: 'read_file', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: String(i), content: 'x'.repeat(6000) },
        { role: 'assistant', content: 'checked '.repeat(600) },
    );
    messages.push({ role: 'user', content: 'current request' });
    const packed = compactLocalSkillApiMessages(messages, 16000);
    expect(JSON.stringify(packed.messages).length).toBeLessThan(17000);
    const ids = new Set(packed.messages.flatMap(m => m.role === 'assistant' ? m.tool_calls?.map(c => c.id) || [] : []));
    const results = packed.messages.filter(m => m.role === 'tool');
    expect(results.every(m => m.role === 'tool' && ids.has(m.tool_call_id))).toBe(true);
    expect(results).toHaveLength(ids.size);
    expect(packed.messages[0]).toEqual(messages[0]);
    expect(packed.messages.at(-1)).toEqual(messages.at(-1));
});
it('keeps log tails and explicitly rejects an oversized current request', () => {
    expect(clipLocalSkillOutput('START' + 'x'.repeat(5000) + 'FAILURE', 200)).toMatch(/^START.*FAILURE$/s);
    expect(() => compactLocalSkillApiMessages([{ role: 'user', content: 'x'.repeat(1000) }], 100)).toThrow('预算');
});
it('counts replay reasoning in the budget and preserves the newest complete tool unit', () => {
    const assistant: LocalSkillApiMessage = { role: 'assistant', content: null, reasoning_content: 'reasoning'.repeat(100), tool_calls: [{ id: 'latest', function: { name: 'read_file', arguments: '{}' } }] };
    const messages: LocalSkillApiMessage[] = [{ role: 'user', content: 'current task' }, assistant, { role: 'tool', tool_call_id: 'latest', content: 'checked' }];
    expect(compactLocalSkillApiMessages(messages, 2000).messages).toContainEqual(assistant);
    expect(() => compactLocalSkillApiMessages(messages, 200)).toThrow('预算');
});

it('drops older viewed images instead of failing when only the current turn remains', () => {
    const image = { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,AAAA' } };
    const messages: LocalSkillApiMessage[] = [
        { role: 'system', content: 'rules' },
        { role: 'user', content: '整理这个文件夹的角色和道具' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'a', function: { name: 'view_image', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'a', content: 'ok' },
        { role: 'user', content: [{ type: 'text', text: '已查看 1' }, image, image, image] },
        { role: 'user', content: [{ type: 'text', text: '已查看 2' }, image, image, image, image] },
    ];
    const packed = compactLocalSkillApiMessages(messages, 12000, 'tokens');
    expect(packed.messages).toContainEqual(messages[1]);
    const images = packed.messages.flatMap(m => (m.role === 'user' && Array.isArray(m.content) ? m.content.filter(p => p.type === 'image_url') : []));
    expect(images.length).toBeLessThanOrEqual(2);
    expect(JSON.stringify(packed.messages)).toContain('省略了');
});
