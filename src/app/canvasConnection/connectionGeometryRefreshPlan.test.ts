import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { planConnectionGeometryRefresh as plan } from './connectionGeometryRefreshPlan';
const nodes = (): Map<string, CanvasNode> => new Map(['a', 'b', 'c', 'd', 'e'].map(id => [id, { id, type: 'novel-input', x: 0, y: 0, width: 100, height: 100 }]));
const edges = [{ id: 'ab', from: 'a', to: 'b' }, { id: 'cd', from: 'c', to: 'd' }];
const move = (map: Map<string, CanvasNode>, id: string) => new Map([...map].map(([key, n]) => [key, key === id ? { ...n, x: n.x + 20 } : n]));
it('refreshes all edges for initial frame, topology changes and unchanged geometry', () => {
    const n = nodes(), first = plan(null, n, 'one', edges);
    expect(first.onlyConnectionIds).toBeUndefined();
    expect(plan(first.snapshot, n, 'two', edges).onlyConnectionIds).toBeUndefined();
    expect(plan(first.snapshot, n, 'one', edges).onlyConnectionIds).toBeUndefined();
});
it('targets only adjacent edges for a small layout change and retains the old snapshot', () => {
    const n = nodes(), before = plan(null, n, 'one', edges).snapshot;
    const next = plan(before, move(n, 'a'), 'one', edges);
    expect([...next.onlyConnectionIds!]).toEqual(['ab']);
    expect(before.geometry.get('a')!.x).toBe(0);
});
it('includes every unapplied change when an intermediate plan is discarded', () => {
    const n = nodes(), before = plan(null, n, 'one', edges).snapshot;
    const moved = move(n, 'a');
    plan(before, moved, 'one', edges); // Cancelled, intentionally not adopted.
    expect([...plan(before, move(moved, 'c'), 'one', edges).onlyConnectionIds!]).toEqual(['ab', 'cd']);
});
it('falls back for large batches and empty maps; an isolated changed node targets zero edges', () => {
    const n = nodes(), before = plan(null, n, 'one', edges).snapshot;
    expect(plan(before, move(move(move(n, 'a'), 'b'), 'c'), 'one', edges).onlyConnectionIds).toBeUndefined();
    expect(plan(before, new Map(), 'one', edges).onlyConnectionIds).toBeUndefined();
    expect(plan(before, move(n, 'e'), 'one', edges).onlyConnectionIds?.size).toBe(0);
});
it('uses original size defaults and detects removed nodes', () => {
    // Exercise legacy project data that omits dimensions at runtime.
    const n = nodes(); n.set('e', { ...n.get('e')!, width: undefined, height: undefined } as unknown as CanvasNode);
    const before = plan(null, n, 'one', edges).snapshot;
    expect(before.geometry.get('e')).toEqual({ x: 0, y: 0, width: 260, height: 200 });
    n.delete('a');
    expect([...plan(before, n, 'one', edges).onlyConnectionIds!]).toEqual(['ab']);
});
