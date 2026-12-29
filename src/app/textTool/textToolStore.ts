import type { TextDraft } from './textToolTypes';

/** Transient UI only. Draft and drag consumers select separate snapshots; App observes only drag identity. */
export function createTextToolStore() {
    let draft: TextDraft | null = null, draggingId: string | null = null;
    const listeners = new Set<() => void>();
    const emit = () => { for (const listener of listeners) listener(); };
    return {
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        getDraft: () => draft,
        getDraggingId: () => draggingId,
        setDraft(next: TextDraft | null) {
            if (draft === next || (draft && next && Object.keys(draft).every(key => draft![key as keyof TextDraft] === next[key as keyof TextDraft]))) return;
            draft = next; emit();
        },
        setDraggingId(next: string | null) { if (next === draggingId) return; draggingId = next; emit(); },
    };
}
export type TextToolStore = ReturnType<typeof createTextToolStore>;
