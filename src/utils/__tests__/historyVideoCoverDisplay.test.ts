import { describe, expect, it, vi } from 'vitest';
import {
    resolveHistoryVideoCoverDownloadUrl,
    peekHistoryVideoCoverDisplayUrl,
} from '../historyVideoCoverDisplay';

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: () => true,
        getMediaHostingProvider: () => 'aliyun-oss',
    };
});

describe('history video cover download URL', () => {
    it('keeps Aliyun snapshot process URLs', () => {
        const snapshot =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/clip.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast';
        expect(resolveHistoryVideoCoverDownloadUrl(snapshot)).toBe(snapshot);
    });

    it('builds snapshot URL from a bare OSS mp4', () => {
        const play =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/kling-4k.mp4';
        expect(resolveHistoryVideoCoverDownloadUrl(play)).toContain('x-oss-process=video/snapshot');
        expect(peekHistoryVideoCoverDisplayUrl(play)).toBeUndefined();
    });
});
