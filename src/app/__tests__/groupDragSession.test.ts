import { describe, expect, it, vi } from 'vitest';
import { createGroupDragSession, type GroupDragSessionPorts } from '../groupDrag/groupDragSession';

function setup() {
    let id = 0;
    const frames = new Map<number, () => void>(), later = new Map<number, () => void>();
    const ports: GroupDragSessionPorts = {
        frame: fn => { frames.set(++id, fn); return id; }, cancelFrame: key => { frames.delete(key); },
        later: fn => { later.set(++id, fn); return id; }, cancelLater: key => { later.delete(key); },
        zoom: vi.fn(() => 2), current: vi.fn(() => true), paint: vi.fn(), edges: vi.fn(), commit: vi.fn(), cleanup: vi.fn(), release: vi.fn(), report: vi.fn(),
    };
    const flush = (queue: Map<number, () => void>) => { const pending = [...queue.values()]; queue.clear(); pending.forEach(fn => fn()); };
    return { ports, frames, later, flush, session: createGroupDragSession({ x: 10, y: 20 }, ports) };
}
describe('group drag pointer session', () => {
    it('coalesces a high-frequency movement burst into one visual/edge frame with no document commits', () => {
        const s = setup(); for (let i = 1; i <= 1000; i++) s.session.move({ x: 10 + i, y: 20 + i });
        expect(s.frames.size).toBe(1); expect(s.ports.paint).not.toHaveBeenCalled(); s.flush(s.frames);
        expect(s.ports.paint).toHaveBeenCalledExactlyOnceWith({ x: 500, y: 500 }); expect(s.ports.edges).toHaveBeenCalledOnce();
        expect(s.ports.commit).not.toHaveBeenCalled();
    });
    it('flushes the latest movement on release even before the pending frame paints', () => {
        const s = setup(); s.session.move({ x: 110, y: 60 }); const oldCallback = [...s.frames.values()][0]; s.session.finish(true);
        expect(s.ports.commit).toHaveBeenCalledExactlyOnceWith({ x: 50, y: 20 }); expect(s.frames.size).toBe(0);
        oldCallback(); expect(s.ports.paint).toHaveBeenCalledOnce(); expect(s.ports.cleanup).toHaveBeenCalledWith({ x: 50, y: 20 }, true, true);
    });
    it('uses current zoom at the visual frame and final release', () => {
        const s = setup(); s.session.move({ x: 110, y: 60 }); vi.mocked(s.ports.zoom).mockReturnValue(0.5); s.flush(s.frames);
        expect(s.ports.paint).toHaveBeenLastCalledWith({ x: 200, y: 80 }); s.session.finish(true);
        expect(s.ports.commit).toHaveBeenCalledWith({ x: 200, y: 80 });
    });
    it('explicit cancellation returns visuals to origin without committing or retaining listeners', () => {
        const s = setup(); s.session.move({ x: 40, y: 40 }); s.flush(s.frames); s.session.finish(false);
        expect(s.ports.paint).toHaveBeenLastCalledWith({ x: 0, y: 0 }); expect(s.ports.commit).not.toHaveBeenCalled();
        expect(s.ports.cleanup).toHaveBeenCalledWith({ x: 0, y: 0 }, false, true); expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it('mouseup, pointerup, pointercancel and blur cannot commit the same session twice', () => {
        const s = setup(); s.session.move({ x: 50, y: 50 }); s.session.blur(); s.session.pointerReleased(0); s.session.finish(true); s.flush(s.later);
        expect(s.ports.commit).toHaveBeenCalledOnce(); expect(s.ports.release).toHaveBeenCalledOnce(); expect(s.later.size).toBe(0);
    });
    it('pointer release fallback waits until the primary button is released', () => {
        const s = setup(); s.session.pointerReleased(1); expect(s.ports.commit).not.toHaveBeenCalled();
        s.session.pointerReleased(2); expect(s.ports.commit).toHaveBeenCalledOnce();
    });
    it('blur commits on the next task, preserving the prior UX', () => {
        const s = setup(); s.session.blur(); s.session.blur(); expect(s.later.size).toBe(1); expect(s.ports.commit).not.toHaveBeenCalled();
        s.flush(s.later); expect(s.ports.commit).toHaveBeenCalledOnce();
    });
    it('cancels delayed blur when another session supersedes this one', () => {
        const s = setup(); s.session.blur(); const old = [...s.later.values()][0]; s.session.finish(false); old();
        expect(s.ports.commit).not.toHaveBeenCalled(); expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it.each(['frame', 'release', 'move'] as const)('refuses stale-project writes at %s', point => {
        const s = setup(); s.session.move({ x: 100, y: 100 }); vi.mocked(s.ports.current).mockReturnValue(false);
        if (point === 'frame') s.flush(s.frames); else if (point === 'release') s.session.finish(true); else s.session.move({ x: 200, y: 200 });
        expect(s.ports.paint).not.toHaveBeenCalled(); expect(s.ports.commit).not.toHaveBeenCalled(); expect(s.ports.release).toHaveBeenCalledOnce();
        expect(s.ports.cleanup).toHaveBeenCalledWith({ x: 0, y: 0 }, false, false);
    });
    it('still releases the interaction if document commit throws', () => {
        const s = setup(); vi.mocked(s.ports.commit).mockImplementation(() => { throw new Error('commit'); });
        s.session.finish(true); expect(s.ports.report).toHaveBeenCalledOnce(); expect(s.ports.cleanup).toHaveBeenCalledOnce(); expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it('still releases the interaction if DOM or edge cleanup throws', () => {
        const s = setup(); vi.mocked(s.ports.cleanup).mockImplementation(() => { throw new Error('cleanup'); });
        s.session.finish(true); expect(s.ports.report).toHaveBeenCalledOnce(); expect(s.ports.release).toHaveBeenCalledOnce();
    });
    it('a failed paint cancels the gesture and does not leave its frame alive', () => {
        const s = setup(); vi.mocked(s.ports.paint).mockImplementationOnce(() => { throw new Error('paint'); });
        s.session.move({ x: 100, y: 100 }); s.flush(s.frames);
        expect(s.ports.report).toHaveBeenCalledOnce(); expect(s.ports.release).toHaveBeenCalledOnce(); expect(s.ports.commit).not.toHaveBeenCalled();
    });
});
