import { useCallback, useLayoutEffect, useRef } from 'react';
import { computeProjectAutosaveSignature, useProjectManagerAutosave, type UseProjectManagerAutosaveParams } from '../../hooks/useProjectManagerAutosave';
import type { ProjectAutosaveTrackableState } from '../../utils/projectAutosavePatch';

type Props = Omit<UseProjectManagerAutosaveParams,
    keyof ProjectAutosaveTrackableState | 'onSaved' | 'debounceMs'> & {
    source: ProjectAutosaveTrackableState;
    readDocument(): Omit<ProjectAutosaveTrackableState, 'view'>;
    savedSignatureRef: { current: string };
};

/** App adapter for dirty tracking, not a document owner. Expensive signatures stay out of render. */
export function useProjectSaveTracking({ source, readDocument, savedSignatureRef, ...manager }: Props) {
    const read = useRef(readDocument);
    useLayoutEffect(() => { read.current = readDocument; });
    const getProjectSignature = useCallback(() => computeProjectAutosaveSignature(read.current()), []);
    const markProjectClean = useCallback(() => {
        savedSignatureRef.current = getProjectSignature();
    }, [getProjectSignature, savedSignatureRef]);
    const { flushNow, hasPendingChanges } = useProjectManagerAutosave({
        ...manager, ...source, onSaved: markProjectClean, debounceMs: 600,
    });
    return { markProjectClean, flushProjectAutosave: flushNow, hasPendingProjectAutosaveChanges: hasPendingChanges };
}
