import type { CanvasNode } from '../../types';
import type { ProductionRecipe, RecipeSlotBinding } from '../../utils/productionRecipe';
import type { ProductionRecipeExecutionRequestDetail } from '../../utils/productionRecipeExecution';

export type RecipeExternalInput = NonNullable<ProductionRecipeExecutionRequestDetail['externalInputs']>[number];
export type RecipeNodeUpdate = CanvasNode[] | ((nodes: CanvasNode[]) => CanvasNode[]);
export interface RecipeImportRuntime {
    assertCurrent: () => void;
    getOrigin: () => { x: number; y: number };
    commitNodes: (update: RecipeNodeUpdate) => void;
    generateId: () => string;
    readFile: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
    download: (url: string, timeoutMs: number) => Promise<Blob>;
    readTriggerText: (folder: string, name: string) => Promise<{ content: string }>;
    importMedia: (file: File, x: number, y: number) => Promise<string>;
}
export interface RecipeImportRequest {
    recipe: ProductionRecipe;
    detail: ProductionRecipeExecutionRequestDetail;
    bindings: RecipeSlotBinding;
    consumedFiles: string[];
    runtime: RecipeImportRuntime;
}
