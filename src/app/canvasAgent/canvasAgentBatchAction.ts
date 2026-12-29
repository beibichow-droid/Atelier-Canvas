import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { resolveCanvasAgentActionPayload } from '../../utils/canvasAgentActionEnvelope';
import type {
    CanvasAgentAction,
    CanvasAgentActionOptions,
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';
import {
    createCanvasAgentBatchContext,
    limitCanvasAgentBatchGeneration,
    resolveCanvasAgentBatchStep,
    resolveCanvasAgentGenerationQuota,
    updateCanvasAgentBatchContext,
} from './canvasAgentBatchPolicy';

export interface CanvasAgentBatchRuntime {
    getNodes: CanvasAgentMutationRuntime['getNodes'];
    executeAction: (
        message: CanvasAgentAction,
        options: CanvasAgentActionOptions,
    ) => Promise<CanvasAgentExecuteResult>;
}

/** Ordered command execution: each step sees current document state and owns its result. */
export async function executeCanvasAgentBatch(
    payload: CanvasAgentPayload,
    requestId: string | undefined,
    runtime: CanvasAgentBatchRuntime,
): Promise<CanvasAgentExecuteResult> {
    const items = Array.isArray(payload.actions) ? payload.actions : [];
    const context = createCanvasAgentBatchContext(runtime.getNodes());
    const quota = resolveCanvasAgentGenerationQuota(payload);
    const submittedIds = new Set<string>();
    const actionResults: NonNullable<CanvasAgentExecuteResult['actionResults']> = [];
    let batchError: string | undefined;
    let hasSuccessfulStep = false;

    for (let index = 0; index < items.length; index += 1) {
        const raw = items[index];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const step = raw as CanvasAgentPayload;
        const action = String(step.action || '').trim();
        if (!action || action === 'batch_actions') continue;
        const resolved = resolveCanvasAgentBatchStep(
            action, resolveCanvasAgentActionPayload(step), context, runtime.getNodes(),
        );
        if (resolved.unresolved.length) {
            batchError = `unresolved node id placeholder: ${resolved.unresolved.join(', ')}`;
            actionResults.push({ action, ok: false, error: batchError });
            continue;
        }
        const stepPayload = limitCanvasAgentBatchGeneration(
            action, resolved.payload, quota == null ? null : quota - submittedIds.size,
        );
        if (!stepPayload) {
            // Preserve the bridge's successful no-op receipt when quota is exhausted.
            actionResults.push({
                action, ok: true, nodeId: String(resolved.payload.nodeId || resolved.payload.id || ''),
            });
            continue;
        }

        let result: CanvasAgentExecuteResult;
        try {
            result = await runtime.executeAction({
                action,
                payload: stepPayload,
                requestId: typeof step.requestId === 'string'
                    ? step.requestId : requestId ? `${requestId}:${index}` : undefined,
            }, { deferFlush: true });
        } catch (error) {
            result = { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
        // Partial failure can still submit jobs. Keep those ids for quota and reconciliation.
        for (const id of result.submittedNodeIds || []) if (id) submittedIds.add(id);
        const stepOk = result.ok && result.partial !== true;
        actionResults.push({ action, ok: stepOk, nodeId: result.nodeId, error: result.error });
        hasSuccessfulStep ||= result.ok || result.partial === true || Boolean(result.submittedNodeIds?.length);
        if (!stepOk) batchError = result.error || `batch step failed: ${action}`;
        updateCanvasAgentBatchContext(context, action, stepPayload, result, runtime.getNodes());
    }

    const ok = actionResults.every((result) => result.ok);
    const submittedNodeIds = [...submittedIds];
    return {
        ok,
        error: batchError,
        submittedNodeIds,
        partial: !ok && hasSuccessfulStep,
        actionResults,
        hint: submittedNodeIds.length > 0
            ? `batch run_generation×${submittedNodeIds.length}`
            : ok ? 'batch_actions 完成' : batchError,
    };
}
