import { expect, it } from 'vitest';
import { assertHarnessMediaInput, assertHarnessMessageMedia, harnessInputBudget, estimateHarnessMessageTokens } from '../harnessModelCapabilities';
import { compactLocalSkillApiMessages, type LocalSkillApiMessage } from '../localSkillContext';
import { validateCustomModel } from '../../config/customModelTemplates';
it('checks explicit image/video declarations without guessing unknown models', () => {
    expect(() => assertHarnessMediaInput(undefined, { images: true, videos: true })).not.toThrow();
    expect(() => assertHarnessMediaInput({ images: false, videos: true }, { videos: true })).not.toThrow();
    expect(() => assertHarnessMediaInput({ images: false }, { images: true })).toThrow('不支持图片');
    expect(() => assertHarnessMessageMedia({ videos: false }, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:video/mp4;base64,VIDEO' } }] }])).toThrow('不支持视频');
    expect(() => assertHarnessMessageMedia({ images: false }, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://oss.test/image.png' } }] }])).toThrow('不支持图片');
    const model = { id: 'media', provider: 'Media', isCustom: true, modelName: 'unknown', templateId: 'gemini-3.1-pro', type: 'Chat' as const, key: '', url: 'https://example.com', chatCapabilities: { images: true, videos: false } };
    expect(validateCustomModel(model)).toBeNull();
    expect(validateCustomModel({ ...model, chatCapabilities: { images: 'yes' as unknown as boolean } })).toContain('必须为是或否');
});
it('reserves output and tools from each channel-specific window', () => {
    const tools = [{ description: 'read files' }];
    expect(harnessInputBudget({ contextWindow: 32000, maxOutputTokens: 8192 }, 16384, tools)).toBeLessThan(24000);
    expect(harnessInputBudget({ contextWindow: 128000, maxOutputTokens: 8192 }, 16384, tools)).toBeGreaterThan(100000);
    expect(harnessInputBudget(undefined, 8192, tools)).toBeUndefined();
    expect(() => harnessInputBudget({ contextWindow: 4096, maxOutputTokens: 8192 }, undefined, tools)).toThrow('窗口不足');
});
it('budgets multilingual histories in tokens and keeps latest complete tool results', () => {
    const messages: LocalSkillApiMessage[] = [{ role: 'system', content: '项目规则' }];
    for (let i = 0; i < 18; i++) messages.push({ role: 'user', content: `读取 ${i}` }, { role: 'assistant', content: null, tool_calls: [{ id: String(i), function: { name: 'read_file', arguments: '{}' } }] }, { role: 'tool', tool_call_id: String(i), content: '错误和文件名需要保留。'.repeat(300) });
    const packed = compactLocalSkillApiMessages(messages, 15000, 'tokens');
    expect(estimateHarnessMessageTokens(packed.messages)).toBeLessThanOrEqual(15000);
    expect(packed.messages.at(-1)).toEqual(messages.at(-1));
    const calls = new Set(packed.messages.flatMap(m => m.role === 'assistant' ? m.tool_calls?.map(c => c.id) || [] : []));
    expect(packed.messages.filter(m => m.role === 'tool').every(m => m.role === 'tool' && calls.has(m.tool_call_id))).toBe(true);
});
it('validates impossible output allocations before saving a model', () => {
    expect(validateCustomModel({ id: 'x', isCustom: true, provider: 'Test', modelName: 'third-party', type: 'Chat', key: '', url: 'https://example.com', chatCapabilities: { contextWindow: 8192, maxOutputTokens: 8192 } })).toMatch('输出额度');
});
