import { describe, expect, it } from 'vitest';
import {
    CHAT_THINKING_PHASES,
    chatThinkingElapsedText,
    chatThinkingPhaseLabel,
    formatChatThinkingElapsed,
    resolveChatPendingLabel,
} from '../chatThinkingMotion';

describe('Chat 思考动画文案与计时', () => {
    it('formats elapsed like qiaodomayi (omit zero seconds)', () => {
        expect(formatChatThinkingElapsed(0)).toBe('0s');
        expect(formatChatThinkingElapsed(12)).toBe('12s');
        expect(formatChatThinkingElapsed(59.9)).toBe('59s');
        expect(formatChatThinkingElapsed(60)).toBe('1m');
        expect(formatChatThinkingElapsed(65)).toBe('1m5s');
        expect(formatChatThinkingElapsed(3600)).toBe('60m');
    });

    it('hides elapsed until the 5s threshold', () => {
        expect(chatThinkingElapsedText(4)).toBe('');
        expect(chatThinkingElapsedText(5)).toBe('5s');
        expect(chatThinkingElapsedText(61)).toBe('1m1s');
    });

    it('keeps canvas-aware pending copy for agent / local-skill', () => {
        expect(resolveChatPendingLabel('agent', 'composing')).toBe('理解任务意图与画布上下文…');
        expect(resolveChatPendingLabel('local-skill', 'working')).toBe('正在阅读本地 Skill…');
        expect(resolveChatPendingLabel('chat', 'composing')).toBe('整理中…');
        expect(CHAT_THINKING_PHASES.map(chatThinkingPhaseLabel)).toEqual([
            '思考中…',
            '处理中…',
            '运行中…',
            '整理中…',
        ]);
    });
});
