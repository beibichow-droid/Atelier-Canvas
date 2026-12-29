import { describe, expect, it } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import { applyGroupDragGroups, applyGroupDragNodes, groupDragDelta, prepareGroupDrag, translateGroupDragFrame } from '../groupDrag/groupDragGeometry';

const node = (id: string, x = 20, y = 40) => ({ id, type: 'input-image', x, y, width: 100, height: 100 } as CanvasNode);
const group = (extra: Partial<NodeGroup> = {}) => ({ id: 'g', nodeIds: ['a', 'b'], frameX: 0, frameY: 10, frameWidth: 500, frameHeight: 400, ...extra } as NodeGroup);
describe('group drag geometry and document patches', () => {
    it('does not start a missing group', () => { expect(prepareGroupDrag('missing', [group()], [node('a')])).toBeNull(); });
    it('snapshots existing member positions and a custom frame without retaining the node objects', () => {
        const nodes = [node('a'), node('b', 140, 50)], g = group({ nodeIds: ['a', 'b', 'missing'] });
        const snapshot = prepareGroupDrag('g', [g], nodes)!; nodes[0].x = 999; g.nodeIds.push('late');
        expect(snapshot.positions.get('a')).toEqual({ x: 20, y: 40 }); expect(snapshot.positions.has('missing')).toBe(false);
        expect(snapshot.nodeIds).toEqual(['a', 'b', 'missing']); expect(snapshot.frame).toEqual({ x: 0, y: 10, width: 500, height: 400 });
    });
    it('uses geometric contents for an initially empty frame', () => {
        const snapshot = prepareGroupDrag('g', [group({ nodeIds: [] })], [node('inside'), node('outside', 900, 900)])!;
        expect(snapshot.nodeIds).toEqual(['inside']);
    });
    it('derives the original frame for legacy groups without custom bounds', () => {
        const snapshot = prepareGroupDrag('g', [group({ frameWidth: undefined, frameHeight: undefined })], [node('a'), node('b', 200, 200)])!;
        expect(snapshot.frame.x).toBeLessThan(20); expect(snapshot.frame.width).toBeGreaterThan(280);
    });
    it.each([0.25, 1, 2])('converts pointer delta to world units at zoom %s', zoom => {
        expect(groupDragDelta({ x: 10, y: 20 }, { x: 60, y: -10 }, zoom)).toEqual({ x: 50 / zoom, y: -30 / zoom });
    });
    it.each([0, -1, NaN, Infinity])('guards invalid zoom %s', zoom => {
        expect(groupDragDelta({ x: 0, y: 0 }, { x: 10, y: 20 }, zoom)).toEqual({ x: 10, y: 20 });
    });
    it('commits positions on latest nodes without overwriting generation callbacks, additions or deleting unrelated nodes', () => {
        const a = node('a'), b = node('b'), untouched = node('outside');
        const snapshot = prepareGroupDrag('g', [group()], [a, b, untouched])!;
        const completed = { ...a, url: 'new-result', isGenerating: false }, added = node('new');
        const next = applyGroupDragNodes([completed, untouched, added], snapshot, { x: 30, y: 15 });
        expect(next[0]).toMatchObject({ x: 50, y: 55, url: 'new-result', isGenerating: false });
        expect(next[1]).toBe(untouched); expect(next[2]).toBe(added); expect(next.some(n => n.id === 'b')).toBe(false);
    });
    it('does not create a new nodes array for a zero-distance commit', () => {
        const nodes = [node('a')], snapshot = prepareGroupDrag('g', [group()], nodes)!;
        expect(applyGroupDragNodes(nodes, snapshot, { x: 0, y: 0 })).toBe(nodes);
    });
    it('moves only the matching group frame while preserving concurrent name/membership changes', () => {
        const g = group(), other = group({ id: 'other' }), snapshot = prepareGroupDrag('g', [g], [node('a')])!;
        const latest = { ...g, name: 'edited', nodeIds: ['a', 'new'] }, delta = { x: -20, y: 50 };
        const next = applyGroupDragGroups([latest, other], snapshot, delta, 1234);
        expect(next[0]).toMatchObject({ name: 'edited', nodeIds: ['a', 'new'], frameX: -20, frameY: 60, updatedAt: 1234 });
        expect(next[1]).toBe(other); expect(translateGroupDragFrame(snapshot, delta)).toEqual({ x: -20, y: 60, width: 500, height: 400 });
    });
});
