import { useSyncExternalStore } from 'react';
import {
    closeChatPanel,
    getChatSidebarWidthPx,
    getIsChatOpen,
} from '../utils/chatPanelOpenStore';

export type ProductionCenterTab = 'current' | 'history' | 'recipes' | 'triggers' | 'permissions';

export type ProductionCenterState = {
    open: boolean;
    tab: ProductionCenterTab;
    focusRunId: string | null;
    focusRecipeId: string | null;
};

type Listener = () => void;

let state: ProductionCenterState = {
    open: false,
    tab: 'current',
    focusRunId: null,
    focusRecipeId: null,
};
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) listener();
}

export function getProductionCenterState(): ProductionCenterState {
    return state;
}

export function subscribeProductionCenter(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function openProductionCenter(
    tab: ProductionCenterTab = 'current',
    focus?: { runId?: string | null; recipeId?: string | null },
): void {
    if (
        typeof window !== 'undefined' &&
        getIsChatOpen() &&
        window.innerWidth < getChatSidebarWidthPx() + 560
    ) {
        closeChatPanel();
    }
    state = {
        ...state,
        open: true,
        // 旧入口仍可能由历史记忆触发，统一回到开始，避免打开已移除的界面。
        tab: tab === 'permissions' ? 'permissions' : 'current',
        focusRunId: focus?.runId ? String(focus.runId) : state.focusRunId,
        focusRecipeId: focus?.recipeId ? String(focus.recipeId) : state.focusRecipeId,
    };
    emit();
}

export function closeProductionCenter(): void {
    if (!state.open) return;
    state = { ...state, open: false };
    emit();
}

export function useProductionCenterState(): ProductionCenterState {
    return useSyncExternalStore(subscribeProductionCenter, getProductionCenterState, getProductionCenterState);
}

export function getIsProductionCenterOpen(): boolean {
    return state.open;
}

/** Shell subscribers must not observe tab/focus changes inside the panel. */
export function useIsProductionCenterOpen(): boolean {
    return useSyncExternalStore(subscribeProductionCenter, getIsProductionCenterOpen, getIsProductionCenterOpen);
}

export function resetProductionCenterForTests(): void {
    state = {
        open: false,
        tab: 'current',
        focusRunId: null,
        focusRecipeId: null,
    };
    emit();
}
