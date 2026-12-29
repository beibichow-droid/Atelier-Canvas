import { describe, expect, it, vi } from 'vitest';
import {
    pickOssVideoImagePosterUrl,
    isOssVideoFrameProcessUrl,
    isLikelyImageDisplayUrl,
    buildOssVideoFramePosterUrl,
    ensureOssGenVideoPoster,
    mergeOssGenVideoPostersFromHistory,
} from '../globalOssMaterial';
import type { CanvasNode, HistoryItem } from '../../types';

// 打开项目 / heal 路径依赖全局 OSS 开关
vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: () => true,
    };
});

describe('pickOssVideoImagePosterUrl', () => {
    it('accepts thumbnails/ image URLs', () => {
        const poster =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-a.webp';
        expect(pickOssVideoImagePosterUrl(poster)).toBe(poster);
    });

    it('rejects videos/ mp4 playback URLs', () => {
        const mp4 =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/task-a.mp4';
        expect(pickOssVideoImagePosterUrl(mp4)).toBe('');
        expect(pickOssVideoImagePosterUrl(mp4, mp4)).toBe('');
    });

    it('picks image poster over mp4 candidates', () => {
        const poster =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-b.jpg';
        const mp4 =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/task-b.mp4';
        expect(pickOssVideoImagePosterUrl(mp4, poster, mp4)).toBe(poster);
    });

    it('accepts Qiniu vframe JPEG process URLs as image posters', () => {
        const frame =
            'https://cdn.example.com/canvas-materials/videos/task-c.mp4?vframe/jpg/offset/1/w/512';
        expect(isOssVideoFrameProcessUrl(frame)).toBe(true);
        expect(isLikelyImageDisplayUrl(frame)).toBe(true);
        expect(pickOssVideoImagePosterUrl(frame)).toBe(frame);
    });

    it('accepts Aliyun video/snapshot process URLs as image posters', () => {
        const frame =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/task-d.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast';
        expect(isOssVideoFrameProcessUrl(frame)).toBe(true);
        expect(pickOssVideoImagePosterUrl(frame)).toBe(frame);
    });
});

describe('buildOssVideoFramePosterUrl', () => {
    it('builds Qiniu vframe URL from qiniucdn host', () => {
        const play = 'https://demo.qiniucdn.com/canvas-materials/videos/demo.mp4';
        const out = buildOssVideoFramePosterUrl(play);
        expect(out).toMatch(/vframe\/jpg\/offset\/1\/w\/512$/);
        expect(out).toContain('demo.qiniucdn.com/canvas-materials/videos/demo.mp4');
    });

    it('builds Aliyun snapshot URL from aliyuncs host', () => {
        const play =
            'https://my-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4';
        const out = buildOssVideoFramePosterUrl(play);
        expect(out).toBe(
            'https://my-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4?x-oss-process=video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast',
        );
    });
});

describe('soft CDN heal (OOM-safe)', () => {
    const play =
        'https://my-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip.mp4';

    function missingPosterGenVideo(id: string): CanvasNode {
        return {
            id,
            type: 'gen-video',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            content: '',
            settings: {
                _ossRemoteUrl: play,
            },
        } as CanvasNode;
    }

    it('ensureOssGenVideoPoster binds soft CDN URL without history', () => {
        const patch = ensureOssGenVideoPoster(missingPosterGenVideo('n1'));
        expect(patch?.videoPosterUrl).toContain('x-oss-process=video/snapshot');
        expect(patch?.content).toContain('x-oss-process=video/snapshot');
    });

    it('ensureOssGenVideoPoster prefers memory historyHint poster', () => {
        const thumb =
            'https://my-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/clip.jpg';
        const history: HistoryItem[] = [
            {
                id: 'h1',
                type: 'video',
                status: 'completed',
                sourceNodeId: 'n2',
                _ossRemoteUrl: play,
                videoPosterUrl: thumb,
            } as HistoryItem,
        ];
        const patch = ensureOssGenVideoPoster(missingPosterGenVideo('n2'), history);
        expect(patch?.videoPosterUrl).toBe(thumb);
    });

    it('mergeOssGenVideoPostersFromHistory soft-binds when history empty', () => {
        const nodes = [missingPosterGenVideo('n3')];
        const next = mergeOssGenVideoPostersFromHistory(nodes, []);
        expect(next[0]?.videoPosterUrl).toContain('x-oss-process=video/snapshot');
    });
});
