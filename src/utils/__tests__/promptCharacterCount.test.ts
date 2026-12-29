import { describe, expect, it } from 'vitest';
import { countPromptCharacters } from '../promptCharacterCount';

describe('countPromptCharacters', () => {
    it.each([
        ['', 0],
        ['你好abc😀', 6],
        [' a\r\nb\n\u200b', 3],
        ['@1@图片2@视频3@音频4@img5画面', 2],
        ['@草稿，hello@example.com', 21],
        ['前<point>100 200</point><bbox>1 2 3 4</bbox>后', 2],
        ['前{{magic_item:{"_markId":"a","label_name":"人物"}}}后', 2],
        ['a'.repeat(5000), 5000],
    ])('counts text without counting editor chips, case %#', (prompt, expected) => {
        expect(countPromptCharacters(prompt)).toBe(expected);
    });
});
