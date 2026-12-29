import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioGenerationMedia, studioHistoryImageEntry, studioHistoryVideoEntry, studioImageThumbnailUrl, studioMediaPreview, studioVideoPlaybackUrl } from './StudioGenerationMedia';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import type { HistoryItem } from '../../types';

const entry: CompactGenResultEntry = {
    id: 'motion-result', createdAt: 1, mediaType: 'video', content: 'https://media.example/result.mp4',
    originalUrl: 'https://media.example/result.mp4', thumbnailUrl: 'https://media.example/poster.webp',
    assetId: 'local-video', ossRemoteUrl: 'https://oss.example/result.mp4', globalOssUrlOnly: true, generatedImages: [],
};

afterEach(() => vi.unstubAllGlobals());
describe('shared studio video card', () => {
    it('shows only a thumbnail in the scene preview, keeping originals for explicit actions', () => {
        const original = 'https://cdn.example/images/original-4k.png', thumbnail = 'https://cdn.example/thumbnails/scene-list.webp';
        const image = { ...entry, mediaType: 'image' as const, content: original, originalUrl: original, thumbnailUrl: thumbnail, ossRemoteUrl: original };
        const html = renderToStaticMarkup(createElement(StudioGenerationMedia, { entry: image, thumbnailOnly: true, large: true }));
        expect(html).toContain(thumbnail);
        expect(html).not.toContain(original);
        expect(studioImageThumbnailUrl({ ...image, thumbnailUrl: original })).toBe('');
        const rawProvider = 'https://provider.example/result.png';
        expect(studioImageThumbnailUrl({ ...image, content: rawProvider, originalUrl: rawProvider, thumbnailUrl: rawProvider, ossThumbnailUrl: undefined })).toBe('');
        expect(studioImageThumbnailUrl({ ...image, content: 'data:image/png;base64,AAAA', originalUrl: 'data:image/png;base64,AAAA', thumbnailUrl: 'data:image/png;base64,AAAA', ossThumbnailUrl: undefined })).toBe('');
        expect(studioImageThumbnailUrl(image, 'http://asset.localhost/cache/thumbnails/preview_scene.webp')).toContain('preview_scene.webp');
    });
    it('shows only the poster at rest, without a video decoder or native controls', () => {
        const html = renderToStaticMarkup(createElement(StudioGenerationMedia, { entry }));
        expect(html).toContain('视频封面');
        expect(html).toContain(entry.thumbnailUrl);
        expect(html).not.toContain('<video');
        expect(html).not.toContain('controls');
    });
    it('passes original media, local asset and OSS identity into the shared lightbox', () => {
        vi.stubGlobal('HTMLImageElement', class {});
        vi.stubGlobal('HTMLVideoElement', class {});
        const button = { querySelector: () => null, getBoundingClientRect: () => ({ left: 10, top: 20, width: 380, height: 214 }) } as unknown as HTMLButtonElement;
        const preview = studioMediaPreview(entry, button, { title: '动作迁移', prompt: '角色跳舞' });
        expect(preview.item).toMatchObject({ type: 'video', url: entry.ossRemoteUrl, _assetId: entry.assetId, _ossRemoteUrl: entry.ossRemoteUrl, _globalOssUrlOnly: true, prompt: '角色跳舞' });
        expect(preview.motion).toMatchObject({ nodeId: 'studio-motion-result', src: entry.thumbnailUrl, rect: { width: 380, height: 214 } });
        expect(entry.originalUrl).toBe('https://media.example/result.mp4');
    });
    it('plays the hosted video when the stored address is only a poster', () => {
        const poster = { ...entry, originalUrl: 'https://oss.example/poster.webp', content: 'https://oss.example/poster.webp' };
        expect(studioVideoPlaybackUrl(poster)).toBe(entry.ossRemoteUrl);
        expect(studioVideoPlaybackUrl({ ...poster, ossRemoteUrl: undefined })).toBe('');
        expect(studioVideoPlaybackUrl(poster, 'blob:video')).toBe('blob:video');
    });
    it('opens a history image from the original file, not the list thumbnail', () => {
        const item = { id: 'shot', type: 'image', time: '', status: 'completed', progress: 100, modelName: 'seedream', url: 'https://cdn.example/thumbnails/shot.webp', originalUrl: 'https://cdn.example/images/shot.png', thumbnailUrl: 'https://cdn.example/thumbnails/shot.webp', _ossRemoteUrl: 'https://cdn.example/images/shot.png', _assetId: 'shot-local', _globalOssUrlOnly: true } as HistoryItem;
        const hosted = studioHistoryImageEntry(item);
        expect(hosted.originalUrl).toBe(item._ossRemoteUrl);
        expect(hosted.thumbnailUrl).toBe(item.thumbnailUrl);
        expect(hosted.assetId).toBeUndefined();
        expect(studioHistoryImageEntry({ ...item, _globalOssUrlOnly: false }).assetId).toBe('shot-local');
    });
    it('keeps the already displayed image for immediate preview without replacing the original', () => {
        class ImageElement {
            currentSrc = 'blob:loaded-thumbnail';
            src = 'https://cdn.example/thumbnail.webp';
            getBoundingClientRect() { return { left: 10, top: 20, width: 180, height: 120 }; }
        }
        vi.stubGlobal('HTMLImageElement', ImageElement);
        const image = new ImageElement();
        const button = { querySelector: (selector: string) => selector === 'img' ? image : null } as unknown as HTMLButtonElement;
        const original = 'https://cdn.example/original.png';
        const preview = studioMediaPreview({ ...entry, mediaType: 'image', originalUrl: original }, button, {});
        expect(preview.item.thumbnailUrl).toBe(image.currentSrc);
        expect(preview.motion?.src).toBe(image.currentSrc);
        expect(preview.item.url).toBe(original);
        expect(preview.item._assetId).toBe(entry.assetId);
    });
    it('downloads and plays the hosted video instead of the poster, and leaves local files on a local id', () => {
        const item = { id: 'job', type: 'video', time: '', status: 'completed', progress: 100, modelName: 'kling', url: 'https://cdn.example/thumbnails/job-poster-list.webp', originalUrl: 'https://cdn.example/videos/job.mp4', _ossRemoteUrl: 'https://cdn.example/videos/job.mp4', _globalOssUrlOnly: true } as HistoryItem;
        const hosted = studioHistoryVideoEntry(item);
        expect(hosted.originalUrl).toBe(item._ossRemoteUrl);
        expect(hosted.assetId).toBeUndefined();
        expect(studioHistoryVideoEntry({ ...item, _globalOssUrlOnly: false, _assetId: undefined }).assetId).toBe('job');
    });
});
