import { useMemo, useSyncExternalStore } from 'react';
import type { GenerationDocumentSession } from './generationDocumentSession';

/** Subscribe to lifecycle identity only; the session remains the sole token owner. */
export function useGenerationDocumentToken(document: GenerationDocumentSession | undefined) {
    const channel = useMemo(() => ({
        subscribe: (listener: () => void) => document?.subscribe(listener) || (() => {}),
        read: () => document?.current().token,
    }), [document]);
    return useSyncExternalStore(channel.subscribe, channel.read, channel.read);
}
