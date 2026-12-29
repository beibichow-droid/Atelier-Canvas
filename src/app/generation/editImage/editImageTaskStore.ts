import type { GenerationDocumentSession } from '../generationDocumentSession';

type Selection = { x: number; y: number; width: number; height: number };
export type EditImageTaskSnapshot = Readonly<{ busy: boolean; progress: number; selection: Readonly<Selection> | null }>;
const IDLE: EditImageTaskSnapshot = Object.freeze({ busy: false, progress: 0, selection: null });

/** Transient task state only. No node arrays, media, credentials or duplicated history. */
export function createEditImageTaskStore(document?: GenerationDocumentSession) {
    const owners = new Map<string, { valid: () => boolean; snapshot: EditImageTaskSnapshot }>();
    const listeners = new Map<string, Set<() => void>>();
    const emit = (id: string) => { for (const listener of Array.from(listeners.get(id) || [])) listener(); };
    // One lifecycle listener per document-owned store, never one listener per progress event or node render.
    document?.subscribe(() => { const ids = [...owners.keys()]; owners.clear(); ids.forEach(emit); });
    return {
        read(id: string) { const owner = owners.get(id); return owner?.valid() ? owner.snapshot : IDLE; },
        subscribe(id: string, listener: () => void) {
            let group = listeners.get(id); if (!group) { group = new Set(); listeners.set(id, group); }
            group.add(listener);
            return () => { group!.delete(listener); if (!group!.size && listeners.get(id) === group) listeners.delete(id); };
        },
        claim(id: string, selection: Selection | null = null) {
            const lease = document?.lease(), valid = () => !lease || lease.isCurrent();
            if (!valid() || owners.get(id)?.valid()) return null;
            const owner = { valid, snapshot: Object.freeze({ busy: true, progress: 0,
                selection: selection ? Object.freeze({ ...selection }) : null }) as EditImageTaskSnapshot };
            owners.set(id, owner); emit(id);
            const current = () => owners.get(id) === owner && valid();
            return {
                valid, current,
                progress(value: number) {
                    if (!current() || Object.is(owner.snapshot.progress, value)) return;
                    owner.snapshot = Object.freeze({ ...owner.snapshot, progress: value }); emit(id);
                },
                release() {
                    if (owners.get(id) !== owner) return;
                    owners.delete(id); emit(id);
                    // Do not invalidate the lease: queued successful React publication must still commit.
                },
            };
        },
    };
}
export type EditImageTaskStore = ReturnType<typeof createEditImageTaskStore>;

/** One task owner, separate subscriptions for lifecycle and numeric progress. */
export function createEditImageTaskChannel(store: EditImageTaskStore, nodeId: string) {
    let lifecycle: Pick<EditImageTaskSnapshot, 'busy' | 'selection'> = { busy: false, selection: null };
    return {
        subscribe: (listener: () => void) => store.subscribe(nodeId, listener),
        readLifecycle() {
            const next = store.read(nodeId);
            if (next.busy !== lifecycle.busy || next.selection !== lifecycle.selection) {
                lifecycle = { busy: next.busy, selection: next.selection };
            }
            return lifecycle;
        },
        readProgress: () => store.read(nodeId).progress,
        claim: (selection: Parameters<typeof store.claim>[1]) => store.claim(nodeId, selection),
    };
}
export type EditImageTaskChannel = ReturnType<typeof createEditImageTaskChannel>;
