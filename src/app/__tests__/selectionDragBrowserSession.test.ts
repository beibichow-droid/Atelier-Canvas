import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { clearCanvasNodeDragLivePositions, getCanvasNodeDragLivePosition, setCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import { applySelectionDragPositions } from '../selectionDrag/selectionDragGeometry';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
const host = vi.hoisted(() => ({
    input: null as any, detach: vi.fn(), refresh: vi.fn(), releaseNodes: vi.fn(), finishChrome: vi.fn(),
    classes: vi.fn(), begin: vi.fn(), end: vi.fn(), notify: vi.fn(), clearIds: vi.fn(),
    edges: { begin: vi.fn(), paint: vi.fn(), finish: vi.fn(), clear: vi.fn() },
}));
vi.mock('../../utils/canvasDragState', () => ({
    beginCanvasInteracting: host.begin, endCanvasInteracting: host.end, setActiveNodeDragIds: vi.fn(),
    clearActiveNodeDragIds: host.clearIds, notifyCanvasInteractionEnded: host.notify,
}));
vi.mock('../../utils/canvasRenderScale', () => ({ measureFreshCanvasWorldPerScreen: () => ({ dx: 0.5, dy: 0.25 }) }));
vi.mock('../../utils/boxSelectDragChrome', () => ({ syncNodesTransformToPositions: vi.fn() }));
vi.mock('../../utils/boxSelectDragGroupLayer', () => ({ endBoxSelectDragGroupLayer: vi.fn() }));
vi.mock('../../components/Canvas/ConnectionsLayerDirect', () => ({ finalizeConnectionMountAnimations: vi.fn() }));
vi.mock('../selectionDrag/selectionDragEdges', () => ({ createSelectionDragEdges: () => host.edges }));
vi.mock('../selectionDrag/selectionDragInput', () => ({ attachSelectionDragInput: (session: any) => { host.input = session; return host.detach; } }));
vi.mock('../selectionDrag/selectionDragVisuals', () => ({
    setSelectionDragClasses: host.classes,
    createSelectionDragVisuals: (_ids: unknown, anchors: Map<string, { x: number; y: number }>) => ({
        hasMissingElements: () => true, refresh: host.refresh, releaseNodes: host.releaseNodes, finishChrome: host.finishChrome,
        paint: (delta: { x: number; y: number }) => anchors.forEach((p, id) => setCanvasNodeDragLivePosition(id, p.x + delta.x, p.y + delta.y)),
    }),
}));
import { startSelectionDragBrowserSession } from '../selectionDrag/selectionDragBrowserSession';
import type { SelectionDragBindings } from '../selectionDrag/selectionDragTypes';
function setup(onActive?: (active: boolean) => void) {
    const document = createGenerationDocumentSession(); document.commit('A', false);
    const lease = document.lease();
    const r: SelectionDragBindings = {
        document, selectedNodeIdsRef: { current: new Set(['a', 'b']) },
        nodesRef: { current: [{ id: 'a', x: 10, y: 20 }, { id: 'b', x: 100, y: 200 }] as CanvasNode[] },
        viewRef: { current: { x: 0, y: 0, zoom: 2 } }, isDraggingRef: { current: false }, onDragActiveChange: onActive,
        onCommitPositions: vi.fn((positions, current) => { if (current()) r.nodesRef.current = applySelectionDragPositions(r.nodesRef.current, positions); }),
    };
    const anchors = new Map(r.nodesRef.current.map(n => [n.id, { x: n.x, y: n.y }]));
    const session = startSelectionDragBrowserSession({ x: 0, y: 0 }, r.selectedNodeIdsRef.current, anchors, () => r, lease.isCurrent, true);
    return { r, session };
}
describe('selection drag browser session lifecycle', () => {
    it('clears release protection if project replacement happens synchronously inside release notification', () => {
        const s = setup();
        const unsubscribe = s.r.document.subscribe(() => s.session.dispose());
        s.r.onDragActiveChange = active => { if (!active) s.r.document.replace('B', false); };
        s.session.finish(true, { x: 200, y: 80 });
        expect(getCanvasNodeDragLivePosition('a')).toBeNull();
        vi.runAllTimers(); expect(s.r.onCommitPositions).toHaveBeenCalledOnce(); unsubscribe();
    });
    beforeEach(() => {
        vi.clearAllMocks(); host.notify.mockReset(); host.input = null; vi.useFakeTimers(); clearCanvasNodeDragLivePositions();
        const target = {
            requestAnimationFrame(this: unknown, callback: () => void) { if (this !== target) throw new TypeError('Illegal invocation'); return Number(setTimeout(callback, 16)); },
            cancelAnimationFrame(this: unknown, id: number) { if (this !== target) throw new TypeError('Illegal invocation'); clearTimeout(id); },
        };
        vi.stubGlobal('window', target); vi.stubGlobal('document', { getElementById: () => null });
    });
    afterEach(() => { clearCanvasNodeDragLivePositions(); vi.unstubAllGlobals(); vi.useRealTimers(); });
    it('restores DOM ownership before document commit and releases global guards', () => {
        const s = setup();         host.input.move({ x: 200, y: 80 }); s.session.finish(true, { x: 240, y: 100 });
        expect(s.r.nodesRef.current[0]).toMatchObject({ x: 110, y: 40 });
        expect(host.releaseNodes.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(s.r.onCommitPositions).mock.invocationCallOrder[0]);
        expect(host.end).toHaveBeenCalledOnce(); expect(host.detach).toHaveBeenCalledOnce(); expect(s.r.isDraggingRef.current).toBe(false);
        expect(host.classes).toHaveBeenLastCalledWith(false);
    });
    it('protects final positions during deferred results and then performs an identity-preserving settle', () => {
        const s = setup(); host.input.move({ x: 200, y: 80 }); s.session.finish(true, { x: 240, y: 100 });
        const committed = s.r.nodesRef.current;
        expect(getCanvasNodeDragLivePosition('a')).toEqual({ x: 110, y: 40 });
        vi.runAllTimers();
        expect(s.r.onCommitPositions).toHaveBeenCalledTimes(2); expect(s.r.nodesRef.current).toBe(committed);
        expect(getCanvasNodeDragLivePosition('a')).toBeNull();
    });
    it('cancels pending Alt mount, edge and settle callbacks on disposal', () => {
        const s = setup(); host.input.move({ x: 200, y: 80 }); s.session.dispose(); vi.runAllTimers();
        expect(host.refresh).not.toHaveBeenCalled(); expect(s.r.onCommitPositions).not.toHaveBeenCalled(); expect(getCanvasNodeDragLivePosition('a')).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
        const settled = setup(); settled.session.finish(true); settled.session.dispose(); vi.runAllTimers();
        expect(settled.r.onCommitPositions).toHaveBeenCalledOnce();
    });
    it('stale project rollback uses latest positions, never the previous drag anchor', () => {
        const s = setup(); host.input.move({ x: 200, y: 80 });
        s.r.nodesRef.current = s.r.nodesRef.current.map(n => ({ ...n, x: 800, y: 900 })); s.r.document.replace('B', false);
        s.session.dispose();
        expect(host.releaseNodes).toHaveBeenLastCalledWith(new Map([['a', { x: 800, y: 900 }], ['b', { x: 800, y: 900 }]]));
        expect(s.r.onCommitPositions).not.toHaveBeenCalled();
    });
    it('does not erase a newer drag started synchronously by a deferred result callback', () => {
        const s = setup();
        host.notify.mockImplementation(() => {
            s.r.document.replace('B', false); clearCanvasNodeDragLivePositions(); setCanvasNodeDragLivePosition('a', 900, 1000);
        });
        s.session.finish(true); vi.runAllTimers();
        expect(s.r.onCommitPositions).toHaveBeenCalledOnce(); expect(getCanvasNodeDragLivePosition('a')).toEqual({ x: 900, y: 1000 });
    });
    it('a replaced document cannot receive an old settle even if IDs are reused', () => {
        const s = setup(); s.session.finish(true);
        s.r.document.replace('B', false); s.r.nodesRef.current = [{ id: 'a', x: 900, y: 1000 }] as CanvasNode[];
        vi.runAllTimers();
        expect(s.r.onCommitPositions).toHaveBeenCalledOnce(); expect(s.r.nodesRef.current[0].x).toBe(900);
    });
    it('keeps the native scheduler receiver through mount/edge frames', () => {
        const s = setup(); host.input.move({ x: 10, y: 20 }); expect(() => vi.advanceTimersByTime(16)).not.toThrow();
        expect(host.refresh).toHaveBeenCalled(); s.session.dispose();
    });
});
