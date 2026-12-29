import type { CanvasNode, HistoryItem } from '../../types';
import { applyDistinctMjOssSlotsToHistoryItem, collectMjSideOutputGroupsFromCanvasNodes,
    collectMjSideOutputOssRemotesForHistoryItem } from '../../utils/globalOssMaterial';

/** Preserve the complete MJ output group before its canvas nodes disappear. */
export function preserveDeletedNodeHistory(nodesToDelete: CanvasNode[], allNodes: CanvasNode[], history: HistoryItem[]): HistoryItem[] {
    const deletesMjSideOutput = nodesToDelete.some((node) => {
        if (node.type !== 'input-image') return false;
        const st = (node.settings || {}) as Record<string, unknown>;
        return (
            Boolean(String(st._genBatchOutputSourceId || '').trim()) ||
            Number.isFinite(Number(st._genBatchOutputSlot))
        );
    });
    if (!deletesMjSideOutput) return history;

    // 删除单个槽位时也要带上同组其余 3 个节点，否则只能收集到 1 槽无法固化。
    const ownerIds = new Set(
        nodesToDelete
            .filter((n) => n.type === 'input-image')
            .map((n) =>
                String(
                    (n.settings as Record<string, unknown> | undefined)
                        ?._genBatchOutputSourceId || '',
                ).trim(),
            )
            .filter(Boolean),
    );
    const relatedNodes = allNodes.filter((n) => {
        if (n.type !== 'input-image') return false;
        const st = (n.settings || {}) as Record<string, unknown>;
        const owner = String(st._genBatchOutputSourceId || '').trim();
        if (owner && ownerIds.has(owner)) return true;
        return nodesToDelete.some((d) => d.id === n.id);
    });
    const groups = collectMjSideOutputGroupsFromCanvasNodes(
        relatedNodes.length > 0 ? relatedNodes : allNodes,
    );
    if (groups.length === 0) return history;

    let changed = false;
    const nextHistory = history.map((item) => {
        const histId = String(item.id || '').trim();
        const sourceId = String(item.sourceNodeId || '').trim();
        const group =
            groups.find((g) => g.historyTaskId && g.historyTaskId === histId) ||
            groups.find((g) => g.genSourceId && g.genSourceId === sourceId) ||
            // 旧数据无 task 标记：用侧输出反查兜底
            null;
        const remotes =
            group?.remotes ||
            collectMjSideOutputOssRemotesForHistoryItem(item, allNodes);
        const next = applyDistinctMjOssSlotsToHistoryItem(
            item,
            remotes,
            group?.thumbs,
        );
        if (next === item) return item;
        changed = true;
        return next;
    });
    return changed ? nextHistory : history;

}

