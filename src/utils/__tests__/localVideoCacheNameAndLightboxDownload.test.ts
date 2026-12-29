import { describe, expect, it } from 'vitest';
import {
    buildLocalGenImageAssetId,
    buildLocalGenImageCacheFileName,
    buildLocalGenVideoCacheFileName,
    extractDownloadOriginalFileName,
    resolveLocalGenCacheBrandPrefix,
} from '../downloadFileName';
import {
    shouldPreferNetworkImageDownload,
    shouldPreferNetworkVideoDownload,
} from '../downloadMediaValidation';
import {
    absolutePathFromTauriAssetUrl,
    canSaveUserDownloadOffThread,
    parseLocalAssetIdFromUrl,
} from '../lightboxDownload';

describe('buildLocalGenVideoCacheFileName', () => {
    it('uses brand prefix for known models and falls back to generic video prefix', () => {
        expect(buildLocalGenVideoCacheFileName('abc', 'veo-3.1-lite')).toBe('veo_video_abc.mp4');
        expect(buildLocalGenVideoCacheFileName('abc', 'kling-v3')).toBe('kling_video_abc.mp4');
        expect(buildLocalGenVideoCacheFileName('abc', '')).toBe('video_abc.mp4');
        expect(buildLocalGenVideoCacheFileName('abc')).toBe('video_abc.mp4');
    });
});

describe('buildLocalGenImageCacheFileName', () => {
    it('uses brand prefix for known models and falls back to generic image prefix', () => {
        expect(buildLocalGenImageCacheFileName('abc', 'jimeng-super-resolution')).toBe('jimeng_abc.png');
        expect(buildLocalGenImageCacheFileName('abc', '即梦智能超清')).toBe('jimeng_abc.png');
        expect(buildLocalGenImageCacheFileName('abc', 'grok-imagine')).toBe('grok_abc.png');
        expect(buildLocalGenImageCacheFileName('abc', '')).toBe('image_abc.png');
        expect(buildLocalGenImageCacheFileName('abc')).toBe('image_abc.png');
        expect(buildLocalGenImageAssetId('abc', 'jimeng-super-resolution')).toBe('jimeng_gen_abc');
        expect(buildLocalGenImageAssetId('abc')).toBe('image_gen_abc');
    });
});

describe('absolutePathFromTauriAssetUrl', () => {
    it('decodes Windows asset.localhost paths', () => {
        const url =
            'http://asset.localhost/C%3A/Users/zxyew/Downloads/%E6%96%B0%E7%94%BB%E5%B8%83%E7%BC%93%E5%AD%98/videos/x.mp4';
        const abs = absolutePathFromTauriAssetUrl(url);
        expect(abs).toMatch(/^C:/);
        expect(abs).toContain('videos/x.mp4');
    });

    it('returns null for remote https', () => {
        expect(absolutePathFromTauriAssetUrl('https://cdn.example/a.mp4')).toBeNull();
    });

    it('decodes Windows asset paths that use backslashes', () => {
        const url = 'http://asset.localhost/C%3A%5CUsers%5Czxyew%5Cvideos%5Cx.mp4';
        expect(absolutePathFromTauriAssetUrl(url)).toBe('C:/Users/zxyew/videos/x.mp4');
    });
});

describe('local cache video download', () => {
    it('keeps asset.localhost videos on the disk copy path and still prefers public OSS videos', () => {
        const local =
            'https://asset.localhost/C%3A%2FUsers%2FAlice%2FDownloads%2Fcache%2Fvideos%2Fminimax_video_abc.mp4';
        expect(shouldPreferNetworkVideoDownload(local, 'video')).toBe(false);
        expect(shouldPreferNetworkImageDownload(local, 'image')).toBe(false);
        expect(shouldPreferNetworkVideoDownload('https://cdn.example/videos/a.mp4', 'video')).toBe(true);
        expect(shouldPreferNetworkImageDownload('https://cdn.example/images/a.png', 'image')).toBe(true);
    });

    it('uses the real file name from an encoded Windows asset url', async () => {
        const local =
            'https://asset.localhost/C%3A%2FUsers%2FAlice%2FDownloads%2Fcache%2Fvideos%2Fminimax_video_abc.mp4';
        expect(await extractDownloadOriginalFileName(local)).toBe('minimax_video_abc');
    });
});

describe('canSaveUserDownloadOffThread', () => {
    it('sends public http files to the background saver and keeps local protocols on the disk copy path', () => {
        expect(canSaveUserDownloadOffThread('https://cdn.example/images/a.jpg', 'image')).toBe(true);
        expect(canSaveUserDownloadOffThread('https://cdn.example/videos/a.mp4', 'video')).toBe(true);
        expect(canSaveUserDownloadOffThread('https://cdn.example/a.mp3', 'audio')).toBe(true);
        expect(canSaveUserDownloadOffThread('https://cdn.example/a.wav', 'audio')).toBe(false);
        expect(canSaveUserDownloadOffThread('http://asset.localhost/C%3A/a.png', 'image')).toBe(false);
        expect(canSaveUserDownloadOffThread('blob:http://localhost/abc', 'image')).toBe(false);
        expect(canSaveUserDownloadOffThread('local-asset://abc', 'image')).toBe(false);
    });
});

describe('parseLocalAssetIdFromUrl', () => {
    it('parses local-asset handles', () => {
        expect(parseLocalAssetIdFromUrl('local-asset://522442-14-eps2digvx')).toBe(
            '522442-14-eps2digvx',
        );
        expect(parseLocalAssetIdFromUrl('local-asset://a%2Fb')).toBe('a/b');
        expect(parseLocalAssetIdFromUrl('https://cdn.example/a.mp4')).toBeNull();
    });
});
