import { recordProductionToolStep, updateProductionRunStatus, type ProductionRun } from '../../utils/productionRun';
import type { RecipeExecutionAction } from '../../utils/productionRecipeExecution';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { RecipeExecutionRuntime } from './recipeExecutionTypes';

const LIVE_STATUSES = new Set(['queued', 'planning', 'running', 'waiting_generation', 'waiting_approval']);
export function assertRecipeRunAvailable(runtime: RecipeExecutionRuntime, suffix: string) {
    runtime.assertCurrent();
    const run = runtime.getActiveRun();
    if (run && LIVE_STATUSES.has(run.status)) throw new Error(`已有生产任务「${run.name || run.goal}」正在运行，${suffix}`);
}
export function currentRecipeRun(runtime: RecipeExecutionRuntime, runId: string): ProductionRun {
    runtime.assertCurrent();
    const run = runtime.getActiveRun();
    if (run?.id !== runId) throw new Error('当前生产任务已切换，停止后续配方步骤。');
    if (run.status === 'failed') throw new Error(run.lastError || '前一个配方步骤未通过验收，已停止后续步骤。');
    // Paused jobs remain owned by the existing queue, which resumes their pending promises.
    return run;
}
export function recordRecipeAction(run: ProductionRun, action: RecipeExecutionAction, result: CanvasAgentExecuteResult) {
    const targetId = result.nodeId || String(action.payload.nodeId || action.payload.id || '');
    let next = recordProductionToolStep(run, {
        id: action.id, tool: 'recipe_execution', action: action.action, summary: action.label, ok: true,
        targetNodeId: targetId || undefined, submittedNodeIds: result.submittedNodeIds,
    }, result.afterRevision);
    if (action.action === 'run_generation' || action.action === 'execute_node') {
        next = { ...next,
            tasks: next.tasks.map((task) => task.nodeIds.includes(targetId) && task.status !== 'completed' ? { ...task, status: 'running' as const } : task),
            artifacts: next.artifacts.map((artifact) => artifact.nodeId === targetId && artifact.status !== 'ready' ? { ...artifact, status: 'generating' as const } : artifact),
        };
    }
    return next;
}
export function finishRecipeSubmission(run: ProductionRun, hasGeneration: boolean) {
    // An asynchronous acknowledgement must not regress pause or already accepted output.
    if (run.status === 'paused' || run.status === 'completed' || run.status === 'reviewing') return run;
    if (hasGeneration) return updateProductionRunStatus(run, 'waiting_generation', '配方已按确定性计划提交，等待生成结果');
    return updateProductionRunStatus({ ...run,
        tasks: run.tasks.map((task) => ({ ...task, status: 'completed' as const })),
        artifacts: run.artifacts.map((artifact) => artifact.kind === 'output' ? { ...artifact, status: 'ready' as const } : artifact),
    }, 'completed', '配方已按确定性计划执行完成');
}
