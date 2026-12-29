import type { CanvasAgentAction } from './canvasAgentActionRuntime';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { ProductionRun } from '../../utils/productionRun';
import { buildProductionActionKey } from '../../utils/productionRunCheckpoint';
import type { CanvasBridgeExecutionOutcome, CanvasBridgeExecutionRuntime } from './canvasBridgeExecutionTypes';
import { assertCanvasBridgeScope, canvasBridgeQueueInput } from './canvasBridgeExecutionPolicy';
import { createCanvasBridgeReceiptWriter } from './canvasBridgeReceipts';
import { executeCanvasBridgeTransport } from './canvasBridgeTransport';

/** Queue/transport/receipt orchestration; it never owns the canvas document or generation queue. */
export async function executeCanvasBridgeRequest(message: CanvasAgentAction, runtime: CanvasBridgeExecutionRuntime,
    activeRun: ProductionRun | null): Promise<CanvasBridgeExecutionOutcome> {
    const requestId = String(message.requestId || '').trim();
    const action = String(message.action || '').trim(), payload = message.payload ?? {};
    const runId = activeRun?.id ?? null;
    const projectId = runtime.projectId; // Capture BEFORE any asynchronous work.
    const actionKey = activeRun ? buildProductionActionKey({ runId: activeRun.id, projectId, action, payload }) : '';
    const receipt = createCanvasBridgeReceiptWriter(runtime, { requestId, action, actionKey, runId, projectId });
    let beforeRevision: number | undefined;
    let confirmed: CanvasAgentExecuteResult | undefined;
    let started = false;
    try {
        assertCanvasBridgeScope(runtime, runId);
        if (activeRun && (activeRun.projectId ?? null) !== projectId) throw new Error('生产运行不属于当前画布项目。');
        const state = runtime.getState();
        const persisted = runtime.lookupReceipt(requestId, state, actionKey);
        if (persisted) return { result: { ...persisted }, cacheable: false };
        beforeRevision = state.stateVersion;
        receipt.start(beforeRevision);
        started = true;
        const executeAndMeasure = async () => {
            assertCanvasBridgeScope(runtime, runId);
            // Capture at actual dispatch, not before a potentially long wait in the queue.
            const beforeNodes = [...runtime.getNodes()], beforeConnections = [...runtime.getConnections()];
            beforeRevision = runtime.getState().stateVersion;
            if (runId) runtime.captureBaseline(runId, beforeNodes, beforeConnections, beforeRevision ?? 0);
            const result = await executeCanvasBridgeTransport(message, runtime, runId);
            confirmed = result;
            assertCanvasBridgeScope(runtime, runId);
            const afterRevision = runtime.getState().stateVersion;
            const mutation = runId ? runtime.recordMutation({ runId, beforeNodes, beforeConnections,
                afterNodes: runtime.getNodes(), afterConnections: runtime.getConnections(),
                afterRevision: afterRevision ?? beforeRevision ?? 0 }) : null;
            return { ...result, beforeRevision, afterRevision, affectedNodeIds: mutation?.affectedNodeIds ?? result.affectedNodeIds };
        };
        const queued = canvasBridgeQueueInput(action, payload, actionKey, requestId);
        const result = queued ? await runtime.enqueue(queued, executeAndMeasure) : await executeAndMeasure();
        confirmed = result;
        assertCanvasBridgeScope(runtime, runId);
        receipt.finish(result, beforeRevision);
        return { result, cacheable: true };
    } catch (error) {
        const result = { ...confirmed, ok: false, error: error instanceof Error ? error.message : String(error) };
        if (started) receipt.finish(result, beforeRevision);
        return { result, cacheable: false };
    }
}
