import { afterEach, describe, expect, it } from 'vitest';
import { setCurrentLocalCacheRoot } from '../../utils/canvasStorageMode';
import {
    pickStudioProjectCoverFromPayload,
    pickStudioProjectCoverSourceFromPayload,
} from './studioProjectCover';

describe('pickStudioProjectCoverFromPayload', () => {
    it('prefers an image node thumbnail over later text nodes', () => {
        const url = pickStudioProjectCoverFromPayload(JSON.stringify({
            nodes: [
                { type: 'text', content: 'https://example.com/note.png' },
                { type: 'gen-image', thumbnailUrl: 'https://cdn.example.com/thumbnails/hero.webp' },
            ],
        }));
        expect(url).toBe('https://cdn.example.com/thumbnails/hero.webp');
    });

    it('ignores local session blobs and video files', () => {
        const url = pickStudioProjectCoverFromPayload(JSON.stringify({
            nodes: [
                { type: 'gen-video', thumbnailUrl: 'blob:https://local/1', content: 'https://cdn.example.com/clip.mp4' },
                { type: 'input-image', _ossThumbnailUrl: 'https://cdn.example.com/canvas-materials/thumbnails/a.webp' },
            ],
        }));
        expect(url).toBe('https://cdn.example.com/canvas-materials/thumbnails/a.webp');
    });
});

describe('pickStudioProjectCoverSourceFromPayload', () => {
    afterEach(() => setCurrentLocalCacheRoot(null));

    it('reads local-refs preview asset ids after ephemeral urls are stripped', () => {
        const source = pickStudioProjectCoverSourceFromPayload(JSON.stringify({
            persistFormat: 'local-refs',
            nodes: [
                {
                    id: 'node-hero',
                    type: 'gen-image',
                    content: '',
                    settings: { _localPreviewAssetId: 'node-hero', _localCacheAssetId: 'node-hero' },
                },
            ],
            assetIdToLocalPath: { 'node-hero': 'E:/cache/images/hero.webp' },
        }));
        expect(source).toEqual({ kind: 'localPath', value: 'E:/cache/images/hero.webp', isVideo: false });
    });

    it('keeps an asset id instead of a previous cache directory path', () => {
        setCurrentLocalCacheRoot('E:/huancun');
        const source = pickStudioProjectCoverSourceFromPayload(JSON.stringify({
            persistFormat: 'local-refs',
            nodes: [
                {
                    id: 'node-hero',
                    type: 'gen-image',
                    content: 'http://asset.localhost/C%3A/Users/zxyew/Downloads/%E6%96%B0%E7%94%BB%E5%B8%83%E7%BC%93%E5%AD%98/local/hero.jpg',
                    settings: { _localPreviewAssetId: 'node-hero', _localCacheAssetId: 'node-hero' },
                },
            ],
            assetIdToLocalPath: { 'node-hero': 'C:/Users/zxyew/Downloads/新画布缓存/local/hero.jpg' },
        }));
        expect(source).toEqual({ kind: 'assetId', value: 'node-hero', isVideo: false });
    });

    it('reads project asset refs as cover sources', () => {
        const source = pickStudioProjectCoverSourceFromPayload(JSON.stringify({
            nodes: [
                { type: 'input-image', content: { __projectAsset: true, key: 'hero-thumb' } },
            ],
        }));
        expect(source).toEqual({ kind: 'projectAsset', value: 'hero-thumb', isVideo: false });
    });

    it('marks gen-video covers so the sidebar can overlay a play icon', () => {
        const source = pickStudioProjectCoverSourceFromPayload(JSON.stringify({
            nodes: [
                { type: 'gen-video', videoPosterUrl: 'https://cdn.example.com/poster.jpg' },
            ],
        }));
        expect(source).toEqual({ kind: 'url', value: 'https://cdn.example.com/poster.jpg', isVideo: true });
    });
});
