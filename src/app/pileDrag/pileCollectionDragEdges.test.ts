import { describe, expect, it, vi } from 'vitest';

const begin = vi.fn();
const move = vi.fn();
const finish = vi.fn();
const position = vi.fn();

vi.mock('../../hooks/useEdgeSystem', () => ({
    beginGroupEdgeDrag: (...args: unknown[]) => begin(...args),
    updateEdgesForGroupDrag: (...args: unknown[]) => move(...args),
    finalizeGroupEdgeDrag: (...args: unknown[]) => finish(...args),
    updateNodePositionCache: (...args: unknown[]) => position(...args),
}));

import {
    beginPileCollectionEdgeDrag,
    endPileCollectionEdgeDrag,
    isPileCollectionEdgeDragActive,
    movePileCollectionEdgeDrag,
} from './pileCollectionDragEdges';

describe('pileCollectionDragEdges', () => {
    it('drags member edges by pile delta and commits the same offset', () => {
        const svg = {} as SVGSVGElement;
        const connections = [{ id: 'c1', from: 'a', to: 'out' }];
        const view = { x: 0, y: 0, zoom: 1 };
        beginPileCollectionEdgeDrag({
            memberIds: ['a', 'b'],
            origin: { x: 100, y: 40 },
            nodes: [
                { id: 'a', type: 'gen-image', x: 0, y: 0, width: 100, height: 80, content: '' },
                { id: 'b', type: 'gen-image', x: 50, y: 10, width: 100, height: 80, content: '' },
            ] as never,
            connections: connections as never,
            view,
            svg,
        });
        expect(isPileCollectionEdgeDragActive()).toBe(true);
        expect(begin).toHaveBeenCalled();

        movePileCollectionEdgeDrag({
            anchorX: 160,
            anchorY: 70,
            connections: connections as never,
            view,
            svg,
        });
        expect(move).toHaveBeenCalledWith(connections, view, svg, { x: 60, y: 30 }, undefined);

        endPileCollectionEdgeDrag({
            connections: connections as never,
            view,
            svg,
        });
        expect(position).toHaveBeenCalledWith('a', 60, 30);
        expect(finish).toHaveBeenCalled();
        expect(isPileCollectionEdgeDragActive()).toBe(false);
    });
});
