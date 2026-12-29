import { describe, expect, it } from 'vitest';
import {
    findActiveAtMentionRange,
    isBareAtMentionTrigger,
    removeActiveAtMentionFromText,
} from '../atMentionText';

describe('findActiveAtMentionRange', () => {
    it('finds a lone @ at the end of text', () => {
        const text = 'hello @';
        expect(findActiveAtMentionRange(text, text.length)).toEqual({ start: 6, end: 7 });
        expect(isBareAtMentionTrigger(text, text.length)).toBe(true);
    });

    it('opens when @ is inserted in the middle of CJK text', () => {
        const text = '符合人物@站位关系';
        const cursor = '符合人物@'.length;
        expect(findActiveAtMentionRange(text, cursor)).toEqual({ start: 4, end: cursor });
        expect(isBareAtMentionTrigger(text, cursor)).toBe(true);
        expect(text.slice(4, cursor)).toBe('@');
    });

    it('does not swallow characters after the caret as part of the token', () => {
        const text = '符合人物@站位关系';
        const cursor = '符合人物@'.length;
        const range = findActiveAtMentionRange(text, cursor);
        expect(range).not.toBeNull();
        expect(text.slice(range!.start, range!.end)).toBe('@');
    });

    it('closes the trigger after typing more characters after @', () => {
        const text = '符合人物@x站位';
        const cursor = '符合人物@x'.length;
        expect(isBareAtMentionTrigger(text, cursor)).toBe(false);
        expect(findActiveAtMentionRange(text, cursor)).toEqual({
            start: 4,
            end: cursor,
        });
    });

    it('returns null when the caret is after whitespace', () => {
        expect(findActiveAtMentionRange('hello @ world', 'hello @ '.length)).toBeNull();
        expect(isBareAtMentionTrigger('hello @ world', 'hello @ '.length)).toBe(false);
    });
});

describe('removeActiveAtMentionFromText', () => {
    it('removes only the @ before the caret and keeps following text', () => {
        const text = '符合人物@站位关系';
        const cursor = '符合人物@'.length;
        expect(removeActiveAtMentionFromText(text, cursor)).toEqual({
            text: '符合人物站位关系',
            cursor: 4,
        });
    });
});
