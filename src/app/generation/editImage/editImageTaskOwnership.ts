import type { GenerationDocumentSession } from '../generationDocumentSession';
import { createEditImageTaskStore, type EditImageTaskStore } from './editImageTaskStore';

const documents = new WeakMap<GenerationDocumentSession, EditImageTaskStore>();
export function getEditImageTaskStore(document: GenerationDocumentSession) {
    let store = documents.get(document);
    if (!store) { store = createEditImageTaskStore(document); documents.set(document, store); }
    return store;
}
// Compatibility entry for callers without a subscribed React view.
export function claimEditImageTask(document: GenerationDocumentSession | undefined, nodeId: string) {
    return (document ? getEditImageTaskStore(document) : createEditImageTaskStore()).claim(nodeId);
}
