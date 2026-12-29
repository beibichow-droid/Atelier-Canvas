import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { keepRefreshedHistoryVisible, shouldShowHistoryItemInStorageMode } from '../globalOssMaterial';

describe('Codex history visibility', () => {
    const localCodexItem: HistoryItem = {
        id: 'codex-task-1',
        type: 'image',
        url: 'blob:codex-result',
        time: '22:30:00',
        status: 'completed',
        progress: 100,
        modelName: 'Codex 生图',
        _assetId: 'codex-task-1',
        apiConfig: {
            modelId: 'codex-image',
            baseUrl: 'codex://local/imagegen',
            apiKey: '',
        },
    };

    const ossCodexItem: HistoryItem = {
        ...localCodexItem,
        url: 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/codex-list.webp',
        originalUrl: 'https://qiaodoumayijiang.online/canvas-materials/images/codex.png',
        thumbnailUrl: 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/codex-list.webp',
        _ossRemoteUrl: 'https://qiaodoumayijiang.online/canvas-materials/images/codex.png',
        _ossThumbnailUrl: 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/codex-list.webp',
        ossUploaded: true,
        _globalOssUrlOnly: true,
        _assetId: undefined,
    };

    it('keeps a completed local Codex task in local history only', () => {
        expect(shouldShowHistoryItemInStorageMode(localCodexItem, false)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(localCodexItem, true)).toBe(false);
    });

    it('keeps a completed OSS Codex task in OSS history only', () => {
        expect(shouldShowHistoryItemInStorageMode(ossCodexItem, true)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(ossCodexItem, false)).toBe(false);
    });

    it('still shows an in-flight Codex task in both history modes', () => {
        const generating = { ...localCodexItem, status: 'generating' as const, _assetId: undefined, url: '' };
        expect(shouldShowHistoryItemInStorageMode(generating, false)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(generating, true)).toBe(true);
    });

    it('keeps completed 智能扩图 in both history modes', () => {
        const expandItem: HistoryItem = {
            id: 'expand-1',
            type: 'image',
            prompt: '智能扩图',
            url: 'https://cdn.example.com/expand.png',
            status: 'completed',
            progress: 100,
            _assetId: 'expand_asset',
        };
        expect(shouldShowHistoryItemInStorageMode(expandItem, true)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(expandItem, false)).toBe(true);
    });

    it('keeps completed 3D Fal results visible without a local asset id', () => {
        const item: HistoryItem = {
            id: '3d-1',
            type: '3d',
            prompt: 'A super cool space ship with details',
            url: 'https://v3.fal.media/files/elephant/model.glb',
            thumbnailUrl: 'https://v3.fal.media/files/elephant/thumb.png',
            status: 'completed',
            progress: 100,
            modelName: 'Hunyuan 3D Rapid - Fal',
        };
        expect(shouldShowHistoryItemInStorageMode(item, false)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(item, true)).toBe(true);
    });

    it('keeps a re-polled video in OSS history before the cloud copy lands', () => {
        const item: HistoryItem = {
            id: 'video-1',
            type: 'video',
            url: 'https://cdn.example.com/clip.mp4',
            status: 'completed',
            progress: 100,
            modelName: 'video',
        };
        expect(shouldShowHistoryItemInStorageMode(item, true)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode({ ...item, _assetId: 'video-1' }, true)).toBe(false);
        const generating = { ...item, status: 'generating' as const, url: '', _assetId: 'video-1' };
        const kept = keepRefreshedHistoryVisible([generating], [{ ...item, _assetId: 'video-1' }], true);
        expect(kept.items[0]._assetId).toBeUndefined();
        expect(kept.uploads).toEqual([{ id: 'video-1', url: 'https://cdn.example.com/clip.mp4', video: true }]);
        expect(keepRefreshedHistoryVisible([generating], [{ ...item, _assetId: 'video-1' }], false).uploads).toEqual([]);
    });
});
