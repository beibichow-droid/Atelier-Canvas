import type { ContentKind, LibraryContent, LibraryMeta } from './contentLibraryTypes';
import { getStudioHomeThreads } from './studioHomeThreads';
import { librarySourceStamp } from './contentLibrarySource';

export type LibrarySaveRequest = { kind: ContentKind; sourceId: string; name: string; capture: (includeFiles: boolean) => Promise<{ content: LibraryContent; sourceStamp: string }> };
export type LibraryDialogRequest = { mode: 'save'; source: LibrarySaveRequest } | { mode: 'open' | 'delete'; meta: LibraryMeta; cloud: boolean };
let request: LibraryDialogRequest | null = null;
const listeners = new Set<() => void>();
export const getLibraryDialog = () => request;
export function subscribeLibraryDialog(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function showLibraryDialog(next: LibraryDialogRequest | null): void { request = next; listeners.forEach(listener => listener()); }
export function saveThreadToLibrary(kind: 'chat' | 'harness', threadId: string): void {
    const name = getStudioHomeThreads().find(thread => thread.id === threadId)?.title || (kind === 'chat' ? '新对话' : 'Harness 会话');
    showLibraryDialog({ mode: 'save', source: { kind, sourceId: threadId, name, capture: async includeFiles => {
        const sourceStamp = librarySourceStamp(kind, threadId);
        const { captureLibraryThread } = await import('./contentLibraryCapture');
        return { content: await captureLibraryThread(kind, threadId, includeFiles), sourceStamp };
    } } });
}
