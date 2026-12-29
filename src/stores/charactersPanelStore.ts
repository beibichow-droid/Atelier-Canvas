import { libraryPanelStore, useLibraryPanelOpen } from './libraryPanelStore';

// Preserve the existing node-action API; visibility now shares ownership with the other libraries.
export const getIsCharactersOpen = (): boolean => libraryPanelStore.get('characters');
export const subscribeCharactersPanel = libraryPanelStore.subscribe;
export const setCharactersOpen = (next: boolean | ((previous: boolean) => boolean)): void => libraryPanelStore.set('characters', next);
export const closeCharactersPanel = (): void => setCharactersOpen(false);
export const useIsCharactersOpen = (): boolean => useLibraryPanelOpen('characters');
