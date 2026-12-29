import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { applyGroupDragSnapDelta, applySelectionDragPositions, collectSelectionDragPositions, splitSelectionDragMembers } from '../selectionDrag/selectionDragGeometry';
const nodes = [{ id: 'a', type: 'input-image', x: 10, y: 20 }, { id: 'b', type: 'custom-agent', x: 30, y: 40 }] as CanvasNode[];
describe('selection drag geometry', () => {
    it('uses the visible anchor resolver once per existing selected node', () => {
        const resolve = vi.fn(() => ({ x: 700, y: 900 }));
        expect(collectSelectionDragPositions(new Set(['a', 'missing']), nodes, resolve)).toEqual(new Map([['a', { x: 700, y: 900 }]]));
        expect(resolve).toHaveBeenCalledExactlyOnceWith('a', { x: 10, y: 20 });
    });
    it('indexes membership once and keeps heavy or missing nodes off the compositor group', () => {
        const find = vi.spyOn(nodes, 'find');
        expect(splitSelectionDragMembers(new Set(['a', 'b', 'missing']), nodes)).toEqual({
            groupIds: new Set(['a']), directIds: new Set(['b', 'missing']),
        });
        expect(find).not.toHaveBeenCalled();
    });
    it('preserves latest API fields and unrelated node identity without reviving deleted IDs', () => {
        const latest = [{ ...nodes[0], content: 'fresh', width: 500 }, nodes[1]];
        const next = applySelectionDragPositions(latest, new Map([['a', { x: 100, y: 200 }], ['deleted', { x: 0, y: 0 }]]));
        expect(next[0]).toMatchObject({ content: 'fresh', width: 500, x: 100, y: 200 });
        expect(next[1]).toBe(latest[1]); expect(next).toHaveLength(2); expect(latest[0].x).toBe(10);
    });
    it('bails out of a settled/no-op document commit with the original array', () => {
        expect(applySelectionDragPositions(nodes, new Map([['a', { x: 10, y: 20 }]]))).toBe(nodes);
        expect(applySelectionDragPositions(nodes, new Map())).toBe(nodes);
    });
    it('snaps the group from one anchor so members keep their relative spacing', () => {
        const anchors = new Map([['a', { x: 10, y: 20 }], ['b', { x: 30, y: 40 }]]);
        expect(applyGroupDragSnapDelta({ x: 8, y: 7 }, anchors, { snapToGrid: false, snapGrid: 15 })).toEqual({ x: 8, y: 7 });
        expect(applyGroupDragSnapDelta({ x: 8, y: 7 }, anchors, { snapToGrid: true, snapGrid: 15 })).toEqual({ x: 5, y: 10 });
    });
});
