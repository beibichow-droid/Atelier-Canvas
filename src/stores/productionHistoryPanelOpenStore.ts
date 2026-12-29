import { useSyncExternalStore } from 'react';
import {
    closeProductionCenter,
    getProductionCenterState,
    openProductionCenter,
    subscribeProductionCenter,
} from './productionCenterStore';

export function openProductionHistoryPanel(runId?: string): void {
    openProductionCenter('history', { runId });
}

export function closeProductionHistoryPanel(): void {
    closeProductionCenter();
}

export function getProductionHistoryPanelOpen(): boolean {
    const center = getProductionCenterState();
    return center.open && center.tab === 'history';
}

export function getProductionHistoryFocusRunId(): string | null {
    return getProductionCenterState().focusRunId;
}

export const subscribeProductionHistoryPanel = subscribeProductionCenter;

export function useProductionHistoryPanelOpen(): boolean {
    return useSyncExternalStore(
        subscribeProductionHistoryPanel,
        getProductionHistoryPanelOpen,
        getProductionHistoryPanelOpen,
    );
}
