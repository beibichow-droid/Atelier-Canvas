import { useSyncExternalStore } from 'react';
import {
    closeProductionCenter,
    getProductionCenterState,
    openProductionCenter,
    subscribeProductionCenter,
} from './productionCenterStore';

export function openProductionTriggerPanel(): void {
    openProductionCenter('triggers');
}

export function closeProductionTriggerPanel(): void {
    closeProductionCenter();
}

export function getProductionTriggerPanelOpen(): boolean {
    const center = getProductionCenterState();
    return center.open && center.tab === 'triggers';
}

export const subscribeProductionTriggerPanel = subscribeProductionCenter;

export function useProductionTriggerPanelOpen(): boolean {
    return useSyncExternalStore(
        subscribeProductionTriggerPanel,
        getProductionTriggerPanelOpen,
        getProductionTriggerPanelOpen,
    );
}
