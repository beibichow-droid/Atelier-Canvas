import { describe, expect, it } from 'vitest';
import { previewHistoryItemForCanvas } from '../assetDrop/previewHistoryDrop';
import type { HistoryItem } from '../../types';
import { buildHistoryOssInputImageDrop } from '../../utils/inputImageCanvasDrop';

describe('previewHistoryItemForCanvas', () => {
    it('reuses the displayed video poster in both the immediate preview and resolved OSS node', () => {
        const item = {
            id: 'v', type: 'video', url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/clip.mp4',
            _ossRemoteUrl: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/videos/clip.mp4',
            _ossThumbnailUrl: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/clip.webp',
            videoPosterUrl: 'blob:already-displayed-cover', width: 1920, height: 1080,
        } as HistoryItem;
        for (const build of [previewHistoryItemForCanvas, buildHistoryOssInputImageDrop]) {
            expect(build(item)).toMatchObject({
                mediaType: 'video', videoPosterUrl: item.videoPosterUrl,
                settings: { _ossRemoteUrl: item._ossRemoteUrl, imageSize: '1920×1080' },
            });
        }
    });
    it('builds a sync image stand-in from the drag payload so the node can appear before IO', () => {
        const drop = previewHistoryItemForCanvas({
            id: 'h', type: 'image', url: 'thumb', prompt: '测试', width: 1280, height: 720, _assetId: 'a',
        } as HistoryItem);
        expect(drop).toMatchObject({
            content: 'thumb', mediaType: 'image', settings: { mediaType: 'image', imageSize: '1280×720', _assetId: 'a' },
        });
    });
    it('uses audio/video payload fields without waiting for store resolve', () => {
        expect(previewHistoryItemForCanvas({
            id: 'v', type: 'video', url: 'poster', thumbnailUrl: 'cover', width: 1920, height: 1080,
        } as HistoryItem)).toMatchObject({
            content: 'cover', mediaType: 'video', videoPosterUrl: 'cover',
            settings: { mediaType: 'video', imageSize: '1920×1080' },
        });
        expect(previewHistoryItemForCanvas({
            id: 'v', type: 'video', url: 'poster', thumbnailUrl: 'cover',
        } as HistoryItem)).toMatchObject({
            content: 'cover', mediaType: 'video', videoPosterUrl: 'cover',
        });
        expect(previewHistoryItemForCanvas({
            id: 'r', type: 'video', url: 'poster', thumbnailUrl: 'cover', ratio: '16:9',
        } as HistoryItem)?.settings).toMatchObject({ imageSize: '16×9' });
        expect(previewHistoryItemForCanvas({
            id: 'a', type: 'audio', audioUrl: 'track', url: 'fallback',
        } as HistoryItem)).toMatchObject({ content: 'track', mediaType: 'audio' });
    });

    it('drops a 3D history item onto an upload node with thumbnail + mesh meta', () => {
        const drop = previewHistoryItemForCanvas({
            id: 'd3',
            type: '3d',
            url: 'https://cdn.example/ship.glb',
            thumbnailUrl: 'https://cdn.example/ship.png',
            prompt: '飞船',
            threeDFormat: 'glb',
            threeDFiles: [{ format: 'glb', url: 'https://cdn.example/ship.glb', fileName: 'ship.glb' }],
        } as HistoryItem);
        expect(drop).toMatchObject({
            content: 'https://cdn.example/ship.png',
            mediaType: '3d',
            settings: {
                mediaType: '3d',
            },
        });
        expect((drop?.settings.threedMeta as { source_url?: string } | undefined)?.source_url).toBe(
            'https://cdn.example/ship.glb',
        );
    });
});
