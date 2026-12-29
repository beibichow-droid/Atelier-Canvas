import { describe, expect, it } from 'vitest';
import { isBlankWorkspaceBrowserUrl, looksLikeUrl, normalizeWorkspaceBrowserInput } from './workspaceBrowserUrl';

describe('workspaceBrowserUrl', () => {
    it('treats keywords as Bing search', () => {
        expect(normalizeWorkspaceBrowserInput('分镜参考')).toEqual({
            url: 'https://www.bing.com/search?q=%E5%88%86%E9%95%9C%E5%8F%82%E8%80%83',
            kind: 'search',
        });
    });

    it('fills https for bare domains', () => {
        expect(looksLikeUrl('zcool.com.cn')).toBe(true);
        expect(normalizeWorkspaceBrowserInput('zcool.com.cn')).toEqual({
            url: 'https://zcool.com.cn',
            kind: 'url',
        });
    });

    it('keeps explicit protocols', () => {
        expect(normalizeWorkspaceBrowserInput('https://huaban.com/')).toEqual({
            url: 'https://huaban.com/',
            kind: 'url',
        });
    });

    it('does not treat about:blank as a navigable tab url', () => {
        expect(isBlankWorkspaceBrowserUrl('about:blank')).toBe(true);
        expect(isBlankWorkspaceBrowserUrl('https://jimeng.jianying.com/ai-tool/home')).toBe(false);
    });

    it('returns empty for blank input', () => {
        expect(normalizeWorkspaceBrowserInput('   ')).toEqual({ url: '', kind: 'empty' });
    });
});
