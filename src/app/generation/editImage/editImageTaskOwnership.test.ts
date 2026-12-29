import { expect, it } from 'vitest';
import { createGenerationDocumentSession } from '../generationDocumentSession';
import { claimEditImageTask } from './editImageTaskOwnership';
function document() { const doc = createGenerationDocumentSession(); doc.replace('project', false); return doc; }
it('same node remount cannot claim twice but independent nodes/documents can', () => {
    const doc = document(), first = claimEditImageTask(doc, 'n')!;
    expect(claimEditImageTask(doc, 'n')).toBeNull(); expect(claimEditImageTask(doc, 'other')).not.toBeNull();
    expect(claimEditImageTask(document(), 'n')).not.toBeNull(); first.release(); expect(claimEditImageTask(doc, 'n')).not.toBeNull();
});
it('old release cannot unlock a new project task with the same node ID', () => {
    const doc = document(), old = claimEditImageTask(doc, 'n')!; doc.replace('next', false);
    const next = claimEditImageTask(doc, 'n')!; old.release();
    expect(old.valid()).toBe(false); expect(next.valid()).toBe(true); expect(claimEditImageTask(doc, 'n')).toBeNull();
});
it('release is idempotent and preserves queued successful result validity', () => {
    const doc = document(), task = claimEditImageTask(doc, 'n')!; task.release(); task.release();
    expect(task.valid()).toBe(true); const next = claimEditImageTask(doc, 'n'); task.release(); expect(next).not.toBeNull();
    expect(claimEditImageTask(doc, 'n')).toBeNull();
});
it('loading, replace with the same project ID and disposal invalidate leases', () => {
    const doc = createGenerationDocumentSession(); expect(claimEditImageTask(doc, 'n')).toBeNull();
    doc.replace('p', false); const task = claimEditImageTask(doc, 'n')!; doc.replace('p', false); expect(task.valid()).toBe(false);
    const next = claimEditImageTask(doc, 'n')!; doc.dispose(); expect(next.valid()).toBe(false); expect(claimEditImageTask(doc, 'n')).toBeNull();
});
it('standalone node compatibility does not share a global node-ID lock', () => {
    const a = claimEditImageTask(undefined, 'n')!, b = claimEditImageTask(undefined, 'n')!;
    expect(a.valid()).toBe(true); expect(b).not.toBeNull(); a.release();
});
