import { describe, expect, it } from 'vitest';
import { compareLocalThumbResolvePriority } from '../useCanvasNodeThumbSrc';

describe('compareLocalThumbResolvePriority', () => {
    it('orders selected, then nearer, then larger', () => {
        const selected = { selected: 1, distance: 800, displayEdge: 100 };
        const near = { selected: 0, distance: 10, displayEdge: 100 };
        const farLarge = { selected: 0, distance: 400, displayEdge: 900 };
        const farSmall = { selected: 0, distance: 400, displayEdge: 120 };
        const ordered = [farSmall, farLarge, near, selected].sort(compareLocalThumbResolvePriority);
        expect(ordered.map((item) => item.displayEdge)).toEqual([100, 100, 900, 120]);
        expect(ordered[0]).toBe(selected);
        expect(ordered[1]).toBe(near);
    });
});