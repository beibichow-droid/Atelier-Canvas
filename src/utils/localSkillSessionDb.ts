// Separate, versioned store: existing chat storage stays readable by older builds.
let database: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
    return database ||= new Promise((resolve, reject) => {
        const request = indexedDB.open('studio-local-skill-runtime', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('records');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => { database = undefined; reject(request.error); };
    });
}
export async function readLocalSkillRecord<T>(key: string): Promise<T | undefined> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const request = db.transaction('records').objectStore('records').get(key);
        request.onsuccess = () => resolve(request.result as T | undefined);
        request.onerror = () => reject(request.error);
    });
}
export async function writeLocalSkillRecord(key: string, value: unknown): Promise<void> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('records', 'readwrite');
        const store = transaction.objectStore('records');
        if (value === undefined) store.delete(key); else store.put(value, key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('无法保存任务检查点'));
    });
}

export async function readLocalSkillRecords<T>(prefix: string): Promise<Record<string, T>> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const values: Record<string, T> = {};
        const request = db.transaction('records').objectStore('records').openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(values); return; }
            values[String(cursor.key).slice(prefix.length)] = cursor.value as T;
            cursor.continue();
        };
        request.onerror = () => reject(request.error);
    });
}

export async function deleteLocalSkillThreadRecords(threadId: string): Promise<void> {
    const db = await open();
    const prefix = `result:${threadId}:`;
    return new Promise((resolve, reject) => {
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        store.delete(`thread:${threadId}`);
        store.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('无法删除本地会话存档'));
    });
}
