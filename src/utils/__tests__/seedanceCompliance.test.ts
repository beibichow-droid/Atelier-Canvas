import { describe, expect, it } from 'vitest';
import {
    getSeedanceComplianceSpecByVersion,
    isSeedanceAllowedVideoFormat,
    parseSeedanceComplianceNumber,
    validateSeedanceRefVideos,
} from '../seedanceCompliance';

const okVideo = {
    duration: 8,
    width: 1280,
    height: 720,
    fileSize: 12 * 1024 * 1024,
    fps: 30,
    mimeType: 'video/mp4',
    url: 'https://cdn.example.com/a.mp4',
};

describe('parseSeedanceComplianceNumber', () => {
    it('无效值返回 null', () => {
        expect(parseSeedanceComplianceNumber(undefined)).toBeNull();
        expect(parseSeedanceComplianceNumber('')).toBeNull();
        expect(parseSeedanceComplianceNumber(Number.NaN)).toBeNull();
        expect(parseSeedanceComplianceNumber('8')).toBe(8);
    });
});

describe('isSeedanceAllowedVideoFormat', () => {
    it('MIME 存在则短路，不看 URL 后缀', () => {
        expect(isSeedanceAllowedVideoFormat({ mimeType: 'video/webm', url: 'a.mp4' })).toBe(false);
        expect(isSeedanceAllowedVideoFormat({ mimeType: 'video/mp4', url: 'a.webm' })).toBe(true);
        expect(isSeedanceAllowedVideoFormat({ mimeType: 'video/quicktime' })).toBe(true);
    });

    it('无 MIME 时看后缀 / 内部资源 / 无后缀放行', () => {
        expect(isSeedanceAllowedVideoFormat({ url: 'https://x/a.mp4' })).toBe(true);
        expect(isSeedanceAllowedVideoFormat({ url: 'https://x/a.webm' })).toBe(false);
        expect(isSeedanceAllowedVideoFormat({ url: 'https://x/a' })).toBe(true);
        expect(isSeedanceAllowedVideoFormat({ url: 'asset://local/1' })).toBe(true);
    });
});

describe('validateSeedanceRefVideos', () => {
    const spec25 = getSeedanceComplianceSpecByVersion('2.5');
    const spec20 = getSeedanceComplianceSpecByVersion('2.0');

    it('空列表 / 数量超限', () => {
        expect(validateSeedanceRefVideos({ spec: spec25, videos: [] })).toBeNull();
        expect(
            validateSeedanceRefVideos({
                spec: spec20,
                videos: [okVideo, okVideo, okVideo, okVideo],
            }),
        ).toContain('最多支持 3 个参考视频');
    });

    it('时长未就绪与范围', () => {
        expect(
            validateSeedanceRefVideos({ spec: spec25, videos: [{ ...okVideo, duration: null }] }),
        ).toContain('时长尚未读取完成');
        expect(
            validateSeedanceRefVideos({
                spec: spec25,
                videos: [{ ...okVideo, duration: null }],
                skipUnreadDuration: true,
            }),
        ).toBeNull();
        expect(
            validateSeedanceRefVideos({ spec: spec20, videos: [{ ...okVideo, duration: 16 }] }),
        ).toContain('时长需在 2-15 秒内');
    });

    it('2.5 editing validates every video since the prompt may select any input', () => {
        expect(
            validateSeedanceRefVideos({
                spec: spec25,
                mode: 'edit',
                videos: [{ ...okVideo, duration: 3 }],
            }),
        ).toBe('Seedance 2.5 待编辑视频时长需在 4-30 秒内');
        expect(
            validateSeedanceRefVideos({
                spec: spec25,
                mode: 'edit',
                videos: [
                    { ...okVideo, duration: 5 },
                    { ...okVideo, duration: 3, url: 'https://cdn.example.com/b.mp4' },
                ],
            }),
        ).toBe('Seedance 2.5 待编辑视频时长需在 4-30 秒内');
    });

    it('分辨率 / 比例 / 像素 / 大小 / 帧率 / 总时长', () => {
        expect(
            validateSeedanceRefVideos({ spec: spec25, videos: [{ ...okVideo, width: 200, height: 200 }] }),
        ).toContain('宽高需在 300-6000');
        expect(
            validateSeedanceRefVideos({ spec: spec25, videos: [{ ...okVideo, width: 2000, height: 400 }] }),
        ).toContain('宽高比需在 0.4-2.5');
        expect(
            validateSeedanceRefVideos({ spec: spec25, videos: [{ ...okVideo, width: 500, height: 500 }] }),
        ).toContain('总像素需在');
        expect(
            validateSeedanceRefVideos({
                spec: spec25,
                videos: [{ ...okVideo, fileSize: 201 * 1024 * 1024 }],
            }),
        ).toContain('不能超过 200 MB');
        expect(
            validateSeedanceRefVideos({ spec: spec25, videos: [{ ...okVideo, fps: 12 }] }),
        ).toContain('帧率需在 24-60');
        expect(
            validateSeedanceRefVideos({
                spec: spec25,
                videos: [
                    { ...okVideo, duration: 16 },
                    { ...okVideo, duration: 16, url: 'https://cdn.example.com/b.mp4' },
                ],
            }),
        ).toContain('总时长不能超过 30.2 秒');
    });
});
