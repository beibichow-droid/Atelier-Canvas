import { describe, expect, it } from 'vitest';
import { buildMediaDownloadHistory, formatDuration, formatSize, type MediaFile } from './mediaDownload';

const file: MediaFile = {
    assetId: 'media_dl_abc', relativePath: 'videos/media_dl_abc.mp4', absolutePath: 'D:/cache/videos/media_dl_abc.mp4',
    mimeType: 'video/mp4', size: 18_400_000, extension: 'mp4', title: '海边日落', width: 1920, height: 1080,
    sourceUrl: 'https://v.douyin.com/xxxx/', mediaType: 'video',
};

describe('media download history', () => {
    it('formats duration and size the same way the download panel does', () => {
        expect(formatDuration(0)).toBe('时长未提供');
        expect(formatDuration(27)).toBe('0:27');
        expect(formatDuration(75)).toBe('1:15');
        expect(formatSize(18_400_000)).toBe('18.4 MB');
        expect(formatSize(980_000)).toBe('980 KB');
    });

    it('stores a completed local video the canvas can send', () => {
        const item = buildMediaDownloadHistory(file, 'http://asset.localhost/video.mp4', 'http://asset.localhost/poster.jpg');
        expect(item).toMatchObject({
            id: 'media_dl_abc', type: 'video', studioTool: 'media-download', status: 'completed', progress: 100,
            modelName: '媒体下载', url: 'http://asset.localhost/video.mp4', _assetId: 'media_dl_abc',
            videoPosterUrl: 'http://asset.localhost/poster.jpg', width: 1920, height: 1080,
        });
        expect(item.prompt).toContain('海边日落');
    });

    it('keeps audio on the audio history type', () => {
        const item = buildMediaDownloadHistory({ ...file, mediaType: 'audio', extension: 'mp3', mimeType: 'audio/mpeg', width: 0, height: 0 }, 'http://asset.localhost/a.mp3');
        expect(item.type).toBe('audio');
        expect(item.audioUrl).toBe('http://asset.localhost/a.mp3');
        expect(item.width).toBeUndefined();
    });
});
