import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../../types';
import { createGenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { createLayerEraserSaver } from './layerEraserSave';
import { exportEraserCanvas } from './exportEraserCanvas';
import { createEditLayerCommands } from '../layerHistory/createEditLayerCommands';
import { createEditLayerHistoryStore, nodeLayers } from '../layerHistory/editLayerHistoryStore';

const layer = { id: 'a', name: 'a', content: 'old', opacity: 100, bounds: { x: 0, y: 0, width: 20, height: 20 } };
const source = (): CanvasNode => ({ id: 'n', type: 'input-image', content: 'base', x: 0, y: 0, width: 20, height: 20, settings: { editImageLayers: [layer], keep: true } });
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function fixture() {
  const document = createGenerationDocumentSession(); document.replace('p', false);
  let node = source();
  const history = createEditLayerHistoryStore(document);
  const commands = createEditLayerCommands(() => ({ node, document, updateNode: (_id, patch) => { node = { ...node, ...patch }; } }), history);
  const io = { createUrl: vi.fn(() => 'blob:temp'), revokeUrl: vi.fn(), store: vi.fn(async () => 'stored'), invalidate: vi.fn() };
  const report = vi.fn(), replace = vi.fn(commands.replaceContent);
  const ports = { document, currentNode: () => node, replace, report, io };
  const saver = createLayerEraserSaver(ports);
  return { document, history, commands, io, report, replace, saver, ports,
    node: () => node, update: (next: CanvasNode) => { node = next; },
    ticket: () => saver.prepare(node, nodeLayers(node)[0]) };
}
it('stores once, releases URL, publishes one layer and supports undo/redo', async () => {
  const f = fixture(), ticket = f.ticket(); await ticket.save(new Blob(['png'])); await ticket.save(new Blob());
  expect(f.io.store).toHaveBeenCalledTimes(1); expect(f.io.revokeUrl).toHaveBeenCalledWith('blob:temp');
  expect(nodeLayers(f.node())[0].content).toBe('stored'); expect(f.io.invalidate).toHaveBeenCalledWith('stored');
  f.commands.undo(); expect(nodeLayers(f.node())[0].content).toBe('old');
  f.commands.redo(); expect(nodeLayers(f.node())[0].content).toBe('stored');
});
it('releases URL on storage failure and reports the current error', async () => {
  const f = fixture(); f.io.store.mockRejectedValue(new Error('disk full'));
  await f.ticket().save(new Blob()); expect(f.io.revokeUrl).toHaveBeenCalledOnce(); expect(f.report).toHaveBeenCalledWith('disk full'); expect(f.replace).not.toHaveBeenCalled();
});
it('handles URL allocation failure without revoking an unowned URL', async () => {
  const f = fixture(); f.io.createUrl.mockImplementation(() => { throw new Error('allocation'); });
  await f.ticket().save(new Blob()); expect(f.report).toHaveBeenCalledWith('allocation'); expect(f.io.revokeUrl).not.toHaveBeenCalled();
});
it('rejects an empty stored reference', async () => {
  const f = fixture(); f.io.store.mockResolvedValue(' '); await f.ticket().save(new Blob());
  expect(f.replace).not.toHaveBeenCalled(); expect(f.report).toHaveBeenCalledOnce(); expect(f.io.revokeUrl).toHaveBeenCalledOnce();
});
it('newer export wins when storage resolves in reverse order', async () => {
  const f = fixture(), first = deferred<string>(); f.io.store.mockReturnValueOnce(first.promise);
  const old = f.ticket().save(new Blob()); await f.ticket().save(new Blob()); first.resolve('obsolete'); await old;
  expect(nodeLayers(f.node())[0].content).toBe('stored'); expect(f.replace).toHaveBeenCalledTimes(1); expect(f.io.revokeUrl).toHaveBeenCalledTimes(2);
});
it('reserves order before toBlob completes and avoids storing obsolete exports', async () => {
  const f = fixture(); let complete!: BlobCallback;
  const old = exportEraserCanvas({ toBlob: cb => { complete = cb; } }, f.ticket());
  await exportEraserCanvas({ toBlob: cb => cb(new Blob()) }, f.ticket()); complete(new Blob()); await old;
  expect(f.io.store).toHaveBeenCalledTimes(1); expect(nodeLayers(f.node())[0].content).toBe('stored');
});
it('latest ownership survives saver recreation for the same document', async () => {
  const f = fixture(), old = f.ticket(); createLayerEraserSaver(f.ports).prepare(f.node(), layer);
  await old.save(new Blob()); expect(f.io.createUrl).not.toHaveBeenCalled();
});
it('project replacement invalidates pending writes even with identical node IDs', async () => {
  const f = fixture(), storage = deferred<string>(); f.io.store.mockReturnValue(storage.promise);
  const job = f.ticket().save(new Blob()); f.document.replace('p', false); storage.resolve('late'); await job;
  expect(nodeLayers(f.node())[0].content).toBe('old'); expect(f.replace).not.toHaveBeenCalled(); expect(f.io.revokeUrl).toHaveBeenCalledOnce();
});
it.each(['media', 'removed', 'content'] as const)('rejects stale target: %s', async reason => {
  const f = fixture(), storage = deferred<string>(); f.io.store.mockReturnValue(storage.promise); const job = f.ticket().save(new Blob());
  const next = reason === 'media' ? { ...f.node(), content: 'other' } : { ...f.node(), settings: { editImageLayers: reason === 'removed' ? [] : [{ ...layer, content: 'external' }] } };
  f.update(next); storage.resolve('late'); await job;
  expect(f.node()).toBe(next); expect(f.io.invalidate).not.toHaveBeenCalled(); expect(f.history.peek(next, 'undo')).toBeNull();
});
it('preserves intervening geometry, opacity, sibling and unrelated settings', async () => {
  const f = fixture(), storage = deferred<string>(); f.io.store.mockReturnValue(storage.promise); const job = f.ticket().save(new Blob());
  const changed = { ...layer, opacity: 40, bounds: { ...layer.bounds, x: 88 } }, sibling = { ...layer, id: 'b' };
  f.update({ ...f.node(), settings: { keep: true, editImageLayers: [changed, sibling] } }); storage.resolve('stored'); await job;
  expect(nodeLayers(f.node())).toEqual([{ ...changed, content: 'stored' }, sibling]); expect(nodeLayers(f.node())[1]).toBe(sibling); expect(f.node().settings!.keep).toBe(true);
  f.commands.undo(); expect(nodeLayers(f.node())).toEqual([changed, sibling]);
});
it.each(['newer', 'document', 'media', 'layer'] as const)('suppresses an obsolete error after %s changes', async reason => {
  const f = fixture(), storage = deferred<string>(); f.io.store.mockReturnValue(storage.promise); const job = f.ticket().save(new Blob());
  if (reason === 'newer') f.ticket(); else if (reason === 'document') f.document.replace('new', false);
  else if (reason === 'media') f.update({ ...f.node(), content: 'other' }); else f.update({ ...f.node(), settings: { editImageLayers: [] } });
  storage.reject(new Error('obsolete')); await job; expect(f.report).not.toHaveBeenCalled(); expect(f.io.revokeUrl).toHaveBeenCalledOnce();
});
it('reports null and thrown canvas export failures', async () => {
  const f = fixture(); await exportEraserCanvas({ toBlob: cb => cb(null) }, f.ticket());
  await exportEraserCanvas({ toBlob: () => { throw new Error('tainted canvas'); } }, f.ticket());
  expect(f.report.mock.calls.map(x => x[0])).toEqual(['橡皮图层导出失败', 'tainted canvas']); expect(f.io.createUrl).not.toHaveBeenCalled();
});
it('keeps legacy canvas save callers working', async () => {
  const save = vi.fn(), blob = new Blob(); await exportEraserCanvas({ toBlob: cb => cb(blob) }, undefined, save); expect(save).toHaveBeenCalledWith(blob);
});
it('an old debounce origin cannot acquire a new project lease or cancel its export', async () => {
  const f = fixture(), origin = f.document.lease(), oldSource = f.node();
  f.document.replace('same-id-project', false);
  const currentTicket = f.ticket(), obsolete = f.saver.prepare(oldSource, layer, origin);
  await obsolete.save(new Blob()); await currentTicket.save(new Blob());
  expect(f.io.store).toHaveBeenCalledTimes(1); expect(nodeLayers(f.node())[0].content).toBe('stored');
});
it('an old media debounce cannot invalidate the current media export', async () => {
  const f = fixture(), oldSource = f.node(); f.update({ ...oldSource, content: 'new-media' });
  const currentTicket = f.ticket(), obsolete = f.saver.prepare(oldSource, layer);
  await obsolete.save(new Blob()); await currentTicket.save(new Blob());
  expect(f.io.store).toHaveBeenCalledTimes(1); expect(nodeLayers(f.node())[0].content).toBe('stored');
});
it('new raster edits reject an in-flight save before another export is prepared', async () => {
  const f = fixture(), storage = deferred<string>(); let current = true; f.io.store.mockReturnValue(storage.promise);
  const job = f.saver.prepare(f.node(), layer, f.document.lease(), () => current).save(new Blob());
  current = false; storage.resolve('old-snapshot'); await job;
  expect(nodeLayers(f.node())[0].content).toBe('old'); expect(f.replace).not.toHaveBeenCalled(); expect(f.io.revokeUrl).toHaveBeenCalledOnce();
});
it('acknowledged save invalidates cache even when loading its content resets the raster', async () => {
  const f = fixture(); let current = true;
  f.replace.mockImplementation(async () => { current = false; return true; });
  await f.saver.prepare(f.node(), layer, f.document.lease(), () => current).save(new Blob());
  expect(f.io.invalidate).toHaveBeenCalledWith('stored');
});
