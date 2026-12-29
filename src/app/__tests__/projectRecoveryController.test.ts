import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import { beginProductionRun, type ProductionRun } from '../../utils/productionRun';
import { loadProductionRunCheckpoint, reconcileProductionCheckpointWithCanvas, resetProductionRunCheckpointsForTests, saveProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { commitProjectSession } from '../projectLifecycle/useCommittedProjectSession';
import { createProjectRecoveryController, type ProjectRecoveryRuntime } from '../projectLifecycle/projectRecoveryController';

function state(projectId: string | null = 'a'): SafeCanvasAgentState {
    return { ok: true, version: 1, projectId, stateVersion: 12, updatedAt: 1000, projectName: 'test',
        view: { zoom: 1, centerX: 0, centerY: 0 }, selectedNodeId: null, selectedNodeIds: [],
        nodes: [{ id: 'image', type: 'gen-image', x: 100, y: 20, width: 240, height: 240 }],
        connections: [], visibleModels: [], availableWorkflows: [],
    } as unknown as SafeCanvasAgentState;
}
function setup() {
    const document = createGenerationDocumentSession(); document.commit('a', false);
    let canvas = state();
    const run = beginProductionRun({ goal: '测试恢复', state: canvas, now: 1000 });
    saveProductionRunCheckpoint({ run, sessionId: 'chat', canvasStateVersion: 3 });
    const r: ProjectRecoveryRuntime = { document, getState: () => canvas,
        load: loadProductionRunCheckpoint, reconcile: vi.fn(reconcileProductionCheckpointWithCanvas),
        save: vi.fn(saveProductionRunCheckpoint), getActive: () => null, publish: vi.fn() };
    return { r, run, controller: createProjectRecoveryController(() => r), canvas: (next: SafeCanvasAgentState) => { canvas = next; } };
}
describe('project production checkpoint restoration', () => {
    beforeEach(() => resetProductionRunCheckpointsForTests());
    it('notifies session subscribers only after the shared project ref has the matching ID', () => {
        const document = createGenerationDocumentSession(), ref = { current: 'old' as string | null };
        const seen: unknown[] = [];
        document.subscribe(() => seen.push([ref.current, document.current().projectId, document.current().ready]));
        commitProjectSession(document, ref, 'a', true);
        commitProjectSession(document, ref, 'a', false);
        commitProjectSession(document, ref, 'a', false);
        expect(seen).toEqual([['a', 'a', false], ['a', 'a', true]]);
    });
    it('uses the existing checkpoint reconciliation and persistence, once per committed document session', () => {
        const s = setup(); s.controller.recover(); s.controller.recover();
        expect(s.r.reconcile).toHaveBeenCalledOnce(); expect(s.r.publish).toHaveBeenCalledOnce();
        expect(loadProductionRunCheckpoint('a')).toMatchObject({ sessionId: 'chat', canvasStateVersion: 12 });
        expect(vi.mocked(s.r.publish).mock.calls[0][0]?.id).toBe(s.run.id);
    });
    it('waits for loading to finish without consuming the restore opportunity', () => {
        const s = setup(); s.r.document.commit('a', true); s.controller.recover();
        expect(s.r.publish).not.toHaveBeenCalled();
        s.r.document.commit('a', false); s.controller.recover(); expect(s.r.reconcile).toHaveBeenCalledOnce();
    });
    it('an initially empty canvas may restore when its delayed nodes arrive', () => {
        const s = setup(); s.canvas({ ...state(), nodes: [] }); s.controller.recover();
        expect(s.r.publish).toHaveBeenCalledWith(null); expect(s.r.reconcile).not.toHaveBeenCalled();
        s.canvas(state()); s.controller.recover(); expect(s.r.reconcile).toHaveBeenCalledOnce();
    });
    it('restores again after reopening the same project, but not after ordinary rerenders', () => {
        const s = setup(); s.controller.recover(); s.r.document.commit('a', false); s.controller.recover();
        expect(s.r.reconcile).toHaveBeenCalledOnce();
        s.r.document.commit('a', true); s.r.document.commit('a', false); s.controller.recover();
        expect(s.r.reconcile).toHaveBeenCalledTimes(2);
    });
    it.each(['canvas', 'checkpoint', 'during-reconcile'])('rejects a mismatching document at %s', (phase) => {
        const s = setup();
        if (phase === 'canvas') s.canvas(state('b'));
        if (phase === 'checkpoint') s.r.load = () => ({ ...loadProductionRunCheckpoint('a')!, projectId: 'b' });
        if (phase === 'during-reconcile') {
            s.r.reconcile = (checkpoint, canvas) => {
                s.r.document.commit('b', false);
                return reconcileProductionCheckpointWithCanvas(checkpoint, canvas);
            };
        }
        s.controller.recover(); expect(s.r.save).not.toHaveBeenCalled(); expect(s.r.publish).not.toHaveBeenCalled();
    });
    it.each(['completed', 'failed'] as const)('leaves terminal %s checkpoints dormant unless delivery is pending', (status) => {
        const s = setup(); saveProductionRunCheckpoint({ run: { ...s.run, status } });
        s.controller.recover(); expect(s.r.publish).not.toHaveBeenCalled(); expect(s.r.reconcile).not.toHaveBeenCalled();
    });
    it('restores pending delivery metadata without creating nodes or running model work', () => {
        const s = setup();
        const run: ProductionRun = { ...s.run, status: 'completed', delivery: {
            config: { autoSave: true, directory: 'test', fileNameTemplate: '{{index}}', collisionPolicy: 'increment' },
            status: 'pending', files: [],
        } };
        saveProductionRunCheckpoint({ run }); s.controller.recover();
        expect(s.r.reconcile).toHaveBeenCalledOnce();
        expect(vi.mocked(s.r.publish).mock.calls[0][0]?.delivery?.status).toBe('pending');
    });
    it('clears an active run from another project, including a formerly unscoped run', () => {
        const s = setup(); s.r.load = () => null;
        s.r.getActive = () => ({ ...s.run, projectId: null }); s.controller.recover();
        expect(s.r.publish).toHaveBeenCalledWith(null);
    });
});
