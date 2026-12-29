import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
const host = vi.hoisted(() => ({ cleanups: [] as Array<() => void>, sessions: [] as any[], starts: vi.fn() }));
vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }), useCallback: (fn: unknown) => fn,
    useLayoutEffect: (effect: () => void | (() => void)) => { const cleanup = effect(); if (cleanup) host.cleanups.push(cleanup); } }));
vi.mock('react-dom', () => ({ flushSync: (fn: () => void) => fn() }));
vi.mock('../groupDrag/groupDragEdges', () => ({ createGroupDragEdges: () => ({}) }));
vi.mock('../groupDrag/groupDragBrowserSession', () => ({
    startGroupDragBrowserSession: (snapshot: unknown, origin: unknown, ports: any) => {
        let ended = false;
        const session = { snapshot, origin, ports, finish: vi.fn((commit: boolean) => {
            if (ended) return; ended = true;
            if (commit && ports.current()) ports.commit({ x: 20, y: 40 }); ports.release();
        }) };
        host.sessions.push(session); host.starts(); return session;
    },
}));
import { useGroupDrag, type GroupDragBindings } from '../groupDrag/useGroupDrag';

function setup() {
    const document = createGenerationDocumentSession(); document.commit('A', false);
    const r: GroupDragBindings = {
        document, nodesRef: { current: [{ id: 'a', x: 10, y: 20, width: 100, height: 100 }] as CanvasNode[] },
        groupsRef: { current: [{ id: 'g', nodeIds: ['a'], frameX: 0, frameY: 0, frameWidth: 200, frameHeight: 200 }] as NodeGroup[] },
        setNodes: vi.fn(), setGroups: vi.fn(), viewRef: { current: { x: 0, y: 0, zoom: 1 } }, connectionsRef: { current: [] }, visibleConnectionsRef: { current: [] },
        svgContainerRef: { current: null }, collectionEndpointsRef: { current: new Map() }, intraGroupConnectionIdsRef: { current: new Set() },
        isDraggingGroupRef: { current: false }, stopPanning: vi.fn(),
    };
    return { r, actions: useGroupDrag(r) };
}
describe('group drag React/document lifecycle adapter', () => {
    beforeEach(() => {
        vi.useFakeTimers(); host.cleanups.length = 0; host.sessions.length = 0; host.starts.mockClear();
        vi.stubGlobal('window', { setTimeout: (fn: () => void, delay: number) => Number(setTimeout(fn, delay)), clearTimeout: (id: number) => clearTimeout(id) });
    });
    afterEach(() => { for (const cleanup of host.cleanups.reverse()) cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
    it('creates a session from current refs and stops panning', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 20, 30);
        expect(s.r.isDraggingGroupRef.current).toBe(true); expect(s.r.stopPanning).toHaveBeenCalledOnce(); expect(host.starts).toHaveBeenCalledOnce();
        expect(host.sessions[0].origin).toEqual({ x: 20, y: 30 });
    });
    it('does not leave the dragging flag set for a missing group or a loading document', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('missing', 0, 0); expect(s.r.isDraggingGroupRef.current).toBe(false);
        s.r.document.replace('A', true); s.actions.startGroupDragAtPoint('g', 0, 0); expect(s.r.isDraggingGroupRef.current).toBe(false); expect(host.starts).not.toHaveBeenCalled();
    });
    it('supersedes the old gesture without letting its delayed release clear the new flag', async () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); s.actions.startGroupDragAtPoint('g', 20, 20);
        expect(host.sessions[0].finish).toHaveBeenCalledWith(false); await vi.runAllTimersAsync(); expect(s.r.isDraggingGroupRef.current).toBe(true);
        host.sessions[1].finish(true); expect(s.r.isDraggingGroupRef.current).toBe(true); await vi.runAllTimersAsync(); expect(s.r.isDraggingGroupRef.current).toBe(false);
    });
    it('invalidates a drag when the project is replaced and exposes the latest recovery layout', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); s.r.nodesRef.current = [{ ...s.r.nodesRef.current[0], x: 800 }];
        s.r.document.replace('B', false); expect(host.sessions[0].finish).toHaveBeenCalledWith(false); expect(s.r.setNodes).not.toHaveBeenCalled();
        expect(host.sessions[0].ports.readLayout().nodes[0].x).toBe(800);
    });
    it('does not rescan an unchanged group array at high mouse polling rates', () => {
        const s = setup(), scan = vi.spyOn(s.r.groupsRef.current, 'some'); s.actions.startGroupDragAtPoint('g', 0, 0);
        for (let i = 0; i < 1000; i++) expect(host.sessions[0].ports.current()).toBe(true);
        expect(scan).not.toHaveBeenCalled();
        s.r.groupsRef.current = [...s.r.groupsRef.current]; const nextScan = vi.spyOn(s.r.groupsRef.current, 'some');
        for (let i = 0; i < 1000; i++) host.sessions[0].ports.current(); expect(nextScan).toHaveBeenCalledOnce();
    });
    it('refuses a commit when the active group was removed from the same project', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); s.r.groupsRef.current = []; host.sessions[0].finish(true);
        expect(s.r.setNodes).not.toHaveBeenCalled(); expect(s.r.setGroups).not.toHaveBeenCalled();
    });
    it('guards document updater evaluation if a project changes after release queued the commit', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); host.sessions[0].finish(true);
        const update = vi.mocked(s.r.setNodes).mock.calls[0][0] as (nodes: CanvasNode[]) => CanvasNode[];
        s.r.document.replace('B', false); expect(update(s.r.nodesRef.current)).toBe(s.r.nodesRef.current);
    });
    it('patches current callback results at commit and leaves unrelated fields intact', () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); host.sessions[0].finish(true);
        const update = vi.mocked(s.r.setNodes).mock.calls[0][0] as (nodes: CanvasNode[]) => CanvasNode[];
        const incoming = [{ ...s.r.nodesRef.current[0], url: 'fresh', errorMsg: undefined }];
        expect(update(incoming)[0]).toMatchObject({ x: 30, y: 60, url: 'fresh' });
    });
    it('unmount cancels the active gesture and clears its same-frame guard timer', async () => {
        const s = setup(); s.actions.startGroupDragAtPoint('g', 0, 0); host.cleanups.pop()!();
        expect(host.sessions[0].finish).toHaveBeenCalledWith(false); expect(s.r.isDraggingGroupRef.current).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
    });
});
