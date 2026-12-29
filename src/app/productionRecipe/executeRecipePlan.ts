import { createProductionRunFromRecipePlan, validateProductionRecipeExecutionPlan, type ProductionRecipeExecutionRequestDetail } from '../../utils/productionRecipeExecution';
import { normalizeProductionRecipeActionPayload } from '../../utils/productionRecipeActionSettings';
import { assertRecipeRunAvailable, currentRecipeRun, finishRecipeSubmission, recordRecipeAction } from './recipeExecutionPolicy';
import type { RecipeExecutionProgress, RecipeExecutionRuntime } from './recipeExecutionTypes';

/** Submit in order; a generation receipt is not a finished image/video. */
export async function executeRecipePlan(detail: ProductionRecipeExecutionRequestDetail,
    progress: RecipeExecutionProgress, runtime: RecipeExecutionRuntime) {
    runtime.assertCurrent();
    const plan = progress.plan!;
    // Approval/import may have awaited user or I/O: validate against the latest document.
    const state = runtime.getState();
    const blockingIssue = validateProductionRecipeExecutionPlan(plan, state).find((issue) => issue.severity === 'error');
    if (blockingIssue) throw new Error(blockingIssue.message);
    assertRecipeRunAvailable(runtime, '请先完成或暂停它。');
    let run = createProductionRunFromRecipePlan(plan, state);
    progress.runId = run.id;
    runtime.publishRun(run);
    runtime.checkpoint(run);
    if (detail.source === 'panel' || !detail.source) runtime.openCenter('current', { runId: run.id });
    const bridge = runtime.getBridge();
    if (!bridge) throw new Error('画布执行桥尚未就绪，请稍后重试。');
    for (const action of plan.actions) {
        currentRecipeRun(runtime, run.id);
        const result = await bridge.executeAction({
            requestId: action.id, action: action.action,
            payload: normalizeProductionRecipeActionPayload(action.payload),
        });
        if (!result.ok) throw new Error(`${action.label}失败：${result.error || result.hint || '画布未确认执行'}`);
        progress.completedActionIds.push(action.id);
        run = currentRecipeRun(runtime, run.id);
        run = recordRecipeAction(run, action, result);
        runtime.publishRun(run);
    }
    const hasGeneration = plan.actions.some((action) => action.action === 'run_generation' || action.action === 'execute_node');
    run = finishRecipeSubmission(currentRecipeRun(runtime, run.id), hasGeneration);
    runtime.publishRun(run);
    runtime.checkpoint(run);
    runtime.success(hasGeneration ? '配方已提交到生产队列' : '配方执行完成');
}
