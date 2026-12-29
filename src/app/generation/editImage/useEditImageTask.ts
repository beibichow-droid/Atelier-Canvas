import { useMemo, useSyncExternalStore } from 'react';
import type { GenerationDocumentSession } from '../generationDocumentSession';
import { createEditImageTaskChannel, createEditImageTaskStore } from './editImageTaskStore';
import { getEditImageTaskStore } from './editImageTaskOwnership';

export function useEditImageTask(document: GenerationDocumentSession | undefined, nodeId: string) {
    const store = useMemo(() => document ? getEditImageTaskStore(document) : createEditImageTaskStore(), [document]);
    const channel = useMemo(() => createEditImageTaskChannel(store, nodeId), [store, nodeId]);
    const snapshot = useSyncExternalStore(channel.subscribe, channel.readLifecycle, channel.readLifecycle);
    return { snapshot, claim: channel.claim, channel };
}
