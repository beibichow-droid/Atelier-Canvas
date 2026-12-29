import type { CanvasNode } from '../../types';
import type { NodeCommandPorts } from './nodeCommandPorts';
import { collectDeletedNodePolls, normalizeNodeIds, planNodeDeletion } from './nodeDeletionPlan';

export function createNodeDeletionCommands(
    get: () => NodeCommandPorts, cancelPatches: (ids: ReadonlySet<string>) => void, active: () => boolean,
) {
    const preserveHistory = (deleted: CanvasNode[], all: CanvasNode[]) => {
        const p = get(), previous = p.historyRef.current;
        const next = p.io.preserveHistory(deleted, all, previous);
        if (next === previous) return;
        p.setHistory(next);
        // Load persistence lazily, but persist the latest history (not a stale pre-import array).
        void p.io.persistHistory(() => get().historyRef.current)
            .catch(error => p.io.report('删除节点后固化历史失败', error));
    };
    const deleteNodes = (nodeIds: string[]): boolean => {
        const p = get(), lease = p.document.lease(), ids = normalizeNodeIds(nodeIds);
        if (!active() || !lease.isCurrent() || !ids.size) return false;
        let receipt = planNodeDeletion([], ids);
        // Explicit command commit: React setters are not synchronous transactions.
        // Updaters only calculate data; IO runs once after commit, including in StrictMode.
        p.io.commitSync(() => {
            p.setNodes(previous => {
                if (!active() || !lease.isCurrent()) return previous;
                receipt = planNodeDeletion(previous, ids);
                return receipt.remaining;
            });
            p.setConnections(previous => active() && lease.isCurrent()
                ? previous.filter(c => !ids.has(c.from) && !ids.has(c.to)) : previous);
            p.setSelectedNodeId(previous => active() && lease.isCurrent() && previous && ids.has(previous) ? null : previous);
            p.setSelectedNodeIds(previous => {
                if (!active() || !lease.isCurrent() || ![...previous].some(id => ids.has(id))) return previous;
                return new Set([...previous].filter(id => !ids.has(id)));
            });
        });
        if (!receipt.deleted.length || !active() || !lease.isCurrent()) return false;
        cancelPatches(ids);
        const safely = (label: string, run: () => void) => {
            try { run(); } catch (error) { p.io.report(label, error); }
        };
        for (const id of ids) {
            safely('取消节点回填失败', () => p.io.cancelDeferred(id));
            safely('取消节点轮询失败', () => p.io.cancelPolling({ nodeId: id }));
        }
        safely('固化删除节点历史失败', () => preserveHistory(receipt.deleted, [...receipt.deleted, ...receipt.remaining]));
        for (const item of collectDeletedNodePolls(p.historyRef.current, receipt.remaining, ids)) {
            safely('取消任务轮询失败', () => p.io.cancelPolling({ taskId: item.id, nodeId: item.sourceNodeId }));
        }
        // Resolve ownership after lazy import: undo / another node may have reclaimed this URL.
        void p.io.cleanup(receipt.deleted, () => active() && lease.isCurrent() ? get().nodesRef.current : null)
            .catch(error => p.io.report('删除节点资源清理失败', error));
        return true;
    };
    return { deleteNodes, deleteNode: (id: string) => { deleteNodes([id]); }, preserveHistory };
}

