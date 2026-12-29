import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { compactProductionExecuteResult } from '../../utils/productionRunCheckpoint';
import type { CanvasBridgeExecutionRuntime } from './canvasBridgeExecutionTypes';

export function createCanvasBridgeReceiptWriter(runtime: CanvasBridgeExecutionRuntime, input: {
    requestId: string; action: string; actionKey: string; runId: string | null; projectId: string | null;
}) {
    const startedAt = runtime.now();
    const write = (status: 'started' | 'succeeded' | 'failed', beforeRevision?: number, result?: CanvasAgentExecuteResult) => {
        if (!input.requestId || !input.runId) return;
        runtime.writeReceipt({
            requestId: input.requestId, actionKey: input.actionKey || undefined,
            runId: input.runId, projectId: input.projectId, tool: 'execute_canvas_action', action: input.action,
            status, startedAt, beforeRevision: result?.beforeRevision ?? beforeRevision,
            ...(result ? {
                finishedAt: runtime.now(), result: compactProductionExecuteResult(result),
                nodeIds: [...(result.affectedNodeIds ?? []), ...(result.nodeIds ?? []), ...(result.nodeId ? [result.nodeId] : [])],
                submittedNodeIds: result.submittedNodeIds, afterRevision: result.afterRevision,
                error: status === 'failed' ? result.error : undefined,
            } : {}),
        });
    };
    return {
        start: (revision?: number) => write('started', revision),
        finish: (result: CanvasAgentExecuteResult, revision?: number) => write(result.ok ? 'succeeded' : 'failed', revision, result),
    };
}
