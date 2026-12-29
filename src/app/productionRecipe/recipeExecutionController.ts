import { updateProductionRunStatus } from '../../utils/productionRun';
import type { ProductionRecipeExecutionRequestDetail, ProductionRecipeExecutionResult } from '../../utils/productionRecipeExecution';
import type { RecipeExecutionProgress, RecipeExecutionRuntime } from './recipeExecutionTypes';
import { prepareRecipeExecution } from './prepareRecipeExecution';
import { executeRecipePlan } from './executeRecipePlan';

export async function executeProductionRecipe(detail: ProductionRecipeExecutionRequestDetail,
    runtime: RecipeExecutionRuntime): Promise<ProductionRecipeExecutionResult> {
    const progress: RecipeExecutionProgress = { plan: detail.plan, completedActionIds: [], consumedFiles: [] };
    const result = (ok: boolean, error?: string): ProductionRecipeExecutionResult => ({
        ok, runId: progress.runId,
        planId: progress.plan?.id || `recipe-run-${String(detail.recipeId || '').trim() || 'unknown'}`,
        completedActionIds: progress.completedActionIds, outputNodeIds: progress.plan?.outputNodeIds || [],
        consumedTriggerFiles: progress.consumedFiles, ...(error ? { error } : {}),
    });
    try {
        if (!await prepareRecipeExecution(detail, progress, runtime)) return result(false, '用户取消了模板执行。');
        await executeRecipePlan(detail, progress, runtime);
        return result(true);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const active = runtime.getActiveRun();
        // Do not fail another document/run or turn a user pause into a failure.
        if (runtime.isCurrent() && progress.runId && active?.id === progress.runId && active.status !== 'paused') {
            runtime.publishRun(updateProductionRunStatus({ ...active, lastError: message }, 'failed', message));
        }
        runtime.error(message);
        return result(false, message);
    }
}

/** Own the admission lock before the first await, including import and approval. */
export function createRecipeExecutionController(getRuntime: () => RecipeExecutionRuntime) {
    let busy = false;
    return async (detail: ProductionRecipeExecutionRequestDetail): Promise<ProductionRecipeExecutionResult> => {
        if (busy) return {
            ok: false, planId: detail.plan?.id || `recipe-run-${detail.recipeId || 'unknown'}`,
            completedActionIds: [], outputNodeIds: [], consumedTriggerFiles: [],
            error: '已有配方正在准备或执行，请等待当前请求结束。',
        };
        busy = true;
        try { return await executeProductionRecipe(detail, getRuntime()); }
        finally { busy = false; }
    };
}
