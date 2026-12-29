import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasBridgeExecutionOutcome } from './canvasBridgeExecutionTypes';
import { createCanvasAgentResultCache } from './canvasAgentResultCache';

/** Do not share mutable receipt arrays between concurrent consumers. */
function copyResult(result: CanvasAgentExecuteResult): CanvasAgentExecuteResult {
    return { ...result,
        ...(result.referenceBindings ? { referenceBindings: result.referenceBindings.map((ref) => ({ ...ref })) } : {}),
        ...(result.nodeIds ? { nodeIds: [...result.nodeIds] } : {}),
        ...(result.submittedNodeIds ? { submittedNodeIds: [...result.submittedNodeIds] } : {}),
        ...(result.affectedNodeIds ? { affectedNodeIds: [...result.affectedNodeIds] } : {}),
        ...(result.deletedNodeIds ? { deletedNodeIds: [...result.deletedNodeIds] } : {}),
        ...(result.results ? { results: result.results.map((r) => ({ ...r })) } : {}),
        ...(result.actionResults ? { actionResults: result.actionResults.map((r) => ({ ...r })) } : {}),
    };
}
export function createCanvasBridgeRequestRegistry() {
    const sessions = new WeakMap<object, {
        pending: Map<string, Promise<CanvasAgentExecuteResult>>;
        cache: ReturnType<typeof createCanvasAgentResultCache>;
    }>();
    return (session: object, projectId: string | null, requestKey: string, isCurrent: () => boolean,
        execute: () => Promise<CanvasBridgeExecutionOutcome>): Promise<CanvasAgentExecuteResult> => {
        let entries = sessions.get(session);
        if (!entries) { entries = { pending: new Map(), cache: createCanvasAgentResultCache() }; sessions.set(session, entries); }
        const cached = entries.cache.get(projectId, requestKey);
        if (cached) return Promise.resolve(copyResult(cached));
        const pending = requestKey ? entries.pending.get(requestKey) : undefined;
        if (pending) return pending.then(copyResult);
        let settle!: (value: CanvasAgentExecuteResult) => void;
        const promise = new Promise<CanvasAgentExecuteResult>((resolve) => { settle = resolve; });
        if (requestKey) entries.pending.set(requestKey, promise);
        const finish = (outcome: CanvasBridgeExecutionOutcome) => {
            if (requestKey && outcome.cacheable && isCurrent()) entries!.cache.set(projectId, requestKey, copyResult(outcome.result));
            if (entries!.pending.get(requestKey) === promise) entries!.pending.delete(requestKey);
            settle(copyResult(outcome.result));
        };
        const fail = (error: unknown) => finish({ cacheable: false, result: { ok: false, error: error instanceof Error ? error.message : String(error) } });
        try { void execute().then(finish, fail); } catch (error) { fail(error); }
        return promise.then(copyResult);
    };
}
