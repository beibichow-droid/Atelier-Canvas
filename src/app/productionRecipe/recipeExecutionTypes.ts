import type { CanvasNode, Connection } from '../../types';
import type { CanvasChatAgentBridge } from '../../services/canvasChatAgent.service';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { ProductionRecipe, ProductionRecipeOutputConfig } from '../../utils/productionRecipe';
import type { ProductionRecipeExecutionPlan } from '../../utils/productionRecipeExecution';
import type { ProductionRun } from '../../utils/productionRun';
import type { RecipeImportRuntime } from './recipeImportTypes';

export interface RecipeExecutionProgress {
    plan?: ProductionRecipeExecutionPlan;
    runId?: string;
    completedActionIds: string[];
    consumedFiles: string[];
}
export interface RecipeExecutionRuntime {
    isCurrent: () => boolean;
    assertCurrent: () => void;
    getState: () => SafeCanvasAgentState;
    getDocument: () => { nodes: CanvasNode[]; connections: Connection[] };
    getRecipe: (id: string) => ProductionRecipe | null | undefined;
    getActiveRun: () => ProductionRun | null;
    getBridge: () => Pick<CanvasChatAgentBridge, 'executeAction'> | null;
    imports: RecipeImportRuntime;
    resolveOutput: (output: ProductionRecipeOutputConfig, folder?: string) => Promise<ProductionRecipeOutputConfig>;
    needsPreview: () => boolean;
    approve: (plan: ProductionRecipeExecutionPlan) => Promise<boolean>;
    openCenter: (tab: 'recipes' | 'current', detail: { recipeId?: string; runId?: string }) => void;
    publishRun: (run: ProductionRun) => void;
    checkpoint: (run: ProductionRun) => void;
    success: (message: string) => void;
    error: (message: string) => void;
}
