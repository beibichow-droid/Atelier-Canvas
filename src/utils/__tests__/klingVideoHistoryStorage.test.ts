import { describe, expect, it } from 'vitest';
import {
    historyPatchFromAdoptedVideo,
    keepStoredVideoHistoryUrl,
    pickVendorVideoPlaybackUrl,
} from '../globalOssMaterial';

const posVideo = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/kling.mp4';
const klingCdn = 'https://v2-fdl.kechuangai.com/ksc2/clip';

describe('可灵视频进生成历史', () => {
    it('图床原片已写入后，厂商临时链不能再盖掉播放地址', () => {
        expect(
            keepStoredVideoHistoryUrl({ url: posVideo, _ossRemoteUrl: posVideo }, klingCdn),
        ).toBe(posVideo);
    });

    it('还没转存时保留厂商临时链，历史才能先播出来', () => {
        expect(keepStoredVideoHistoryUrl({ url: '' }, klingCdn)).toBe(klingCdn);
    });

    it('灯箱在没有 videos/ 原片时仍接受可灵临时链，并拒绝封面图', () => {
        expect(pickVendorVideoPlaybackUrl(
            'https://cdn.example.com/poster.jpg',
            klingCdn,
        )).toBe(klingCdn);
        expect(pickVendorVideoPlaybackUrl(posVideo)).toBe(posVideo);
    });

    it('转存包写回历史时用 videos/ 原片，不用封面', () => {
        const patch = historyPatchFromAdoptedVideo(
            {
                displayUrls: ['https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/cover.jpg'],
                remoteUrls: [posVideo],
                generatedImages: [],
                ossSettings: {},
            },
            klingCdn,
        );
        expect(patch.url).toBe(posVideo);
        expect(patch._ossRemoteUrl).toBe(posVideo);
        expect(patch.originalUrl).toBe(posVideo);
        expect(patch._assetId).toBeUndefined();
    });
});
