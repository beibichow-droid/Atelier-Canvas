import { useLayoutEffect } from 'react';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';

export function commitProjectSession(document: GenerationDocumentSession, projectIdRef: { current: string | null },
    projectId: string | null, loading: boolean) {
    // Subscribers notified by commit must see the same project as Agent/Recipe/output refs.
    projectIdRef.current = projectId;
    document.commit(projectId, loading);
}

export function useCommittedProjectSession(document: GenerationDocumentSession, projectIdRef: { current: string | null },
    projectId: string | null, loading: boolean) {
    useLayoutEffect(() => {
        commitProjectSession(document, projectIdRef, projectId, loading);
    }, [document, projectIdRef, projectId, loading]);
}
