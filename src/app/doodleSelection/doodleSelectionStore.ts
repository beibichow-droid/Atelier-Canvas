import type { SelectionPreview } from './doodleSelectionTypes';

const empty: SelectionPreview = { marquee: null, points: new Map(), bounds: null };
/** Consumers select either their own path points or selection chrome; App is not a subscriber. */
export function createDoodleSelectionStore() {
    let snapshot = empty;
    const listeners = new Set<() => void>();
    return {
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        getSnapshot: () => snapshot,
        getPoints: (id: string) => snapshot.points.get(id),
        publish(next: SelectionPreview) { if (next === snapshot) return; snapshot = next; listeners.forEach(listener => listener()); },
        clear() { if (snapshot === empty) return; snapshot = empty; listeners.forEach(listener => listener()); },
    };
}
export type DoodleSelectionStore = ReturnType<typeof createDoodleSelectionStore>;
