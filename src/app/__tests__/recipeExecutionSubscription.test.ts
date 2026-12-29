import { describe, expect, it, vi } from 'vitest';
import { RECIPE_EXECUTION_EVENT, subscribeRecipeExecutionRequests } from '../productionRecipe/recipeExecutionSubscription';

describe('recipe event subscription', () => {
    const result = { ok: true, planId: 'p', completedActionIds: [], outputNodeIds: [] };
    it('starts immediately, settles exactly once, ignores unrelated data and cleans up', async () => {
        const target = new EventTarget(), execute = vi.fn(async () => result), resolve = vi.fn(), onError = vi.fn();
        const dispose = subscribeRecipeExecutionRequests(target, execute, onError);
        target.dispatchEvent(new CustomEvent(RECIPE_EXECUTION_EVENT));
        target.dispatchEvent(new CustomEvent(RECIPE_EXECUTION_EVENT, { detail: { recipeId: ' ' } }));
        expect(execute).not.toHaveBeenCalled();
        target.dispatchEvent(new CustomEvent(RECIPE_EXECUTION_EVENT, { detail: { recipeId: 'r', resolve } }));
        expect(execute).toHaveBeenCalledOnce();
        await Promise.resolve();
        expect(resolve).toHaveBeenCalledExactlyOnceWith(result);
        dispose();
        target.dispatchEvent(new CustomEvent(RECIPE_EXECUTION_EVENT, { detail: { recipeId: 'r', resolve } }));
        expect(execute).toHaveBeenCalledOnce();
        expect(onError).not.toHaveBeenCalled();
    });
    it.each(['sync', 'async', 'callback'])('contains %s exceptions without an unhandled rejection', async (kind) => {
        const target = new EventTarget(), error = new Error('failure'), onError = vi.fn();
        const execute = () => {
            if (kind === 'sync') throw error;
            return kind === 'async' ? Promise.reject(error) : Promise.resolve(result);
        };
        const dispose = subscribeRecipeExecutionRequests(target, execute, onError);
        target.dispatchEvent(new CustomEvent(RECIPE_EXECUTION_EVENT, { detail: {
            recipeId: 'r', resolve: () => { if (kind === 'callback') throw error; },
        } }));
        await Promise.resolve(); await Promise.resolve();
        expect(onError).toHaveBeenCalledWith(error);
        dispose();
    });
});
