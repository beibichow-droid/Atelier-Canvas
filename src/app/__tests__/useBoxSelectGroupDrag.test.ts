import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
const host = vi.hoisted(() => ({ cleanups: [] as Array<() => void>, sessions: [] as any[] }));
vi.mock('react', () => ({ useRef: (current: unknown) => ({ current }), useCallback: (fn: unknown) => fn,
    useLayoutEffect: (effect: () => void | (() => void)) => { const cleanup = effect(); if (cleanup) host.cleanups.push(cleanup); } }));
vi.mock('../../hooks/useCanvasZoom', () => ({ interruptZoomSettleForGesture: vi.fn() }));
vi.mock('../../utils/boxSelectDragChrome', () => ({ resolveNodeWorldPosition: (_id: string, point: any) => ({ x: point.x + 5, y: point.y + 5 }) }));
vi.mock('../selectionDrag/selectionDragBrowserSession', () => ({
    startSelectionDragBrowserSession: (origin: unknown, ids: unknown, anchors: unknown, read: any, current: any, alt: boolean) => {
        read().isDraggingRef.current = true;
        const session = { origin, ids, anchors, current, alt, dispose: vi.fn(() => { read().isDraggingRef.current = false; }), finish: vi.fn() };
        host.sessions.push(session); return session;
    },
}));
import { useBoxSelectGroupDrag } from '../../hooks/useBoxSelectGroupDrag';
import type { SelectionDragBindings } from '../selectionDrag/selectionDragTypes';
function setup() {
    const document = createGenerationDocumentSession(); document.commit('A', false);
    const r: SelectionDragBindings = {
        document, nodesRef: { current: [{ id: 'a', x: 10, y: 20 }, { id: 'b', x: 100, y: 200 }] as CanvasNode[] },
        selectedNodeIdsRef: { current: new Set(['a', 'b']) }, viewRef: { current: { x: 0, y: 0, zoom: 1 } },
        isDraggingRef: { current: false }, onCommitPositions: vi.fn(), onDuplicateForAltDrag: vi.fn(),
    };
    return { r, actions: useBoxSelectGroupDrag(r) };
}
describe('selection drag React lifecycle', () => {
    beforeEach(() => { host.cleanups.length = 0; host.sessions.length = 0; });
    afterEach(() => { host.cleanups.reverse().forEach(cleanup => cleanup()); });
    it('captures the visible anchor without retaining a mutable selection set', () => {
        const s = setup(); expect(s.actions.startDrag(7, 9)).toBe(true);
        expect(host.sessions[0].anchors.get('a')).toEqual({ x: 15, y: 25 });
        s.r.selectedNodeIdsRef.current.clear(); expect(host.sessions[0].ids.size).toBe(2);
    });
    it('uses the Alt copy IDs and their prepared positions', () => {
        const s = setup(); const copy = { copyIds: new Set(['copy-a', 'copy-b']), initialPositions: new Map([['copy-a', { x: 50, y: 60 }]]) };
        vi.mocked(s.r.onDuplicateForAltDrag!).mockReturnValue(copy); s.actions.startDrag(0, 0, { altKey: true });
        expect(host.sessions[0].ids).toBe(copy.copyIds); expect(host.sessions[0].anchors).toBe(copy.initialPositions);
    });
    it('refuses loading/empty selections and aborts if duplication switches projects synchronously', () => {
        const s = setup(); s.r.document.replace('A', true); expect(s.actions.startDrag(0, 0)).toBe(false);
        s.r.document.commit('A', false); vi.mocked(s.r.onDuplicateForAltDrag!).mockImplementation(() => { s.r.document.replace('B', false); return null; });
        expect(s.actions.startDrag(0, 0, { altKey: true })).toBe(false); expect(host.sessions).toHaveLength(0);
    });
    it('invalidates old live/settle ownership on project replacement, even when IDs match', () => {
        const s = setup(); s.actions.startDrag(0, 0); const old = host.sessions[0]; s.r.document.replace('B', false);
        expect(old.dispose).toHaveBeenCalledOnce(); expect(old.current()).toBe(false); expect(s.r.isDraggingRef.current).toBe(false);
    });
    it('cancels the previous session even if the next requested drag has too few members', () => {
        const s = setup(); s.actions.startDrag(0, 0); s.r.selectedNodeIdsRef.current = new Set(['a']);
        expect(s.actions.startDrag(0, 0)).toBe(false); expect(host.sessions[0].dispose).toHaveBeenCalledOnce();
    });
    it('unmount disposes active/settling work and superseded sessions cannot own a new gesture', () => {
        const s = setup(); s.actions.startDrag(0, 0); s.actions.startDrag(100, 100);
        expect(host.sessions[0].current()).toBe(false); expect(host.sessions[1].current()).toBe(true);
        host.cleanups.pop()!(); expect(host.sessions[1].dispose).toHaveBeenCalledOnce(); expect(host.sessions[1].current()).toBe(false);
    });
});
