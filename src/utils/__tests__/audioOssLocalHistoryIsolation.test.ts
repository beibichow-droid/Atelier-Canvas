import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { HistoryItem } from '../../types';

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: vi.fn(() => false),
    };
});

import { isGlobalOssUploadEnabled } from '../mediaHostingOss';
import {
    filterHistoryByCurrentStorageMode,
    historyItemStorageModeFlags,
    isHistoryItemCloudStored,
    shouldShowHistoryItemInStorageMode,
} from '../globalOssMaterial';

const OSS_AUDIO =
    'https://qiaodoumayijiang.online/canvas-materials/Music/speech_abc.mp3';

describe('OSS 音频与本地历史隔离', () => {
    beforeEach(() => {
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false);
    });

    it('_globalOssUrlOnly 语音在本地模式隐藏（即使残留幽灵 _assetId）', () => {
        const item = {
            id: 'speech1',
            type: 'audio',
            status: 'completed',
            url: OSS_AUDIO,
            audioUrl: OSS_AUDIO,
            _globalOssUrlOnly: true,
            ossUploaded: true,
            _ossRemoteUrl: OSS_AUDIO,
            _assetId: 'speech_speech1',
            _audioAssetId: 'speech_speech1',
        } as HistoryItem;

        expect(shouldShowHistoryItemInStorageMode(item, false)).toBe(false);
        expect(shouldShowHistoryItemInStorageMode(item, true)).toBe(true);
        expect(historyItemStorageModeFlags(item)).toEqual({ local: false, oss: true });
        expect(filterHistoryByCurrentStorageMode([item])).toHaveLength(0);
    });

    it('缺 _globalOssUrlOnly 但 audioUrl 已是云端链时，本地模式仍隐藏', () => {
        const item = {
            id: 'speech2',
            type: 'audio',
            status: 'completed',
            url: OSS_AUDIO,
            audioUrl: OSS_AUDIO,
            ossUploaded: true,
            _ossRemoteUrl: OSS_AUDIO,
            _assetId: 'speech_speech2',
            _audioAssetId: 'speech_speech2',
        } as HistoryItem;

        expect(isHistoryItemCloudStored(item)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(item, false)).toBe(false);
        expect(shouldShowHistoryItemInStorageMode(item, true)).toBe(true);
    });

    it('纯本地语音仍出现在本地历史', () => {
        const item = {
            id: 'speech3',
            type: 'audio',
            status: 'completed',
            url: 'asset://localhost/Music/speech_local.mp3',
            _assetId: 'speech_speech3',
            _audioAssetId: 'speech_speech3',
        } as HistoryItem;

        expect(isHistoryItemCloudStored(item)).toBe(false);
        expect(shouldShowHistoryItemInStorageMode(item, false)).toBe(true);
        expect(shouldShowHistoryItemInStorageMode(item, true)).toBe(false);
        expect(filterHistoryByCurrentStorageMode([item])).toHaveLength(1);
    });
});
