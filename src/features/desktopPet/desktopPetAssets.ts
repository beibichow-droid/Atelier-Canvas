const DB_NAME = 'qiaodoumayi-desktop-pets';
const STORE = 'sheets';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('当前环境不支持 IndexedDB'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('打开桌宠资源库失败'));
    });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('桌宠资源读写失败'));
    });
}

export async function saveDesktopPetSheet(id: string, blob: Blob): Promise<void> {
    const db = await openDb();
    try {
        await requestToPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, id));
    } finally {
        db.close();
    }
}

export async function loadDesktopPetSheet(id: string): Promise<Blob | null> {
    const db = await openDb();
    try {
        const value = await requestToPromise(db.transaction(STORE, 'readonly').objectStore(STORE).get(id));
        return value instanceof Blob ? value : null;
    } finally {
        db.close();
    }
}

export async function deleteDesktopPetSheet(id: string): Promise<void> {
    const db = await openDb();
    try {
        await requestToPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id));
    } finally {
        db.close();
    }
}
