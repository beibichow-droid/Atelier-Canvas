import { describe, expect, it } from 'vitest';
import {
    appendLocalDisplayRetryToken,
    pickOssDisplayImageSource,
} from '../OssDisplayImage';

describe('pickOssDisplayImageSource', () => {
    it('keeps the mapped source while it is healthy', () => {
        expect(
            pickOssDisplayImageSource(
                'blob:mapped-thumbnail',
                'https://cdn.example.com/thumbnail.webp',
                undefined,
                true,
            ),
        ).toBe('blob:mapped-thumbnail');
    });

    it('falls back to the OSS HTTPS source after a mapped blob expires', () => {
        expect(
            pickOssDisplayImageSource(
                'blob:expired-thumbnail',
                'https://cdn.example.com/thumbnail.webp',
                'blob:expired-thumbnail',
                true,
            ),
        ).toBe('https://cdn.example.com/thumbnail.webp');
    });

    it('renders no img for a failed local blob instead of exposing the browser broken-image icon', () => {
        expect(
            pickOssDisplayImageSource(
                'blob:expired-local-thumbnail',
                'blob:expired-local-thumbnail',
                'blob:expired-local-thumbnail',
                false,
            ),
        ).toBeUndefined();
    });

    it('cache-busts a failed local asset URL so the browser really retries it', () => {
        expect(
            appendLocalDisplayRetryToken(
                'http://asset.localhost/C%3A/cache/thumbnails/preview.webp',
                2,
            ),
        ).toBe(
            'http://asset.localhost/C%3A/cache/thumbnails/preview.webp?__qdm_retry=2',
        );
    });

    it('does not fall back to video snapshot HTTPS after a jpeg blob fails', () => {
        const snapshot =
            'https://bucket.aliyuncs.com/canvas-materials/videos/a.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast';
        expect(
            pickOssDisplayImageSource(
                'blob:expired-poster',
                snapshot,
                'blob:expired-poster',
                false,
            ),
        ).toBeUndefined();
    });

    it('does not add local retry tokens to blob or remote HTTPS URLs', () => {
        expect(appendLocalDisplayRetryToken('blob:local-preview', 1)).toBe(
            'blob:local-preview',
        );
        expect(
            appendLocalDisplayRetryToken(
                'https://bucket.oss-cn-hangzhou.aliyuncs.com/thumbnail.webp',
                1,
            ),
        ).toBe('https://bucket.oss-cn-hangzhou.aliyuncs.com/thumbnail.webp');
    });
});
