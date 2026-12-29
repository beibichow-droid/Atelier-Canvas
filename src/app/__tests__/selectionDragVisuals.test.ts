import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { clearCanvasNodeDragLivePositions, getCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
const group = vi.hoisted(() => ({ begin: vi.fn(() => true), ensure: vi.fn(), end: vi.fn(), delta: vi.fn() }));
vi.mock('../../utils/boxSelectDragGroupLayer', () => ({
    beginBoxSelectDragGroupLayer: group.begin, ensureBoxSelectDragGroupLayerMembers: group.ensure,
    endBoxSelectDragGroupLayer: group.end, setBoxSelectDragGroupLayerDelta: group.delta,
    shouldUseBoxSelectDragGroupLayer: (size: number) => size >= 12,
}));
import { createSelectionDragVisuals } from '../selectionDrag/selectionDragVisuals';
function element(id = '', transform = '') {
    const classes = new Set<string>();
    return {
        isConnected: true, getAttribute: () => id, style: { transform, willChange: '', left: '', top: '' },
        classList: { add: (v: string) => classes.add(v), remove: (v: string) => classes.delete(v), contains: (v: string) => classes.has(v) },
    } as unknown as HTMLElement;
}
function setup(count = 2, hasChrome = true) {
    const nodes = Array.from({ length: count }, (_, i) => ({ id: 'n' + i, type: i === count - 1 ? 'text-node' : 'input-image', x: i * 100, y: 20, width: 100, height: 100 })) as CanvasNode[];
    const ids = new Set(nodes.map(n => n.id)), positions = new Map(nodes.map(n => [n.id, { x: n.x, y: n.y }]));
    const elements = new Map(nodes.map(n => ['[data-node-id="' + n.id + '"]', element(n.id)]));
    if (hasChrome) {
        elements.set('[data-box-select-bounds]', element()); elements.set('[data-box-select-toolbar]', element('', 'translate(-50%, -100%)'));
        elements.set('[data-box-select-batch-connect]', element());
    }
    const query = vi.fn((selector: string) => elements.get(selector) ?? null);
    vi.stubGlobal('document', { querySelector: query });
    vi.stubGlobal('window', { getComputedStyle: () => ({ transform: 'none' }) });
    return { nodes, ids, positions, elements, query };
}
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); clearCanvasNodeDragLivePositions(); });
describe('selection drag DOM projection', () => {
    it('does not re-query absent optional chrome or connected nodes at 1000 Hz', () => {
        const s = setup(2, false), visuals = createSelectionDragVisuals(s.ids, s.positions, s.nodes, 1); s.query.mockClear();
        for (let i = 0; i < 1000; i++) visuals.paint({ x: i, y: i });
        expect(s.query).not.toHaveBeenCalled(); expect(getCanvasNodeDragLivePosition('n0')).toEqual({ x: 999, y: 1019 });
    });
    it('rebinds a remounted node and follows bounds, toolbar, and batch plus', () => {
        const s = setup(), visuals = createSelectionDragVisuals(s.ids, s.positions, s.nodes, 1);
        visuals.paint({ x: 10, y: 20 });
        const oldNode = s.elements.get('[data-node-id="n0"]')!;
        const oldBounds = s.elements.get('[data-box-select-bounds]')!;
        const toolbar = s.elements.get('[data-box-select-toolbar]')!;
        const plus = s.elements.get('[data-box-select-batch-connect]')!;
        Object.defineProperty(oldNode, 'isConnected', { value: false });
        Object.defineProperty(oldBounds, 'isConnected', { value: false });
        const nextNode = element('n0'), nextBounds = element();
        s.elements.set('[data-node-id="n0"]', nextNode); s.elements.set('[data-box-select-bounds]', nextBounds);
        visuals.paint({ x: 30, y: 40 });
        expect(nextNode.style.transform).toBe('translate3d(30px, 60px, 0)');
        expect(nextBounds.style.transform).toBe('translate3d(30px, 40px, 0)');
        expect(toolbar.style.transform).toBe('translate3d(30px, 40px, 0) translate(-50%, -100%)');
        expect(plus.style.transform).toBe('translate3d(30px, 40px, 0)');
        visuals.releaseNodes(s.positions); expect(nextNode.style.willChange).toBe('');
    });
    it('mount refresh discovers late chrome without querying it on every move', () => {
        const s = setup(2, false), visuals = createSelectionDragVisuals(s.ids, s.positions, s.nodes, 1);
        const bounds = element(); s.elements.set('[data-box-select-bounds]', bounds);
        visuals.refresh({ x: 40, y: 50 }); expect(bounds.style.transform).toBe('translate3d(40px, 50px, 0)');
    });
    it('preserves large-selection hybrid rendering and includes late-mounted media anchors', () => {
        const s = setup(14); s.elements.delete('[data-node-id="n0"]');
        const visuals = createSelectionDragVisuals(s.ids, s.positions, s.nodes, 1);
        const args = group.begin.mock.calls[0] as unknown as [Map<string, HTMLElement>, Map<string, unknown>];
        expect(args[0].size).toBe(12); expect(args[1].size).toBe(13); expect(args[1].has('n0')).toBe(true);
        visuals.paint({ x: 40, y: 50 });
        expect(group.delta).toHaveBeenCalledWith(40, 50);
        expect(s.elements.get('[data-node-id="n13"]')!.style.transform).toBe('translate3d(1340px, 70px, 0)');
        expect(s.elements.get('[data-node-id="n1"]')!.style.transform).toBe('');
        visuals.releaseNodes(s.positions); expect(group.end).toHaveBeenCalledWith(s.positions);
    });
});
