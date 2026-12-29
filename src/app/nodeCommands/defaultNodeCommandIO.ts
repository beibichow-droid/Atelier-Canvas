import type { NodeCommandIO } from './nodeCommandPorts';
import { flushSync } from 'react-dom';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { cancelDeferredCanvasUpdatesForNode } from '../../utils/canvasDragState';
import { preserveDeletedNodeHistory } from './preserveDeletedNodeHistory';
import { selectDeletedNodesForCleanup } from './nodeDeletionPlan';

export const defaultNodeCommandIO: NodeCommandIO = {
    schedule: callback => requestAnimationFrame(callback),
    cancel: handle => cancelAnimationFrame(handle),
    commitSync: flushSync,
    generating: setNodeGeneratingVisual,
    progress: (id, value) => { taskRuntimeStore.updateLatestProgressForNode(id, value); },
    runtimeOwned: id => !!taskRuntimeStore.getNodeGeneratingSnapshot(id),
    cancelDeferred: cancelDeferredCanvasUpdatesForNode,
    cancelPolling: detail => { window.dispatchEvent(new CustomEvent('cancelPolling', { detail })); },
    preserveHistory: preserveDeletedNodeHistory,
    async persistHistory(latest) {
        const { persistHistoryToStorage } = await import('../../utils/historyPersistence');
        return persistHistoryToStorage(latest(), { force: true });
    },
    async cleanup(deleted, current) {
        const { cleanupNodesBatch } = await import('../../utils/nodeCleanup');
        const nodes = current();
        if (!nodes) return;
        cleanupNodesBatch(selectDeletedNodesForCleanup(deleted, nodes), nodes);
    },
    report: (message, error) => console.warn('[NodeCommands] ' + message, error),
};
