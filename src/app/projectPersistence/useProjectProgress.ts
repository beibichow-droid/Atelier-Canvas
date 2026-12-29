import { useSyncExternalStore } from 'react';
import type { ProjectProgress, ProjectProgressSource } from './projectProgressStore';

const noSubscription = () => () => {};

/** The fallback keeps standalone panel callers compatible; App supplies a stable source. */
export function useProjectProgress(source?: ProjectProgressSource, fallback?: ProjectProgress) {
    const read = source?.getSnapshot ?? (() => fallback);
    return useSyncExternalStore(source?.subscribe ?? noSubscription, read, read);
}
