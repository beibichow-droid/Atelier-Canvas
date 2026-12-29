import { describe, expect, it } from 'vitest';
import {
    resolveComposerChatModel,
    resolveSessionUsedChatModelId,
} from '../chatSessionModel';
import type { ChatSession } from '../../types';

function session(partial: Partial<ChatSession>): ChatSession {
    return {
        id: 's',
        title: '海报',
        messages: [],
        mode: 'agent',
        ...partial,
    };
}

describe('resolveSessionUsedChatModelId', () => {
    it('keeps the official model that started the thread when a newer official model was added later', () => {
        const used = resolveSessionUsedChatModelId(session({
            chatModelId: 'mimo-v2.6-flash-official',
            messages: [
                { id: 'u1', role: 'user', content: '帮我设计一个海报' },
                { id: 'a1', role: 'assistant', content: '方案', modelId: 'deepseek-v4-flash-official' },
                { id: 'a2', role: 'assistant', content: '中断', modelId: 'mimo-v2.6-flash-official' },
            ],
        }));
        expect(used).toBe('deepseek-v4-flash-official');
    });

    it('uses the remembered id on a windowed shell that has no messages in memory', () => {
        expect(resolveSessionUsedChatModelId(session({
            chatModelId: 'deepseek-v4-pro-official',
            messages: [],
        }))).toBe('deepseek-v4-pro-official');
    });
});

describe('resolveComposerChatModel', () => {
    it('uses the latest explicit choice in an ongoing Skill chat and preserves its used model until the next send', () => {
        const active = session({ mode: 'skill', chatModelId: 'gemini-3.8-flash',
            messages: [{ id: 'a', role: 'assistant', content: '商品卖点', modelId: 'gemini-3.8-flash' }] });
        expect(resolveComposerChatModel('default', active, 'gemini-3.7-flash')).toBe('gemini-3.7-flash');
        expect(resolveComposerChatModel('default', active, 'gemini-3.6-flash')).toBe('gemini-3.6-flash');
        expect(resolveComposerChatModel('default', active)).toBe('gemini-3.8-flash');
        expect(resolveSessionUsedChatModelId(active)).toBe('gemini-3.8-flash');
    });

    it('shows the conversation model instead of the newly selected official model', () => {
        expect(resolveComposerChatModel('mimo-v2.6-flash-official', session({
            messages: [
                { id: 'a1', role: 'assistant', content: '已开始', modelId: 'deepseek-v4-flash-official' },
            ],
        }), 'gemini-3.7-flash')).toBe('deepseek-v4-flash-official');
    });

    it('keeps the global choice on an empty new chat', () => {
        expect(resolveComposerChatModel('mimo-v2.6-flash-official', session({
            messages: [],
        }))).toBe('mimo-v2.6-flash-official');
    });
});
