import { afterEach, describe, expect, it } from 'vitest';
import {
    __setLazyContentCacheLimitsForTest,
    clearContentCache,
    getContentCacheStats,
    trimOversizedContentCache,
    warmContentCacheForPaste,
} from '../../hooks/useLazyContent';
import {
    internLazyDisplayUrl,
    isOversizedLazyInlineString,
    LAZY_INLINE_MEDIA_MAX_CHARS,
    rejectOversizedLazyInline,
} from '../lazyContentHeapPolicy';

const TINY_GIF =
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

describe('lazyContentHeapPolicy', () => {
    it('treats JSON / video / oversized image data URLs as too large for the lazy string cache', () => {
        expect(isOversizedLazyInlineString('blob:https://app/x')).toBe(false);
        expect(isOversizedLazyInlineString(TINY_GIF)).toBe(false);
        expect(isOversizedLazyInlineString('data:application/json;base64,eyJ4IjoxfQ==')).toBe(true);
        expect(isOversizedLazyInlineString('data:video/mp4;base64,AAAA')).toBe(true);
        expect(
            isOversizedLazyInlineString(`data:image/png;base64,${'A'.repeat(LAZY_INLINE_MEDIA_MAX_CHARS)}`),
        ).toBe(true);
        expect(rejectOversizedLazyInline(`data:application/json;base64,${'A'.repeat(200)}`)).toBeUndefined();
        expect(rejectOversizedLazyInline(TINY_GIF)).toBe(TINY_GIF);
    });

    it('internLazyDisplayUrl leaves short image data URLs unchanged', async () => {
        await expect(internLazyDisplayUrl(TINY_GIF)).resolves.toBe(TINY_GIF);
        await expect(internLazyDisplayUrl('https://example.com/a.webp')).resolves.toBe(
            'https://example.com/a.webp',
        );
    });
});

describe('lazy content cache LRU', () => {
    afterEach(() => {
        __setLazyContentCacheLimitsForTest(null);
    });

    it('refuses to cache oversized data URLs', () => {
        warmContentCacheForPaste('huge', `data:application/json;base64,${'A'.repeat(200)}`);
        expect(getContentCacheStats()).toEqual({ count: 0, totalSize: 0 });
        warmContentCacheForPaste('ok', TINY_GIF);
        expect(getContentCacheStats().count).toBe(1);
        expect(getContentCacheStats().totalSize).toBe(TINY_GIF.length * 2);
    });

    it('evicts on update when the new value exceeds the byte budget', () => {
        __setLazyContentCacheLimitsForTest({ maxBytes: 80, maxItems: 8 });
        warmContentCacheForPaste('a', 'aa'); // 4 bytes
        warmContentCacheForPaste('b', 'bb'); // 4
        warmContentCacheForPaste('c', 'cc'); // 4 → 12
        expect(getContentCacheStats().count).toBe(3);

        // 更新 a 到 70 字符 = 140 字节，超过 80 预算一半（40）应被拒绝，不影响已有项
        warmContentCacheForPaste('a', 'z'.repeat(70));
        expect(getContentCacheStats().count).toBe(3);
        expect(getContentCacheStats().totalSize).toBe(12);

        // 更新 a 到 20 字符 = 40 字节；12 - 4 + 40 = 48，仍低于 80
        warmContentCacheForPaste('a', 'y'.repeat(20));
        expect(getContentCacheStats().count).toBe(3);
        expect(getContentCacheStats().totalSize).toBe(48);

        // 再插入 d（40 字节）会超过预算，必须淘汰最旧项
        warmContentCacheForPaste('d', 'w'.repeat(20));
        const after = getContentCacheStats();
        expect(after.count).toBeLessThanOrEqual(3);
        expect(after.totalSize).toBeLessThanOrEqual(80);
    });

    it('trimOversizedContentCache drops giant entries that slipped in before the guard', () => {
        clearContentCache();
        warmContentCacheForPaste('ok', TINY_GIF);
        expect(trimOversizedContentCache()).toBe(0);
        expect(getContentCacheStats().count).toBe(1);
    });
});
