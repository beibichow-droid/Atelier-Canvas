import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../../types';
import type { EditImageLayerRecord as Layer } from '../inputImageEditImagePrimitives';
import { checkedLayerChange } from './checkedLayerChange';
import { createEditLayerHistoryStore } from './editLayerHistoryStore';
import { createGenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { mediaIdentity } from '../media/mediaDocument';
const layer = (id = 'a', opacity = 100): Layer => ({ id, name: id, content: id, opacity, bounds: { x: 0, y: 0, width: 10, height: 20 } });
const node = (layers: Layer[]): CanvasNode => ({ id: 'n', type: 'input-image', content: 'source', x: 0, y: 0, width: 10, height: 20, settings: { editImageLayers: layers } });
function fixture() { const document = createGenerationDocumentSession(); document.replace('p', false); const store = createEditLayerHistoryStore(document); return { document, store, read: () => store.read('n', mediaIdentity(node([]))) }; }
it('rejects an entire mixed delta when any changed record conflicts', () => {
  const before = [layer(), layer('b')], current = [layer('a', 50), layer('b')];
  const result = checkedLayerChange(current, before, [layer('a', 20), layer('b', 30)]);
  expect(result.conflict).toBe(true); expect(result.layers).toBe(current);
});
it('does not treat unrelated edits as conflicts', () => {
  const a = layer(), current = [a, layer('b', 70), layer('external')];
  expect(checkedLayerChange(current, [a, layer('b')], [layer('a', 20), layer('b')])).toEqual({ layers: [layer('a', 20), current[1], current[2]], conflict: false });
});
it('protects duplicate IDs and removed changed records', () => {
  expect(checkedLayerChange([layer()], [], [layer()]).conflict).toBe(true);
  expect(checkedLayerChange([], [layer()], [layer('a', 20)]).conflict).toBe(true);
});
it('reordering rejects externally changed common order', () => {
  expect(checkedLayerChange([layer('b'), layer()], [layer(), layer('b')], [layer('b'), layer()]).conflict).toBe(true);
});
it('unchanged requested order does not reject externally reordered unrelated records', () => {
  expect(checkedLayerChange([layer('b'), layer()], [layer(), layer('b')], [layer('a', 20), layer('b')]).conflict).toBe(false);
});
it('edit history is unavailable until receipt settles', () => {
  const { store, read } = fixture(), n = node([layer()]); const finish = store.begin(n, 'edit');
  expect(read().pending).toBe(true); expect(read().canUndo).toBe(false);
  finish({ before: [layer()], after: [layer('a', 20)] });
  expect(read().pending).toBe(false); expect(read().canUndo).toBe(true);
});
it('failed undo keeps its entry and reports a conflict', () => {
  const { store, read } = fixture(), n = node([layer('a', 20)]); store.record(n, [layer()], [layer('a', 20)]);
  const change = store.peek(n, 'undo')!, finish = store.begin(n, 'undo', change);
  expect(store.peek(n, 'undo')).toBeNull(); finish({ before: [layer('a', 70)], after: [layer('a', 70)], error: 'conflict' });
  expect(read()).toMatchObject({ canUndo: true, canRedo: false, pending: false, error: 'conflict' });
  expect(store.peek(n, 'undo')).toBe(change);
});
it('successful undo is acknowledged exactly once', () => {
  const { store, read } = fixture(), n = node([layer('a', 20)]); store.record(n, [layer()], [layer('a', 20)]);
  const finish = store.begin(n, 'undo', store.peek(n, 'undo')!);
  const result = { before: [layer('a', 20)], after: [layer()] }; finish(result); finish(result);
  expect(read()).toMatchObject({ canUndo: false, canRedo: true, pending: false });
});
it('project replacement discards pending receipts', () => {
  const { store, document, read } = fixture(), n = node([layer()]); const finish = store.begin(n, 'edit');
  document.replace('next', false); finish({ before: [layer()], after: [layer('a', 20)] }); expect(read().canUndo).toBe(false);
});
it('media replacement discards pending receipts', () => {
  const { store } = fixture(), n = node([layer()]), finish = store.begin(n, 'edit');
  const replacement = { ...n, content: 'new' }; store.reconcile(replacement); finish({ before: [layer()], after: [layer('a', 20)] });
  expect(store.read(n.id, mediaIdentity(replacement)).canUndo).toBe(false);
});
it('100 gesture updates occupy one undo entry and redo restores the endpoint', () => {
  const { store } = fixture(), group = {};
  for (let value = 100; value > 0; value--) store.record(node([layer('a', value)]), [layer('a', value)], [layer('a', value - 1)], group);
  const undo = store.take(node([layer('a', 0)]), 'undo')!; expect(undo([layer('a', 0)])).toEqual([layer()]);
  expect(store.peek(node([layer()]), 'undo')).toBeNull(); expect(store.take(node([layer()]), 'redo')!([layer()])).toEqual([layer('a', 0)]);
});
it('separate gestures and intervening edits never merge', () => {
  const { store } = fixture(), group = {}, n = node([]);
  store.record(n, [layer()], [layer('a', 80)], group);
  store.record(n, [layer('a', 80)], [layer('a', 70)], {});
  store.record(n, [layer('a', 70)], [layer('a', 60)], group);
  let current = [layer('a', 60)], count = 0, apply;
  while ((apply = store.take(node(current), 'undo'))) { current = apply(current); count++; }
  expect(count).toBe(3);
});
it('returning to gesture start removes a net-zero undo entry', () => {
  const { store, read } = fixture(), n = node([]), group = {};
  store.record(n, [layer()], [layer('a', 30)], group); store.record(n, [layer('a', 30)], [layer()], group); expect(read().canUndo).toBe(false);
});
it('no-op and ignored receipts do not create history or get stuck pending', () => {
  const { store, read } = fixture(), n = node([]);
  store.begin(n, 'edit')({ before: [], after: [] }); store.begin(n, 'edit')({ before: [], after: [], ignored: true });
  expect(read()).toMatchObject({ canUndo: false, pending: false });
});
