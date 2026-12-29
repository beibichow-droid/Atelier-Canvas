import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../../types';
import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import { createGenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { mediaIdentity } from '../media/mediaDocument';
import { applyLayerChange, cloneLayers } from './layerChange';
import { getEditLayerHistoryStore, getEditLayerHistoryMemoryRoots, reconcileEditLayerHistoryNodes } from './editLayerHistoryStore';
const layer = (id = 'a', opacity = 100): Layer => ({ id, name: id, content: `image-${id}`, bounds: { x: 1, y: 2, width: 30, height: 40 }, opacity, visible: true });
const node = (layers: Layer[], content = 'source'): CanvasNode => ({ id: 'n', type: 'input-image', x: 0, y: 0, width: 300, height: 200, content, settings: { editImageLayers: layers } });
function fixture() { const document = createGenerationDocumentSession(); document.replace('p', false); return { document, store: getEditLayerHistoryStore(document) }; }
it('diagnostic reads do not create stores or subscribe to documents', () => {
    const document = createGenerationDocumentSession(), subscribe = vi.spyOn(document, 'subscribe');
    expect(getEditLayerHistoryMemoryRoots(document)).toEqual([]);
    expect(subscribe).not.toHaveBeenCalled();
});
it('document reconciliation releases deleted nodes but keeps mounted and offscreen node history', () => {
    const { document, store } = fixture(), kept = node([]), deleted = { ...node([]), id: 'deleted' };
    store.record(kept, [], [layer('kept')]);
    store.record(deleted, [], [layer('deleted')]);
    const off = store.subscribe(kept.id, () => {}); off();
    reconcileEditLayerHistoryNodes(document, new Map([[kept.id, kept]]));
    expect(getEditLayerHistoryMemoryRoots(document).flat().map(item => item.id)).toEqual(['kept']);
    expect(store.read(kept.id, mediaIdentity(kept)).canUndo).toBe(true);
    expect(store.read(deleted.id, mediaIdentity(deleted)).canUndo).toBe(false);
});
it('deleted node pending receipts cannot repopulate history, including reuse of the same ID', () => {
    const { document, store } = fixture(), n = node([]);
    const finish = store.begin(n, 'edit');
    reconcileEditLayerHistoryNodes(document, new Map());
    store.record(n, [], [layer('new')]);
    finish({ before: [], after: [layer('late')] });
    expect(getEditLayerHistoryMemoryRoots(document).flat().map(item => item.id)).toEqual(['new']);
});
it('empty document reconciliation does not allocate a history store', () => {
    const document = createGenerationDocumentSession(), subscribe = vi.spyOn(document, 'subscribe');
    reconcileEditLayerHistoryNodes(document, new Map());
    expect(subscribe).not.toHaveBeenCalled();
});
it('diagnostic snapshots retain undo and redo assets without exposing mutable history', () => {
    const { document, store } = fixture(), a = { ...layer(), content: 'blob:old' }, b = { ...layer(), content: 'blob:new' };
    store.record(node([a]), [a], [b]);
    const roots = getEditLayerHistoryMemoryRoots(document);
    expect(roots.flat().map(item => item.content)).toEqual(['blob:old', 'blob:new']);
    roots[0][0].content = 'mutated'; roots[0][0].bounds.x = 999;
    expect(store.take(node([b]), 'undo')!([b])).toEqual([a]);
    expect(getEditLayerHistoryMemoryRoots(document).flat().map(item => item.content)).toEqual(['blob:old', 'blob:new']);
    expect(store.take(node([a]), 'redo')!([a])).toEqual([b]);
});
it('replaced media and same-ID project reload remove their historical roots', () => {
    const { document, store } = fixture();
    store.record(node([]), [], [layer()]); store.reconcile(node([], 'replacement'));
    expect(getEditLayerHistoryMemoryRoots(document)).toEqual([]);
    store.record(node([], 'replacement'), [], [layer()]); document.replace('p', false);
    expect(getEditLayerHistoryMemoryRoots(document)).toEqual([]);
});
it('clones bounds so later dragging does not mutate undo snapshots', () => {
    const original = [layer()], snapshot = cloneLayers(original); original[0].bounds.x = 90; expect(snapshot[0].bounds.x).toBe(1);
});
it('property edits and undo preserve unrelated concurrently added layers', () => {
    const a = layer(), b = layer('b'), changed = layer('a', 40);
    const edited = applyLayerChange([a, b], [a], [changed]); expect(edited).toEqual([changed, b]); expect(edited[1]).toBe(b);
    expect(applyLayerChange(edited, [changed], [a])).toEqual([a, b]);
});
it('conflicting layer replacements are not overwritten or removed', () => {
    const old = layer(), replacement = { ...old, content: 'manual-replacement' }, current = [replacement];
    expect(applyLayerChange(current, [old], [layer('a', 20)])).toBe(current);
    expect(applyLayerChange(current, [old], [])).toBe(current);
});
it('append undo removes only its own unchanged result and redo does not duplicate IDs', () => {
    const a = layer(), b = layer('b'); expect(applyLayerChange([a, b], [a], [])).toEqual([b]);
    const current = [a, b]; expect(applyLayerChange(current, [], [a])).toBe(current);
});
it('remove and restore reinsert at the original known neighboring layer', () => {
    const a = layer(), b = layer('b'), c = layer('c');
    const removed = applyLayerChange([a, b, c], [a, b, c], [a, c]); expect(removed).toEqual([a, c]);
    expect(applyLayerChange(removed, [a, c], [a, b, c])).toEqual([a, b, c]);
});
it('reorder is reversible and preserves unrelated layers occupying other slots', () => {
    const a = layer(), b = layer('b'), extra = layer('extra');
    const reordered = applyLayerChange([a, extra, b], [a, b], [b, a]); expect(reordered).toEqual([b, extra, a]);
    expect(applyLayerChange(reordered, [b, a], [a, b])).toEqual([a, extra, b]);
});
it('a concurrently changed order is not overwritten', () => {
    const a = layer(), b = layer('b'), c = layer('c'), current = [c, a, b];
    expect(applyLayerChange(current, [a, b, c], [b, a, c])).toBe(current);
});
it('empty and no-op deltas retain array identity', () => {
    const current: Layer[] = []; expect(applyLayerChange(current, [], [])).toBe(current);
    const a = [layer()]; expect(applyLayerChange(a, cloneLayers(a), cloneLayers(a))).toBe(a);
});
it('document-owned undo and redo survive observer unmount/remount', () => {
    const { document, store } = fixture(), a = layer(), changed = layer('a', 30), n = node([a]);
    const first = vi.fn(), off = store.subscribe(n.id, first); store.record(n, [a], [changed]); off();
    const remounted = getEditLayerHistoryStore(document); expect(remounted.read(n.id, mediaIdentity(n)).canUndo).toBe(true);
    const apply = remounted.take(node([changed]), 'undo')!; expect(apply([changed])).toEqual([a]);
    const redo = remounted.take(node([a]), 'redo')!; expect(redo([a])).toEqual([changed]); expect(first).toHaveBeenCalledOnce();
});
it('async append has an inverse without stale full-list snapshots', () => {
    const { store } = fixture(), result = layer('result'), concurrent = layer('concurrent');
    store.record(node([]), [], [result]); const undo = store.take(node([concurrent, result]), 'undo')!;
    expect(undo([concurrent, result])).toEqual([concurrent]);
});
it('source replacement rejects old history and reconcile resets buttons', () => {
    const { store } = fixture(), n = node([layer()]); store.record(n, [], [layer()]);
    const replacement = node([], 'replacement'); expect(store.take(replacement, 'undo')).toBeNull();
    store.reconcile(replacement); expect(store.read(n.id, mediaIdentity(replacement)).canUndo).toBe(false);
    expect(store.accepts(n)).toBe(false); // Even before the replacement has made its first edit.
    store.record(replacement, [], [layer('new')]); expect(store.accepts(n)).toBe(false);
});
it('project replacement clears stacks immediately, including equal project ID reloads', () => {
    const { store, document } = fixture(), n = node([layer()]), listener = vi.fn(); store.subscribe(n.id, listener);
    store.record(n, [], [layer()]); document.replace('p', false);
    expect(store.take(n, 'undo')).toBeNull(); expect(store.read(n.id, mediaIdentity(n)).canUndo).toBe(false); expect(listener).toHaveBeenCalledTimes(2);
});
it('history remains capped at 40 commands', () => {
    const { store } = fixture(); for (let i = 0; i < 45; i++) store.record(node([layer('a', i)]), [layer('a', i)], [layer('a', i + 1)]);
    let layers = [layer('a', 45)], count = 0, apply;
    while ((apply = store.take(node(layers), 'undo'))) { layers = apply(layers); count++; }
    expect(count).toBe(40); expect(layers[0].opacity).toBe(5);
});
it('new edits invalidate redo and notify only the owning node', () => {
    const { store } = fixture(), n = node([layer()]), other = vi.fn(); store.subscribe('other', other);
    store.record(n, [], [layer()]); store.take(n, 'undo'); expect(store.read(n.id, mediaIdentity(n)).canRedo).toBe(true);
    store.record(node([]), [], [layer('b')]); expect(store.read(n.id, mediaIdentity(n)).canRedo).toBe(false); expect(other).not.toHaveBeenCalled();
});
it('conflicting undo does not consume the history entry', () => {
    const { store } = fixture(); store.record(node([]), [], [layer()]);
    expect(store.take(node([{ ...layer(), content: 'external' }]), 'undo')).toBeNull();
    expect(store.read('n', mediaIdentity(node([]))).canUndo).toBe(true);
});
