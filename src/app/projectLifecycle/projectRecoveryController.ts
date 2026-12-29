import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { ProductionRun } from '../../utils/productionRun';
import type { loadProductionRunCheckpoint, reconcileProductionCheckpointWithCanvas, saveProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';

export interface ProjectRecoveryRuntime {
    document: GenerationDocumentSession;
    getState(): SafeCanvasAgentState;
    load: typeof loadProductionRunCheckpoint;
    reconcile: typeof reconcileProductionCheckpointWithCanvas;
    save: typeof saveProductionRunCheckpoint;
    getActive(): ProductionRun | null;
    publish(run: ProductionRun | null): void;
}

/** Restore checkpoint metadata only: never resubmit a model request or execute pending tool calls. */
export function createProjectRecoveryController(read: () => ProjectRecoveryRuntime) {
    let restoredToken: object | null = null;
    return {
        recover() {
            const runtime = read(), lease = runtime.document.lease();
            if (!lease.isCurrent() || restoredToken === lease.token) return;
            const checkpoint = runtime.load(lease.projectId);
            if (!checkpoint) {
                const active = runtime.getActive();
                if (active && (active.projectId ?? null) !== lease.projectId) runtime.publish(null);
                return;
            }
            if ((checkpoint.projectId ?? null) !== lease.projectId) return;
            const pendingDelivery = checkpoint.run.delivery?.config.autoSave && checkpoint.run.delivery.status === 'pending';
            if ((checkpoint.run.status === 'completed' || checkpoint.run.status === 'failed') && !pendingDelivery) {
                restoredToken = lease.token;
                return;
            }
            const canvas = runtime.getState();
            if ((canvas.projectId ?? null) !== lease.projectId || !lease.isCurrent()) return;
            if (canvas.nodes.length === 0) {
                runtime.publish(null);
                // Opening may publish the empty document before media hydration supplies nodes.
                // Do not consume this session's restore opportunity yet.
                return;
            }
            const reconciled = runtime.reconcile(checkpoint, canvas);
            if (!lease.isCurrent()) return;
            runtime.save({ run: reconciled.run, sessionId: reconciled.sessionId,
                canvasStateVersion: reconciled.canvasStateVersion, nodeIdContext: reconciled.nodeIdContext,
                receipts: reconciled.receipts, pendingToolCalls: reconciled.pendingToolCalls });
            restoredToken = lease.token;
            runtime.publish(reconciled.run);
        },
    };
}
