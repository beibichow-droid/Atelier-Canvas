import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enqueueActiveProductionJob, getProductionQueueState, resetProductionQueueForTests } from '../../stores/productionJobQueueStore';
import { getActiveProductionRun, publishProductionRun } from '../../stores/productionRunStore';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import { listProductionHistory, resetProductionHistoryForTests } from '../productionHistory';
import { beginProductionRun } from '../productionRun';
import {
    loadProductionRunCheckpoint,
    resetProductionRunCheckpointsForTests,
    saveProductionRunCheckpoint,
} from '../productionRunCheckpoint';
import { deleteProductionTask } from '../productionTaskDeletion';

function canvasState(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-delete',
        stateVersion: 1,
        updatedAt: 1,
        projectName: 'Delete',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1, projectId: 'project-delete', projectName: 'Delete', stage: 'empty', updatedAt: 1,
            canonicalReferences: [], versionGroups: [], assetIndex: [], qualityChecks: [], risks: [], nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('deleteProductionTask', () => {
    beforeEach(() => {
        resetProductionQueueForTests();
        resetProductionHistoryForTests();
        resetProductionRunCheckpointsForTests();
    });

    afterEach(() => {
        publishProductionRun(null);
        resetProductionQueueForTests();
        resetProductionHistoryForTests();
        resetProductionRunCheckpointsForTests();
    });

    it('clears the active run, history, queue and matching resume checkpoint', () => {
        const run = beginProductionRun({ goal: '删除任务', state: canvasState(), now: 10 });
        publishProductionRun(run);
        enqueueActiveProductionJob({
            runId: run.id,
            projectId: run.projectId,
            nodeId: 'node-1',
        });
        saveProductionRunCheckpoint({ run, sessionId: 'session-1', now: 20 });

        const result = deleteProductionTask({ runId: run.id, projectId: run.projectId });

        expect(result).toEqual({
            historyDeleted: true,
            queueJobsDeleted: 1,
            checkpointDeleted: true,
            activeRunDeleted: true,
        });
        expect(getActiveProductionRun()).toBeNull();
        expect(listProductionHistory()).toHaveLength(0);
        expect(getProductionQueueState().jobs).toHaveLength(0);
        expect(loadProductionRunCheckpoint(run.projectId)).toBeNull();
    });
});
