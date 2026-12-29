import type { ProductionRecipeExecutionRequestDetail, ProductionRecipeExecutionResult } from '../../utils/productionRecipeExecution';

export const RECIPE_EXECUTION_EVENT = 'productionRecipeExecuteRequested';
export function subscribeRecipeExecutionRequests(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
    execute: (detail: ProductionRecipeExecutionRequestDetail) => Promise<ProductionRecipeExecutionResult>,
    onError: (error: unknown) => void) {
    const receive = (event: Event) => {
        const detail = (event as CustomEvent<ProductionRecipeExecutionRequestDetail>).detail;
        if (!detail?.plan && !String(detail?.recipeId || '').trim()) return;
        try { void execute(detail).then((result) => detail.resolve?.(result)).catch(onError); }
        catch (error) { onError(error); }
    };
    target.addEventListener(RECIPE_EXECUTION_EVENT, receive);
    return () => target.removeEventListener(RECIPE_EXECUTION_EVENT, receive);
}
