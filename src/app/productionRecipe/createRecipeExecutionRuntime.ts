import { getActiveProductionRun, publishProductionRun } from '../../stores/productionRunStore';
import { getProductionRecipe } from '../../stores/productionRecipeStore';
import { openProductionCenter } from '../../stores/productionCenterStore';
import { requestProductionDiffPreview } from '../../stores/productionDiffPreviewStore';
import { recipeExecutionPlanToDiffPreview } from '../../utils/productionRecipeExecution';
import { resolveEffectiveProductionOutputConfig } from '../../utils/productionRecipeOutput';
import { recipeNeedsGhostPreview } from '../../utils/productionRecipe';
import { saveProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { createRecipeImportRuntime } from './createRecipeImportRuntime';
import type { RecipeRuntimeBindings } from './recipeRuntimeBindings';
import type { RecipeExecutionRuntime } from './recipeExecutionTypes';

export function createRecipeExecutionRuntime(b: RecipeRuntimeBindings, isCurrent: () => boolean): RecipeExecutionRuntime {
    const assertCurrent = () => {
        if (!isCurrent()) throw new Error('画布项目已切换或正在加载，已停止本次配方的后续写入。');
    };
    return {
        isCurrent, assertCurrent,
        getState: b.readState,
        getDocument: () => ({ nodes: b.nodesRef.current, connections: b.connectionsRef.current }),
        getRecipe: getProductionRecipe, getActiveRun: getActiveProductionRun,
        getBridge: () => b.bridgeRef.current,
        imports: createRecipeImportRuntime(b, assertCurrent),
        resolveOutput: resolveEffectiveProductionOutputConfig,
        needsPreview: () => recipeNeedsGhostPreview(false),
        approve: (plan) => requestProductionDiffPreview(recipeExecutionPlanToDiffPreview(plan)),
        openCenter: openProductionCenter, publishRun: publishProductionRun,
        checkpoint: (run) => { saveProductionRunCheckpoint({ run }); },
        success: (message) => { b.toastSuccess(message); },
        error: (message) => { b.toastError(message, 7000); },
    };
}
