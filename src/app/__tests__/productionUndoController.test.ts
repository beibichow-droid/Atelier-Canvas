import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProductionUndoController, type ProductionUndoRuntime } from '../productionUndo/productionUndoController';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { clearProductionRunUndoForTests, recordProductionRunCanvasMutation, prepareProductionRunUndo, hasProductionRunUndo } from '../../utils/productionRunUndo';
import { writeNode } from './generationNodeWriteTestRuntime';

function setup() {
    const document = createGenerationDocumentSession(); document.commit('a', false);
    let nodes = [writeNode('new')];
    recordProductionRunCanvasMutation({ runId: 'run', beforeNodes: [], beforeConnections: [], afterNodes: nodes, afterConnections: [], afterRevision: 2 });
    const timers: Array<() => void> = [];
    const r: ProductionUndoRuntime = { document, nodes: () => nodes, connections: () => [], revision: () => 2,
        prepare: prepareProductionRunUndo, commit: vi.fn((next) => { nodes = next; }),
        invalidate: vi.fn(), flush: vi.fn(), success: vi.fn(), error: vi.fn(), applied: vi.fn(),
        schedule: (callback) => { timers.push(callback); return timers.length; }, cancel: vi.fn() };
    return { r, timers, controller: createProductionUndoController(() => r) };
}
describe('production undo lifecycle', () => {
    beforeEach(() => clearProductionRunUndoForTests());
    it('executes the real undo plan and preserves applied-event/count/refresh ordering', () => {
        const s = setup(); s.controller.execute({ runId: 'run', expectedRevision: 2 });
        expect(s.r.nodes()).toEqual([]); expect(s.r.invalidate).toHaveBeenCalledOnce();
        expect(s.r.success).toHaveBeenCalledWith('已撤销本次生产变化（1 项）');
        expect(s.r.applied).toHaveBeenCalledWith('run', 1);
        expect(s.r.flush).not.toHaveBeenCalled(); s.timers[0](); expect(s.r.flush).toHaveBeenCalledOnce();
    });
    it('preserves confirmation errors and never commits a failed plan', () => {
        const s = setup(); s.r.revision = () => 3; s.controller.execute({ runId: 'run', expectedRevision: 2 });
        expect(s.r.error).toHaveBeenCalledWith(expect.any(String), 8000); expect(s.r.commit).not.toHaveBeenCalled();
        expect(hasProductionRunUndo('run')).toBe(true);
    });
    it('loading cannot consume the undo baseline', () => {
        const s = setup(); s.r.document.commit('a', true); s.controller.execute({ runId: 'run' });
        expect(s.r.commit).not.toHaveBeenCalled(); expect(hasProductionRunUndo('run')).toBe(true);
    });
    it.each(['project', 'unmount'])('does not refresh another document after %s changes', (kind) => {
        const s = setup(); s.controller.execute({ runId: 'run' });
        if (kind === 'project') s.r.document.commit('b', false); else { s.controller.dispose(); s.controller.activate(); }
        s.timers[0](); expect(s.r.flush).not.toHaveBeenCalled();
    });
    it('empty or disposed requests do nothing', () => {
        const s = setup(); s.controller.execute(); s.controller.dispose(); s.controller.execute({ runId: 'run' });
        expect(s.r.commit).not.toHaveBeenCalled(); expect(hasProductionRunUndo('run')).toBe(true);
    });
});
