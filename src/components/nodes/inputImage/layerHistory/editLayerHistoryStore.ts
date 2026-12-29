import type { CanvasNode } from '../../../../types';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import { mediaIdentity } from '../media/mediaDocument';
import { cloneLayers } from './layerChange';
import { checkedLayerChange } from './checkedLayerChange';
export type Change = { before: Layer[]; after: Layer[]; group?: object };
export type Outcome = { before: Layer[]; after: Layer[]; error?: string; ignored?: boolean };
type Status = Readonly<{ canUndo: boolean; canRedo: boolean; pending: boolean; error: string | null }>;
type Entry = { media: string; past: Change[]; future: Change[]; status: Status; pending: Set<object>; error: string | null };
const EMPTY: Status = Object.freeze({ canUndo: false, canRedo: false, pending: false, error: null });
export const nodeLayers = (node: CanvasNode) => (node.settings?.editImageLayers as Layer[] | undefined) || [];
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function createEditLayerHistoryStore(document?: GenerationDocumentSession) {
    const entries = new Map<string, Entry>(), mediaScopes = new Map<string, string>();
    const listeners = new Map<string, Set<() => void>>();
    const emit = (id: string) => { for (const listener of Array.from(listeners.get(id) || [])) listener(); };
    document?.subscribe(() => { const ids = [...entries.keys()]; entries.clear(); mediaScopes.clear(); ids.forEach(emit); });
    const entryFor = (node: CanvasNode) => {
        const media = mediaIdentity(node); let entry = entries.get(node.id);
        if (!entry || entry.media !== media) {
            entry = { media, past: [], future: [], status: EMPTY, pending: new Set(), error: null };
            entries.set(node.id, entry);
        }
        mediaScopes.set(node.id, media); return entry;
    };
    const status = (id: string) => {
        const entry = entries.get(id); if (!entry) return;
        const pending = !!entry.pending.size;
        const next = { canUndo: !pending && !!entry.past.length, canRedo: !pending && !!entry.future.length, pending, error: entry.error };
        if (!equal(next, entry.status)) { entry.status = Object.freeze(next); emit(id); }
    };
    const store = {
        /** Reconcile committed document membership, never viewport/component residency. */
        retainNodes(nodes: ReadonlyMap<string, CanvasNode>) {
            for (const id of mediaScopes.keys()) if (!nodes.has(id)) {
                mediaScopes.delete(id);
                if (entries.delete(id)) emit(id);
            }
        },
        /** Detached snapshots for diagnostics; observing roots must not consume undo/redo. */
        memoryRoots() { return [...entries.values()].flatMap(entry => [...entry.past, ...entry.future]
            .flatMap(change => [cloneLayers(change.before), cloneLayers(change.after)])); },
        accepts(node: CanvasNode) { const media = mediaScopes.get(node.id); return media === undefined || media === mediaIdentity(node); },
        read(id: string, media: string) { const entry = entries.get(id); return entry?.media === media ? entry.status : EMPTY; },
        subscribe(id: string, callback: () => void) {
            let group = listeners.get(id); if (!group) { group = new Set(); listeners.set(id, group); } group.add(callback);
            return () => { group!.delete(callback); if (!group!.size && listeners.get(id) === group) listeners.delete(id); };
        },
        reconcile(node: CanvasNode) { const entry = entries.get(node.id); mediaScopes.set(node.id, mediaIdentity(node));
            if (entry && entry.media !== mediaIdentity(node)) { entries.delete(node.id); emit(node.id); } },
        record(node: CanvasNode, before: Layer[], after: Layer[], group?: object) {
            if (equal(before, after)) return;
            const entry = entryFor(node), last = entry.past[entry.past.length - 1];
            if (group && last?.group === group && equal(last.after, before)) {
                last.after = cloneLayers(after);
                if (equal(last.before, last.after)) entry.past.pop();
            } else entry.past.push({ before: cloneLayers(before), after: cloneLayers(after), group });
            if (entry.past.length > 40) entry.past.shift();
            entry.future = []; entry.error = null; status(node.id);
        },
        peek(node: CanvasNode, direction: 'undo' | 'redo') {
            const entry = entries.get(node.id);
            if (!entry || entry.media !== mediaIdentity(node) || entry.pending.size) return null;
            const from = direction === 'undo' ? entry.past : entry.future;
            return from[from.length - 1] || null;
        },
        /** Reserve outside React; settle only from a committed receipt, never from an updater. */
        begin(node: CanvasNode, kind: 'edit' | 'undo' | 'redo' | 'skip', change?: Change, group?: object) {
            const entry = entryFor(node), token = {};
            entry.pending.add(token); entry.error = null; status(node.id);
            return (result: Outcome) => {
                if (entries.get(node.id) !== entry || !entry.pending.delete(token)) return;
                if (result.error) entry.error = result.error;
                else if (!result.ignored && !equal(result.before, result.after)) {
                    if (kind === 'edit') store.record(node, result.before, result.after, group);
                    else if (kind === 'undo' || kind === 'redo') {
                        const from = kind === 'undo' ? entry.past : entry.future, to = kind === 'undo' ? entry.future : entry.past;
                        if (from[from.length - 1] === change) { from.pop(); to.push(change!); }
                    }
                }
                status(node.id);
            };
        },
        // Compatibility for standalone callers without a document acknowledgement writer.
        take(node: CanvasNode, direction: 'undo' | 'redo') {
            const change = store.peek(node, direction); if (!change) return null;
            const before = direction === 'undo' ? change.after : change.before, after = direction === 'undo' ? change.before : change.after;
            const layers = nodeLayers(node), checked = checkedLayerChange(layers, before, after);
            if (checked.conflict || checked.layers === layers) return null;
            const finish = store.begin(node, direction, change); finish({ before: layers, after: checked.layers });
            return (current: Layer[]) => checkedLayerChange(current, before, after).layers;
        },
    };
    return store;
}
const documents = new WeakMap<GenerationDocumentSession, ReturnType<typeof createEditLayerHistoryStore>>();
export function reconcileEditLayerHistoryNodes(document: GenerationDocumentSession, nodes: ReadonlyMap<string, CanvasNode>) {
    documents.get(document)?.retainNodes(nodes);
}
/** Reading diagnostics must not create a store or a document subscription. */
export function getEditLayerHistoryMemoryRoots(document: GenerationDocumentSession) {
    return documents.get(document)?.memoryRoots() ?? [];
}
export function getEditLayerHistoryStore(document: GenerationDocumentSession) {
    let store = documents.get(document); if (!store) { store = createEditLayerHistoryStore(document); documents.set(document, store); } return store;
}
