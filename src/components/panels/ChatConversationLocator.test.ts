import { expect, it } from 'vitest';
import { buildChatQueryLocatorItems } from './ChatConversationLocator';

it('indexes user turns with the matching reply, preserving message positions and attachment fallbacks', () => {
    const items = buildChatQueryLocatorItems([
        { id: 'u1', role: 'user', content: '**第一个问题**' },
        { id: 'a1', role: 'assistant', content: '## 第一条回复' },
        { id: 'u2', role: 'user', content: '', files: [{}] },
        { id: 'u3', role: 'user', content: '第三个问题' },
        { id: 'a3', role: 'assistant', content: '' },
    ], true);
    expect(items).toEqual([
        { id: 'u1', messageIndex: 0, query: '第一个问题', responsePreview: '第一条回复' },
        { id: 'u2', messageIndex: 2, query: '发送了 1 个附件', responsePreview: '等待回复' },
        { id: 'u3', messageIndex: 3, query: '第三个问题', responsePreview: '正在回复…' },
    ]);
});

it('supports both canvas reasoning and home Local Skill status without changing reply order', () => {
    expect(buildChatQueryLocatorItems([
        { id: 'u', role: 'user', content: '分析项目' },
        { id: 'a', role: 'assistant', content: '', statusDetail: '正在读取文件' },
    ])[0].responsePreview).toBe('正在读取文件');
    expect(buildChatQueryLocatorItems([])).toEqual([]);
});
