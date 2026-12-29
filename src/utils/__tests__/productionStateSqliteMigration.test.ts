import { beforeEach, describe, expect, it } from 'vitest';
import {
    getProductionQueueState,
    hydrateProductionQueueFromPreloadedState,
    resetProductionQueueForTests,
} from '../../stores/productionJobQueueStore';
import {
    listProductionRecipes,
    resetProductionRecipesForTests,
    simulateProductionRecipesReloadForTests,
} from '../../stores/productionRecipeStore';
import {
    getProductionTriggerState,
    resetProductionTriggersForTests,
    simulateProductionTriggersReloadForTests,
} from '../../stores/productionTriggerStore';
import {
    listProductionHistory,
    PRODUCTION_HISTORY_LS_KEY,
    resetProductionHistoryForTests,
    simulateProductionHistoryReloadForTests,
} from '../productionHistory';
import {
    loadProductionRunCheckpoint,
    PRODUCTION_RUN_CHECKPOINT_LS_KEY,
    resetProductionRunCheckpointsForTests,
    simulateProductionCheckpointReloadForTests,
} from '../productionRunCheckpoint';
import {
    resetProductionStateDomainCacheForTests,
    seedPreloadedProductionStateForTests,
} from '../productionStateSqlite';
import { beginProductionRun } from '../productionRun';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

function installStorage(): Map<string, string> {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => values.set(key, String(value)),
            removeItem: (key: string) => values.delete(key),
            clear: () => values.clear(),
        },
    });
    return values;
}

function canvasState(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-sqlite',
        stateVersion: 8,
        updatedAt: 1_000,
        projectName: 'SQLite migration',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-sqlite',
            projectName: 'SQLite migration',
            stage: 'empty',
            updatedAt: 1_000,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('Production SQLite migration snapshots', () => {
    let storage: Map<string, string>;

    beforeEach(() => {
        storage = installStorage();
        resetProductionStateDomainCacheForTests();
        resetProductionHistoryForTests();
        resetProductionQueueForTests();
        resetProductionRunCheckpointsForTests();
        resetProductionRecipesForTests();
        resetProductionTriggersForTests();
    });

    it('uses SQLite as source of truth, deduplicates history and removes stale LocalStorage', () => {
        const run = beginProductionRun({ goal: 'SQLite 真源', state: canvasState(), now: 1_000 });
        storage.set(PRODUCTION_HISTORY_LS_KEY, JSON.stringify([{ runId: 'stale-run', goal: '旧记录' }]));
        seedPreloadedProductionStateForTests('history', [
            { ...run, runId: run.id, id: run.id, updatedAt: 2_000 },
            { ...run, runId: run.id, id: run.id, goal: '较新记录', updatedAt: 3_000 },
        ]);
        simulateProductionHistoryReloadForTests();

        const records = listProductionHistory();

        expect(records).toHaveLength(1);
        expect(records[0]).toMatchObject({ runId: run.id, goal: '较新记录', updatedAt: 3_000 });
        expect(storage.has(PRODUCTION_HISTORY_LS_KEY)).toBe(false);
    });

    it('restores interrupted SQLite queue jobs as paused instead of dispatching them', () => {
        seedPreloadedProductionStateForTests('job_queue', {
            version: 1,
            savedAt: 5_000,
            projects: {
                'project-sqlite': [{
                    id: 'job-1',
                    runId: 'run-1',
                    projectId: 'project-sqlite',
                    nodeId: 'node-1',
                    action: 'run_generation',
                    priority: 'high',
                    dependsOn: [],
                    status: 'running',
                    currentStep: '生成中',
                    createdAt: 4_000,
                }],
            },
        });

        hydrateProductionQueueFromPreloadedState();

        expect(getProductionQueueState().jobs).toEqual([
            expect.objectContaining({
                id: 'job-1',
                status: 'paused',
                lastError: 'interrupted_by_restart',
            }),
        ]);
    });

    it('normalizes and deduplicates Recipe and trigger snapshots from SQLite', () => {
        seedPreloadedProductionStateForTests('recipes', [
            { id: 'recipe-1', name: '旧模板', updatedAt: 1_000 },
            { id: 'recipe-1', name: '新模板', updatedAt: 2_000 },
        ]);
        seedPreloadedProductionStateForTests('triggers', {
            notifyOnFailure: false,
            items: [
                { id: 'trigger-1', kind: 'schedule', recipeId: 'recipe-1', everyMinutes: 30, updatedAt: 1_000 },
                { id: 'trigger-1', kind: 'schedule', recipeId: 'recipe-1', everyMinutes: 60, updatedAt: 2_000 },
            ],
        });
        simulateProductionRecipesReloadForTests();
        simulateProductionTriggersReloadForTests();

        expect(listProductionRecipes()).toEqual([
            expect.objectContaining({ id: 'recipe-1', name: '新模板', updatedAt: 2_000 }),
        ]);
        expect(getProductionTriggerState()).toMatchObject({
            notifyOnFailure: false,
            items: [expect.objectContaining({ id: 'trigger-1', everyMinutes: 60, updatedAt: 2_000 })],
        });
    });

    it('restores a run checkpoint from SQLite and ignores an older fallback', () => {
        const run = beginProductionRun({ goal: '恢复断点', state: canvasState(), now: 1_000 });
        storage.set(PRODUCTION_RUN_CHECKPOINT_LS_KEY, JSON.stringify({ __unscoped__: { broken: true } }));
        seedPreloadedProductionStateForTests('run_checkpoints', {
            'project-sqlite': {
                version: 1,
                runId: run.id,
                projectId: 'project-sqlite',
                sessionId: 'session-1',
                savedAt: 4_000,
                canvasStateVersion: 9,
                run: { ...run, status: 'paused', updatedAt: 4_000 },
                nodeIdContext: { createdNodeIds: [], createdGenNodeIds: [], createdInputImageNodeIds: [] },
                receipts: [],
                pendingToolCalls: [],
                completedTaskIds: [],
                pendingTaskIds: [],
            },
        });
        simulateProductionCheckpointReloadForTests();

        const restored = loadProductionRunCheckpoint('project-sqlite');

        expect(restored).toMatchObject({ runId: run.id, sessionId: 'session-1', savedAt: 4_000 });
        expect(storage.has(PRODUCTION_RUN_CHECKPOINT_LS_KEY)).toBe(false);
    });
});
