import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';

/** Bounded receipts are scoped to their originating project, including asynchronous completions. */
export function createCanvasAgentResultCache(limit = 100) {
    const entries = new Map<string, CanvasAgentExecuteResult>();
    const key = (projectId: string | null, requestId: string) => JSON.stringify([projectId, requestId]);
    return {
        get(projectId: string | null, requestId: string) {
            const result = requestId ? entries.get(key(projectId, requestId)) : undefined;
            return result ? { ...result } : undefined;
        },
        set(projectId: string | null, requestId: string, result: CanvasAgentExecuteResult) {
            if (!requestId) return;
            entries.set(key(projectId, requestId), { ...result });
            if (entries.size > limit) entries.delete(entries.keys().next().value!);
        },
    };
}
