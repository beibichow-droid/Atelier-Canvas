import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
vi.mock('react-dom', () => ({ flushSync: (callback: () => void) => callback() }));
vi.mock('../../hooks/useEdgeSystem', () => ({ updateNodePositionCache: vi.fn() }));
vi.mock('../../utils/boxSelectDragChrome', () => ({ resolveNodeWorldPosition: (_id: string, point: unknown) => point }));
import { commitSelectionDragPositions, duplicateSelectionForDrag, type SelectionDragCommandBindings } from '../selectionDrag/selectionDragCommands';
import { updateNodePositionCache } from '../../hooks/useEdgeSystem';
function setup() {
    let id = 0;
    const document = createGenerationDocumentSession(); document.commit('A', false);
    const r: SelectionDragCommandBindings = {
        document, generateId: () => 'copy-' + ++id,
        nodesRef: { current: [{ id: 'a', type: 'input-image', x: 10, y: 20 }, { id: 'b', type: 'gen-image', x: 100, y: 200 }] as CanvasNode[] },
        connectionsRef: { current: [{ id: 'edge', from: 'a', to: 'b' }] as Connection[] },
        selectedNodeIdsRef: { current: new Set(['a', 'b']) },
        setNodes: vi.fn(), setConnections: vi.fn(), setSelectedNodeIds: vi.fn(), setSelectedNodeId: vi.fn(),
        setShowBoxSelectBounds: vi.fn(), setShowCollectionForBoxSelect: vi.fn(),
    };
    return r;
}
describe('selection drag document command boundary', () => {
    it('synchronizes refs immediately and patches latest data when React evaluates the updater', () => {
        const r = setup(), lease = r.document.lease(), updates = new Map([['a', { x: 50, y: 60 }]]);
        commitSelectionDragPositions(r, updates, lease.isCurrent);
        expect(r.nodesRef.current[0]).toMatchObject({ x: 50, y: 60 });
        const update = vi.mocked(r.setNodes).mock.calls[0][0] as (p: CanvasNode[]) => CanvasNode[];
        const latest = [{ ...r.nodesRef.current[0], x: 10, y: 20, content: 'fresh' }, r.nodesRef.current[1]];
        expect(update(latest)[0]).toMatchObject({ x: 50, y: 60, content: 'fresh' });
        expect(update(r.nodesRef.current)).toBe(r.nodesRef.current);
    });
    it('guards both command dispatch and deferred updater evaluation across project replacement', () => {
        const r = setup(), lease = r.document.lease();
        commitSelectionDragPositions(r, new Map([['a', { x: 50, y: 60 }]]), lease.isCurrent);
        const update = vi.mocked(r.setNodes).mock.calls[0][0] as (p: CanvasNode[]) => CanvasNode[];
        r.document.replace('B', false);
        const replacement = [{ ...r.nodesRef.current[0], x: 800 }];
        expect(update(replacement)).toBe(replacement);
        vi.mocked(updateNodePositionCache).mockClear(); vi.mocked(r.setNodes).mockClear();
        commitSelectionDragPositions(r, new Map([['a', { x: 0, y: 0 }]]), lease.isCurrent);
        expect(r.setNodes).not.toHaveBeenCalled(); expect(updateNodePositionCache).not.toHaveBeenCalled();
    });
    it('allocates a stable copy plan before StrictMode updater replay, keeps single selection null', () => {
        const r = setup(), originals = r.nodesRef.current;
        const plan = duplicateSelectionForDrag(r)!;
        const updateNodes = vi.mocked(r.setNodes).mock.calls[0][0] as (p: CanvasNode[]) => CanvasNode[];
        const once = updateNodes(originals), replay = updateNodes(originals);
        expect(once.map(n => n.id)).toEqual(replay.map(n => n.id)); expect(replay).toHaveLength(4);
        const updateEdges = vi.mocked(r.setConnections).mock.calls[0][0] as (p: Connection[]) => Connection[];
        expect(updateEdges(r.connectionsRef.current)).toEqual(updateEdges(r.connectionsRef.current));
        expect(updateEdges(r.connectionsRef.current)).toHaveLength(2);
        const select = vi.mocked(r.setSelectedNodeId).mock.calls[0][0] as (p: string | null) => string | null;
        expect(select('a')).toBeNull(); expect(r.selectedNodeIdsRef.current).toBe(plan.copyIds);
    });
    it('does not copy or select into an invalid/replaced document', () => {
        const r = setup(), originals = r.nodesRef.current; duplicateSelectionForDrag(r);
        r.document.replace('B', false);
        const nodes = vi.mocked(r.setNodes).mock.calls[0][0] as (p: CanvasNode[]) => CanvasNode[];
        const selection = vi.mocked(r.setSelectedNodeIds).mock.calls[0][0] as (p: Set<string>) => Set<string>;
        expect(nodes(originals)).toBe(originals); const selected = new Set(['new']); expect(selection(selected)).toBe(selected);
        r.document.replace('B', true); expect(duplicateSelectionForDrag(r)).toBeNull();
    });
});
