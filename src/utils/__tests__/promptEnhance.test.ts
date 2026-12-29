import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
    decodeEnhanceOutput,
    encodeEnhancePayload,
    rememberTextNodeChatModel,
    readLastTextNodeChatModel,
    resolvePreferredTextNodeChatModelId,
    usesPlainTextPromptEnhance,
    validateEnhanceInput,
} from '../promptEnhance';
import { getLastUsedModel } from '../modelSettingsMemory';

describe('promptEnhance protocol', () => {
    it('encodes text plus image placeholders', () => {
        expect(JSON.parse(encodeEnhancePayload('一只猫', 2))).toEqual([
            { type: 'text', text: '一只猫' },
            { type: 'image', index: 0, kind: 'image' },
            { type: 'image', index: 1, kind: 'image' },
        ]);
    });

    it('decodes JSON array text and ignores placeholders', () => {
        const raw = '好的\n[{"type":"text","text":"橘猫坐姿"},{"type":"image","index":0}]\n';
        expect(decodeEnhanceOutput(raw, 'fallback')).toBe('橘猫坐姿');
    });

    it('degrades to plain text when JSON is missing', () => {
        expect(decodeEnhanceOutput('一只更具体的猫', 'fallback')).toBe('一只更具体的猫');
    });

    it('keeps DeepSeek official chat enhance as plain text', () => {
        expect(usesPlainTextPromptEnhance('chat')).toBe(true);
        expect(usesPlainTextPromptEnhance('text')).toBe(true);
        expect(usesPlainTextPromptEnhance('image')).toBe(false);
        expect(decodeEnhanceOutput('请结合附件，写一份更具体的需求说明。', '', 'chat')).toBe(
            '请结合附件，写一份更具体的需求说明。',
        );
        expect(
            decodeEnhanceOutput('[{"type":"text","text":"把需求写清楚"}]', '', 'chat'),
        ).toBe('把需求写清楚');
        expect(decodeEnhanceOutput('结合图一图二，写出更具体的结印打戏提示词。', '', 'text')).toBe(
            '结合图一图二，写出更具体的结印打戏提示词。',
        );
    });

    it('does not collapse chat/text bodies that merely mention a JSON array', () => {
        const raw =
            '结合图片写提示词。\n设计要求如下：\n1. 核心功能：以及角色外观\n示例：[{"type":"text","text":"不要只留下这段"}]';
        expect(decodeEnhanceOutput(raw, 'fallback', 'chat')).toBe(raw);
        expect(decodeEnhanceOutput(raw, 'fallback', 'text')).toBe(raw);
    });

    it('rejects empty or tiny input', () => {
        expect(validateEnhanceInput('')).toBeTruthy();
        expect(validateEnhanceInput('a')).toBeTruthy();
        expect(validateEnhanceInput('一只猫')).toBeNull();
    });
});

describe('text node chat model memory', () => {
    const storage = new Map<string, string>();

    beforeEach(() => {
        storage.clear();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => {
                storage.set(key, String(value));
            },
            removeItem: (key: string) => {
                storage.delete(key);
            },
            clear: () => storage.clear(),
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('remembers the last selected model and prefers it over the node default', () => {
        rememberTextNodeChatModel('gpt-5.5');
        expect(readLastTextNodeChatModel()).toBe('gpt-5.5');
        expect(getLastUsedModel('text-node')).toBe('gpt-5.5');
        expect(resolvePreferredTextNodeChatModelId('gemini-3.1-pro')).toBe('gpt-5.5');
    });

    it('falls back to the node model when nothing was remembered', () => {
        expect(resolvePreferredTextNodeChatModelId('claude-opus-4-8')).toBe('claude-opus-4-8');
        expect(resolvePreferredTextNodeChatModelId('')).toBe('');
    });
});
