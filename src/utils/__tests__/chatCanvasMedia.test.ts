import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetStore } from '../assetStore';
import { isCanvasInputVideo } from '../chatCanvasMedia';
import { restoreCanvasChatImageForRetry } from '../chatLocalMedia';

describe('canvas media sent to Chat', () => {
    it.each([
        ['image', 'http://asset.localhost/cache/previews/preview_video_frame_a_depth_123.webp', false],
        ['image', 'https://cdn.example/images/video_frame_depth_123.png', false],
        [undefined, 'https://cdn.example/video/plate.png?source=clip.mp4', false],
        [undefined, 'data:image/png;base64,video', false],
        ['image', 'content_ref:video_frame_a_depth_123', false],
        ['video', 'https://cdn.example/thumbnails/poster.webp', true],
        ['video', 'blob:http://localhost/opaque', true],
        [undefined, 'https://cdn.example/movie.WEBM?sig=a.b#t=1', true],
        [undefined, 'https://cdn.example/clip.mp4?x-oss-process=video/snapshot,t_1000', false],
        [undefined, 'blob:http://localhost/opaque?force_video_display=true', true],
        [undefined, 'data:video/mp4;base64,AAAA', true],
    ] as const)('uses %s and %s to determine whether to send video', (kind, url, expected) => {
        expect(isCanvasInputVideo(kind, url)).toBe(expected);
    });

    const oldFile = { name: 'InputImage-123.mp4', type: 'video/mp4', fileExt: 'mp4', isVideo: true, isImage: false };
    afterEach(() => { vi.restoreAllMocks(); });

    it('restores an old depth PNG for resend using its original asset ID', async () => {
        const file = { ...oldFile, _assetId: 'video_frame_node-a_depth_123' };
        expect(await restoreCanvasChatImageForRetry(file, 0)).toEqual({
            ...file, name: 'InputImage-123.png', type: 'image/png', fileExt: 'png', isVideo: false, isImage: true,
        });
    });

    it('recognizes the exported depth PNG in an original URL', async () => {
        const file = { ...oldFile, _ossRemoteUrl: 'https://cdn.example/images/1234-abc123-video_frame_depth_123.png?sig=1' };
        expect(await restoreCanvasChatImageForRetry(file, 0)).toMatchObject({ isImage: true, isVideo: false });
    });

    it('keeps a depth video with an image poster and an unrelated upload intact', async () => {
        const video = { ...oldFile, _assetId: 'video_depth_a_123', preview: 'https://cdn.example/video_frame_depth_123.png' };
        const upload = { ...oldFile, name: 'upload.mp4', _assetId: 'video_frame_a_depth_123' };
        expect(await restoreCanvasChatImageForRetry(video, 0)).toBe(video);
        expect(await restoreCanvasChatImageForRetry(upload, 1)).toBe(upload);
    });

    it('recovers a mislabeled cache copy by its bytes and reuses the corrected asset on later retries', async () => {
        const file = { ...oldFile, _assetId: 'local_chat_456_0_InputImage-123' };
        const blob = new Blob([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13)], { type: 'video/mp4' });
        vi.spyOn(assetStore, 'getAssetBlob').mockResolvedValue(blob);
        const save = vi.spyOn(assetStore, 'saveBlobAsset').mockResolvedValue(true);
        const repaired = await restoreCanvasChatImageForRetry(file, 0);
        expect(repaired).toMatchObject({ name: 'InputImage-123.png', type: 'image/png', isImage: true, isVideo: false });
        expect(repaired._assetId).not.toBe(file._assetId);
        expect(save.mock.calls[0][1].type).toBe('image/png');
        expect(await restoreCanvasChatImageForRetry(repaired, 0)).toBe(repaired);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it('keeps cached MP4 bytes as video', async () => {
        const file = { ...oldFile, _assetId: 'local_chat_456_0_InputImage-123' };
        vi.spyOn(assetStore, 'getAssetBlob').mockResolvedValue(new Blob([Uint8Array.of(0,0,0,24,102,116,121,112,105,115,111,109)]));
        expect(await restoreCanvasChatImageForRetry(file, 0)).toBe(file);
    });
});
