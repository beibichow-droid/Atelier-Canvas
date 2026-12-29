import type { CanvasAgentAction } from './canvasAgentActionRuntime';
import type { CanvasBridgeExecutionRuntime } from './canvasBridgeExecutionTypes';
import { doesCanvasAgentActionGenerate } from './canvasAgentBatchPolicy';
import { assertCanvasBridgeScope } from './canvasBridgeExecutionPolicy';
import { CanvasBridgeCliUncertainError } from './canvasBridgeCli';

/** Generation must return a real in-app dispatch acknowledgement, never a CLI HTTP acceptance. */
export async function executeCanvasBridgeTransport(message: CanvasAgentAction,
    runtime: CanvasBridgeExecutionRuntime, runId: string | null) {
    assertCanvasBridgeScope(runtime, runId);
    let fallback = false;
    if (runtime.cliEnabled() && !doesCanvasAgentActionGenerate(String(message.action).trim(), message.payload ?? {})) {
        try { return await runtime.executeCli(message); }
        catch (error) {
            // A failed/late CLI call must not write its fallback into another document or run.
            assertCanvasBridgeScope(runtime, runId);
            if (error instanceof CanvasBridgeCliUncertainError) throw error;
            fallback = true;
        }
    }
    const result = await runtime.executeBuiltin(message);
    if (runtime.isCurrent() && (runtime.getActiveRun()?.id ?? null) === runId) {
        runtime.flush();
        await runtime.delay(24);
    }
    return fallback ? { ...result, cliFallback: true } : result;
}
