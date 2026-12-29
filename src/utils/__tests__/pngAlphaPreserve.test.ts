import { describe, expect, it } from 'vitest';
import {
    buildAliyunPngAlphaDisplayUrl,
    sourceLikelyHasAlpha,
    urlLooksLikePng,
} from '../pngAlphaPreserve';

describe('pngAlphaPreserve', () => {
    it('detects png urls and data urls', () => {
        expect(urlLooksLikePng('https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png')).toBe(true);
        expect(urlLooksLikePng('https://cdn.example.com/a.png?x-oss-process=image/resize,l_512')).toBe(true);
        expect(urlLooksLikePng('data:image/png;base64,aaa')).toBe(true);
        expect(urlLooksLikePng('https://cdn.example.com/thumbnails/a.webp')).toBe(false);
        expect(urlLooksLikePng('https://cdn.example.com/a.jpg')).toBe(false);
    });

    it('detects png sources for thumbnail encoding', () => {
        expect(sourceLikelyHasAlpha('https://cdn.example.com/cutout.png')).toBe(true);
        expect(sourceLikelyHasAlpha('data:image/png;base64,aaa')).toBe(true);
        expect(sourceLikelyHasAlpha('blob:http://local/1', new Blob([], { type: 'image/png' }))).toBe(true);
        expect(sourceLikelyHasAlpha('https://cdn.example.com/a.webp', new Blob([], { type: 'image/webp' }))).toBe(false);
    });

    it('builds aliyun resize urls that keep png alpha', () => {
        const src = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        expect(buildAliyunPngAlphaDisplayUrl(src, 512)).toBe(
            `${src}?x-oss-process=image/resize,l_512/format,png`,
        );
        expect(
            buildAliyunPngAlphaDisplayUrl(`${src}?x-oss-process=image/resize,l_128`, 256),
        ).toBe(`${src}?x-oss-process=image/resize,l_256/format,png`);
    });
});
