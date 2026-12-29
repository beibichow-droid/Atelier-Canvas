import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { buildTimelineSource, isVideoTimelineCanvasPickSource, listVideoTimelineCanvasAssets } from './VideoTimelineCanvasPicker';

function node(id: string, type: CanvasNode['type'], updates: Partial<CanvasNode> = {}): CanvasNode {
    return { id, type, x: 0, y: 0, width: 100, height: 100, ...updates };
}

describe('video timeline canvas picker', () => {
    it('adds a canvas image without trying to load it as a video', async () => {
        const source = await buildTimelineSource(node('image', 'input-image', {
            content: 'blob:original-image',
            nodeName: '原始图片',
            _contentAssetId: 'persisted-image',
            videoMeta: { duration: 0, w: 1200, h: 800 },
        }));
        expect(source).toMatchObject({
            kind: 'image', url: 'blob:original-image', posterUrl: 'blob:original-image',
            sourceNodeId: 'image', assetId: 'persisted-image', duration: 3, width: 1200, height: 800,
        });
    });

    it('keeps the canvas image dimensions for automatic export aspect ratio', async () => {
        const source = await buildTimelineSource(node('image-sized', 'input-image', {
            content: 'blob:original-image', settings: { imageSize: '1536×1024' },
        }));
        expect([source.width, source.height]).toEqual([1536, 1024]);
    });

    it('accepts canvas video nodes with usable content', () => {
        expect(isVideoTimelineCanvasPickSource(node('video', 'video-input', { content: 'blob:video' }), 'timeline')).toBe(true);
        expect(isVideoTimelineCanvasPickSource(node('preview', 'preview', {
            previewType: 'video',
            content: 'https://example.com/preview.mp4',
        }), 'timeline')).toBe(true);
        expect(isVideoTimelineCanvasPickSource(node('media', 'input-image', {
            content: 'blob:media',
            settings: { mediaType: 'video' } as CanvasNode['settings'],
        }), 'timeline')).toBe(true);
    });

    it('rejects the timeline itself and non-video nodes', () => {
        expect(isVideoTimelineCanvasPickSource(node('timeline', 'video-timeline'), 'timeline')).toBe(false);
        expect(isVideoTimelineCanvasPickSource(node('image', 'input-image', { content: 'blob:image' }), 'timeline')).toBe(false);
        expect(isVideoTimelineCanvasPickSource(node('empty', 'video-input'), 'timeline')).toBe(false);
    });

    it('lists canvas videos for the workspace asset panel', () => {
        const nodes = [
            node('video', 'video-input', { content: 'blob:video', nodeName: 'A', videoMeta: { duration: 8, w: 16, h: 9 } }),
            node('timeline', 'video-timeline'),
            node('image', 'input-image', { content: 'blob:image' }),
        ];
        expect(listVideoTimelineCanvasAssets(nodes, 'timeline')).toEqual([
            { nodeId: 'video', name: 'A', posterUrl: undefined, duration: 8, kind: 'video' },
            { nodeId: 'image', name: '画布图片', posterUrl: 'blob:image', duration: 3, kind: 'image' },
        ]);
    });
});
