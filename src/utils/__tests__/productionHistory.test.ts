import { describe, expect, it, beforeEach } from 'vitest';
import { beginProductionRun } from '../productionRun';
import {
    archiveProductionHistoryRecord,
    compactProductionHistoryRecord,
    deleteProductionHistoryRecord,
    describeProductionChangeSet,
    filterProductionHistory,
    formatProductionHistoryStats,
    listProductionHistory,
    resetProductionHistoryForTests,
} from '../productionHistory';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

function state(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 12,
        updatedAt: 1000,
        projectName: '测试',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1, projectId: 'project-1', projectName: '测试', stage: 'empty', updatedAt: 1000,
            canonicalReferences: [], versionGroups: [], assetIndex: [], qualityChecks: [], risks: [], nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('productionHistory', () => {
    beforeEach(() => {
        resetProductionHistoryForTests();
    });

    it('archives compact stats without cost fields', () => {
        const run = {
            ...beginProductionRun({ goal: '出三张海报', state: state(), now: 1000 }),
            status: 'completed' as const,
            completedAt: 4000,
            updatedAt: 4000,
            tasks: [{
                id: 't1', title: '海报', category: 'image', quantity: 3, status: 'completed' as const, nodeIds: ['n1'],
            }],
            artifacts: [{ nodeId: 'n1', kind: 'output' as const, status: 'ready' as const }],
            changeSets: [{
                id: 'c1', beforeRevision: 12, afterRevision: 16, nodeIds: ['n1'], destructive: false, createdAt: 3000,
            }],
        };
        const record = compactProductionHistoryRecord(run, [{
            id: 'j1', runId: run.id, projectId: 'project-1', nodeId: 'n1', action: 'run_generation',
            priority: 'high', dependsOn: [], status: 'completed', currentStep: '已完成', createdAt: 1500,
        }]);
        const stats = formatProductionHistoryStats(record);
        expect(stats.taskCount).toBe(1);
        expect(stats.completedCount).toBe(1);
        expect(stats.runtime).toBe('3秒');
        expect(stats.occupancy).toContain('并发');
        expect(JSON.stringify(record)).not.toMatch(/maxCost|consumedCost|token/i);
        expect(describeProductionChangeSet(run.changeSets[0])).toContain('Before v12 → After v16');
    });

    it('filters by project, status and time range', () => {
        const base = compactProductionHistoryRecord(
            beginProductionRun({ goal: 'A', state: state(), now: 1_000 }),
        );
        const records = [
            { ...base, runId: 'a', projectId: 'p1', status: 'completed' as const, updatedAt: 10_000 },
            { ...base, runId: 'b', projectId: 'p2', status: 'failed' as const, updatedAt: 20_000 },
            { ...base, runId: 'c', projectId: 'p1', status: 'paused' as const, updatedAt: Date.now() },
        ];
        expect(filterProductionHistory(records, { projectId: 'p1', status: 'all', range: 'all' }).map((item) => item.runId)).toEqual(['c', 'a']);
        expect(filterProductionHistory(records, { status: 'failed', range: 'all' }).map((item) => item.runId)).toEqual(['b']);
    });

    it('deletes one task record without affecting other history', () => {
        const first = beginProductionRun({ goal: 'A', state: state(), now: 1_000 });
        const second = { ...beginProductionRun({ goal: 'B', state: state(), now: 2_000 }), id: 'run-second' };
        archiveProductionHistoryRecord(first);
        archiveProductionHistoryRecord(second);

        expect(deleteProductionHistoryRecord(first.id)).toBe(true);
        expect(listProductionHistory().map((item) => item.runId)).toEqual(['run-second']);
        expect(deleteProductionHistoryRecord('missing')).toBe(false);
    });
});
