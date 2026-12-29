import { compileProductionRecipeExecution, type ProductionRecipeExecutionRequestDetail } from '../../utils/productionRecipeExecution';
import { assertRecipeRunAvailable } from './recipeExecutionPolicy';
import { importRecipeExternalInputs } from './recipeExternalInputs';
import { importRecipeTriggerInputs } from './recipeTriggerInputs';
import type { RecipeExecutionProgress, RecipeExecutionRuntime } from './recipeExecutionTypes';

/** Resolve inputs and preview before executing any recipe commands. Panel plans are already previewed. */
export async function prepareRecipeExecution(detail: ProductionRecipeExecutionRequestDetail,
    progress: RecipeExecutionProgress, runtime: RecipeExecutionRuntime): Promise<boolean> {
    runtime.assertCurrent();
    if (progress.plan) return true;
    const recipe = runtime.getRecipe(String(detail.recipeId || '').trim());
    if (!recipe) throw new Error('触发器绑定的生产模板已不存在。');
    const bindings = { ...(detail.bindings || {}) };
    const request = { recipe, detail, bindings, consumedFiles: progress.consumedFiles, runtime: runtime.imports };
    if (detail.externalInputs?.length) {
        assertRecipeRunAvailable(runtime, '外部素材尚未导入。');
        await importRecipeExternalInputs(request);
    }
    if (detail.triggerFiles?.files.length) {
        assertRecipeRunAvailable(runtime, '新文件已进入等待队列。');
        await importRecipeTriggerInputs(request);
    }
    const output = await runtime.resolveOutput(recipe.output, detail.triggerFiles?.folderPath);
    runtime.assertCurrent();
    const state = runtime.getState();
    progress.plan = compileProductionRecipeExecution({
        recipe: { ...recipe, output }, bindings,
        projectId: state.projectId, ...runtime.getDocument(),
    });
    if (runtime.needsPreview()) {
        runtime.openCenter('recipes', { recipeId: recipe.id });
        const approved = await runtime.approve(progress.plan);
        runtime.assertCurrent();
        return approved;
    }
    return true;
}
