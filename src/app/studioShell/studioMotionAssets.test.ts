import { describe, expect, it, vi } from 'vitest';
import { motionCanvasAssets, motionHistoryAsset, readMotionAssetFile } from './studioMotionAssets';
import type { CanvasNode, HistoryItem } from '../../types';

const media = vi.hoisted(() => ({ local: vi.fn(), remote: vi.fn() }));
vi.mock('../../utils/helpers', async original => ({ ...await original<typeof import('../../utils/helpers')>(), getFullBlobForDisplayUrl: media.local }));
vi.mock('../../utils/chatLocalMedia', () => ({ fetchMediaUrlAsBlobForChat: media.remote }));

describe('motion source picker', () => {
    it('filters current canvas images and videos without changing their nodes', () => {
        const nodes = [
            { id: 'image', type: 'input-image', nodeName: '角色图', content: 'data:image/png;base64,a', settings: {} },
            { id: 'video', type: 'video-input', nodeName: '参考动作', content: 'https://example.invalid/action.mp4' },
            { id: 'empty', type: 'gen-image', content: '' },
            { id: 'text', type: 'text-node', content: '说明' },
            { id: 'audio', type: 'input-image', content: 'https://example.invalid/audio.mp3', settings: { mediaType: 'audio' } },
        ] as CanvasNode[];
        const before = JSON.stringify(nodes);
        expect(motionCanvasAssets(nodes, 'image').map(item => item.id)).toEqual(['image']);
        expect(motionCanvasAssets(nodes, 'video').map(item => item.id)).toEqual(['video']);
        expect(JSON.stringify(nodes)).toBe(before);
    });
    it('reads the original local asset instead of fetching a display thumbnail', async () => {
        const history = { id: 'history', type: 'image', url: 'https://example.invalid/thumb.png', originalUrl: 'https://example.invalid/original.png', _assetId: 'original-asset', prompt: '角色图' } as HistoryItem;
        media.local.mockResolvedValueOnce(new Blob(['original image'], { type: 'image/png' }));
        const file = await readMotionAssetFile(motionHistoryAsset(history));
        expect(await file.text()).toBe('original image');
        expect(media.local).toHaveBeenLastCalledWith(history.originalUrl, 'original-asset');
        expect(media.remote).not.toHaveBeenCalled();
        expect(history.url).toBe('https://example.invalid/thumb.png');
    });
    it('keeps cloud PS previews separate from locally cached layer projects', async () => {
        const history = { id: 'ps-record', type: 'image', url: 'https://example.invalid/thumbnail.jpg', originalUrl: 'https://example.invalid/preview.png',
            _globalOssUrlOnly: true, photoCraftProjectAssetId: 'local_photocraft_ps-record' } as HistoryItem;
        const asset = motionHistoryAsset(history);
        expect(asset.assetId).toBeUndefined();
        expect(asset.thumbnail).toBe(history.url);
        expect(asset.history?.photoCraftProjectAssetId).toBe(history.photoCraftProjectAssetId);
        media.local.mockResolvedValueOnce(null);
        media.remote.mockResolvedValueOnce(new Blob(['cloud image'], { type: 'image/png' }));
        expect(await (await readMotionAssetFile(asset)).text()).toBe('cloud image');
        expect(media.local).toHaveBeenLastCalledWith(history.originalUrl, undefined);
        expect(media.remote).toHaveBeenLastCalledWith(history.originalUrl);
    });
    it('falls back to the original remote video while retaining its type for upload validation', async () => {
        media.local.mockResolvedValueOnce(null);
        media.remote.mockResolvedValueOnce(new Blob(['video'], { type: 'video/webm' }));
        const history = { id: 'video', type: 'video', url: 'https://example.invalid/poster.png', originalUrl: 'https://example.invalid/source.webm', prompt: '动作' } as HistoryItem;
        const file = await readMotionAssetFile(motionHistoryAsset(history));
        expect(media.remote).toHaveBeenLastCalledWith(history.originalUrl);
        expect(file.name).toBe('动作.webm');
        expect(file.type).toBe('video/webm');
    });
    it('reports a missing original instead of importing an empty history record', async () => {
        media.local.mockResolvedValueOnce(null);
        const history = { id: 'missing', type: 'video', url: '' } as HistoryItem;
        await expect(readMotionAssetFile(motionHistoryAsset(history))).rejects.toThrow('原始素材不可用');
    });
});
