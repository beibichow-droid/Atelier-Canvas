import type { CanvasNode, HistoryItem } from '../../types';
import type { NodeRuntimeTaskSnapshot } from '../../stores/taskRuntimeStore';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { getCompactGenResultEntries, isSafeMediaElementSrc, type CompactGenResultEntry } from '../../utils/compactGenVersions';
import { isAuxDownstreamHistoryItem, pickLatestHistoryForNode, resolveHistoryRuntimeNodeId } from '../../utils/historyTaskLifecycle';
import { studioGenerationMeta } from './studioGeneration';

/** Same first-match ordering as pickLatestHistoryForNode, indexed once per history update. */
export function studioGenerationHistoryIndex(history: HistoryItem[]) {
    const index = new Map<string, HistoryItem>();
    for (const item of history) {
        if (item.studioImageTool) index.set(`studio-image-tool:${item.id}`, item);
        const runtimeId = resolveHistoryRuntimeNodeId(item);
        if (runtimeId && !index.has(runtimeId)) index.set(runtimeId, item);
        if (!isAuxDownstreamHistoryItem(item) && item.sourceNodeId && !index.has(item.sourceNodeId)) index.set(item.sourceNodeId, item);
    }
    return index;
}

/** Submission may resolve before polling finishes. Only task/node terminal state can end the UI. */
export function studioGenerationTaskView(node: CanvasNode, history?: HistoryItem, runtime?: NodeRuntimeTaskSnapshot) {
    let entries = getCompactGenResultEntries(node);
    const task = runtime && runtime.status !== 'idle' && (!history || runtime.taskId === history.id) ? runtime : history;
    // Recover already completed shared history, including records from the old premature-error UI.
    if (!entries.length && history?.status === 'completed' && (history.type === 'image' || history.type === 'video')) {
        const urls = history.mjImages?.length ? history.mjImages : [history.originalUrl || history.url];
        entries = urls.flatMap((url, index): CompactGenResultEntry[] => {
            const assetId = history._mjAssetIds?.[index] || history._assetId;
            if (!assetId && !isSafeMediaElementSrc(url || '')) return [];
            return [{ id: `${history.id}:${index}`, createdAt: history.timestamp || history.startTime || 0,
                mediaType: history.type === 'video' ? 'video' : 'image', content: url || '', originalUrl: url || '',
                thumbnailUrl: history.mjThumbnails?.[index] || history.thumbnailUrl || url || '',
                assetId, videoPosterUrl: history.videoPosterUrl, ossRemoteUrl: history._ossRemoteUrl,
                ossThumbnailUrl: history._ossThumbnailUrl, globalOssUrlOnly: history._globalOssUrlOnly, generatedImages: [] }];
        });
    }
    if (entries.length) return { entries, running: false, error: '', label: '生成完成', progress: 100 };
    const progress = Math.min(99, Math.max(0, Math.round(task?.progress || 0)));
    if (task?.status === 'generating') return { entries, running: true, error: '', progress,
        label: progress > 0 ? `生成中 · ${progress}%` : '任务已提交，正在生成' };
    if (task?.status === 'completed') return { entries, running: false, error: '', progress: 100, label: '生成完成，正在读取作品' };
    const error = task?.status === 'failed' ? task.errorMsg || node.errorMsg || '生成失败，请查看错误详情。'
        : node.errorMsg || String(node.settings?.errorMsg || node.settings?.error || '');
    return { entries, running: !error, error, progress, label: '正在提交生成任务' };
}

/** Failed feed cards can leave the page. Shared history images stay where they are. */
export function studioGenerationErrorDismissible(view: { running: boolean; entries: readonly unknown[]; error: string }) {
    return !view.running && view.entries.length === 0 && view.error.length > 0;
}

/** One tick per prompt, same shape as the chat wave. */
export function studioGenerationLocatorItems(rounds: Array<{ id: string; prompt: string; running: boolean; failed: boolean }>) {
    return rounds.map(round => ({
        id: round.id,
        messageIndex: 0,
        query: round.prompt.replace(/\s+/g, ' ').trim().slice(0, 80) || '未命名创作',
        responsePreview: round.running ? '正在生成…' : round.failed ? '生成未完成' : '已完成',
    }));
}

/** Leaving 言绘 keeps the runner only while one of its own API tasks is still generating. */
export function studioGenerationHasLiveWork(nodes: CanvasNode[], history: HistoryItem[]) {
    return nodes.some(node => {
        if (!studioGenerationMeta(node)) return false;
        if (node.isGenerating || node.settings?.isGenerating === true) return true;
        if (taskRuntimeStore.getNodeSnapshot(node.id).status === 'generating') return true;
        return pickLatestHistoryForNode(history, node.id)?.status === 'generating';
    });
}
