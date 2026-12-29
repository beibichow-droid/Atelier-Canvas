import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryPersistence } from '../history/historyPersistencePlan';

const item = (id: string, patch: Partial<HistoryItem> = {}): HistoryItem => ({
    id, type: 'image', status: 'generating', progress: 0, prompt: 'test', ...patch,
} as HistoryItem);

describe('history persistence planning', () => {
    it('collects ALL completions and failures in one commit, excluding already terminal entries', () => {
        const before = [item('a'), item('b'), item('c'), item('done', { status: 'completed' })];
        const next = before.map((h) => ({ ...h, status: h.id === 'c' ? 'failed' as const : 'completed' as const }));
        const plan = planHistoryPersistence(before, next);
        expect(plan.changed).toBe(true);
        expect(plan.terminal.map((h) => h.id)).toEqual(['a', 'b', 'c']);
    });
    it('ignores pure progress, array reordering, and equal cloned MJ arrays', () => {
        const before = [item('a', { mjImages: ['a'] }), item('b')];
        expect(planHistoryPersistence(before, [{ ...before[1], progress: 20 }, { ...before[0], mjImages: ['a'] }]))
            .toEqual({ terminal: [], changed: false });
    });
    it.each([
        { remoteTaskId: 'remote' }, { falModelPath: 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d' }, { url: 'result' }, { thumbnailUrl: 'thumb' }, { videoPosterUrl: 'poster' },
        { errorMsg: 'failed' }, { mjNeedsSplit: true }, { _assetId: 'asset' }, { _ossThumbnailUrl: 'oss-thumb' },
        { _ossRemoteUrl: 'oss' }, { mjImages: ['result'] }, { mjThumbnails: ['thumb'] }, { _mjAssetIds: ['asset'] },
        { photoCraftProjectAssetId: 'local_photocraft_project' },
        { apiConfig: { modelId: 'model' } }, { apiConfig: { baseUrl: 'https://example.test' } },
        { studioTool: 'scene-generation' }, { sceneGeneration: { batchId: 'scene-batch', draft: { description: 'scene' } } },
        { eightDirections: { draft: { description: 'knight' }, cells: { front: { assetId: 'front-original', thumbnailUrl: 'front-preview' } }, warnings: [] } },
        { pixelCharacter: { draft: { description: 'knight' }, original: { url: '', assetId: 'raw' }, processed: { url: '', assetId: 'transparent' }, originalWidth: 1024, originalHeight: 1024 } },
        { characterActions: { batchId: 'actions-batch', actionId: 'motion-001', draft: { description: 'knight' }, frames: [] } },
    ])('persists existing meaningful metadata: %j', (patch) => {
        const before = [item('a')];
        expect(planHistoryPersistence(before, [item('a', patch as Partial<HistoryItem>)]).changed).toBe(true);
    });
    it('retains insertion, deletion and lifecycle changes without inferring delete tombstones', () => {
        expect(planHistoryPersistence([], [item('a')]).changed).toBe(true);
        expect(planHistoryPersistence([item('a')], []).changed).toBe(true);
        expect(planHistoryPersistence([item('a', { status: 'completed' })], [item('a')]).changed).toBe(true);
    });
    it('persists workspace save receipts after the provider has already completed', () => {
        const metadata = { scope: 'bot-video', requestId: 'request', messageId: 'reply', modelId: 'video', ratio: '16:9', resolution: '480P', phase: 'running' as const, workspaceSaveState: 'pending' as const };
        const pending = item('video', { type: 'video', status: 'completed', harnessImage: metadata });
        const saved = { ...pending, harnessImage: { ...metadata, workspaceSaveState: 'saved' as const, workspaceFiles: ['outputs/videos/original.mp4'] } };
        expect(planHistoryPersistence([pending], [saved]).changed).toBe(true);
        expect(planHistoryPersistence([saved], [{ ...saved, progress: 100 }]).changed).toBe(false);
    });
});
