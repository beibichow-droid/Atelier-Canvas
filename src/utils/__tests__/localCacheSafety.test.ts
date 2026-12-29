import { describe, expect, it } from 'vitest';
import type { ManifestAsset } from '../../types';
import { detectDesktopPathCacheEnv, hasOtherManifestFileReferences } from '../../hooks/useCacheDirectory';
import { isLocalAssetVideoForPreview } from '../historyLocalAssetResolve';

const asset = (fileName: string): ManifestAsset => ({
    fileName,
    mimeType: 'image/png',
    size: 10,
    cachedAt: 1,
});

describe('local cache safety helpers', () => {
    it('keeps a shared physical file while another asset id references it', () => {
        const assets = {
            first: asset('images/shared.png'),
            second: asset('images\\shared.png'),
        };
        expect(hasOtherManifestFileReferences(assets, 'first', 'images/shared.png')).toBe(true);
        expect(hasOtherManifestFileReferences({ first: assets.first }, 'first', 'images/shared.png')).toBe(false);
    });

    it('does not classify a browser window as desktop path cache', () => {
        expect(detectDesktopPathCacheEnv({ hasWindow: true })).toBe(false);
        expect(detectDesktopPathCacheEnv({ hasWindow: false, tauri: true })).toBe(false);
    });

    it('detects Tauri and Electron sidecar desktop shells', () => {
        expect(detectDesktopPathCacheEnv({ hasWindow: true, tauri: true })).toBe(true);
        expect(detectDesktopPathCacheEnv({ hasWindow: true, tauriInternals: true, electronShell: true })).toBe(true);
        expect(detectDesktopPathCacheEnv({ hasWindow: true, tauriInternals: true, sidecar: true })).toBe(true);
    });

    it('does not treat extracted video frame images as videos', () => {
        expect(
            isLocalAssetVideoForPreview({
                assetId: 'video_frame_node_last_123',
                mimeType: 'image/jpeg',
                fileName: 'images/20260904_video_frame_last.jpg',
            }),
        ).toBe(false);
        expect(
            isLocalAssetVideoForPreview({
                assetId: 'video_frame_node_first_123',
                originalUrl: 'http://asset.localhost/E%3A%2Fcache%2Fimages%2Fframe.jpg',
            }),
        ).toBe(false);
    });

    it('still recognizes real local video assets', () => {
        expect(
            isLocalAssetVideoForPreview({
                assetId: 'video_task_123',
                mimeType: 'video/mp4',
                fileName: 'videos/task.mp4',
            }),
        ).toBe(true);
    });
});
