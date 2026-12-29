import { useSyncExternalStore } from 'react';

export type ProjectMemoryScope = 'project' | 'personal';

export type ProjectMemoryPanelState = {
    open: boolean;
    scope: ProjectMemoryScope;
};

type Listener = () => void;

let state: ProjectMemoryPanelState = {
    open: false,
    scope: 'personal',
};
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

export function getProjectMemoryPanelState(): ProjectMemoryPanelState {
    return state;
}

export function subscribeProjectMemoryPanel(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function openProjectMemoryPanel(_scope: ProjectMemoryScope = 'personal'): void {
    state = { open: true, scope: 'personal' };
    emit();
}

export function closeProjectMemoryPanel(): void {
    if (!state.open) return;
    state = { ...state, open: false };
    emit();
}

export function setProjectMemoryPanelScope(scope: ProjectMemoryScope): void {
    if (state.scope === scope) return;
    state = { ...state, scope };
    emit();
}

export function useProjectMemoryPanelState(): ProjectMemoryPanelState {
    return useSyncExternalStore(
        subscribeProjectMemoryPanel,
        getProjectMemoryPanelState,
        getProjectMemoryPanelState,
    );
}

export function resetProjectMemoryPanelForTests(): void {
    state = { open: false, scope: 'personal' };
    emit();
}

export function getIsProjectMemoryPanelOpen(): boolean {
    return state.open;
}

/** Scope updates belong to the panel host, not the canvas shell. */
export function useIsProjectMemoryPanelOpen(): boolean {
    return useSyncExternalStore(subscribeProjectMemoryPanel, getIsProjectMemoryPanelOpen, getIsProjectMemoryPanelOpen);
}
