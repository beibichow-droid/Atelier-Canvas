import { getActiveProductionRun } from '../../stores/productionRunStore';
import { enqueueActiveProductionAction } from '../../stores/productionJobQueueStore';
import { lookupSucceededReceiptResult, upsertProductionActionReceipt } from '../../utils/productionRunCheckpoint';
import { captureProductionRunUndoBaseline, recordProductionRunCanvasMutation } from '../../utils/productionRunUndo';
import { isQdmCliEnabledForWrites, runQdmCli } from '../../utils/qdmCli';
import { executeCanvasBridgeCli } from './canvasBridgeCli';
import { assertCanvasBridgeScope } from './canvasBridgeExecutionPolicy';
import type { CanvasBridgeBindings } from './canvasBridgeBindings';
import type { CanvasBridgeExecutionRuntime } from './canvasBridgeExecutionTypes';

/** Adapt the existing application services; no second queue or document store. */
export function createCanvasBridgeRuntime(b: CanvasBridgeBindings, isCurrent: () => boolean, session: object,
    requireGenerationReceipt = false): CanvasBridgeExecutionRuntime {
    const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    const runtime: CanvasBridgeExecutionRuntime = {
        session, projectId: b.projectId, isCurrent,
        getState: b.getState, getNodes: () => b.nodesRef.current, getConnections: () => b.connectionsRef.current,
        getActiveRun: getActiveProductionRun,
        executeBuiltin: (message) => {
            const runId = getActiveProductionRun()?.id ?? null;
            return b.execute(message, { assertCurrent: () => assertCanvasBridgeScope(runtime, runId), requireGenerationReceipt,
                preserveGenerationSettings: requireGenerationReceipt });
        },
        executeCli: (message) => {
            const runId = getActiveProductionRun()?.id ?? null;
            return executeCanvasBridgeCli(message, { run: runQdmCli, delay,
                flush: () => { assertCanvasBridgeScope(runtime, runId); b.flushStateRef.current(); } });
        },
        cliEnabled: isQdmCliEnabledForWrites, delay,
        flush: () => { if (isCurrent()) b.flushStateRef.current(); },
        lookupReceipt: lookupSucceededReceiptResult, writeReceipt: upsertProductionActionReceipt,
        captureBaseline: captureProductionRunUndoBaseline, recordMutation: recordProductionRunCanvasMutation,
        enqueue: enqueueActiveProductionAction, now: Date.now,
    };
    return runtime;
}
