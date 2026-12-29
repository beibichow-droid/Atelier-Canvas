import { describe, expect, it } from 'vitest';
import {
    findActiveSlashSkillRange,
    getSlashSkillQuery,
    removeActiveSlashSkillFromText,
} from '../skillSlashTrigger';

describe('skillSlashTrigger', () => {
    it('opens on a lone slash and keeps the typed keyword', () => {
        expect(getSlashSkillQuery('/', 1)).toBe('');
        expect(getSlashSkillQuery('帮我 /You', '帮我 /You'.length)).toBe('You');
        expect(findActiveSlashSkillRange('帮我 /You', '帮我 /You'.length)).toEqual({
            start: 3,
            end: '帮我 /You'.length,
        });
    });

    it('ignores urls, mid-word slashes and finished tokens', () => {
        expect(getSlashSkillQuery('https://x.com', 'https://x.com'.length)).toBeNull();
        expect(getSlashSkillQuery('foo/bar', 'foo/bar'.length)).toBeNull();
        expect(getSlashSkillQuery('已经结束 /foo 后面', '已经结束 /foo 后面'.length)).toBeNull();
    });

    it('strips only the active slash token', () => {
        const text = '帮我 /You';
        expect(removeActiveSlashSkillFromText(text, text.length)).toEqual({ text: '帮我 ', cursor: 3 });
    });
});
