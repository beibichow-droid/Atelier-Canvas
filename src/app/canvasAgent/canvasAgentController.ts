import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentAction, CanvasAgentActionOptions, CanvasAgentPayload } from './canvasAgentActionRuntime';
import type { prepareCanvasAgentAction } from './canvasAgentActionPreparation';
import { executeCanvasAgentBatch } from './canvasAgentBatchAction';
import { beginCanvasAgentWrite, endCanvasAgentWrite } from './canvasAgentWriteLock';
import type { CanvasNode } from '../../types';

export interface CanvasAgentControllerRuntime {
    prepare: (message: CanvasAgentAction, options?: CanvasAgentActionOptions) => ReturnType<typeof prepareCanvasAgentAction>;
    getNodes: () => CanvasNode[];
    executeCommand: (action: string, payload: CanvasAgentPayload, options?: CanvasAgentActionOptions) =>
        Promise<CanvasAgentExecuteResult | null>;
    scheduleFlush: (delayMs: number) => void;
    flushDocument?: () => void;
    background?: boolean;
}

function publishAfterWrite(runtime: CanvasAgentControllerRuntime, action: string): void {
    runtime.flushDocument?.();
    runtime.scheduleFlush(action === 'create_image_series' ? 80 : 60);
}

/** Transport-independent dispatcher. Each invocation and batch child owns its result. */
export function createCanvasAgentController(runtime: CanvasAgentControllerRuntime) {
    const execute = async (message: CanvasAgentAction, options?: CanvasAgentActionOptions): Promise<CanvasAgentExecuteResult> => {
        options?.assertCurrent?.();
        const prepared = runtime.prepare(message, options);
        if (prepared.kind === 'blocked') return prepared.result;
        const { action, payload } = prepared;
        if (!runtime.background) beginCanvasAgentWrite();
        try {
            if (action === 'batch_actions') {
                const result = await executeCanvasAgentBatch(payload, message.requestId, {
                    getNodes: runtime.getNodes,
                    executeAction: (child, childOptions) => execute(child, { ...options, ...childOptions }),
                });
                if (!options?.deferFlush) publishAfterWrite(runtime, action);
                return result;
            }
            const result = await runtime.executeCommand(action, payload, options);
            // Preserve the legacy no-op receipt and skip its redundant bridge flush.
            if (result && !options?.deferFlush) publishAfterWrite(runtime, action);
            return result ?? { ok: true };
        } finally {
            if (!runtime.background) endCanvasAgentWrite();
        }
    };
    return execute;
}
