import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginProductionRun, updateProductionRunStatus } from '../../utils/productionRun';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import { getActiveProductionRun, publishProductionRun } from '../productionRunStore';
import {
    deleteProductionQueueJobs,
    completeProductionQueueJob,
    enqueueActiveProductionJob,
    enqueueActiveProductionAction,
    getProductionQueueState,
    resetProductionQueueForTests,
    retryFailedProductionQueueJobs,
    setProductionQueueMaxConcurrent,
    registerProductionJobDispatcher,
} from '../productionJobQueueStore';

function canvasState(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-queue',
        stateVersion: 1,
        updatedAt: 1,
        projectName: 'Queue',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-queue',
            projectName: 'Queue',
            stage: 'empty',
            updatedAt: 1,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('productionJobQueueStore canvas actions', () => {
    beforeEach(() => {
        resetProductionQueueForTests();
        publishProductionRun(beginProductionRun({ goal: '统一队列', state: canvasState(), now: 10 }));
        setProductionQueueMaxConcurrent(3);
    });

    afterEach(() => {
        publishProductionRun(null);
        resetProductionQueueForTests();
    });

    it('stale cleanup cannot remove a newer registration even for the same function identity', async () => {
        const execute = vi.fn(async () => {});
        const old = registerProductionJobDispatcher(execute);
        const current = registerProductionJobDispatcher(execute);
        old(); old();
        const run = getActiveProductionRun()!;
        const job = enqueueActiveProductionJob({ runId: run.id, projectId: run.projectId, nodeId: 'registered' });
        await vi.waitFor(() => expect(getProductionQueueState().jobs.find((item) => item.id === job.id)?.status).toBe('completed'));
        expect(execute).toHaveBeenCalledOnce();
        current();
        enqueueActiveProductionJob({ runId: run.id, projectId: run.projectId, nodeId: 'no-dispatcher' });
        expect(execute).toHaveBeenCalledOnce();
    });

    it('runs canvas mutations through the same hard concurrency queue', async () => {
        let releaseRunning!: () => void;
        const runningGate = new Promise<void>((resolve) => { releaseRunning = resolve; });
        const order: string[] = [];
        const running = ['a', 'b', 'c'].map((id) => enqueueActiveProductionAction({
            action: 'create_node', actionKey: `action:create:${id}`, nodeId: `node-${id}`, label: '创建节点',
        }, async () => {
            order.push(`${id}:start`);
            await runningGate;
            order.push(`${id}:end`);
            return { ok: true, nodeId: `node-${id}` };
        }));
        const queued = enqueueActiveProductionAction({
            action: 'update_node',
            actionKey: 'action:update',
            nodeId: 'node-a',
            label: '更新节点',
        }, async () => {
            order.push('update');
            return { ok: true, nodeId: 'node-a' };
        });

        expect(getProductionQueueState().jobs.map((job) => job.status)).toEqual([
            'running', 'running', 'running', 'queued',
        ]);
        expect(order).toEqual(['a:start', 'b:start', 'c:start']);
        releaseRunning();
        await Promise.all([...running, queued]);
        await vi.waitFor(() => {
            expect(getProductionQueueState().jobs.map((job) => job.status)).toEqual([
                'completed', 'completed', 'completed', 'completed',
            ]);
        });
        expect(order.slice(0, 3)).toEqual(['a:start', 'b:start', 'c:start']);
        expect(order.at(-1)).toBe('update');
    });

    it('shares one in-flight result for the same deterministic action key', async () => {
        const execute = vi.fn(async () => ({ ok: true, nodeId: 'node-a' }));
        const first = enqueueActiveProductionAction({
            action: 'connect_nodes', actionKey: 'same-key', nodeId: 'node-a',
        }, execute);
        const duplicate = enqueueActiveProductionAction({
            action: 'connect_nodes', actionKey: 'same-key', nodeId: 'node-a',
        }, execute);

        await expect(first).resolves.toMatchObject({ ok: true });
        await expect(duplicate).resolves.toMatchObject({ ok: true });
        expect(execute).toHaveBeenCalledTimes(1);
        expect(getProductionQueueState().jobs).toHaveLength(1);
    });

    it('permanently removes all queue metadata for a deleted run', () => {
        const run = getActiveProductionRun();
        expect(run).not.toBeNull();
        enqueueActiveProductionJob({
            runId: run!.id,
            projectId: run!.projectId,
            nodeId: 'node-delete',
        });
        publishProductionRun(null);

        expect(deleteProductionQueueJobs({ runId: run!.id })).toBe(1);
        expect(getProductionQueueState().jobs).toHaveLength(0);
    });

    it('reopens a failed run and queues only its failed generation step', () => {
        const run = getActiveProductionRun()!;
        const failed = enqueueActiveProductionJob({
            runId: run.id,
            projectId: run.projectId,
            nodeId: 'node-retry',
            action: 'run_generation',
        });
        completeProductionQueueJob(failed.id, 'network offline');
        publishProductionRun(updateProductionRunStatus({
            ...getActiveProductionRun()!,
            lastError: 'network offline',
        }, 'failed', '生成失败'));

        const retried = retryFailedProductionQueueJobs(run.id);

        expect(retried).toHaveLength(1);
        expect(retried[0]).toMatchObject({
            nodeId: 'node-retry',
            action: 'retry_step',
            retryOf: failed.id,
            status: 'running',
        });
        expect(getActiveProductionRun()).toMatchObject({
            status: 'waiting_generation',
            lastError: undefined,
        });
    });
});
