import { useLayoutEffect, useState } from 'react';
import { createGenerationDocumentSession } from './generationDocumentSession';

export function useGenerationDocumentSession() {
    const [session] = useState(createGenerationDocumentSession);
    useLayoutEffect(() => { session.activate(); return () => session.dispose(); }, [session]);
    return session;
}
