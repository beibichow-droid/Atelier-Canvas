import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createCanvasNodeIndex, resolveCanvasNodeIndex } from '../canvasNodeIndex';
import { createCanvasDirtySnapshot as create, advanceCanvasDirtySnapshot as advance } from '../canvasDirtySnapshot';
const node = (id: string): CanvasNode => ({ id, type: 'novel-input', x: 0, y: 0, width: 100, height: 100, settings: { progress: 0 } });
const input = (nodes: CanvasNode[]) => ({ nodes, connections: [{ id: 'ab', from: 'a', to: 'b' }], selectedNodeId: null, selectedNodeIds: new Set<string>() });

it('shares the exact query map at mount and on progress updates without losing the latest object', () => {
    const base = input([node('a'), node('b')]), index = createCanvasNodeIndex(base.nodes);
    const before = create({ ...base, nodeIndex: index });
    expect(before.byId).toBe(index.byId);
    const nodes = base.nodes.map(n => n.id === 'a' ? { ...n, settings: { progress: 50 } } : n);
    const nextIndex = createCanvasNodeIndex(nodes), next = advance(before, { ...base, nodes, nodeIndex: nextIndex });
    expect(next.byId).toBe(nextIndex.byId);
    expect(next.byId.get('a')).toBe(nodes[0]);
    expect(next.versions).toBe(before.versions);
    expect(index.byId.get('a')!.settings!.progress).toBe(0);
});
it('rejects an index from a different array or project even when node IDs match', () => {
    const old = createCanvasNodeIndex([node('a')]);
    const nodes = [{ ...node('a'), content: 'new project' }];
    const resolved = resolveCanvasNodeIndex(nodes, old);
    expect(resolved).not.toBe(old.byId);
    expect(resolved.get('a')).toBe(nodes[0]);
});
it('keeps no-op/selection caches and old/discarded snapshots independent', () => {
    const base = input([node('a'), node('b')]), before = create({ ...base, nodeIndex: createCanvasNodeIndex(base.nodes) });
    const nodes = [{ ...base.nodes[0], content: 'new' }, base.nodes[1]];
    const changed = { ...base, nodes, nodeIndex: createCanvasNodeIndex(nodes) };
    const branch = advance(before, changed);
    expect([...branch.versions]).toEqual([['a', 1], ['b', 1]]);
    expect(advance(before, changed).byId).toBe(branch.byId);
    expect(before.versions.size).toBe(0);
    expect(advance(before, { ...base, selectedNodeId: 'b' }).byId).toBe(before.byId);
    expect(advance(before, { ...base })).toBe(before);
});
it('matches fallback results for add/delete/reorder/prompt/content/selection/connection changes', () => {
    let inputs = input([node('a'), node('b'), node('c')]);
    let fallback = create(inputs), shared = create({ ...inputs, nodeIndex: createCanvasNodeIndex(inputs.nodes) });
    for (let i = 0; i < 80; i++) {
        switch (i % 5) {
            case 0: inputs = { ...inputs, nodes: inputs.nodes.map(n => n.id === 'a' ? { ...n, content: String(i) } : n) }; break;
            case 1: inputs = { ...inputs, nodes: inputs.nodes.filter(n => n.id !== 'c') }; break;
            case 2: inputs = { ...inputs, nodes: [...inputs.nodes, node('c')].reverse() }; break;
            case 3: inputs = { ...inputs, nodes: inputs.nodes.map(n => ({ ...n, prompt: String(i) })), selectedNodeIds: new Set(['b']) }; break;
            case 4: inputs = { ...inputs, connections: i % 2 ? [] : [{ id: 'ab', from: 'a', to: 'b' }] }; break;
        }
        fallback = advance(fallback, inputs);
        shared = advance(shared, { ...inputs, nodeIndex: createCanvasNodeIndex(inputs.nodes) });
        expect([...shared.byId]).toEqual([...fallback.byId]);
        expect([...shared.live]).toEqual([...fallback.live]);
        expect([...shared.versions]).toEqual([...fallback.versions]);
    }
});
it('keeps Map duplicate-ID behavior and avoids a second node ID scan with a shared index', () => {
    let reads = 0;
    const nodes = Array.from({ length: 10000 }, (_, i) => ({ ...node(String(i)), get id() { reads++; return String(i); } }));
    const index = createCanvasNodeIndex(nodes);
    create({ ...input(nodes), nodeIndex: index });
    expect(reads).toBe(10000);
    const a = node('a'), b = { ...a, content: 'last' };
    expect(createCanvasNodeIndex([a, b]).byId.get('a')).toBe(b);
});
