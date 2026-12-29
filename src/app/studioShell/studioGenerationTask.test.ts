import { describe, expect, it } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import { studioGenerationErrorDismissible, studioGenerationHasLiveWork, studioGenerationHistoryIndex, studioGenerationLocatorItems, studioGenerationTaskView } from './studioGenerationTask';
import { pickLatestHistoryForNode } from '../../utils/historyTaskLifecycle';

const node: CanvasNode = { id: 'output', type: 'gen-image', x: 0, y: 0, width: 300, height: 200,
    settings: { studioGenerationSettled: true } };
const history: HistoryItem = { id: 'task', sourceNodeId: node.id, type: 'image', url: '', time: '',
    status: 'generating', progress: 12, modelName: 'Nano Banana 2 Lite', remoteTaskId: 'remote-task' };

describe('independent async generation display', () => {
    it('indexes latest history without binding downstream edits to their source', () => {
        const items: HistoryItem[] = [
            { ...history, id: 'edit', prompt: '智能擦除', targetPreviewId: 'preview' },
            { ...history, id: 'latest' }, { ...history, id: 'older' },
            { ...history, id: 'target-only', sourceNodeId: undefined, targetPreviewId: 'target' },
            { ...history, id: 'spaces', sourceNodeId: ' spaced ' },
        ];
        const index = studioGenerationHistoryIndex(items);
        for (const id of ['output', 'preview', 'target', 'spaced', ' spaced ', 'missing']) expect(index.get(id)).toBe(pickLatestHistoryForNode(items, id));
        expect(index.get('output')?.id).toBe('latest');
    });
    it('does not treat a resolved submission or absent node generating flag as failure', () => {
        expect(studioGenerationTaskView(node, history)).toMatchObject({ running: true, error: '', progress: 12 });
        expect(studioGenerationTaskView(node)).toMatchObject({ running: true, error: '' });
    });
    it('follows runtime progress and terminal failure when history has not committed yet', () => {
        expect(studioGenerationTaskView(node, history, { taskId: 'task', status: 'generating', progress: 45, activeCount: 1 })).toMatchObject({ running: true, progress: 45 });
        expect(studioGenerationTaskView(node, history, { taskId: 'task', status: 'failed', progress: 0, activeCount: 0, errorMsg: 'Provider rejected input' })).toMatchObject({ running: false, error: 'Provider rejected input' });
    });
    it('recovers completed results from shared history despite the old local error', () => {
        const view = studioGenerationTaskView({ ...node, errorMsg: '上次任务未完成' }, { ...history, status: 'completed', url: 'https://media.example/result.png' });
        expect(view).toMatchObject({ running: false, error: '' });
        expect(view.entries[0].originalUrl).toBe('https://media.example/result.png');
    });
    it('keeps completed local assets and all slots available to the existing media resolver', () => {
        const view = studioGenerationTaskView(node, { ...history, status: 'completed', mjImages: ['content_ref:a', 'content_ref:b'], _mjAssetIds: ['a', 'b'] });
        expect(view.entries.map(entry => entry.assetId)).toEqual(['a', 'b']);
    });
    it('waits for result writeback after completion instead of fabricating a failure', () => {
        expect(studioGenerationTaskView(node, { ...history, status: 'completed' })).toMatchObject({ running: false, error: '', label: '生成完成，正在读取作品' });
    });
    it('shows actual submission and polling errors', () => {
        expect(studioGenerationTaskView({ ...node, errorMsg: '保存失败' })).toMatchObject({ running: false, error: '保存失败' });
        expect(studioGenerationTaskView(node, { ...history, status: 'failed', errorMsg: '任务超时' })).toMatchObject({ running: false, error: '任务超时' });
    });
    it('does not use runtime status from a different task', () => {
        expect(studioGenerationTaskView(node, { ...history, status: 'failed', errorMsg: '已失败' }, { taskId: 'old-task', status: 'generating', progress: 50, activeCount: 1 })).toMatchObject({ running: false, error: '已失败' });
    });
    it('allows removing only a failed card that has no picture', () => {
        const failed = studioGenerationTaskView(node, { ...history, status: 'failed', errorMsg: '任务超时' });
        const running = studioGenerationTaskView(node, history);
        const done = studioGenerationTaskView(node, { ...history, status: 'completed', url: 'https://media.example/result.png' });
        expect(studioGenerationErrorDismissible(failed)).toBe(true);
        expect(studioGenerationErrorDismissible(running)).toBe(false);
        expect(studioGenerationErrorDismissible(done)).toBe(false);
    });
    it('builds one wave tick per prompt and keeps only a live API task', () => {
        expect(studioGenerationLocatorItems([
            { id: 'a', prompt: '  雨夜街头  ', running: false, failed: false },
            { id: 'b', prompt: '', running: true, failed: false },
        ])).toEqual([
            { id: 'a', messageIndex: 0, query: '雨夜街头', responsePreview: '已完成' },
            { id: 'b', messageIndex: 0, query: '未命名创作', responsePreview: '正在生成…' },
        ]);
        const quiet = { ...node, settings: { studioGeneration: { sessionId: 's', roundId: 'r', createdAt: 1, prompt: '安静', references: [] } } };
        expect(studioGenerationHasLiveWork([quiet], [])).toBe(false);
        expect(studioGenerationHasLiveWork([quiet], [{ ...history, status: 'generating', sourceNodeId: quiet.id }])).toBe(true);
        expect(studioGenerationHasLiveWork([{ ...quiet, isGenerating: false, errorMsg: '失败' }], [{ ...history, status: 'failed', sourceNodeId: quiet.id }])).toBe(false);
    });
});
