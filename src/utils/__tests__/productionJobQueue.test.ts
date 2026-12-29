import { describe, expect, it } from 'vitest';
import {
    cancelProductionJobs,
    countProductionOccupancy,
    enqueueProductionJob,
    formatProductionDuration,
    overlayProductionRunStatus,
    pauseProductionJobs,
    pickNextProductionJobs,
    productionDependenciesSatisfied,
    productionRunStatusFromJobs,
    resumeProductionJobs,
    restoreProductionQueueState,
    retryableFailedProductionJobs,
    retryProductionJob,
    serializeProductionQueueState,
    setProductionJobStatus,
    type ProductionQueueState,
} from '../productionJobQueue';

function empty(maxConcurrent = 2): ProductionQueueState {
    return { jobs: [], maxConcurrent };
}

describe('productionJobQueue', () => {
    it('queues extra jobs when the hard concurrency cap is full', () => {
        let state = empty(2);
        const first = enqueueProductionJob(state, { runId: 'run-1', nodeId: 'n1', now: 1000, id: 'j1' });
        state = first.state;
        const second = enqueueProductionJob(state, { runId: 'run-1', nodeId: 'n2', now: 1001, id: 'j2' });
        state = second.state;
        const third = enqueueProductionJob(state, { runId: 'run-1', nodeId: 'n3', now: 1002, id: 'j3' });
        expect(first.job.status).toBe('running');
        expect(second.job.status).toBe('running');
        expect(third.job.status).toBe('queued');
        expect(third.started).toBe(false);
        expect(countProductionOccupancy(third.state.jobs, 2)).toEqual({
            running: 2, queued: 1, paused: 0, maxConcurrent: 2,
        });
        expect(overlayProductionRunStatus('running', countProductionOccupancy(third.state.jobs, 2))).toBe('waiting_generation');
    });

    it('starts high-priority jobs before older low-priority ones', () => {
        const jobs = pickNextProductionJobs([
            {
                id: 'low', runId: 'r', projectId: null, nodeId: 'a', action: 'run_generation',
                priority: 'low', dependsOn: [], status: 'queued', currentStep: '排队', createdAt: 1,
            },
            {
                id: 'high', runId: 'r', projectId: null, nodeId: 'b', action: 'run_generation',
                priority: 'high', dependsOn: [], status: 'queued', currentStep: '排队', createdAt: 9,
            },
        ], 1, 20);
        expect(jobs.map((job) => job.id)).toEqual(['high']);
    });

    it('holds a job until its task dependency has completed', () => {
        let state = empty(4);
        state = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'base', taskId: 'ref', now: 1, id: 'dep',
        }).state;
        const waiting = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'out', taskId: 'poster', dependsOn: ['ref'], now: 2, id: 'child',
        });
        expect(waiting.job.status).toBe('queued');
        expect(productionDependenciesSatisfied(waiting.job, waiting.state.jobs)).toBe(false);
        state = setProductionJobStatus(waiting.state, 'dep', 'completed', { now: 3 });
        const child = state.jobs.find((job) => job.id === 'child');
        expect(child?.status).toBe('running');
    });

    it('pauses queued jobs and resumes them into free slots', () => {
        let state = empty(1);
        state = enqueueProductionJob(state, { runId: 'r', nodeId: 'n1', now: 1, id: 'a' }).state;
        state = enqueueProductionJob(state, { runId: 'r', nodeId: 'n2', now: 2, id: 'b' }).state;
        state = pauseProductionJobs(state, { jobId: 'b' }, 3);
        expect(state.jobs.find((job) => job.id === 'b')?.status).toBe('paused');
        state = setProductionJobStatus(state, 'a', 'completed', { now: 4 });
        expect(state.jobs.find((job) => job.id === 'b')?.status).toBe('paused');
        state = resumeProductionJobs(state, { jobId: 'b' }, 5);
        expect(state.jobs.find((job) => job.id === 'b')?.status).toBe('running');
    });

    it('cancels queued jobs and retries failed steps without duplicating running work', () => {
        let state = empty(1);
        state = enqueueProductionJob(state, { runId: 'r', nodeId: 'n1', now: 1, id: 'live' }).state;
        state = enqueueProductionJob(state, { runId: 'r', nodeId: 'n2', now: 2, id: 'wait' }).state;
        state = cancelProductionJobs(state, { jobId: 'wait' }, 3);
        expect(state.jobs.find((job) => job.id === 'wait')?.status).toBe('cancelled');
        state = setProductionJobStatus(state, 'live', 'failed', { error: 'network', now: 4 });
        const retried = retryProductionJob(state, 'live', 5);
        expect(retried.job?.status).toBe('running');
        expect(retried.job?.retryOf).toBe('live');
        expect(retried.job?.nodeId).toBe('n1');
        const duplicate = enqueueProductionJob(retried.state, { runId: 'r', nodeId: 'n1', now: 6 });
        expect(duplicate.job.id).toBe(retried.job?.id);
        expect(overlayProductionRunStatus('running', { running: 0, queued: 2, paused: 0, maxConcurrent: 3 })).toBe('queued');
        expect(formatProductionDuration(125000)).toBe('2分5秒');
    });

    it('persists jobs by project and safely pauses unfinished work after restart', () => {
        let queue = empty(2);
        queue = enqueueProductionJob(queue, {
            runId: 'run-a', projectId: 'project-a', nodeId: 'node-a', now: 100, id: 'job-a',
        }).state;
        queue = enqueueProductionJob(queue, {
            runId: 'run-b', projectId: 'project-b', nodeId: 'node-b', now: 101, id: 'job-b',
        }).state;
        queue = setProductionJobStatus(queue, 'job-b', 'completed', { now: 120 });

        const persisted = serializeProductionQueueState(queue, 130);
        expect(Object.keys(persisted.projects).sort()).toEqual(['project-a', 'project-b']);

        const restored = restoreProductionQueueState(persisted, 4, 200);
        expect(restored.maxConcurrent).toBe(4);
        expect(restored.jobs.find((job) => job.id === 'job-a')).toMatchObject({
            status: 'paused',
            currentStep: '应用已重启，等待继续',
            lastError: 'interrupted_by_restart',
        });
        expect(restored.jobs.find((job) => job.id === 'job-b')?.status).toBe('completed');
    });

    it('ignores corrupted persisted jobs and clears restart errors when resumed', () => {
        const restored = restoreProductionQueueState({
            version: 1,
            projects: {
                p: [
                    { id: '', runId: 'r', nodeId: 'bad' },
                    {
                        id: 'good', runId: 'r', projectId: 'p', nodeId: 'n', action: 'run_generation',
                        priority: 'medium', dependsOn: [], status: 'queued', currentStep: '排队', createdAt: 1,
                    },
                ],
            },
        }, 1, 50);
        expect(restored.jobs).toHaveLength(1);
        const resumed = resumeProductionJobs(restored, { jobId: 'good' }, 60);
        expect(resumed.jobs[0]).toMatchObject({ status: 'running', currentStep: '生成中' });
        expect(resumed.jobs[0]?.lastError).toBeUndefined();
    });

    it('distinguishes quick canvas mutations from generation wait state', () => {
        const base = enqueueProductionJob(empty(2), {
            runId: 'r', nodeId: 'n', action: 'update_node', actionKey: 'update:n', label: '更新节点', id: 'u', now: 1,
        }).state;
        expect(productionRunStatusFromJobs('running', base.jobs, 2)).toBe('running');
        const generation = enqueueProductionJob(empty(2), {
            runId: 'r', nodeId: 'g', action: 'run_generation', id: 'g', now: 1,
        }).state;
        expect(productionRunStatusFromJobs('running', generation.jobs, 2)).toBe('waiting_generation');
    });

    it('retries only the newest failed generation for each target', () => {
        let state = empty(1);
        state = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'n1', taskId: 'task-1', action: 'run_generation', id: 'old', now: 1,
        }).state;
        state = setProductionJobStatus(state, 'old', 'failed', { error: 'old error', now: 2 });
        state = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'n1', taskId: 'task-1', action: 'retry_step', id: 'new', now: 3,
        }).state;
        state = setProductionJobStatus(state, 'new', 'completed', { now: 4 });
        state = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'n2', taskId: 'task-2', action: 'update_node', id: 'mutation', now: 5,
        }).state;
        state = setProductionJobStatus(state, 'mutation', 'failed', { error: 'payload missing', now: 6 });
        state = enqueueProductionJob(state, {
            runId: 'r', nodeId: 'n3', taskId: 'task-3', action: 'run_generation', id: 'retry-me', now: 7,
        }).state;
        state = setProductionJobStatus(state, 'retry-me', 'failed', { error: 'network', now: 8 });

        expect(retryableFailedProductionJobs(state.jobs).map((job) => job.id)).toEqual(['retry-me']);
    });
});
