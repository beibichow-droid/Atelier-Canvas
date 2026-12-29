import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import {
    isHistoryBackupFolderOssUrl,
    deriveHistoryItemOssUrls,
    patchHistoryItemOssUrlFields,
} from '../historyOssBackup';
import {
    pickHistoryOssOriginalUrl,
    sanitizeHistoryItemOnLoad,
} from '../globalOssMaterial';

const BACKUP_FAKE =
    'https://example-bucket.oss-cn-beijing.aliyuncs.com/Generation%20History/images/116471-7-w9585pr1c';
const MATERIAL_ORIGINAL =
    'https://example-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/1784737317163-ut2n90lx-18068-4-q83kundso_0.png';
const MATERIAL_THUMB =
    'https://example-bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/1784737378014-sli0jjfb-18068-4-q83kundso_0-list.webp';

describe('global OSS history: reject Generation History fake URLs', () => {
    it('detects Generation History backup-folder URLs', () => {
        expect(isHistoryBackupFolderOssUrl(BACKUP_FAKE)).toBe(true);
        expect(isHistoryBackupFolderOssUrl(MATERIAL_ORIGINAL)).toBe(false);
        expect(isHistoryBackupFolderOssUrl(MATERIAL_THUMB)).toBe(false);
    });

    it('does not derive / patch Generation History paths for _globalOssUrlOnly items', () => {
        const item = {
            id: '116471-7-w9585pr1c',
            type: 'image',
            time: new Date().toISOString(),
            prompt: '',
            model: 'test',
            ossUploaded: true,
            _globalOssUrlOnly: true,
        } as HistoryItem;

        expect(deriveHistoryItemOssUrls(item)).toEqual({
            remoteUrl: null,
            thumbnailUrl: null,
        });
        expect(patchHistoryItemOssUrlFields(item)).toEqual({});
    });

    it('pickHistoryOssOriginalUrl skips backup fake URL and keeps canvas-materials original', () => {
        const item = {
            id: '116471-7-w9585pr1c',
            type: 'image',
            time: new Date().toISOString(),
            prompt: '',
            model: 'test',
            ossUploaded: true,
            _globalOssUrlOnly: true,
            _ossRemoteUrl: MATERIAL_ORIGINAL,
            originalUrl: BACKUP_FAKE,
            url: MATERIAL_THUMB,
            thumbnailUrl: MATERIAL_THUMB,
        } as HistoryItem;

        expect(pickHistoryOssOriginalUrl(item)).toBe(MATERIAL_ORIGINAL);
    });

    it('sanitizeHistoryItemOnLoad scrubs polluted Generation History fields', () => {
        const item = {
            id: '116471-7-w9585pr1c',
            type: 'image',
            time: new Date().toISOString(),
            prompt: '',
            model: 'test',
            ossUploaded: true,
            _globalOssUrlOnly: true,
            _ossRemoteUrl: BACKUP_FAKE,
            originalUrl: BACKUP_FAKE,
            url: MATERIAL_THUMB,
            thumbnailUrl: MATERIAL_THUMB,
            _ossThumbnailUrl: MATERIAL_THUMB,
        } as HistoryItem;

        const cleaned = sanitizeHistoryItemOnLoad(item);
        expect(cleaned._ossRemoteUrl).not.toBe(BACKUP_FAKE);
        expect(isHistoryBackupFolderOssUrl(cleaned._ossRemoteUrl)).toBe(false);
        expect(isHistoryBackupFolderOssUrl(cleaned.originalUrl)).toBe(false);
        expect(cleaned.url).toBe(MATERIAL_THUMB);
        expect(cleaned.thumbnailUrl).toBe(MATERIAL_THUMB);
    });

    it('pickHistoryOssOriginalUrl returns null when only backup fake URL remains', () => {
        const item = {
            id: '1559822-18-gqlbk9bpj',
            type: 'image',
            time: new Date().toISOString(),
            prompt: '',
            model: 'test',
            ossUploaded: true,
            _globalOssUrlOnly: true,
            _ossRemoteUrl: BACKUP_FAKE.replace('116471-7-w9585pr1c', '1559822-18-gqlbk9bpj'),
            originalUrl: BACKUP_FAKE.replace('116471-7-w9585pr1c', '1559822-18-gqlbk9bpj'),
            url: BACKUP_FAKE.replace('116471-7-w9585pr1c', '1559822-18-gqlbk9bpj'),
        } as HistoryItem;

        expect(pickHistoryOssOriginalUrl(item)).toBeNull();
    });

    it('findCanvasNodeOssOriginalForHistoryItem recovers from source gen-image node', async () => {
        const { findCanvasNodeOssOriginalForHistoryItem } = await import('../globalOssMaterial');
        const histId = '1388054-14-4t3tmp6hy';
        const item = {
            id: histId,
            type: 'image',
            time: new Date().toISOString(),
            prompt: '',
            model: 'test',
            sourceNodeId: 'gen-node-1',
            ossUploaded: true,
            _globalOssUrlOnly: true,
        } as HistoryItem;
        const nodes = [
            {
                id: 'gen-node-1',
                type: 'gen-image',
                x: 0,
                y: 0,
                width: 200,
                height: 200,
                content: MATERIAL_THUMB,
                settings: {
                    _ossRemoteUrl: MATERIAL_ORIGINAL,
                    _ossUrlOnlyMode: true,
                },
            },
        ] as any[];
        expect(findCanvasNodeOssOriginalForHistoryItem(item, nodes)).toBe(MATERIAL_ORIGINAL);
    });
});
