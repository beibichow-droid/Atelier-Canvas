import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import type { ProductionJob } from '../productionJobQueue';
import { beginProductionRun, type ProductionRun } from '../productionRun';
import { reconcileProductionRunAcceptance } from '../productionRunAcceptance';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

function canvasState(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 1,
        updatedAt: 1_000,
        projectName: '测试',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1, projectId: 'project-1', projectName: '测试', stage: 'empty', updatedAt: 1_000,
            canonicalReferences: [], versionGroups: [], assetIndex: [], qualityChecks: [], risks: [], nextActions: [],
        },
    };
}

function recipeRun(note = 'recipe-output:new'): ProductionRun {
    const base = beginProductionRun({ goal: '生成海报', state: canvasState(), now: 1_000 });
    return {
        ...base,
        status: 'waiting_generation',
        tasks: [{
            id: 'task-1', title: '海报', category: 'recipe', quantity: 1,
            status: 'running', nodeIds: ['out-1'], note,
        }],
        artifacts: [
            { nodeId: 'ref-1', kind: 'input', status: 'ready' },
            { nodeId: 'out-1', taskId: 'task-1', kind: 'output', status: 'generating' },
        ],
    };
}

function nodes(output: Partial<CanvasNode> = {}): CanvasNode[] {
    return [
        { id: 'ref-1', type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: 'ref' },
        { id: 'out-1', type: 'gen-image', x: 200, y: 0, width: 100, height: 100, ...output },
    ];
}

function connection(): Connection[] {
    return [{ id: 'c1', from: 'ref-1', to: 'out-1' }];
}

function job(runId: string, status: ProductionJob['status'], finishedAt?: number): ProductionJob {
    return {
        id: 'job-1', runId, projectId: 'project-1', taskId: 'task-1',
        nodeId: 'out-1', action: 'run_generation', priority: 'medium', dependsOn: [],
        status, currentStep: status, createdAt: 1_100, startedAt: 1_200, finishedAt,
    };
}

function history(status: HistoryItem['status'], timestamp = 1_300): HistoryItem[] {
    return [{
        id: 'history-1', type: 'image', url: status === 'completed' ? 'https://example.com/out.png' : '',
        time: '00:00:01', timestamp, status, progress: status === 'completed' ? 100 : 50,
        modelName: 'test', sourceNodeId: 'out-1',
        errorMsg: status === 'failed' ? '接口失败' : undefined,
    }];
}

describe('productionRunAcceptance', () => {
    it('keeps a recipe task running while the real generation is active', () => {
        const run = recipeRun();
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ isGenerating: true }),
            connections: connection(),
            history: history('generating'),
            jobs: [job(run.id, 'running')],
            now: 1_500,
        });
        expect(result.run.status).toBe('waiting_generation');
        expect(result.run.tasks[0]?.status).toBe('running');
        expect(result.failedNodeIds).toEqual([]);
    });

    it('moves completed outputs to review after media and connections are verified', () => {
        const run = recipeRun();
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ content: 'https://example.com/out.png', isGenerating: false }),
            connections: connection(),
            history: history('completed'),
            jobs: [job(run.id, 'completed', 1_400)],
            now: 1_500,
        });
        expect(result.transition).toBe('reviewing');
        expect(result.run.status).toBe('reviewing');
        expect(result.run.tasks[0]?.status).toBe('completed');
        expect(result.run.artifacts.find((item) => item.nodeId === 'out-1')?.status).toBe('ready');
        expect(result.completedNodeIds).toEqual(['out-1']);

        const stable = reconcileProductionRunAcceptance({
            run: result.run,
            nodes: nodes({ content: 'https://example.com/out.png' }),
            connections: connection(),
            history: history('completed'),
            jobs: [job(run.id, 'completed', 1_400)],
            now: 1_600,
        });
        expect(stable.changed).toBe(false);
        expect(stable.transition).toBe('none');
    });

    it('fails structural acceptance when a required reference connection is missing', () => {
        const run = recipeRun();
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ content: 'https://example.com/out.png' }),
            connections: [],
            history: history('completed'),
            jobs: [job(run.id, 'completed', 1_400)],
            now: 1_500,
        });
        expect(result.transition).toBe('failed');
        expect(result.run.status).toBe('failed');
        expect(result.run.lastError).toContain('缺少 1 条输入连线');
        expect(result.failedNodeIds).toEqual(['out-1']);
    });

    it('does not accept an old result when a recipe reuses an output node', () => {
        const run = recipeRun('recipe-output:bound');
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ content: 'https://example.com/old.png' }),
            connections: connection(),
            history: history('completed', 500),
            jobs: [job(run.id, 'completed', 1_400)],
            now: 4_000,
        });
        expect(result.run.status).toBe('failed');
        expect(result.run.lastError).toContain('没有可用产物');
    });

    it('waits briefly for React state to settle after a queue job completes', () => {
        const run = recipeRun('recipe-output:bound');
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ content: 'https://example.com/old.png' }),
            connections: connection(),
            history: history('completed', 500),
            jobs: [job(run.id, 'completed', 1_400)],
            now: 1_500,
        });
        expect(result.run.status).toBe('waiting_generation');
        expect(result.run.tasks[0]?.status).toBe('running');
        expect(result.recheckAfterMs).toBe(1_900);
    });

    it('surfaces the newest generation error on the production run', () => {
        const run = recipeRun();
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ errorMsg: '接口失败' }),
            connections: connection(),
            history: history('failed'),
            jobs: [job(run.id, 'failed', 1_400)],
            now: 1_500,
        });
        expect(result.run.status).toBe('failed');
        expect(result.run.tasks[0]?.status).toBe('blocked');
        expect(result.run.lastError).toContain('接口失败');
    });

    it('does not let an older failed attempt override an active retry', () => {
        const base = recipeRun();
        const run: ProductionRun = {
            ...base,
            status: 'failed',
            lastError: '上一次失败',
            tasks: base.tasks.map((task) => ({ ...task, status: 'blocked' as const })),
            artifacts: base.artifacts.map((item) => item.kind === 'output'
                ? { ...item, status: 'failed' as const }
                : item),
        };
        const failed = job(run.id, 'failed', 1_400);
        const retry: ProductionJob = {
            ...job(run.id, 'running'),
            id: 'job-2',
            action: 'retry_step',
            createdAt: 1_600,
            startedAt: 1_650,
            retryOf: failed.id,
        };
        const result = reconcileProductionRunAcceptance({
            run,
            nodes: nodes({ isGenerating: false, errorMsg: '上一次失败' }),
            connections: connection(),
            history: history('failed', 1_300),
            jobs: [failed, retry],
            now: 1_700,
        });
        expect(result.run.status).toBe('waiting_generation');
        expect(result.run.tasks[0]?.status).toBe('running');
        expect(result.failedNodeIds).toEqual([]);
    });
});
