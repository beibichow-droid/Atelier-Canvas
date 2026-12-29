import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVideoMetadata } from '../image';

vi.mock('../probeMediaElement', () => ({ parkProbeMediaElement: vi.fn() }));

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('video metadata probe', () => {
    it('releases a stalled decoder and allows the same URL to retry', async () => {
        vi.useFakeTimers();
        const videos: any[] = [];
        vi.stubGlobal('document', { createElement: () => {
            const video = { removeAttribute: vi.fn(), load: vi.fn(), remove: vi.fn(),
                duration: 30, videoWidth: 1920, videoHeight: 1080 };
            videos.push(video);
            return video;
        } });
        const pending = getVideoMetadata('blob:stalled-metadata');
        const rejected = expect(pending).rejects.toThrow('视频元数据读取超时');
        await vi.advanceTimersByTimeAsync(12_000);
        await rejected;
        expect(videos[0].removeAttribute).toHaveBeenCalledWith('src');
        expect(videos[0].remove).toHaveBeenCalledOnce();
        expect(videos[0].onloadedmetadata).toBeNull();
        expect(videos[0].onerror).toBeNull();

        const retry = getVideoMetadata('blob:stalled-metadata');
        expect(videos).toHaveLength(2);
        videos[1].onloadedmetadata();
        await expect(retry).resolves.toEqual({ duration: 30, w: 1920, h: 1080 });
        expect(vi.getTimerCount()).toBe(0);
        expect(videos[1].remove).toHaveBeenCalledOnce();
    });
});
