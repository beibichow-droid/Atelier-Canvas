import type { CanvasNode, HistoryItem } from '../../types';

export function normalizeNodeIds(ids: string[]) {
    return new Set(ids.map(id => String(id || '').trim()).filter(Boolean));
}
export function planNodeDeletion(nodes: CanvasNode[], ids: ReadonlySet<string>) {
    const deleted = nodes.filter(node => ids.has(node.id));
    return { deleted, remaining: deleted.length ? nodes.filter(node => !ids.has(node.id)) : nodes };
}

/** Undo can restore the same id while the cleanup module is loading. */
export function selectDeletedNodesForCleanup(deleted: CanvasNode[], current: CanvasNode[]) {
    const restoredIds = new Set(current.map(node => node.id));
    return deleted.filter(node => !restoredIds.has(node.id));
}

/** A remote poller may still belong to another live node. */
export function collectDeletedNodePolls(history: HistoryItem[], remaining: CanvasNode[], ids: ReadonlySet<string>) {
    const remainingIds = new Set(remaining.map(node => node.id));
    const live = history.filter(item => remainingIds.has(String(item.sourceNodeId || '')) && !ids.has(String(item.sourceNodeId || '')));
    const sharedRemoteIds = new Set(live.filter(item => item.status === 'generating')
        .map(item => String(item.remoteTaskId || '').trim()).filter(Boolean));
    const sharedTaskIds = new Set(live.map(item => String(item.id || '')).filter(Boolean));
    return history.filter(item => item.status === 'generating' && ids.has(String(item.sourceNodeId || '')) &&
        !sharedRemoteIds.has(String(item.remoteTaskId || '').trim()) &&
        !sharedTaskIds.has(String(item.id || '')));
}
