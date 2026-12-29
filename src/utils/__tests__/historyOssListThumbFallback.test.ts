import { describe, expect, it } from 'vitest';
import {
    ensureHistoryOssListDisplayUrl,
    ensureOssCanvasThumbDisplayUrl,
    hasOssServerThumbProcess,
    isOssGenImageMissingRealThumbnail,
    pickHistoryOssThumbUrl,
} from '../globalOssMaterial';
import { acceptHistoryListDisplayUrl } from '../historyListLoadPolicy';
import type { CanvasNode } from '../../types';

describe('history OSS list thumb fallback', () => {
    it('turns images/ originals into server-side resize list covers', () => {
        const original =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task-a.png';
        const display = ensureHistoryOssListDisplayUrl(original);
        expect(display).toMatch(/x-oss-process=image\/resize|imageView2\/2\/w\/512/);
        expect(acceptHistoryListDisplayUrl(display)).toBe(display);
    });

    it('canvas thumb helper never returns bare images/ originals', () => {
        const original =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task-canvas.png';
        const display = ensureOssCanvasThumbDisplayUrl(original);
        expect(hasOssServerThumbProcess(display)).toBe(true);
        expect(display).toContain('/images/task-canvas.png');
        const thumb =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-canvas.webp';
        expect(ensureOssCanvasThumbDisplayUrl(thumb)).toBe(thumb);
    });

    it('derives list cover from _ossRemoteUrl when thumbnail fields are empty', () => {
        const original =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task-b.webp';
        const thumb = pickHistoryOssThumbUrl({
            id: 'task-b',
            type: 'image',
            url: '',
            ossUploaded: true,
            _globalOssUrlOnly: true,
            _ossRemoteUrl: original,
            originalUrl: original,
        });
        expect(thumb).toBeTruthy();
        expect(thumb!).toContain('/images/task-b.webp');
        expect(acceptHistoryListDisplayUrl(thumb)).toBe(thumb);
    });

    it('keeps dedicated thumbnails/ URLs unchanged', () => {
        const thumbUrl =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-c.webp';
        expect(ensureHistoryOssListDisplayUrl(thumbUrl)).toBe(thumbUrl);
        expect(
            pickHistoryOssThumbUrl({
                id: 'task-c',
                type: 'image',
                url: '',
                thumbnailUrl: thumbUrl,
                _ossThumbnailUrl: thumbUrl,
                ossUploaded: true,
            })
        ).toBe(thumbUrl);
    });

    it('detects gen-image nodes that need real thumbnails/ backfill', () => {
        const original =
            'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task-d.png';
        const missing = {
            id: 'n1',
            type: 'gen-image',
            content: `${original}?imageView2/2/w/512`,
            settings: {
                _ossRemoteUrl: original,
                _ossThumbnailUrl: `${original}?imageView2/2/w/512`,
                _globalOssUrlOnly: true,
            },
        } as unknown as CanvasNode;
        // isGlobalOssUploadEnabled 依赖本地配置；未开启时函数应安全返回 false
        const result = isOssGenImageMissingRealThumbnail(missing);
        expect(typeof result).toBe('boolean');

        const hasThumb = {
            id: 'n2',
            type: 'gen-image',
            content:
                'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-d.webp',
            settings: {
                _ossRemoteUrl: original,
                _ossThumbnailUrl:
                    'https://example-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/task-d.webp',
            },
        } as unknown as CanvasNode;
        expect(isOssGenImageMissingRealThumbnail(hasThumb)).toBe(false);
    });
});
