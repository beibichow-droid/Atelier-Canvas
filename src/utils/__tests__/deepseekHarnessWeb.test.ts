import { describe, expect, it } from 'vitest';
import {
    buildDeepSeekHarnessWebRequest,
    buildDeepSeekLatestReminder,
    resolveDeepSeekToolUrl,
    shapeDeepSeekWebResult,
    withDeepSeekHarnessWebTools,
    withDeepSeekLatestReminder,
} from '../deepseekHarnessWeb';
import { supportsDeepSeekOfficialWebSearch } from '../deepseekAnthropicChat';

describe('DeepSeek harness web tools', () => {
    it('accepts the official channel even when the config id has no -official suffix', () => {
        expect(supportsDeepSeekOfficialWebSearch('deepseek-v4-flash', 'https://api.deepseek.com', 'deepseek-flash')).toBe(true);
        expect(supportsDeepSeekOfficialWebSearch('deepseek-flash-proxy', 'https://gateway.example.com', 'deepseek/deepseek-flash')).toBe(false);
        expect(supportsDeepSeekOfficialWebSearch('mimo-v2.6-pro-official', 'https://api.deepseek.com', 'mimo-v2.6-pro')).toBe(false);
    });

    it('replaces the Brave-backed tools with the DeepSeek ones', () => {
        const tools = withDeepSeekHarnessWebTools([
            { type: 'function' as const, function: { name: 'read_file', description: '', parameters: {} } },
            { type: 'function' as const, function: { name: 'web_search', description: 'Brave', parameters: {} } },
        ]);
        expect(tools.map(tool => tool.function.name)).toEqual(['read_file', 'web_search', 'web_fetch']);
        expect(tools.find(tool => tool.function.name === 'web_search')?.function.description).toContain('DeepSeek');
    });

    it('targets the standalone tool endpoints', () => {
        for (const base of ['https://api.deepseek.com', 'https://api.deepseek.com/', 'https://api.deepseek.com/v1', 'https://api.deepseek.com/anthropic']) {
            expect(resolveDeepSeekToolUrl(base, 'search')).toBe('https://api.deepseek.com/v1/tools/search');
        }
        expect(resolveDeepSeekToolUrl('https://api.deepseek.com', 'fetch')).toBe('https://api.deepseek.com/v1/tools/fetch');
    });

    it('validates and builds request bodies within API limits', () => {
        expect(buildDeepSeekHarnessWebRequest('web_search', { query: ' 今天的新闻 ', count: 99 })).toEqual({ tool: 'search', body: { query: '今天的新闻', count: 50, need_content: false } });
        expect(buildDeepSeekHarnessWebRequest('web_fetch', { url: 'https://example.com/a' })).toEqual({ tool: 'fetch', body: { url: 'https://example.com/a' } });
        expect(() => buildDeepSeekHarnessWebRequest('web_search', { query: ' ' })).toThrow();
        expect(() => buildDeepSeekHarnessWebRequest('web_search', { query: 'x'.repeat(129) })).toThrow();
        expect(() => buildDeepSeekHarnessWebRequest('web_fetch', { url: 'file:///etc/passwd' })).toThrow();
        expect(() => buildDeepSeekHarnessWebRequest('web_fetch', { url: 'https://u:p@example.com' })).toThrow();
    });

    it('keeps the fields the model needs and hides the key', () => {
        const search = shapeDeepSeekWebResult('web_search', { results: [
            { title: 'A', url: 'https://a.com', snippet: 's', summary: 'summary sk-1', content: '', site_name: 'Site', date: '2026-11-01T00:00:00Z', authority: 3, rerank_score: 2 },
        ] }, { query: 'q' }, 'sk-1');
        expect(search.results).toEqual([{ title: 'A', url: 'https://a.com', site: 'Site', date: '2026-11-01T00:00:00Z', authority: 3, excerpt: 'summary [已隐藏密钥]' }]);
        const page = shapeDeepSeekWebResult('web_fetch', { title: 'T', content: 'x'.repeat(1500) }, { url: 'https://a.com', max_chars: 1000 }, 'sk-1');
        expect(page).toMatchObject({ title: 'T', truncated: true, totalChars: 1500 });
        expect(String(page.content)).toHaveLength(1000);
    });
});

describe('DeepSeek latest_reminder', () => {
    const now = new Date(2026, 10, 13, 10);

    it('formats date, weekday, empty location, platform and language', () => {
        expect(buildDeepSeekLatestReminder(now)).toBe('2026-11-13,星期五,,App,中文');
    });

    it('goes directly before the first user message, once', () => {
        const messages = [
            { role: 'system', content: 'S' },
            { role: 'user', content: 'a' },
            { role: 'assistant', content: 'b' },
            { role: 'user', content: 'c' },
        ];
        const withReminder = withDeepSeekLatestReminder(messages, now);
        expect(withReminder.map(message => message.role)).toEqual(['system', 'latest_reminder', 'user', 'assistant', 'user']);
        expect(withDeepSeekLatestReminder(withReminder, now)).toBe(withReminder);
        expect(withDeepSeekLatestReminder([{ role: 'system', content: 'S' }], now)).toHaveLength(1);
    });
});
