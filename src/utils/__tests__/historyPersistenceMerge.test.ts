import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { isHistoryPromptPreview, toHistoryPromptPreview } from '../historyListLoadPolicy';
import { mergeHistoryForPersist, mergeHistoryItemSnapshots } from '../historyPersistence';

function item(overrides: Partial<HistoryItem> = {}): HistoryItem {
    return {
        id: 'task-1',
        type: 'image',
        url: '',
        time: '21:00:00',
        status: 'generating',
        progress: 5,
        modelName: 'Nano Banana 2 Lite',
        ...overrides,
    };
}

describe('mergeHistoryItemSnapshots', () => {
    it('keeps a local completed result over a stale disk generating snapshot', () => {
        const local = item({
            status: 'completed',
            progress: 100,
            url: 'blob:completed-result',
            _assetId: 'task-1',
        });
        const disk = item({ status: 'generating', progress: 5 });

        const merged = mergeHistoryItemSnapshots(local, disk);

        expect(merged.status).toBe('completed');
        expect(merged.progress).toBe(100);
        expect(merged.url).toBe('blob:completed-result');
    });

    it('keeps a completed disk snapshot when localStorage is stale generating', () => {
        const local = item({ status: 'generating', progress: 20 });
        const disk = item({
            status: 'completed',
            progress: 100,
            url: 'https://cdn.example.com/result.webp',
        });

        const merged = mergeHistoryItemSnapshots(local, disk);

        expect(merged.status).toBe('completed');
        expect(merged.url).toBe('https://cdn.example.com/result.webp');
    });

    it('preserves OSS result fields and fallback local cache metadata', () => {
        const oss = item({
            status: 'completed',
            progress: 100,
            url: 'https://bucket.example.com/thumb.webp',
            _ossRemoteUrl: 'https://bucket.example.com/original.png',
            _globalOssUrlOnly: true,
            ossUploaded: true,
        });
        const disk = item({
            status: 'generating',
            localFilePath: 'D:/cache/assets/task-1.png',
            _thumbnailAssetId: 'preview_task-1',
        });

        const merged = mergeHistoryItemSnapshots(oss, disk);

        expect(merged.status).toBe('completed');
        expect(merged._ossRemoteUrl).toContain('original.png');
        expect(merged.localFilePath).toContain('task-1.png');
        expect(merged._thumbnailAssetId).toBe('preview_task-1');
    });

    it('heals a generating snapshot that already contains a displayable result', () => {
        const fresh = item({
            status: 'generating',
            progress: 90,
            url: 'https://cdn.example.com/result.png',
        });
        const fallback = item({ status: 'generating', progress: 95 });

        const merged = mergeHistoryItemSnapshots(fresh, fallback);

        expect(merged.status).toBe('completed');
        expect(merged.progress).toBe(100);
        expect(merged.url).toContain('result.png');
    });

    it('prefers full prompt over cold-pack preview when merging snapshots', () => {
        const full = '完整提示词'.repeat(40);
        const local = item({
            status: 'completed',
            progress: 100,
            prompt: toHistoryPromptPreview(full),
        });
        const disk = item({
            status: 'completed',
            progress: 100,
            prompt: full,
            url: 'https://cdn.example.com/a.png',
        });

        const merged = mergeHistoryItemSnapshots(local, disk);
        expect(merged.prompt).toBe(full);
    });
});

describe('mergeHistoryForPersist', () => {
    it('does not let cold-pack preview overwrite full prompt or drop older items', () => {
        const full = '完整提示词正文'.repeat(30);
        const existing: HistoryItem[] = [
            item({
                id: 'keep-old',
                status: 'completed',
                progress: 100,
                prompt: 'older full',
                url: 'https://cdn.example.com/old.png',
                time: '10:00:00',
                timestamp: 100,
            }),
            item({
                id: 'task-1',
                status: 'completed',
                progress: 100,
                prompt: full,
                url: 'https://cdn.example.com/full.png',
                time: '12:00:00',
                timestamp: 200,
            }),
        ];
        const coldIncoming: HistoryItem[] = [
            item({
                id: 'task-1',
                status: 'completed',
                progress: 100,
                prompt: toHistoryPromptPreview(full),
                url: '',
                time: '12:00:00',
                timestamp: 200,
                _assetId: 'task-1',
            }),
        ];

        const merged = mergeHistoryForPersist(coldIncoming, existing);
        const task = merged.find((h) => h.id === 'task-1');
        const old = merged.find((h) => h.id === 'keep-old');

        expect(task?.prompt).toBe(full);
        expect(task?.url).toContain('full.png');
        expect(old?.prompt).toBe('older full');
    });

    it('keeps full prompt when cold incoming would otherwise replace empty sync LS authority', () => {
        // 模拟冷 key：sync getItem 为空时，existing 必须来自磁盘权威源；
        // 若 existing=[]，冷索引会整表落盘——此处断言合并侧在有权威源时仍保全文。
        const full = '场景身份板完整正文'.repeat(20);
        const diskAuthority: HistoryItem[] = [
            item({
                id: 'task-1',
                status: 'completed',
                progress: 100,
                prompt: full,
                url: 'https://cdn.example.com/a.png',
                sourceNodeId: 'node-1',
            }),
        ];
        const coldFromReact: HistoryItem[] = [
            item({
                id: 'task-1',
                status: 'completed',
                progress: 100,
                prompt: toHistoryPromptPreview(full),
                url: '',
                sourceNodeId: 'node-1',
            }),
        ];
        const merged = mergeHistoryForPersist(coldFromReact, diskAuthority);
        expect(merged[0]?.prompt).toBe(full);
        expect(isHistoryPromptPreview(merged[0]?.prompt)).toBe(false);
    });
});
