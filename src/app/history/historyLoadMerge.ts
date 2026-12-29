import type { HistoryItem } from '../../types';
import { historyItemHasDistinctMjOssOriginals } from '../../utils/globalOssMaterial';
import { sortHistoryItemsNewestFirst } from '../../utils/historySort';
import { healStaleGeneratingHistoryItem } from '../../utils/historyTaskLifecycle';

/** Preserve in-flight runtime state and richer MJ originals on every page, not only the final pass. */
function mergeLoadedItem(memory: HistoryItem, disk: HistoryItem) {
    if (memory.status === 'generating' || disk.status === 'generating') return memory;
    if (historyItemHasDistinctMjOssOriginals(memory) && !historyItemHasDistinctMjOssOriginals(disk)) {
        return { ...disk, mjImages: memory.mjImages, mjThumbnails: memory.mjThumbnails || disk.mjThumbnails,
            selectedMjImageIndex: memory.selectedMjImageIndex ?? 0, _ossRemoteUrl: memory._ossRemoteUrl || disk._ossRemoteUrl,
            originalUrl: memory.originalUrl || disk.originalUrl, mjOriginalUrl: memory.mjOriginalUrl || disk.mjOriginalUrl,
            _globalOssUrlOnly: true, ossUploaded: true, remoteTaskId: memory.remoteTaskId || disk.remoteTaskId,
            apiConfig: memory.apiConfig || disk.apiConfig };
    }
    if ((memory.remoteTaskId && !disk.remoteTaskId) || (memory.apiConfig && !disk.apiConfig)) {
        return { ...disk, remoteTaskId: memory.remoteTaskId || disk.remoteTaskId, apiConfig: memory.apiConfig || disk.apiConfig };
    }
    return disk;
}
export function mergeHistoryPage(prev: HistoryItem[], incoming: HistoryItem[], appendOnly = false, baseline?: Map<string, HistoryItem>) {
    const next = new Map(prev.map(h => [String(h.id), h]));
    let changed = false;
    for (const item of incoming) {
        const id = String(item.id || '').trim(), old = next.get(id);
        if (!id || old === item || (appendOnly && old)) continue;
        if (baseline?.has(id) && !old) continue;
        const healed = old ? mergeLoadedItem(old, item) : healStaleGeneratingHistoryItem(item);
        if (healed === old) continue;
        next.set(id, healed); changed = true;
    }
    return changed ? sortHistoryItemsNewestFirst([...next.values()]) : prev;
}
/** Pure merge: persistence must happen outside React's updater. */
export function reconcileLoadedHistory(prev: HistoryItem[], healed: HistoryItem[], baseline?: Map<string, HistoryItem>) {
    const byId = new Map(healed.map(h => [String(h.id), h]));
    let repairedMjFromMemory = false;
    for (const item of prev) {
        const id = String(item.id), disk = byId.get(id);
        if (disk) {
            const merged = mergeLoadedItem(item, disk);
            if (merged !== disk && historyItemHasDistinctMjOssOriginals(item) && !historyItemHasDistinctMjOssOriginals(disk)) repairedMjFromMemory = true;
            byId.set(id, merged);
        } else if (item.status === 'generating' || !baseline?.has(id) || baseline.get(id) !== item ||
            (item.type === 'audio' && (item._globalOssUrlOnly || item.ossUploaded) && item.status === 'completed')) {
            byId.set(id, item);
        }
    }
    if (baseline) {
        const remaining = new Set(prev.map(h => String(h.id)));
        for (const id of baseline.keys()) if (!remaining.has(id)) byId.delete(id);
    }
    return { items: sortHistoryItemsNewestFirst([...byId.values()]), repairedMjFromMemory };
}
