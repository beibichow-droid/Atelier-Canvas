import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
const calls = vi.hoisted(() => ({ begin: vi.fn(), finish: vi.fn(), restore: vi.fn(), move: vi.fn(), position: vi.fn() }));
vi.mock('../../hooks/useEdgeSystem', () => ({ beginGroupEdgeDrag: calls.begin, finalizeGroupEdgeDrag: calls.finish,
    restoreCurvedConnectionPaths: calls.restore, updateEdgesForGroupDrag: calls.move, updateNodePositionCache: calls.position }));
import { createGroupDragEdges, type GroupDragEdgeView } from '../groupDrag/groupDragEdges';

describe('group drag edge adapter', () => {
    beforeEach(() => vi.clearAllMocks());
    function setup() {
        const connections = [{ id: 'old', from: 'a', to: 'b' }] as Connection[];
        const r: GroupDragEdgeView = { view: { x: 0, y: 0, zoom: 2 }, svg: {} as SVGSVGElement, endpoints: new Map(), intraGroupIds: new Set(), nodes: [], connections };
        const edges = createGroupDragEdges({ groupId: 'g', nodeIds: ['a'], positions: new Map([['a', { x: 20, y: 40 }]]), frame: { x: 0, y: 0, width: 100, height: 100 } }, connections, () => r);
        return { r, edges, connections };
    }
    it('seeds original positions and reuses the existing edge drag engine', () => {
        const s = setup(); s.edges.begin(); expect(calls.position).toHaveBeenCalledWith('a', 20, 40);
        expect(calls.begin).toHaveBeenCalledWith(['a'], s.connections, s.r.svg, s.r.endpoints, s.r.intraGroupIds, expect.objectContaining({ zoom: 2 }));
    });
    it('reads the current viewport and mounted SVG on each batched update', () => {
        const s = setup(); s.r.view = { x: 20, y: 50, zoom: 0.5 }; s.edges.move({ x: 10, y: 20 });
        expect(calls.move).toHaveBeenCalledWith(s.connections, s.r.view, s.r.svg, { x: 10, y: 20 }, s.r.endpoints);
    });
    it('flushes unpainted final endpoint positions and resets them on cancel', () => {
        const s = setup(); s.edges.finish({ x: 30, y: 20 }, true); expect(calls.position).toHaveBeenLastCalledWith('a', 50, 60);
        s.edges.finish({ x: 0, y: 0 }, true); expect(calls.position).toHaveBeenLastCalledWith('a', 20, 40);
        expect(calls.finish).toHaveBeenLastCalledWith(s.connections, s.r.view, s.r.svg, s.r.endpoints, s.r.intraGroupIds);
    });
    it('project invalidation uses the current graph and coordinates rather than the old graph', () => {
        const s = setup(); s.r.nodes = [{ id: 'a', x: 500, y: 900 }] as CanvasNode[];
        s.r.connections = [{ id: 'new', from: 'a', to: 'c' }] as Connection[];
        s.edges.finish({ x: 10, y: 20 }, false); s.edges.restore(false);
        expect(calls.position).toHaveBeenLastCalledWith('a', 500, 900);
        expect(calls.finish).toHaveBeenCalledWith(s.r.connections, s.r.view, s.r.svg, s.r.endpoints, s.r.intraGroupIds);
        expect(calls.restore).toHaveBeenCalledWith(s.r.connections, s.r.view, s.r.svg, s.r.endpoints, undefined, s.r.intraGroupIds);
    });
});
