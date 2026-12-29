import type { HistoryItem } from '../types';

/** App 层 history 去重 + 删除时持久化（由 setHistory 包装调用） */
export function dedupeHistoryWithSideEffects(
    prev: HistoryItem[],
    newHistory: HistoryItem[],
): HistoryItem[] {
    const seen = new Map<string, HistoryItem>();
    const uniqueHistory: HistoryItem[] = [];

    for (const item of newHistory) {
        if (!seen.has(item.id)) {
            seen.set(item.id, item);
            uniqueHistory.push(item);
        } else if (import.meta.env.DEV) {
            console.warn(`[App] 发现重复的历史记录ID: ${item.id}，已自动过滤`);
        }
    }

    if (uniqueHistory.length < prev.length) {
        const nextIds = new Set(uniqueHistory.map((h) => String(h.id)));
        const removedIds = prev.filter((h) => !nextIds.has(String(h.id))).map((h) => String(h.id));
        const removedItems = prev.filter((h) => !nextIds.has(String(h.id)));
        void import('./historyPersistence').then(({ addDeletedHistoryIds, addDeletedHistoryUrls, persistHistoryToStorage }) => {
            addDeletedHistoryIds(removedIds);
            addDeletedHistoryUrls(removedItems);
            return persistHistoryToStorage(uniqueHistory);
        });
    }

    return uniqueHistory;
}
