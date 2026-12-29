import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createNodeDirtyTracker } from '../nodeDirtyTracker';
const node = (id: string): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100 });
function run(track: ReturnType<typeof createNodeDirtyTracker>, nodes: CanvasNode[]) {
    const dirty = new Set<string>(), downstream = new Set<string>();
    return { live: track(nodes, dirty, downstream), dirty: [...dirty], downstream: [...downstream] };
}
it('initializes without dirty notifications and reuses the same live index', () => {
    const track = createNodeDirtyTracker(), nodes = [node('a')];
    const initial = run(track, nodes);
    expect(initial.dirty).toEqual([]);
    expect(run(track, nodes).live).toBe(initial.live);
});
it('detects additions, replacements and deletions', () => {
    const track = createNodeDirtyTracker(), a = node('a');
    run(track, [a]);
    const next = run(track, [{ ...a, content: 'changed' }, node('b')]);
    expect(next.dirty).toEqual(['a', 'b']);
    expect(next.downstream).toEqual(['a', 'b']);
    expect(run(track, []).dirty).toEqual(['a', 'b']);
});
it('keeps prompt edits local', () => {
    const track = createNodeDirtyTracker(), a = node('a');
    run(track, [a]);
    const next = run(track, [{ ...a, prompt: 'new prompt' }]);
    expect(next.dirty).toEqual(['a']);
    expect(next.downstream).toEqual([]);
});
it('skips progress-only changes and advances the baseline', () => {
    const track = createNodeDirtyTracker(), a = node('a');
    run(track, [a]);
    const next = { ...a, progress: 30 };
    expect(run(track, [next]).dirty).toEqual([]);
    expect(run(track, [{ ...next, content: 'result' }]).downstream).toEqual(['a']);
});
it('accepts empty initial documents and independently owns each index', () => {
    const first = createNodeDirtyTracker(), second = createNodeDirtyTracker();
    run(first, []); run(second, [node('b')]);
    expect(run(first, [node('a')]).dirty).toEqual(['a']);
    expect([...run(second, [node('b')]).live]).toEqual(['b']);
});
it('does not mutate prior live snapshots on later node deletion', () => {
    const track = createNodeDirtyTracker();
    const previous = run(track, [node('a')]).live;
    run(track, []);
    expect([...previous]).toEqual(['a']);
});
it('100 unchanged snapshots of 10000 nodes perform zero extra ID reads', () => {
    let reads = 0;
    const nodes = Array.from({ length: 10000 }, (_, i) => ({
        ...node(String(i)), get id() { reads++; return String(i); },
    }));
    const track = createNodeDirtyTracker();
    run(track, nodes);
    const initialReads = reads;
    for (let i = 0; i < 100; i++) run(track, nodes);
    expect(reads).toBe(initialReads);
    run(track, [...nodes]);
    expect(reads).toBeGreaterThan(initialReads);
});
