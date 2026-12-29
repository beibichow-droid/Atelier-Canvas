import { describe, expect, it } from 'vitest';
import type { Connection } from '../../types';
import { filterConnectionsForSingleNodeFocus } from '../connectionSingleNodeFocus';

const connections = [
    { id: 'a-b', from: 'a', to: 'b' },
    { id: 'c-a', from: 'c', to: 'a' },
    { id: 'b-c', from: 'b', to: 'c' },
] as Connection[];

describe('single node connection focus', () => {
    it('keeps only incoming and outgoing connections for a strict single selection', () => {
        const result = filterConnectionsForSingleNodeFocus(connections, {
            selectedNodeId: 'a',
            selectedNodeIds: new Set(['a']),
        });
        expect(result.map((connection) => connection.id)).toEqual(['a-b', 'c-a']);
    });

    it('keeps the existing mount set when selection is empty or contains multiple nodes', () => {
        expect(
            filterConnectionsForSingleNodeFocus(connections, {
                selectedNodeId: null,
                selectedNodeIds: new Set(),
            }),
        ).toBe(connections);
        expect(
            filterConnectionsForSingleNodeFocus(connections, {
                selectedNodeId: null,
                selectedNodeIds: new Set(['a', 'b']),
            }),
        ).toBe(connections);
    });

    it('does not activate for inconsistent transient selection state', () => {
        expect(
            filterConnectionsForSingleNodeFocus(connections, {
                selectedNodeId: 'a',
                selectedNodeIds: new Set(['b']),
            }),
        ).toBe(connections);
    });
});
