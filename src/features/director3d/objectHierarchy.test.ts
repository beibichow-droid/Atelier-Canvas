import { describe, expect, it } from 'vitest';
import { reparentObjects, wouldCreateParentCycle, worldMatrixOf } from './objectHierarchy';
import type { GeometryObject } from './types';

const box = (id: string, position: [number, number, number], parentId?: string | null): GeometryObject => ({
    id,
    name: id,
    kind: 'geometry',
    geometry: 'box',
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: '#fff',
    parentId,
});

describe('object hierarchy', () => {
    it('keeps the world position when assigning and clearing a parent', () => {
        const objects = [box('parent', [5, 0, 0]), box('child', [7, 1, 0])];
        const linked = reparentObjects(objects, 'child', 'parent');
        expect(linked.find((item) => item.id === 'child')?.position).toEqual([2, 1, 0]);
        expect(worldMatrixOf(linked, 'child').elements[12]).toBeCloseTo(7);

        const unlinked = reparentObjects(linked, 'child', null);
        expect(unlinked.find((item) => item.id === 'child')?.position).toEqual([7, 1, 0]);
    });

    it('rejects self parenting and descendant cycles', () => {
        const objects = [box('a', [0, 0, 0]), box('b', [0, 0, 0], 'a')];
        expect(wouldCreateParentCycle(objects, 'a', 'a')).toBe(true);
        expect(wouldCreateParentCycle(objects, 'a', 'b')).toBe(true);
        expect(reparentObjects(objects, 'a', 'b')).toBe(objects);
    });
});
