import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import { createDirtyGraphPropagator, propagateDirtyToDownstream } from '../nodeDirtyGraph';

function edge(id: string, from: string, to: string, inputType?: string): Connection {
    return { id, from, to, inputType };
}

describe('propagateDirtyToDownstream', () => {
    it('propagates through the downstream graph without looping on cycles', () => {
        const dirty = new Set(['a']);
        const connections = [
            edge('ab', 'a', 'b'),
            edge('bc', 'b', 'c'),
            edge('ca', 'c', 'a'),
            edge('dx', 'd', 'x'),
        ];

        propagateDirtyToDownstream(dirty, connections);

        expect([...dirty].sort()).toEqual(['a', 'b', 'c']);
    });

    it('does not propagate through agent sequence-only edges', () => {
        const dirty = new Set(['a']);
        const connections = [
            edge('ab', 'a', 'b', 'agent_sequence'),
            edge('bc', 'b', 'c'),
        ];

        propagateDirtyToDownstream(dirty, connections);

        expect([...dirty]).toEqual(['a']);
    });
});

describe('canvas-owned dirty graph index', () => {
    it('matches uncached BFS for cycles, duplicates, multiple roots and sequence edges', () => {
        const propagate = createDirtyGraphPropagator();
        const connections = [edge('ab', 'a', 'b'), edge('ab2', 'a', 'b'),
            edge('bc', 'b', 'c'), edge('ca', 'c', 'a'), edge('cx', 'c', 'x', 'agent_sequence'),
            edge('xy', 'x', 'y')];
        for (const roots of [[], ['a'], ['x'], ['a', 'x'], ['missing']]) {
            const actual = new Set(roots), expected = new Set(roots);
            propagate(actual, connections); propagateDirtyToDownstream(expected, connections);
            expect([...actual]).toEqual([...expected]);
        }
    });
    it('rebuilds after edge replacement and does not retain removed reachability', () => {
        const propagate = createDirtyGraphPropagator();
        let roots = new Set(['a']);
        propagate(roots, [edge('ab', 'a', 'b')]); expect([...roots]).toEqual(['a', 'b']);
        roots = new Set(['a']);
        propagate(roots, [edge('ac', 'a', 'c')]); expect([...roots]).toEqual(['a', 'c']);
    });
    it('isolates cache ownership between canvases', () => {
        const a = createDirtyGraphPropagator(), b = createDirtyGraphPropagator();
        const first = new Set(['a']), second = new Set(['a']);
        a(first, [edge('ab', 'a', 'b')]); b(second, []);
        expect([...second]).toEqual(['a']);
    });
    it('reads 10000 edges once, not once per repeated propagation', () => {
        let reads = 0;
        const connections: Connection[] = Array.from({ length: 10000 }, (_, i) => ({
            id: String(i), from: 'n' + i, to: 'n' + (i + 1),
            get inputType() { reads++; return 'default'; },
        }));
        const propagate = createDirtyGraphPropagator();
        propagate(new Set(), connections); expect(reads).toBe(0);
        for (let i = 0; i < 50; i++) {
            const roots = new Set(['n9998']);
            propagate(roots, connections);
            expect([...roots]).toEqual(['n9998', 'n9999', 'n10000']);
        }
        expect(reads).toBe(10000);
        propagate(new Set(['n9998']), [...connections]);
        expect(reads).toBe(20000);
    });
    it('invalidates lazily even if the topology changes with no dirty roots', () => {
        const propagate = createDirtyGraphPropagator(), first = [edge('ab', 'a', 'b')];
        propagate(new Set(['a']), first);
        propagate(new Set(), []);
        const roots = new Set(['a']);
        propagate(roots, [edge('ac', 'a', 'c')]);
        expect([...roots]).toEqual(['a', 'c']);
    });
});
