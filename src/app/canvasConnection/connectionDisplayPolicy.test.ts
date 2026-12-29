import { expect, it } from 'vitest';
import type { Connection, NodeGroup } from '../../types';
import { filterConnectionsForGroupDisplay } from '../../utils/groupIntraConnectionDisplay';
import { filterCanvasDisplayConnections as filter, indexCollapsedGroupMembership as index, type ConnectionDisplayPolicy } from './connectionDisplayPolicy';

const group = (id: string, nodeIds: string[], collapsed = true): NodeGroup => ({
    id, nodeIds, collapsed, name: id, color: '#fff', createdAt: 0, updatedAt: 0,
});
const edge = (from: string, to: string, id = from + to): Connection => ({ id, from, to });
function policy(groups: NodeGroup[] = []): ConnectionDisplayPolicy {
    return { collectedNodeIds: new Set(), collectionEndpoints: new Map(),
        previewCollapsedOrCompactNodeIds: new Set(), groupOutputNodeToGroupId: new Map(), collapsedMembership: index(groups) };
}
const endpoint = { input: { x: 0, y: 0 }, output: { x: 100, y: 0 } };
// Frozen copy of App's pre-extraction business filter: differential oracle.
function legacy(connections: Connection[], p: ConnectionDisplayPolicy, groups: NodeGroup[]) {
    return filterConnectionsForGroupDisplay(connections.filter(c => {
        if (p.previewCollapsedOrCompactNodeIds.has(c.from) && p.previewCollapsedOrCompactNodeIds.has(c.to)) return false;
        const from = p.collectedNodeIds.has(c.from), to = p.collectedNodeIds.has(c.to);
        if (from && to) {
            if (groups.some(g => g.collapsed && g.nodeIds.includes(c.from) && g.nodeIds.includes(c.to))) return false;
            return !!(p.collectionEndpoints.get(c.from) && p.collectionEndpoints.get(c.to));
        }
        if (from) return !!p.collectionEndpoints.get(c.from);
        if (to) return !!p.collectionEndpoints.get(c.to);
        return true;
    }), p.groupOutputNodeToGroupId);
}

it('keeps ordinary edges and their object identity/order without mutating inputs', () => {
    const edges = [edge('b', 'c'), edge('a', 'b')];
    const result = filter(edges, policy());
    expect(result).toEqual(edges);
    expect(result[0]).toBe(edges[0]);
    expect(edges).toHaveLength(2);
});
it('hides only edges whose two previews are collapsed', () => {
    const p = policy(); p.previewCollapsedOrCompactNodeIds = new Set(['a', 'b']);
    expect(filter([edge('a', 'b'), edge('a', 'c')], p).map(c => c.id)).toEqual(['ac']);
});
it('requires virtual endpoints for collected nodes on either side', () => {
    const p = policy(); p.collectedNodeIds = new Set(['a', 'b']);
    p.collectionEndpoints.set('a', endpoint);
    expect(filter([edge('a', 'b'), edge('a', 'c'), edge('c', 'b'), edge('c', 'a')], p).map(c => c.id)).toEqual(['ac', 'ca']);
    p.collectionEndpoints.set('b', endpoint);
    expect(filter([edge('a', 'b')], p)).toHaveLength(1);
});
it('preserves overlapping membership, ignores expanded groups and does not confuse duplicate group IDs', () => {
    const groups = [group('same', ['a', 'b']), group('same', ['c', 'd']), group('overlap', ['b', 'c']), group('expanded', ['a', 'd'], false)];
    const p = policy(groups); p.collectedNodeIds = new Set(['a', 'b', 'c', 'd']);
    for (const id of p.collectedNodeIds) p.collectionEndpoints.set(id, endpoint);
    expect(filter([edge('a', 'b'), edge('c', 'd'), edge('b', 'c'), edge('a', 'c'), edge('a', 'd')], p).map(c => c.id)).toEqual(['ac', 'ad']);
});
it('preserves first eligible group output and distinct input ports', () => {
    const p = policy(); p.groupOutputNodeToGroupId = new Map([['a', 'g'], ['b', 'g']]);
    p.previewCollapsedOrCompactNodeIds = new Set(['a', 'c']);
    const edges = [edge('a', 'c'), edge('b', 'c'), { ...edge('b', 'c', 'mask'), inputType: 'mask' }, edge('a', 'b')];
    expect(filter(edges, p).map(c => c.id)).toEqual(['bc', 'mask', 'ab']);
});
it('matches old policy over 256 combinations including group merges and missing endpoints', () => {
    const groups = [group('g', ['a', 'b']), group('h', ['b', 'c']), group('expanded', ['c', 'd'], false)];
    const edges = ['a', 'b', 'c', 'd'].flatMap(a => ['a', 'b', 'c', 'd'].map(b => edge(a, b)));
    for (let mask = 0; mask < 256; mask++) {
        const p = policy(groups);
        p.collectedNodeIds = new Set(['a', 'b', 'c', 'd'].filter((_, i) => mask & (1 << i)));
        p.previewCollapsedOrCompactNodeIds = new Set(mask & 16 ? ['a', 'c'] : []);
        p.collectionEndpoints = new Map((mask & 32 ? ['a', 'b', 'c', 'd'] : ['a', 'c']).map(id => [id, endpoint]));
        p.groupOutputNodeToGroupId = new Map(mask & 64 ? [['a', 'g'], ['b', 'g']] : []);
        const chosen = mask & 128 ? [...edges].reverse() : edges;
        expect(filter(chosen, p)).toEqual(legacy(chosen, p, groups));
    }
});
it('reads each collapsed group membership once, never rescans group arrays for edges', () => {
    let reads = 0;
    const groups = Array.from({ length: 1000 }, (_, i) => {
        const g = group(String(i), [String(i * 2), String(i * 2 + 1)]), ids = g.nodeIds;
        Object.defineProperty(g, 'nodeIds', { get: () => { reads++; return ids; } });
        return g;
    });
    const p = policy(groups);
    const edges = Array.from({ length: 1000 }, (_, i) => edge(String(i * 2), String(i * 2 + 1)));
    p.collectedNodeIds = new Set(edges.flatMap(c => [c.from, c.to]));
    expect(reads).toBe(1000);
    for (let i = 0; i < 20; i++) expect(filter(edges, p)).toEqual([]);
    expect(reads).toBe(1000);
    reads = 0;
    expect(legacy(edges, p, groups)).toEqual([]);
    expect(reads).toBe(501500); // Old per-edge scan for this ordered 1000-group fixture.
});
