import { expect, it } from 'vitest';
import { activeBotMention, botMentionParts } from './StudioBotMentionInput';
import { BOT_DEFAULTS } from './studioBots';

it('opens inline and repeated mentions but closes after a completed recipient or normal prose', () => {
    for (const text of ['@', '文字后@', '@总管 我全额请问请问额@', '首行\n下一行@']) expect(activeBotMention(text, text.length, BOT_DEFAULTS)?.query).toBe('');
    for (const text of ['@总管 ', '@总管 我全额请问请问额', '正文没有提及', '@不是成员']) expect(activeBotMention(text, text.length, BOT_DEFAULTS)).toBeNull();
    expect(activeBotMention('前文@UI 设', 8, BOT_DEFAULTS)?.query).toBe('UI 设');
    expect(activeBotMention('前文@生图后文', 5, BOT_DEFAULTS)).toEqual({ start: 2, end: 5, query: '生图' });
});

it('keeps plain text and exact recipient identity across inline chips, spaces, punctuation and multiple mentions', () => {
    const text = '请@总管 安排@UI 设计师，随后@生图师 做图';
    const parts = botMentionParts(text, BOT_DEFAULTS);
    expect(parts.map(part => part.text).join('')).toBe(text);
    expect(parts.flatMap(part => part.bot?.id || [])).toEqual(['chief', 'ui', 'image']);
    expect(botMentionParts('@总管家的猫', BOT_DEFAULTS).some(part => part.bot)).toBe(false);
});
