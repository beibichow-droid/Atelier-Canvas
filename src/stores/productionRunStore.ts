import { useSyncExternalStore } from 'react';
import {
    completeProductionRunManually,
    reconcileProductionRunPermission,
    updateProductionRunPermission,
    type ProductionPermissionProfile,
    type ProductionRun,
} from '../utils/productionRun';
import { saveProductionRunCheckpoint } from '../utils/productionRunCheckpoint';
import { saveCanvasProductionPermission } from '../utils/canvasProductionPermission';
import { archiveProductionHistoryRecord } from '../utils/productionHistory';

type Listener = () => void;

let activeRun: ProductionRun | null = null;
let dismissedRunId: string | null = null;
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) listener();
}

const LIVE_PRODUCTION_STATUSES = new Set(['queued', 'planning', 'running', 'waiting_generation', 'waiting_approval']);

export function getActiveProductionRun(): ProductionRun | null {
    if (activeRun?.id === dismissedRunId && !LIVE_PRODUCTION_STATUSES.has(activeRun.status)) {
        return null;
    }
    return activeRun;
}

/** 包含已从当前卡片收起、但仍需完成后台落盘的运行记录。 */
export function getRetainedProductionRun(): ProductionRun | null {
    return activeRun;
}

export function publishProductionRun(run?: ProductionRun | null): void {
    let next = run ?? null;
    if (next) next = reconcileProductionRunPermission(next);
    if (
        activeRun?.id === next?.id &&
        activeRun?.updatedAt === next?.updatedAt &&
        activeRun?.status === next?.status &&
        activeRun?.currentStateVersion === next?.currentStateVersion
    ) {
        return;
    }
    activeRun = next;
    if (next?.id !== dismissedRunId) dismissedRunId = null;
    emit();
    if (next) {
        void import('./productionJobQueueStore')
            .then((mod) => archiveProductionHistoryRecord(next, mod.getProductionQueueJobs(next.id)))
            .catch(() => archiveProductionHistoryRecord(next));
    }
}

export function dismissProductionRun(runId: string): void {
    if (activeRun?.id !== runId) return;
    dismissedRunId = runId;
    emit();
}

/** 手动验收也必须同步 checkpoint，避免重启后恢复成仍在转动的旧状态。 */
export function completeActiveProductionRun(runId: string): boolean {
    if (activeRun?.id !== runId) return false;
    const next = completeProductionRunManually(activeRun);
    publishProductionRun(next);
    saveProductionRunCheckpoint({ run: next });
    return true;
}

/** 让通知或历史记录可以重新展开仍保留在内存中的任务。 */
export function revealProductionRun(runId: string): boolean {
    if (activeRun?.id !== runId) return false;
    if (dismissedRunId !== runId) return true;
    dismissedRunId = null;
    emit();
    return true;
}

export function setActiveProductionRunPermission(
    runId: string,
    permissionProfile: ProductionPermissionProfile,
): void {
    saveCanvasProductionPermission(permissionProfile);
    if (activeRun?.id !== runId) return;
    activeRun = updateProductionRunPermission(activeRun, permissionProfile);
    dismissedRunId = null;
    emit();
    window.dispatchEvent(new CustomEvent('productionRunPermissionChanged', {
        detail: { runId, permissionProfile },
    }));
}

export function subscribeProductionRun(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useActiveProductionRun(): ProductionRun | null {
    return useSyncExternalStore(subscribeProductionRun, getActiveProductionRun, getActiveProductionRun);
}
