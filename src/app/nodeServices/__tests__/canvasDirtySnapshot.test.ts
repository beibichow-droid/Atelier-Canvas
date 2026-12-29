import { expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { advanceCanvasDirtySnapshot as advance, createCanvasDirtySnapshot as create, type CanvasDirtyInputs } from '../canvasDirtySnapshot';
import { createNodeDirtyTracker } from '../nodeDirtyTracker';
import { createConnectionDirtyTracker } from '../connectionDirtyTracker';
import { createDirtyGraphPropagator } from '../../../utils/nodeDirtyGraph';
import { advanceNodeDirtyVersions } from '../nodeDirtyVersions';
const node = (id: string): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100 });
const initial = (): CanvasDirtyInputs => ({ nodes: [node('a'), node('b'), node('c')],
    connections: [{ id: 'ab', from: 'a', to: 'b' }, { id: 'bc', from: 'b', to: 'c' }],
    selectedNodeId: null, selectedNodeIds: new Set() });
it('preserves snapshot and caches for unchanged inputs', () => {
    const inputs = initial(), snapshot = create(inputs);
    expect(advance(snapshot, { ...inputs })).toBe(snapshot);
});
it('does not mutate the committed snapshot during speculative branches', () => {
    const inputs = initial(), before = create(inputs);
    const changed = { ...inputs, nodes: inputs.nodes.map(n => ({ ...n, content: 'changed' })) };
    const discarded = advance(before, changed);
    expect([...before.versions]).toEqual([]);
    expect(before.byId.get('a')!.content).toBeUndefined();
    expect([...advance(before, changed).versions]).toEqual([...discarded.versions]);
    const independent = advance(before, { ...inputs, selectedNodeId: 'b' });
    expect([...independent.versions]).toEqual([['b', 1]]);
});
it('reuses graph/node indices for selection and preserves no-op versions', () => {
    const before = create(initial());
    const next = advance(before, { ...before.inputs, selectedNodeId: 'missing' });
    expect(next.versions).toBe(before.versions);
    expect(next.byId).toBe(before.byId);
    expect(next.topology).toBe(before.topology);
});
it('matches legacy committed tracker values over 200 mixed transitions', () => {
    let inputs = initial(), snapshot = create(inputs), versions = new Map<string, number>();
    const trackNodes = createNodeDirtyTracker(), trackEdges = createConnectionDirtyTracker(inputs.connections);
    const propagate = createDirtyGraphPropagator();
    trackNodes(inputs.nodes, new Set(), new Set());
    let selected = { one: inputs.selectedNodeId, many: new Set(inputs.selectedNodeIds) };
    for (let i = 0; i < 200; i++) {
        switch (i % 8) {
            case 0: inputs = { ...inputs, nodes: inputs.nodes.map(n => n.id === 'a' ? { ...n, content: String(i) } : n) }; break;
            case 1: inputs = { ...inputs, selectedNodeId: i % 3 ? 'b' : 'missing' }; break;
            case 2: inputs = { ...inputs, nodes: inputs.nodes.map(n => n.id === 'b' ? { ...n, prompt: String(i) } : n) }; break;
            case 3: inputs = { ...inputs, connections: i % 3 ? [{ id: 'ab', from: 'a', to: 'b' }, { id: 'ba', from: 'b', to: 'a' }] : [] }; break;
            case 4: inputs = { ...inputs, selectedNodeIds: new Set(i % 3 ? ['a', 'c'] : []) }; break;
            case 5: inputs = { ...inputs, nodes: inputs.nodes.map(n => ({ ...n, progress: i })) }; break;
            case 6: inputs = { ...inputs, nodes: inputs.nodes.filter(n => n.id !== 'c') }; break;
            case 7: inputs = { ...inputs, nodes: [...inputs.nodes, node('c')] }; break;
        }
        const dirty = new Set<string>(), roots = new Set<string>();
        const live = trackNodes(inputs.nodes, dirty, roots);
        trackEdges(inputs.connections, dirty, roots); propagate(roots, inputs.connections);
        roots.forEach(id => dirty.add(id));
        if (selected.one !== inputs.selectedNodeId) {
            if (selected.one) dirty.add(selected.one);
            if (inputs.selectedNodeId) dirty.add(inputs.selectedNodeId);
        }
        selected.many.forEach(id => { if (!inputs.selectedNodeIds.has(id)) dirty.add(id); });
        inputs.selectedNodeIds.forEach(id => { if (!selected.many.has(id)) dirty.add(id); });
        if (dirty.size) versions = advanceNodeDirtyVersions(versions, live, dirty);
        selected = { one: inputs.selectedNodeId, many: new Set(inputs.selectedNodeIds) };
        snapshot = advance(snapshot, inputs);
        expect([...snapshot.versions]).toEqual([...versions]);
    }
});
