import { useSyncExternalStore } from 'react';
import {
    closeProductionCenter,
    getProductionCenterState,
    openProductionCenter,
    subscribeProductionCenter,
} from './productionCenterStore';

export function openProductionRecipePanel(recipeId?: string): void {
    openProductionCenter('recipes', { recipeId });
}

export function closeProductionRecipePanel(): void {
    closeProductionCenter();
}

export function getProductionRecipePanelOpen(): boolean {
    const center = getProductionCenterState();
    return center.open && center.tab === 'recipes';
}

export function getProductionRecipeFocusId(): string | null {
    return getProductionCenterState().focusRecipeId;
}

export const subscribeProductionRecipePanel = subscribeProductionCenter;

export function useProductionRecipePanelOpen(): boolean {
    return useSyncExternalStore(
        subscribeProductionRecipePanel,
        getProductionRecipePanelOpen,
        getProductionRecipePanelOpen,
    );
}
