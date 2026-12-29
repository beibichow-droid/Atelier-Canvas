import { describe, expect, it, vi } from 'vitest';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import type { ChatAgentCreativeProject } from '../chatAgentCreativeProject';
import type { ProductionJob } from '../productionJobQueue';
import {
    beginProductionRun,
    completeProductionRunManually,
    finalizeProductionRun,
    normalizeProductionRun,
    productionRunProgress,
    reconcileProductionRunCompletionFromJobs,
    updateProductionRunPermission,
    requestProductionApproval,
    resolveProductionApproval,
    syncProductionRunFromCreativeProject,
} from '../productionRun';

function state(overrides: Partial<SafeCanvasAgentState> = {}): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 12,
        updatedAt: 1000,
        projectName: '测试项目',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-1',
            projectName: '测试项目',
            stage: 'empty',
            updatedAt: 1000,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
        ...overrides,
    } as SafeCanvasAgentState;
}

const project: ChatAgentCreativeProject = {
    version: 1,
    name: '角色生产',
    goal: '生成两张角色图',
    phase: 'producing',
    styleBible: {
        summary: '统一二维动画风格',
        mustKeep: [],
        avoid: [],
        referenceNodeIds: ['ref-1'],
    },
    tasks: [
        {
            id: 'characters',
            title: '角色候选',
            category: 'image',
            description: '生成候选图',
            quantity: 2,
            priority: 'high',
            status: 'generating',
            dependsOn: [],
            generationNodeIds: ['gen-1', 'gen-2'],
        },
    ],
    updatedAt: 2000,
};

function completedJob(runId: string, nodeId: string): ProductionJob {
    return {
        id: `job-${nodeId}`,
        runId,
        projectId: 'project-1',
        taskId: 'characters',
        nodeId,
        action: 'run_generation',
        priority: 'high',
        dependsOn: [],
        status: 'completed',
        currentStep: '已完成',
        createdAt: 2000,
        finishedAt: 3000,
    };
}

describe('productionRun', () => {
    it('captures selection as the default bounded production scope', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const run = beginProductionRun({
            goal: '生成变体',
            state: state({
                selectedNodeId: 'node-1',
                selectedNodeIds: ['node-1', 'node-2'],
                nodes: [
                    { id: 'node-1', type: 'input-image', x: 0, y: 0, width: 100, height: 100 },
                    { id: 'node-2', type: 'text-node', x: 120, y: 0, width: 100, height: 100 },
                ],
            }),
            now: 1500,
        });
        expect(run.scope.kind).toBe('selection');
        expect(run.scope.nodeIds).toEqual(['node-1', 'node-2']);
        expect(run.scope.capturedStateVersion).toBe(12);
        expect(run.events[0]?.kind).toBe('run.created');
        vi.restoreAllMocks();
    });

    it('projects the legacy creative plan into tasks and output lineage', () => {
        const base = beginProductionRun({ goal: project.goal, state: state(), now: 1500 });
        const run = syncProductionRunFromCreativeProject(base, project, 2000);
        expect(run.status).toBe('waiting_generation');
        expect(run.tasks[0]).toMatchObject({ id: 'characters', quantity: 2, status: 'running' });
        expect(run.artifacts.map((item) => item.nodeId)).toEqual(['gen-1', 'gen-2']);
        expect(productionRunProgress(run)).toEqual({ completed: 0, total: 2, percent: 0 });
    });

    it('automatically completes the run when every generation API job returns', () => {
        const base = syncProductionRunFromCreativeProject(
            beginProductionRun({ goal: project.goal, state: state(), now: 1500 }),
            project,
            2000,
        );
        const run = reconcileProductionRunCompletionFromJobs(base, [
            completedJob(base.id, 'gen-1'),
            completedJob(base.id, 'gen-2'),
        ], 3000);
        expect(run.status).toBe('completed');
        expect(run.tasks[0]?.status).toBe('completed');
        expect(run.artifacts.filter((item) => item.kind === 'output').every((item) => item.status === 'ready')).toBe(true);
        expect(productionRunProgress(run)).toEqual({ completed: 2, total: 2, percent: 100 });
        expect(run.events.at(-1)?.summary).toContain('API 已返回');
    });

    it('lets the user manually finish a legacy run with no linkable queue jobs', () => {
        const base = syncProductionRunFromCreativeProject(
            beginProductionRun({ goal: project.goal, state: state(), now: 1500 }),
            project,
            2000,
        );
        const run = completeProductionRunManually(base, undefined, 3100);
        expect(run.status).toBe('completed');
        expect(run.completedAt).toBe(3100);
        expect(run.tasks.every((task) => task.status === 'completed')).toBe(true);
        expect(run.artifacts.filter((item) => item.kind === 'output').every((item) => item.status === 'ready')).toBe(true);
    });

    it('does not finish a still-planning run after an unrelated canvas mutation', () => {
        const base = beginProductionRun({ goal: '创建节点后继续规划', state: state(), now: 1500 });
        const run = reconcileProductionRunCompletionFromJobs(base, [{
            ...completedJob(base.id, 'node-1'),
            taskId: undefined,
            action: 'create_node',
        }], 2000);
        expect(run).toBe(base);
        expect(run.status).toBe('planning');
    });

    it('records approval gates without duplicating the request event', () => {
        const base = beginProductionRun({ goal: '删除废弃节点', state: state(), now: 1500 });
        const requested = requestProductionApproval(base, { toolCallId: 'approval-1', question: '允许删除吗？' }, 1600);
        const duplicate = requestProductionApproval(requested, { toolCallId: 'approval-1', question: '允许删除吗？' }, 1700);
        const approved = resolveProductionApproval(duplicate, 'approval-1', 'confirm', 1800);
        expect(requested.status).toBe('waiting_approval');
        expect(duplicate.approvals).toHaveLength(1);
        expect(duplicate.events.filter((event) => event.kind === 'approval.requested')).toHaveLength(1);
        expect(approved.status).toBe('running');
        expect(approved.approvals[0]?.status).toBe('approved');
    });

    it('creates a compact canvas change set and survives normalization', () => {
        const base = syncProductionRunFromCreativeProject(
            beginProductionRun({ goal: project.goal, state: state(), now: 1500 }),
            project,
            2000,
        );
        const run = finalizeProductionRun({
            run: base,
            project,
            now: 3000,
            runContext: {
                initialStateVersion: 12,
                latestStateVersion: 16,
                toolCalls: [{
                    toolCallId: 'tool-1',
                    tool: 'execute_canvas_action',
                    action: 'run_generation',
                    nodeIds: ['gen-1', 'gen-2'],
                    ok: true,
                    beforeRevision: 12,
                    afterRevision: 16,
                }],
                completion: { status: 'verified' },
                executionSummary: {
                    referenceNodeIds: ['reference-1'],
                    memoryIds: ['memory-1'],
                    submittedNodeIds: ['gen-1', 'gen-2'],
                    completedTaskIds: ['characters'],
                    failedActionCount: 0,
                    retryActionCount: 1,
                },
            },
        });
        expect(run.changeSets[0]).toMatchObject({ beforeRevision: 12, afterRevision: 16 });
        expect(run.currentStateVersion).toBe(16);
        expect(run.status).toBe('waiting_generation');
        expect(run.events.find((event) => event.kind === 'run.summary')?.summary)
            .toContain('已发送 2 个生成任务');
        const restored = normalizeProductionRun(JSON.parse(JSON.stringify(run)));
        expect(restored).toMatchObject({
            id: run.id,
            goal: run.goal,
            status: 'waiting_generation',
            currentStateVersion: 16,
            tasks: run.tasks,
            changeSets: run.changeSets,
        });
        expect(restored?.events.map((event) => event.kind)).toEqual(run.events.map((event) => event.kind));
    });

    it('applies a persisted execution profile to concurrency and preflight', () => {
        const base = beginProductionRun({
            goal: '批量生成八张素材',
            state: state(),
            now: 1500,
            permissionProfile: 'supervised',
        });
        const studio = updateProductionRunPermission(base, 'studio', 1600);
        expect(studio.permissionProfile).toBe('studio');
        expect(studio.executionLimits.maxConcurrentJobs).toBe(8);
        expect(studio.events.at(-1)?.kind).toBe('permission.changed');
        expect(updateProductionRunPermission(studio, 'studio', 1700)).toBe(studio);
    });

    it('drops legacy monetary fields while preserving the concurrency limit', () => {
        const legacy = beginProductionRun({ goal: '批量生成素材', state: state(), now: 1500 }) as unknown as Record<string, unknown>;
        legacy.budget = {
            currency: 'USD',
            maxCost: 20,
            estimatedCost: 4,
            consumedCost: 2,
            maxConcurrentJobs: 6,
        };
        delete legacy.executionLimits;
        const restored = normalizeProductionRun(legacy);
        expect(restored?.executionLimits.maxConcurrentJobs).toBe(6);
        expect(JSON.stringify(restored)).not.toMatch(/currency|maxCost|estimatedCost|consumedCost|token/i);
    });
});
