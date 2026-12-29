import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { SNAP_THRESHOLD_SCREEN_PX, snapMultiNode, snapPositionToGrid, snapSingleNode } from '../snapToGrid';

const view1 = { x: 0, y: 0, zoom: 1 };

function box(id: string, x: number, y: number, width: number, height: number): CanvasNode {
    return { id, type: 'text', x, y, width, height } as CanvasNode;
}

it('uses qiaodomayi 8px screen window', () => {
    expect(SNAP_THRESHOLD_SCREEN_PX).toBe(8);
});

it('snaps the top-left corner onto qiaodomayi 15px cells', () => {
    expect(snapPositionToGrid(22, 8, 15)).toEqual({ x: 15, y: 15 });
    const r = snapSingleNode(22, 8, 50, 40, [], view1, 20, {
        snapToNodes: false,
        snapToCells: true,
        cellSize: 15,
    });
    expect(r).toMatchObject({ x: 15, y: 15, guides: [] });
});

it('leaves the node free when farther than 8px from every edge', () => {
    const other = box('a', 0, 0, 100, 80);
    const r = snapSingleNode(200, 200, 50, 40, [other], view1);
    expect(r).toMatchObject({ x: 200, y: 200, guides: [] });
});

it('snaps start-to-start and start-to-end (abut) like clip edges', () => {
    const other = box('a', 0, 0, 100, 80);
    const alignLeft = snapSingleNode(5, 200, 50, 40, [other], view1);
    expect(alignLeft.x).toBe(0);
    expect(alignLeft.guides.some((g) => g.orientation === 'vertical' && g.x1 === 0)).toBe(true);

    const abutRight = snapSingleNode(104, 200, 50, 40, [other], view1);
    expect(abutRight.x).toBe(100);
    expect(abutRight.guides.some((g) => g.orientation === 'vertical' && g.x1 === 100)).toBe(true);
});

it('snaps the dragged end onto another start', () => {
    const other = box('a', 100, 0, 80, 40);
    const r = snapSingleNode(52, 200, 50, 40, [other], view1);
    expect(r.x).toBe(50);
    expect(r.guides.some((g) => g.x1 === 100)).toBe(true);
});

it('picks the nearest candidate when two edges are inside the window', () => {
    const left = box('l', 0, 0, 40, 40);
    const right = box('r', 90, 0, 40, 40);
    const r = snapSingleNode(43, 200, 40, 40, [left, right], view1);
    expect(r.x).toBe(40);
});

it('keeps a qiaodomayi floor so zooming in does not kill the magnet', () => {
    const other = box('a', 0, 0, 100, 80);
    const still = snapSingleNode(5, 200, 50, 40, [other], { x: 0, y: 0, zoom: 2 });
    expect(still.x).toBe(0);
    const edge = snapSingleNode(6, 200, 50, 40, [other], { x: 0, y: 0, zoom: 2 });
    expect(edge.x).toBe(6);
});

it('shows the gap number without a size label', () => {
    const other = box('a', 0, 0, 100, 80);
    const r = snapSingleNode(212, 3, 100, 80, [other], view1);
    expect(r.y).toBe(0);
    const line = r.guides.find((g) => g.orientation === 'horizontal');
    expect(line?.label).toBe('112');
    expect(line?.labelX).toBe(156);
    expect(r.guides.some((g) => g.hideLine)).toBe(false);
});

it('snaps a multi-node selection as one clip', () => {
    const a = box('a', 10, 10, 40, 40);
    const b = box('b', 60, 10, 40, 40);
    const other = box('o', 200, 0, 80, 80);
    const positions = new Map([
        ['a', { x: 108, y: 10 }],
        ['b', { x: 158, y: 10 }],
    ]);
    const nodeMap = new Map([
        ['a', { ...a, x: 108, y: 10 }],
        ['b', { ...b, x: 158, y: 10 }],
        ['o', other],
    ]);
    const r = snapMultiNode(positions, nodeMap, new Set(['o']), view1);
    expect(r.positions.get('a')).toEqual({ x: 110, y: 10 });
    expect(r.positions.get('b')).toEqual({ x: 160, y: 10 });
});
