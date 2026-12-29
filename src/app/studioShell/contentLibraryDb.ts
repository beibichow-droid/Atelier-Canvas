import type { LibraryMeta, LibraryRecord } from './contentLibraryTypes';
import { LIBRARY_CHANGED } from './contentLibraryTypes';
import { isTeachingVisible } from '../../utils/teachingMode';

let database: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
    return database ||= new Promise((resolve, reject) => {
        const request = indexedDB.open('studio-content-library', 1);
        request.onupgradeneeded = () => { request.result.createObjectStore('entries', { keyPath: 'meta.id' }); request.result.createObjectStore('meta', { keyPath: 'id' }); };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => { database = undefined; reject(request.error); };
    });
}
export function notifyLibraryChanged(): void { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LIBRARY_CHANGED)); }
export async function listLocalLibrary(): Promise<LibraryMeta[]> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const request = db.transaction('meta').objectStore('meta').getAll();
        request.onsuccess = () => resolve((request.result as LibraryMeta[]).filter(isTeachingVisible).sort((a, b) => b.updatedAt - a.updatedAt));
        request.onerror = () => reject(request.error);
    });
}
export async function readLibraryRecord(id: string): Promise<LibraryRecord> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const request = db.transaction('entries').objectStore('entries').get(id);
        request.onsuccess = () => request.result ? resolve(request.result) : reject(new Error('本地存档不存在，请刷新项目库'));
        request.onerror = () => reject(request.error);
    });
}
export async function writeLibraryRecord(record: LibraryRecord): Promise<void> {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(['entries', 'meta'], 'readwrite');
        transaction.objectStore('entries').put(record);
        transaction.objectStore('meta').put(record.meta);
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('本地存档写入失败，请检查存储空间'));
    });
    notifyLibraryChanged();
}
export async function deleteLocalLibrary(id: string): Promise<void> {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(['entries', 'meta'], 'readwrite');
        transaction.objectStore('entries').delete(id); transaction.objectStore('meta').delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
    notifyLibraryChanged();
}
