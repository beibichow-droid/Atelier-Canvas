/** 付费入口共用文档闸门。不新建队列，也不替代节点 epoch。 */
export function requireCurrentGenerationDocument(isCurrent: () => boolean, action: string): void {
    if (!isCurrent()) throw new Error(`画布会话已失效，未${action}。`);
}

/**
 * 扩图/改图在点击时捕获文档租约；await 后必须复检同一租约，不能改查活的当前文档。
 * 无会话时回退传入闸门，夹具不传 session 仍可跑。
 */
export function captureGenerationDocumentGuard(
    documentSession: { lease(): { isCurrent: () => boolean } } | undefined,
    fallback: () => boolean,
    action: string,
): () => boolean {
    const lease = documentSession?.lease();
    const isCurrent = () => (lease ? lease.isCurrent() : fallback());
    requireCurrentGenerationDocument(isCurrent, action);
    return isCurrent;
}

/** Lifecycle identity only: canvas data remains in the existing document refs. */
export function createGenerationDocumentSession() {
    let projectId: string | null = null, loading = true, active = true, token = {};
    let controller = new AbortController();
    const listeners = new Set<() => void>();
    const invalidate = () => { token = {}; for (const listener of listeners) listener(); };
    const current = () => ({ projectId, ready: active && !loading, token, signal: controller.signal });
    return {
        current,
        replace(nextProjectId: string | null, nextLoading: boolean) {
            projectId = nextProjectId; loading = nextLoading; invalidate();
        },
        commit(nextProjectId: string | null, nextLoading: boolean) {
            if (projectId === nextProjectId && loading === nextLoading) return;
            projectId = nextProjectId; loading = nextLoading; invalidate();
        },
        activate() { if (!active) controller = new AbortController(); active = true; },
        dispose() { active = false; controller.abort(); invalidate(); },
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        lease() {
            const origin = current();
            const isCurrent = () => origin.ready && current().ready && token === origin.token;
            return { ...origin, isCurrent, assertCurrent() {
                if (!isCurrent()) throw new Error('画布项目已切换或尚未就绪，已停止本次生成派发。');
            } };
        },
    };
}
export type GenerationDocumentSession = ReturnType<typeof createGenerationDocumentSession>;
