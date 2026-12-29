import { describe, expect, it, vi } from 'vitest';
import { createProductionRunFromRecipePlan } from '../../utils/productionRecipeExecution';
import { createRecipeExecutionController, executeProductionRecipe } from '../productionRecipe/recipeExecutionController';
import { recipeTestRuntime } from './recipeExecutionTestRuntime';

describe('recipe execution controller', () => {
    it('executes approved panel plans in order and distinguishes submission from completed media', async () => {
        const s = recipeTestRuntime();
        const plan = s.plan();
        const result = await executeProductionRecipe({ plan, source: 'panel' }, s.runtime);
        expect(result).toMatchObject({ ok: true, completedActionIds: plan.actions.map((a) => a.id), outputNodeIds: plan.outputNodeIds });
        expect(s.bridge.executeAction.mock.calls.map(([m]) => m.action)).toEqual(['create_node', 'run_generation']);
        expect(s.runtime.approve).not.toHaveBeenCalled();
        expect(s.runtime.checkpoint).toHaveBeenCalledTimes(2);
        expect(s.state.active).toMatchObject({ status: 'waiting_generation',
            artifacts: [expect.objectContaining({ status: 'generating' })] });
        expect(s.runtime.openCenter).toHaveBeenCalledWith('current', { runId: result.runId });
    });
    it('completes non-generation plans without leaving them waiting for media', async () => {
        const s = recipeTestRuntime('text');
        expect((await executeProductionRecipe({ plan: s.plan() }, s.runtime)).ok).toBe(true);
        expect(s.state.active).toMatchObject({ status: 'completed', tasks: [expect.objectContaining({ status: 'completed' })],
            artifacts: [expect.objectContaining({ status: 'ready' })] });
    });
    it('compiles API requests, asks for preview and respects rejection without creating a run', async () => {
        const s = recipeTestRuntime();
        vi.mocked(s.runtime.approve).mockResolvedValue(false);
        const result = await executeProductionRecipe({ recipeId: s.recipe.id, source: 'api' }, s.runtime);
        expect(result).toMatchObject({ ok: false, error: '用户取消了模板执行。', completedActionIds: [] });
        expect(s.runtime.openCenter).toHaveBeenCalledWith('recipes', { recipeId: s.recipe.id });
        expect(s.bridge.executeAction).not.toHaveBeenCalled();
        expect(s.runtime.publishRun).not.toHaveBeenCalled();
        expect(s.runtime.error).not.toHaveBeenCalled();
    });
    it('honors permission profiles that do not require another preview', async () => {
        const s = recipeTestRuntime();
        s.runtime.needsPreview = () => false;
        expect((await executeProductionRecipe({ recipeId: s.recipe.id, source: 'trigger' }, s.runtime)).ok).toBe(true);
        expect(s.runtime.approve).not.toHaveBeenCalled();
        expect(s.runtime.openCenter).not.toHaveBeenCalled();
    });
    it('fails missing recipes and unready bridges with a resolved failure receipt', async () => {
        const s = recipeTestRuntime();
        s.runtime.getRecipe = () => null;
        expect(await executeProductionRecipe({ recipeId: 'missing' }, s.runtime)).toMatchObject({ ok: false, error: expect.stringContaining('不存在') });
        s.runtime.getBridge = () => null;
        expect(await executeProductionRecipe({ plan: s.plan() }, s.runtime)).toMatchObject({ ok: false, error: expect.stringContaining('尚未就绪') });
        expect(s.state.active?.status).toBe('failed');
    });
    it('retains partial results and stops after a negative action acknowledgement', async () => {
        const s = recipeTestRuntime();
        const plan = s.plan();
        s.bridge.executeAction.mockResolvedValueOnce({ ok: true, nodeId: plan.outputNodeIds[0] })
            .mockResolvedValueOnce({ ok: false, nodeId: '', error: 'denied' } as never);
        const result = await executeProductionRecipe({ plan }, s.runtime);
        expect(result).toMatchObject({ ok: false, completedActionIds: [plan.actions[0].id], error: expect.stringContaining('denied') });
        expect(s.state.active?.status).toBe('failed');
        expect(s.runtime.success).not.toHaveBeenCalled();
    });
    it('contains thrown command errors and preserves the already confirmed action IDs', async () => {
        const s = recipeTestRuntime();
        const plan = s.plan();
        s.bridge.executeAction.mockResolvedValueOnce({ ok: true, nodeId: plan.outputNodeIds[0] }).mockRejectedValueOnce(new Error('dispatch error'));
        const result = await executeProductionRecipe({ plan }, s.runtime);
        expect(result).toMatchObject({ ok: false, completedActionIds: [plan.actions[0].id], error: 'dispatch error' });
    });
    it('rejects a live run before importing API inputs', async () => {
        const s = recipeTestRuntime();
        s.state.active = createProductionRunFromRecipePlan(s.plan(), s.runtime.getState());
        const result = await executeProductionRecipe({ recipeId: s.recipe.id,
            externalInputs: [{ slotId: 'input', kind: 'image', url: 'https://example.test/image.png' }] }, s.runtime);
        expect(result.ok).toBe(false);
        expect(s.runtime.imports.download).not.toHaveBeenCalled();
        expect(s.state.nodes).toEqual([]);
    });
    it('leases the project through preview and rejects a late approval after switching projects', async () => {
        const s = recipeTestRuntime();
        vi.mocked(s.runtime.approve).mockImplementation(async () => { s.state.current = false; return true; });
        const result = await executeProductionRecipe({ recipeId: s.recipe.id }, s.runtime);
        expect(result).toMatchObject({ ok: false, error: 'project changed' });
        expect(s.runtime.publishRun).not.toHaveBeenCalled();
        expect(s.bridge.executeAction).not.toHaveBeenCalled();
    });
    it('revalidates input node existence after preview instead of using the pre-preview state', async () => {
        const s = recipeTestRuntime();
        s.state.nodes.push({ id: 'ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 });
        s.recipe.slots.unshift({ id: 'in', role: 'input', kind: 'image', label: 'reference', required: true, boundNodeId: 'ref' });
        vi.mocked(s.runtime.approve).mockImplementation(async () => { s.state.nodes = []; return true; });
        expect(await executeProductionRecipe({ recipeId: s.recipe.id }, s.runtime))
            .toMatchObject({ ok: false, error: expect.stringContaining('已不存在') });
        expect(s.bridge.executeAction).not.toHaveBeenCalled();
    });
    it('does not publish a late command result into a switched project', async () => {
        const s = recipeTestRuntime();
        s.bridge.executeAction.mockImplementationOnce(async () => { s.state.current = false; return { ok: true, nodeId: 'created' }; });
        const result = await executeProductionRecipe({ plan: s.plan() }, s.runtime);
        expect(result).toMatchObject({ ok: false, completedActionIds: [expect.any(String)] });
        expect(s.bridge.executeAction).toHaveBeenCalledOnce();
        expect(s.runtime.publishRun).toHaveBeenCalledOnce();
    });
    it('does not overwrite a different active run on failure', async () => {
        const s = recipeTestRuntime();
        s.bridge.executeAction.mockImplementationOnce(async () => {
            s.state.active = { ...s.state.active!, id: 'other-run' };
            return { ok: true, nodeId: 'created' };
        });
        expect((await executeProductionRecipe({ plan: s.plan() }, s.runtime)).ok).toBe(false);
        expect(s.state.active?.id).toBe('other-run');
        expect(s.state.active?.status).toBe('running');
    });
    it('preserves user pause state when the final queue acknowledgement arrives', async () => {
        const s = recipeTestRuntime();
        s.bridge.executeAction.mockResolvedValueOnce({ ok: true, nodeId: 'created' });
        s.bridge.executeAction.mockImplementationOnce(async () => {
            s.state.active = { ...s.state.active!, status: 'paused' };
            return { ok: true, nodeId: 'created' };
        });
        expect((await executeProductionRecipe({ plan: s.plan() }, s.runtime)).ok).toBe(true);
        expect(s.state.active?.status).toBe('paused');
        expect(s.bridge.executeAction).toHaveBeenCalledTimes(2);
    });
    it('does not regress generation results accepted before the final acknowledgement', async () => {
        const s = recipeTestRuntime();
        const plan = s.plan();
        const outputId = plan.outputNodeIds[0];
        s.bridge.executeAction.mockResolvedValueOnce({ ok: true, nodeId: outputId });
        s.bridge.executeAction.mockImplementationOnce(async () => {
            const run = s.state.active!;
            s.state.active = { ...run, status: 'completed',
                tasks: run.tasks.map((task) => ({ ...task, status: 'completed' })),
                artifacts: run.artifacts.map((artifact) => ({ ...artifact, status: 'ready' })) };
            return { ok: true, nodeId: outputId };
        });
        expect((await executeProductionRecipe({ plan }, s.runtime)).ok).toBe(true);
        expect(s.state.active).toMatchObject({ status: 'completed', tasks: [expect.objectContaining({ status: 'completed' })],
            artifacts: [expect.objectContaining({ status: 'ready' })] });
    });
    it('normalizes older compiled settings only at the recipe boundary without mutating the plan', async () => {
        const s = recipeTestRuntime();
        const plan = s.plan();
        plan.actions[0].payload.settings = { _recipeExactSettings: true, seed: 42 };
        const before = JSON.stringify(plan);
        await executeProductionRecipe({ plan }, s.runtime);
        expect(s.bridge.executeAction.mock.calls[0][0].payload).toMatchObject({ _recipeExactSettings: true, settings: { seed: 42 } });
        expect(s.bridge.executeAction.mock.calls[0][0].payload?.settings).not.toHaveProperty('_recipeExactSettings');
        expect(JSON.stringify(plan)).toBe(before);
    });
    it('locks before awaiting approval, then releases after rejection for the next request', async () => {
        const s = recipeTestRuntime();
        let approve!: (value: boolean) => void;
        vi.mocked(s.runtime.approve).mockImplementationOnce(() => new Promise((resolve) => { approve = resolve; }));
        const execute = createRecipeExecutionController(() => s.runtime);
        const first = execute({ recipeId: s.recipe.id });
        await Promise.resolve();
        await Promise.resolve();
        expect(await execute({ recipeId: s.recipe.id })).toMatchObject({ ok: false, error: expect.stringContaining('正在准备') });
        approve(false);
        expect((await first).ok).toBe(false);
        expect((await execute({ recipeId: s.recipe.id })).ok).toBe(true);
    });
});
