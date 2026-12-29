import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRecipeExecutionController } from './recipeExecutionController';
import { createRecipeExecutionRuntime } from './createRecipeExecutionRuntime';
import { subscribeRecipeExecutionRequests } from './recipeExecutionSubscription';
import type { RecipeRuntimeBindings } from './recipeRuntimeBindings';

/** Stable subscription; each request leases the committed document through import/approval/dispatch. */
export function useProductionRecipeExecution(bindings: RecipeRuntimeBindings) {
    const latest = useRef(bindings);
    const epoch = useRef(0);
    const mounted = useRef(false);
    useLayoutEffect(() => { latest.current = bindings; });
    useLayoutEffect(() => { epoch.current += 1; }, [bindings.projectId, bindings.projectLoading]);
    const [execute] = useState(() => createRecipeExecutionController(() => {
        const b = latest.current;
        const requestEpoch = epoch.current;
        const projectId = b.projectId;
        return createRecipeExecutionRuntime(b, () => mounted.current &&
            !latest.current.projectLoading && epoch.current === requestEpoch &&
            latest.current.projectIdRef.current === projectId);
    }));
    useEffect(() => {
        mounted.current = true;
        const unsubscribe = subscribeRecipeExecutionRequests(window, execute,
            (error) => console.error('[ProductionRecipe] execution subscription failed:', error));
        return () => {
            mounted.current = false;
            epoch.current += 1;
            unsubscribe();
        };
    }, [execute]);
}
