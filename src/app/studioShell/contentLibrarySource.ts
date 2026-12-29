import type { ContentKind } from './contentLibraryTypes';

const key = (kind: ContentKind, id: string) => `studio-library-source:${kind}:${id}`;
export function librarySourceStamp(kind: ContentKind, id: string): string {
    try { return localStorage.getItem(key(kind, id)) || '0'; } catch { return '0'; }
}
export function touchLibrarySource(kind: ContentKind, id: string): void {
    if (!id) return;
    try { localStorage.setItem(key(kind, id), String(Math.max(Date.now(), Number(librarySourceStamp(kind, id)) + 1))); } catch { /* The source persistence reports quota errors. */ }
}
