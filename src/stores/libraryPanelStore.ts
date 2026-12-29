import { useCallback, useSyncExternalStore } from 'react';

export type LibraryPanelKey = 'characters' | 'kling' | 'rh';
export function createLibraryPanelStore() {
    let state = { characters: false, kling: false, rh: false };
    const listeners = new Set<() => void>();
    let depth = 0, dirty = false;
    const emit = () => { if (depth || !dirty) return; dirty = false; listeners.forEach(listener => listener()); };
    return {
        get: (key: LibraryPanelKey): boolean => state[key],
        occupied: (): boolean => state.characters || state.kling || state.rh,
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        set(key: LibraryPanelKey, next: boolean | ((previous: boolean) => boolean)) {
            const value = typeof next === 'function' ? next(state[key]) : next;
            if (value === state[key]) return;
            state = { ...state, [key]: value }; dirty = true; emit();
        },
        // Publish only the final layout when toolbar policy closes one library and opens another.
        batch(run: () => void) { depth++; try { run(); } finally { depth--; emit(); } },
    };
}

export const libraryPanelStore = createLibraryPanelStore();
export const setKlingSubjectsOpen = (next: boolean | ((previous: boolean) => boolean)) => libraryPanelStore.set('kling', next);
export const setRhAppLibraryOpen = (next: boolean | ((previous: boolean) => boolean)) => libraryPanelStore.set('rh', next);
export const closeKlingSubjectsPanel = () => setKlingSubjectsOpen(false);
export const closeRhAppLibraryPanel = () => setRhAppLibraryOpen(false);

export function useLibraryPanelOpen(key: LibraryPanelKey): boolean {
    const getSnapshot = useCallback(() => libraryPanelStore.get(key), [key]);
    return useSyncExternalStore(libraryPanelStore.subscribe, getSnapshot, getSnapshot);
}

export function useLibraryPanelLayoutOccupied(otherPanelOpen: boolean): boolean {
    const getSnapshot = useCallback(() => otherPanelOpen || libraryPanelStore.occupied(), [otherPanelOpen]);
    return useSyncExternalStore(libraryPanelStore.subscribe, getSnapshot, getSnapshot);
}
