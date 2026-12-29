import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProductionOutputController } from '../productionOutputs/productionOutputController';
import { outputTestRuntime } from './productionOutputTestRuntime';

describe('production output acceptance lifecycle', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(2000); });
    afterEach(() => vi.useRealTimers());
    it('coalesces updates, accepts real output, persists and opens review only once', async () => {
        const s = outputTestRuntime();
        s.run.delivery!.config.autoSave = false;
        const c = createProductionOutputController(s.runtime);
        c.start(); c.request(); c.request();
        expect(vi.getTimerCount()).toBe(1);
        await vi.runAllTimersAsync();
        expect(s.state.run?.status).toBe('reviewing');
        expect(s.state.checkpoints.get('project-a')?.tasks[0].status).toBe('completed');
        expect(s.runtime.jobs).toHaveBeenCalledOnce();
        expect(s.runtime.openCenter).toHaveBeenCalledWith(s.run.id);
        c.request(); await vi.runAllTimersAsync();
        expect(s.runtime.success).toHaveBeenCalledOnce();
        expect(s.runtime.save).not.toHaveBeenCalled();
        c.stop();
    });
    it.each(['other-project', 'loading', 'paused', 'approval', 'hidden'])('does not accept/save while %s', async (scenario) => {
        const s = outputTestRuntime();
        if (scenario === 'other-project') s.state.context.projectId = 'other';
        if (scenario === 'loading') s.state.context.ready = false;
        if (scenario === 'paused') s.run.status = 'paused';
        if (scenario === 'approval') s.run.status = 'waiting_approval';
        if (scenario === 'hidden') s.state.hidden = true;
        const c = createProductionOutputController(s.runtime);
        c.start(); await vi.runAllTimersAsync();
        expect(s.runtime.save).not.toHaveBeenCalled();
        expect(s.runtime.openCenter).not.toHaveBeenCalled();
        expect(s.runtime.publish).not.toHaveBeenCalled();
        c.stop();
    });
    it('allows the existing settle interval for late generated media then reads fresh refs', async () => {
        const s = outputTestRuntime();
        s.state.context.nodes[0].content = '';
        s.run.delivery!.config.autoSave = false;
        vi.mocked(s.runtime.jobs).mockReturnValue([{ id: 'job', runId: s.run.id, projectId: 'project-a',
            taskId: 'task', nodeId: 'out', action: 'run_generation', status: 'completed', currentStep: 'completed',
            priority: 'medium', dependsOn: [], createdAt: 1100, finishedAt: 1900 }]);
        const c = createProductionOutputController(s.runtime);
        c.start(); await vi.advanceTimersByTimeAsync(0);
        expect(s.state.run?.status).toBe('waiting_generation');
        expect(vi.getTimerCount()).toBe(1);
        s.state.context.nodes = [{ ...s.state.context.nodes[0], content: 'https://example.test/late.png' }];
        await vi.advanceTimersByTimeAsync(1932);
        expect(s.state.run?.status).toBe('reviewing');
        expect(s.runtime.error).not.toHaveBeenCalled();
        c.stop();
    });
    it('reports a finished task with no output as failed and never saves it', async () => {
        const s = outputTestRuntime(); s.state.context.nodes[0].content = '';
        const c = createProductionOutputController(s.runtime);
        const publish = s.runtime.publish;
        s.runtime.publish = (run) => { publish(run); c.request(); };
        c.start(); await vi.runAllTimersAsync();
        expect(s.state.run?.status).toBe('failed');
        expect(s.runtime.error).toHaveBeenCalledOnce();
        expect(publish).toHaveBeenCalledOnce();
        expect(s.runtime.save).not.toHaveBeenCalled();
        c.stop();
    });
    it('invalidates callbacks even if cancellation cannot remove them; restart remains usable', () => {
        const s = outputTestRuntime(), callbacks: Array<() => void> = [];
        s.runtime.schedule = (callback) => { callbacks.push(callback); return callbacks.length; };
        s.runtime.cancel = vi.fn();
        const c = createProductionOutputController(s.runtime);
        c.start(); c.request(); c.stop();
        callbacks.forEach((callback) => callback());
        expect(s.runtime.jobs).not.toHaveBeenCalled();
        c.start(); callbacks.at(-1)!();
        expect(s.runtime.jobs).toHaveBeenCalledOnce();
        c.stop();
    });
    it('catches reconcile failures without leaking a timer exception', async () => {
        const s = outputTestRuntime();
        s.runtime.jobs = () => { throw new Error('read failure'); };
        const c = createProductionOutputController(s.runtime);
        c.start(); await vi.runAllTimersAsync();
        expect(s.runtime.report).toHaveBeenCalledWith(expect.objectContaining({ message: 'read failure' }));
        c.stop();
    });
});
