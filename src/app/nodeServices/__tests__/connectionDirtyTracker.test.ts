import { expect, it } from 'vitest';
import type { Connection } from '../../../types';
import { createConnectionDirtyTracker } from '../connectionDirtyTracker';
const edge = (from: string, to: string, inputType?: string): Connection => ({ id: from + to, from, to, inputType });
function run(track: ReturnType<typeof createConnectionDirtyTracker>, edges: Connection[]) {
    const dirty = new Set<string>(), downstream = new Set<string>();
    track(edges, dirty, downstream);
    expect([...dirty]).toEqual([...downstream]);
    return [...dirty];
}
it('skips unchanged arrays and equivalent topology', () => {
    const edges = [edge('a', 'b')], track = createConnectionDirtyTracker(edges);
    expect(run(track, edges)).toEqual([]);
    expect(run(track, [edge('a', 'b', 'default')])).toEqual([]);
});
it('marks new endpoints before removed endpoints, matching the old order', () => {
    const track = createConnectionDirtyTracker([edge('a', 'b')]);
    expect(run(track, [edge('c', 'd')])).toEqual(['c', 'd', 'a', 'b']);
});
it('handles input type changes, removals and repeated empty snapshots', () => {
    const track = createConnectionDirtyTracker([edge('a', 'b')]);
    expect(run(track, [edge('a', 'b', 'agent_sequence')])).toEqual(['a', 'b']);
    expect(run(track, [])).toEqual(['a', 'b']);
    expect(run(track, [])).toEqual([]);
});
it('preserves signature-set semantics for duplicate edges', () => {
    const track = createConnectionDirtyTracker([edge('a', 'b'), edge('a', 'b')]);
    expect(run(track, [edge('a', 'b')])).toEqual([]);
});
it('keeps topology snapshots isolated per canvas', () => {
    const first = createConnectionDirtyTracker([edge('a', 'b')]);
    const second = createConnectionDirtyTracker([]);
    expect(run(first, [])).toEqual(['a', 'b']);
    expect(run(second, [])).toEqual([]);
});
it('reuses old signatures rather than reading old edge fields again', () => {
    let reads = 0;
    const old: Connection = { ...edge('a', 'b'), get inputType() { reads++; return 'default'; } };
    const track = createConnectionDirtyTracker([old]);
    run(track, [old]); expect(reads).toBe(2);
    run(track, [edge('a', 'b')]); expect(reads).toBe(2);
});
