import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

type Session = { id: number; initialText: string; lease: ReturnType<GenerationDocumentSession['lease']> };

/** 每个应用实例独立持有；只保存弹窗会话，不保存画布文档。 */
export function createSkillWorkflowSession() {
    let current: Session | null = null, nextId = 0;
    let unsubscribeDocument: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const emit = () => { for (const listener of listeners) listener(); };
    const isCurrent = (session: Session) => current === session && session.lease.isCurrent();
    const close = (expected?: Session) => {
        if (expected && current !== expected) return;
        unsubscribeDocument?.(); unsubscribeDocument = undefined;
        if (!current) return;
        current = null; emit();
    };
    return {
        getSnapshot: () => current,
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        isCurrent,
        close,
        open(initialText: string, document: GenerationDocumentSession) {
            const lease = document.lease();
            if (!lease.isCurrent()) return;
            unsubscribeDocument?.();
            const session: Session = { id: ++nextId, initialText, lease };
            current = session;
            unsubscribeDocument = document.subscribe(() => { if (!lease.isCurrent()) close(session); });
            emit();
        },
    };
}
export type SkillWorkflowSession = ReturnType<typeof createSkillWorkflowSession>;
