import { deleteProductionHistoryRecord } from './productionHistory';
import {
    clearProductionRunCheckpoint,
    loadProductionRunCheckpoint,
} from './productionRunCheckpoint';
import {
    cancelProductionQueue,
    deleteProductionQueueJobs,
} from '../stores/productionJobQueueStore';
import {
    getActiveProductionRun,
    publishProductionRun,
} from '../stores/productionRunStore';

export type DeleteProductionTaskResult = {
    historyDeleted: boolean;
    queueJobsDeleted: number;
    checkpointDeleted: boolean;
    activeRunDeleted: boolean;
};

/**
 * 删除一次 Production task 的运行元数据。已经落到画布上的节点和文件会保留，
 * 避免“删除任务”意外变成“删除作品”。
 */
export function deleteProductionTask(input: {
    runId: string;
    projectId?: string | null;
}): DeleteProductionTaskResult {
    const runId = String(input.runId || '').trim();
    if (!runId) {
        return { historyDeleted: false, queueJobsDeleted: 0, checkpointDeleted: false, activeRunDeleted: false };
    }

    const activeRun = getActiveProductionRun();
    const activeRunDeleted = activeRun?.id === runId;
    if (activeRunDeleted) {
        cancelProductionQueue({ runId });
        publishProductionRun(null);
    }
    const queueJobsDeleted = deleteProductionQueueJobs({ runId });
    const historyDeleted = deleteProductionHistoryRecord(runId);
    const checkpoint = loadProductionRunCheckpoint(input.projectId);
    const checkpointDeleted = checkpoint?.run.id === runId;
    if (checkpointDeleted) clearProductionRunCheckpoint(input.projectId);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('productionRunDeleted', {
            detail: { runId, projectId: input.projectId ?? null },
        }));
    }
    return { historyDeleted, queueJobsDeleted, checkpointDeleted, activeRunDeleted };
}
