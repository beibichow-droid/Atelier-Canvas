export type BookmarkItem = { url: string; title: string };
export type StoredBookmarkList = { present: boolean; items: BookmarkItem[] };

const BM_KEY = 'workspace-browser-bookmarks';
const LEGACY_PREFIX = `${BM_KEY}:`;
const CONVERSATION_PREFIX = `${BM_KEY}:home-browser:`;

function readRaw(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function readList(raw: string | null): BookmarkItem[] {
    try {
        const parsed = JSON.parse(raw || '[]');
        if (!Array.isArray(parsed)) return [];
        const items: BookmarkItem[] = [];
        const seen = new Set<string>();
        for (const item of parsed) {
            const url = typeof item?.url === 'string' ? item.url.trim() : '';
            if (!url || seen.has(url)) continue;
            seen.add(url);
            const title = typeof item?.title === 'string' ? item.title.trim() : '';
            items.push({ url, title: title || url });
        }
        return items.slice(0, 200);
    } catch {
        return [];
    }
}

export function bookmarkDirectoryKey(storageKey: string, cachePath: string): string {
    const path = cachePath.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '');
    return `${storageKey}@${path}`;
}

/** 缓存目录里的 SQLite 有记录就以它为准。没有记录时才用这份目录的本地回退，最后才用旧的全局记录。 */
export function chooseBookmarkSnapshot(
    sqlite: StoredBookmarkList | null,
    directoryFallback: StoredBookmarkList,
    legacy: StoredBookmarkList,
): { items: BookmarkItem[]; writeSqlite: BookmarkItem[] | null; dropLegacy: boolean } {
    if (!sqlite) {
        return {
            items: directoryFallback.present ? directoryFallback.items : legacy.items,
            writeSqlite: null,
            dropLegacy: false,
        };
    }
    if (sqlite.present) return { items: sqlite.items, writeSqlite: null, dropLegacy: legacy.present };
    if (directoryFallback.present) return { items: directoryFallback.items, writeSqlite: directoryFallback.items, dropLegacy: legacy.present };
    if (legacy.present) return { items: legacy.items, writeSqlite: legacy.items, dropLegacy: true };
    return { items: [], writeSqlite: null, dropLegacy: false };
}

export function readStoredBookmarks(key: string): StoredBookmarkList {
    const raw = readRaw(key);
    if (raw === null) return { present: false, items: [] };
    return { present: true, items: readList(raw) };
}

function writeList(key: string, items: BookmarkItem[]): boolean {
    try {
        localStorage.setItem(key, JSON.stringify(items.slice(0, 200)));
        return true;
    } catch {
        return false;
    }
}

function legacyMainKeys(): string[] {
    try {
        const keys: string[] = [];
        for (let index = 0; index < localStorage.length; index += 1) {
            const key = localStorage.key(index);
            if (!key || !key.startsWith(LEGACY_PREFIX) || key.startsWith(CONVERSATION_PREFIX)) continue;
            keys.push(key);
        }
        return keys;
    } catch {
        return [];
    }
}

/** 主浏览器的书签跟画布、入口无关。会话里的浏览器仍按自己的对话分开存。 */
export function bookmarkStorageKey(scope: string, embedded: boolean): string {
    return embedded ? `${BM_KEY}:${scope}` : BM_KEY;
}

export function loadBookmarks(scope: string, embedded = false): BookmarkItem[] {
    const key = bookmarkStorageKey(scope, embedded);
    if (embedded) return readList(readRaw(key));

    const current = readRaw(BM_KEY);
    if (current !== null) return readList(current);

    const merged: BookmarkItem[] = [];
    const seen = new Set<string>();
    const legacyKeys = legacyMainKeys();
    for (const storageKey of legacyKeys) {
        for (const item of readList(readRaw(storageKey))) {
            if (seen.has(item.url)) continue;
            seen.add(item.url);
            merged.push(item);
        }
    }
    if (!legacyKeys.length) return [];
    const items = merged.slice(0, 200);
    if (writeList(BM_KEY, items)) {
        for (const storageKey of legacyKeys) {
            try { localStorage.removeItem(storageKey); } catch { /* 旧键留着也不影响下次读取 */ }
        }
    }
    return items;
}

function desktopCanStoreBookmarks(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window as { __TAURI__?: unknown; __TAURI_INTERNALS__?: { invoke?: unknown } };
    return Boolean(host.__TAURI__ || host.__TAURI_INTERNALS__?.invoke);
}

export function saveBookmarks(items: BookmarkItem[], scope: string, embedded = false): void {
    const key = bookmarkStorageKey(scope, embedded);
    writeList(key, items);
    if (!desktopCanStoreBookmarks()) return;
    void import('./workspaceBrowserBookmarksCache').then((store) => {
        store.persistBrowserBookmarks(key, items);
    });
}
