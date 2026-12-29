import { describe, expect, it } from 'vitest';
import { findPromptWebLinks } from '../promptWebLinks';

describe('Harness input URLs', () => {
    it('keeps URL parameters and balanced parentheses, excluding surrounding punctuation', () => {
        const text = '参考（https://github.com/nexu-io/open-design），还有 https://example.com/a_(b)?x=1&y=2#part。\nwww.example.com';
        const links = findPromptWebLinks(text);
        expect(links.map(link => link.text)).toEqual([
            'https://github.com/nexu-io/open-design', 'https://example.com/a_(b)?x=1&y=2#part', 'www.example.com',
        ]);
        expect(links[2].href).toBe('https://www.example.com/');
        for (const link of links) expect(text.slice(link.start, link.start + link.text.length)).toBe(link.text);
        expect(findPromptWebLinks('(https://example.com).')[0].text).toBe('https://example.com');
    });

    it('ignores incomplete URLs, credentials and non-web schemes', () => {
        expect(findPromptWebLinks('https:// javascript:alert(1) file:///C:/test ftp://example.com https://user:pass@example.com')).toEqual([]);
        expect(findPromptWebLinks('http://localhost:5173/测试')[0].href).toBe('http://localhost:5173/%E6%B5%8B%E8%AF%95');
    });
});
