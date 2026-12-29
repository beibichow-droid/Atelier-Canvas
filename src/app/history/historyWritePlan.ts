import type { HistoryItem } from '../../types';
import { isGeneratingHistoryProgressOnlyUpdate } from '../../utils/historyProgressCommitPolicy';
import { historyItemHasFrozenDuration, isHistoryItemStaleGenerating } from '../../utils/historyTaskLifecycle';

export type HistoryWriteOrigin = 'update' | 'storage';
export type HistoryUpdater = HistoryItem[] | ((previous: HistoryItem[]) => HistoryItem[]);
export interface HistoryWritePolicy {
    open(): boolean;
    heal(items: HistoryItem[]): HistoryItem[];
    pack(items: HistoryItem[]): HistoryItem[];
}

/** No scheduling or storage here. Healing retains the existing task-lifecycle policy. */
export function planHistoryWrite(previous: HistoryItem[], raw: HistoryItem[], origin: HistoryWriteOrigin, policy: HistoryWritePolicy) {
    const runtime: HistoryItem[] = [], removed: HistoryItem[] = [], duplicates: string[] = [];
    if (raw === previous) return { next: previous, runtime, removed, duplicates };
    if (isGeneratingHistoryProgressOnlyUpdate(previous, raw) && !raw.some(isHistoryItemStaleGenerating)) {
        for (let i = 0; i < raw.length; i++) {
            if (!Object.is(previous[i].progress, raw[i].progress)) runtime.push(raw[i]);
        }
        return { next: previous, runtime, removed, duplicates };
    }
    const previousById = new Map(previous.map(item => [String(item.id), item]));
    const seen = new Set<string>(), unique: HistoryItem[] = [];
    for (const candidate of policy.heal(raw)) {
        if (seen.has(candidate.id)) { duplicates.push(candidate.id); continue; }
        seen.add(candidate.id);
        const old = previousById.get(String(candidate.id));
        // Preserve object identity when the frozen values already match.
        const generationTime = old?.generationTime || candidate.generationTime;
        const item = old && historyItemHasFrozenDuration(old) &&
            (old.durationMs !== candidate.durationMs || generationTime !== candidate.generationTime)
            ? { ...candidate, durationMs: old.durationMs, generationTime } : candidate;
        unique.push(item);
        if (!old || old.status !== item.status || old.progress !== item.progress ||
            old.errorMsg !== item.errorMsg || old.remoteTaskId !== item.remoteTaskId || old.sourceNodeId !== item.sourceNodeId) {
            runtime.push(item);
        }
    }
    const open = policy.open();
    const packed = open ? unique : policy.pack(unique);
    // 逐条身份都没变时沿用旧数组：否则历史面板会在拖动/缩放期间随每次无变化的写入整列表重渲染。
    const next = packed.length === previous.length && packed.every((item, i) => item === previous[i])
        ? previous
        : packed;
    // Storage replacement and closed-panel cold compaction are never user deletions.
    // Keep the existing shorter-list contract used by HistoryPanel's setter.
    if (origin === 'update' && open && next.length < previous.length) {
        const ids = new Set(next.map(item => String(item.id)));
        removed.push(...previous.filter(item => !ids.has(String(item.id))));
    }
    return { next, runtime, removed, duplicates };
}
