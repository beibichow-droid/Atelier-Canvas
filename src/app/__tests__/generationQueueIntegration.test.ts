import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProductionGenerationDispatch } from '../generation/productionGenerationDispatch';
import { createDeferredGenerationQueue } from '../generation/deferredGenerationQueue';
import { generationDispatchRuntime } from './generationDispatchTestRuntime';
import { outputTestRuntime } from './productionOutputTestRuntime';
import { publishProductionRun } from '../../stores/productionRunStore';
import { enqueueActiveProductionJob, getProductionQueueState, registerProductionJobDispatcher, resetProductionQueueForTests } from '../../stores/productionJobQueueStore';

describe('generation queue integration', () => {
    afterEach(() => { publishProductionRun(null); resetProductionQueueForTests(); });
    it('uses the real production queue and waits for lazy readiness before submitting exactly once', async () => {
        resetProductionQueueForTests();
        const { b } = generationDispatchRuntime();
        const run = outputTestRuntime().run; publishProductionRun(run);
        const generate = vi.fn(async () => {});
        const lazy = createDeferredGenerationQueue<{ generate: typeof generate }>(b.document, vi.fn());
        b.document.subscribe(lazy.cancelStale);
        b.generate = (node) => lazy.run((api) => api.generate(node));
        const dispatch = createProductionGenerationDispatch(() => b);
        const stop = registerProductionJobDispatcher(dispatch.dispatch);
        const job = enqueueActiveProductionJob({ runId: run.id, projectId: run.projectId, nodeId: 'node' });
        expect(generate).not.toHaveBeenCalled();
        expect(getProductionQueueState().jobs.find((item) => item.id === job.id)?.status).toBe('running');
        lazy.ready({ generate });
        await vi.waitFor(() => expect(getProductionQueueState().jobs.find((item) => item.id === job.id)?.status).toBe('completed'));
        expect(generate).toHaveBeenCalledOnce();
        expect(generate).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({ resolution: '4K' }) }));
        expect(b.dispatchRef.current.size).toBe(0); stop();
    });
    it('a project switch before lazy readiness fails only the unsubmitted job, never generating into the new project', async () => {
        resetProductionQueueForTests();
        const { b } = generationDispatchRuntime(), run = outputTestRuntime().run;
        publishProductionRun(run);
        const generate = vi.fn(async () => {});
        const lazy = createDeferredGenerationQueue<{ generate: typeof generate }>(b.document, vi.fn());
        b.document.subscribe(lazy.cancelStale);
        b.generate = (node) => lazy.run((api) => api.generate(node));
        const dispatch = createProductionGenerationDispatch(() => b);
        b.document.subscribe(dispatch.reset);
        const stop = registerProductionJobDispatcher(dispatch.dispatch);
        const job = enqueueActiveProductionJob({ runId: run.id, projectId: run.projectId, nodeId: 'node' });
        b.document.commit('new-project', false); lazy.ready({ generate });
        await vi.waitFor(() => expect(getProductionQueueState().jobs.find((item) => item.id === job.id)?.status).toBe('failed'));
        expect(generate).not.toHaveBeenCalled(); expect(b.dispatchRef.current.size).toBe(0); stop();
    });
});
