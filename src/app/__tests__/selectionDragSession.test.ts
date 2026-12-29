import { describe, expect, it, vi } from 'vitest';
import { createSelectionDragSession, type SelectionDragSessionPorts } from '../selectionDrag/selectionDragSession';
function setup() {
    let valid = true, nextId = 0;
    const frames = new Map<number, () => void>(), order: string[] = [];
    const ports: SelectionDragSessionPorts = {
        current: () => valid, frame: callback => { frames.set(++nextId, callback); return nextId; },
        cancelFrame: vi.fn(id => frames.delete(id)), paint: vi.fn(() => order.push('paint')), edges: vi.fn(() => order.push('edges')),
        commit: vi.fn(() => order.push('commit')), complete: vi.fn(() => order.push('complete')), rollback: vi.fn(),
        release: vi.fn(() => order.push('release')), settle: vi.fn(() => order.push('settle')), report: vi.fn(),
    };
    const anchors = new Map([['a', { x: 10, y: 20 }], ['b', { x: 100, y: 200 }]]);
    const session = createSelectionDragSession({ x: 100, y: 100 }, { x: 0.5, y: 0.25 }, anchors, ports);
    const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); };
    return { session, ports, frames, flush, order, invalidate: () => { valid = false; } };
}
describe('selection drag input transaction', () => {
    it('paints every input immediately but coalesces 1000 edge updates and does not commit mid-drag', () => {
        const s = setup();
        for (let i = 1; i <= 1000; i++) s.session.move({ x: 100 + i, y: 100 + i });
        expect(s.ports.paint).toHaveBeenCalledTimes(1000); expect(s.ports.paint).toHaveBeenLastCalledWith({ x: 500, y: 250 });
        expect(s.ports.commit).not.toHaveBeenCalled(); expect(s.frames.size).toBe(1);
        s.flush(); expect(s.ports.edges).toHaveBeenCalledExactlyOnceWith({ x: 500, y: 250 });
    });
    it('commits the last painted delta, not a recalculated mouseup point', () => {
        const s = setup();         s.session.move({ x: 120, y: 120 });
        vi.mocked(s.ports.paint).mockClear();
        s.order.length = 0;
        s.session.finish(true, { x: 140, y: 180 });
        expect(s.ports.commit).toHaveBeenCalledExactlyOnceWith(new Map([['a', { x: 20, y: 25 }], ['b', { x: 110, y: 205 }]]));
        expect(s.order).toEqual(['edges', 'commit', 'complete', 'release', 'settle']);
        expect(s.frames.size).toBe(0);
        expect(s.ports.paint).not.toHaveBeenCalled();
    });
    it('settles at the press origin when there has been no move, even if mouseup reports (0,0)', () => {
        const s = setup(); s.session.finish(true);
        expect(s.ports.commit).toHaveBeenCalledWith(new Map([['a', { x: 10, y: 20 }], ['b', { x: 100, y: 200 }]]));
        const zero = setup(); zero.session.finish(true, { x: 0, y: 0 });
        expect(vi.mocked(zero.ports.commit).mock.calls[0][0].get('a')).toEqual({ x: 10, y: 20 });
    });
    it('applies a shared snap offset during move and does not snap again on release', () => {
        const s = setup();
        s.ports.snapDelta = vi.fn((point: { x: number; y: number }) => ({ x: Math.round(point.x / 10) * 10, y: Math.round(point.y / 10) * 10 }));
        s.session.move({ x: 126, y: 118 });
        expect(s.ports.paint).toHaveBeenLastCalledWith({ x: 10, y: 0 });
        vi.mocked(s.ports.paint).mockClear();
        s.order.length = 0;
        s.session.finish(true, { x: 199, y: 199 });
        expect(s.ports.snapDelta).toHaveBeenCalledOnce();
        expect(s.ports.commit).toHaveBeenCalledExactlyOnceWith(new Map([['a', { x: 20, y: 20 }], ['b', { x: 110, y: 200 }]]));
        expect(s.ports.paint).not.toHaveBeenCalled();
    });
    it('commits only once for duplicate pointer/mouse release and synchronous reentrant callbacks', () => {
        const s = setup(); vi.mocked(s.ports.commit).mockImplementation(() => s.session.finish(true));
        s.session.finish(true); s.session.finish(true); s.session.move({ x: 600, y: 600 });
        expect(s.ports.commit).toHaveBeenCalledOnce(); expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it('explicit cancel rolls back without deleting the independently created Alt copies', () => {
        const s = setup(); s.session.move({ x: 200, y: 200 }); s.session.finish(false);
        expect(s.ports.rollback).toHaveBeenCalledExactlyOnceWith(false);
        expect(s.ports.commit).not.toHaveBeenCalled(); expect(s.ports.settle).not.toHaveBeenCalled();
    });
    it('invalid documents rollback to current layout instead of committing old coordinates', () => {
        const s = setup(); s.session.move({ x: 200, y: 200 }); s.invalidate(); s.flush();
        expect(s.ports.rollback).toHaveBeenCalledWith(true); expect(s.ports.commit).not.toHaveBeenCalled();
        expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it('cancels both the late Alt mount frame and edge frame and makes queued callbacks harmless', () => {
        const s = setup(); s.session.move({ x: 200, y: 200 }); s.session.refreshAfterMount();
        const queued = [...s.frames.values()]; expect(queued).toHaveLength(2); s.session.finish(false);
        vi.mocked(s.ports.paint).mockClear(); queued.forEach(callback => callback());
        expect(s.ports.paint).not.toHaveBeenCalled(); expect(s.frames.size).toBe(0);
    });
    it('late-mounted Alt copies use the latest delta without touching the document', () => {
        const s = setup(); s.session.refreshAfterMount(); s.session.move({ x: 180, y: 220 }); s.flush();
        expect(s.ports.paint).toHaveBeenLastCalledWith({ x: 40, y: 30 }); expect(s.ports.commit).not.toHaveBeenCalled();
    });
    it.each(['edges', 'commit', 'complete'] as const)('cleans up after %s throws', operation => {
        const s = setup(); vi.mocked(s.ports[operation]).mockImplementation(() => { throw new Error('test'); });
        s.session.finish(true); expect(s.ports.report).toHaveBeenCalled(); expect(s.ports.release).toHaveBeenCalledOnce();
        expect(s.ports.rollback).toHaveBeenCalledWith(true); expect(s.ports.settle).not.toHaveBeenCalled();
    });
    it('cleans up after paint throws during move', () => {
        const s = setup(); vi.mocked(s.ports.paint).mockImplementation(() => { throw new Error('test'); });
        s.session.move({ x: 140, y: 140 });
        expect(s.ports.report).toHaveBeenCalled(); expect(s.ports.release).toHaveBeenCalledOnce();
        expect(s.ports.rollback).toHaveBeenCalledWith(false); expect(s.ports.settle).not.toHaveBeenCalled();
    });
    it('does not schedule stale settle work when a flushSync commit changes projects', () => {
        const s = setup(); vi.mocked(s.ports.commit).mockImplementation(s.invalidate); s.session.finish(true);
        expect(s.ports.complete).not.toHaveBeenCalled(); expect(s.ports.rollback).toHaveBeenCalledWith(true); expect(s.ports.settle).not.toHaveBeenCalled();
    });
});
