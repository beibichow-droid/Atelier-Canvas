import { describe, expect, it } from 'vitest';
import { buildLocalCacheExtractedFrameDisplay } from '../videoFrameExtract';

const preview = 'http://asset.localhost/E%3A%2Fcache%2Fthumbnails%2Fpreview_frame.webp';

describe('local cache extracted frame display', () => {
    it('binds the canvas node to the disk preview and keeps the original asset id', () => {
        const display = buildLocalCacheExtractedFrameDisplay(
            'video_frame_node_first_1',
            preview,
            {},
            '20261101_frame.jpg',
        );
        expect(display).toEqual({
            content: preview,
            settings: {
                mediaType: 'image',
                _assetId: 'video_frame_node_first_1',
                _localCacheAssetId: 'video_frame_node_first_1',
                _contentAssetId: 'video_frame_node_first_1',
                _canvasDisplayPreviewUrl: preview,
                _localDiskFileName: '20261101_frame.jpg',
            },
        });
    });

    it('does not use the original image or a full-size data URL as the thumbnail', () => {
        expect(
            buildLocalCacheExtractedFrameDisplay(
                'video_frame_node_last_1',
                'http://asset.localhost/E%3A%2Fcache%2Fimages%2Fframe.jpg',
            ),
        ).toBeNull();
        expect(
            buildLocalCacheExtractedFrameDisplay(
                'video_frame_node_last_1',
                `data:image/jpeg;base64,${'A'.repeat(200 * 1024)}`,
            ),
        ).toBeNull();
        expect(buildLocalCacheExtractedFrameDisplay('', preview)).toBeNull();
    });
});
