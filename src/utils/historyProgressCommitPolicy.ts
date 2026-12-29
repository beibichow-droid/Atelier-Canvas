import type { HistoryItem } from '../types';

function historyItemEqualExceptProgress(previous: HistoryItem, next: HistoryItem): boolean {
    const previousRecord = previous as HistoryItem & Record<string, unknown>;
    const nextRecord = next as HistoryItem & Record<string, unknown>;

    for (const key of Object.keys(previousRecord)) {
        if (key === 'progress') continue;
        if (!Object.is(previousRecord[key], nextRecord[key])) return false;
    }
    for (const key of Object.keys(nextRecord)) {
        if (key === 'progress') continue;
        if (!Object.is(previousRecord[key], nextRecord[key])) return false;
    }
    return true;
}

/**
 * 纯生成进度属于运行态：它应更新 taskRuntimeStore，而不是提交 App.history。
 * 只有数组结构、任务身份及 progress 之外的全部字段均保持不变时才允许跳过。
 */
export function isGeneratingHistoryProgressOnlyUpdate(
    previous: readonly HistoryItem[],
    next: readonly HistoryItem[],
): boolean {
    if (previous === next || previous.length !== next.length) return false;

    let hasProgressChange = false;
    for (let index = 0; index < previous.length; index += 1) {
        const previousItem = previous[index];
        const nextItem = next[index];
        if (previousItem === nextItem) continue;
        if (String(previousItem.id) !== String(nextItem.id)) return false;
        if (previousItem.status !== 'generating' || nextItem.status !== 'generating') return false;
        if (!historyItemEqualExceptProgress(previousItem, nextItem)) return false;
        if (!Object.is(previousItem.progress, nextItem.progress)) hasProgressChange = true;
    }
    return hasProgressChange;
}
