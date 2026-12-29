import { invoke } from '@tauri-apps/api/core';
import { normalizeCachePath } from '../../utils/cacheStorageGuard';
import {
    bookmarkDirectoryKey,
    bookmarkStorageKey,
    chooseBookmarkSnapshot,
    readStoredBookmarks,
    type BookmarkItem,
} from './workspaceBrowserBookmarks';

const MAIN_KEY = 'workspace-browser-bookmarks';
const CONVERSATION_PREFIX = `${MAIN_KEY}:home-browser:`;

let openedPath: string | null = null;
let opening: Promise<boolean> | null = null;
let epoch = 0;
const memory = new Map<string, BookmarkItem[]>();
const versions = new Map<string, number>();
const tails = new Map<string, Promise<void>>();

function cacheFile(root: string): string {
    return `${normalizeCachePath(root)}/Browser/bookmarks.sqlite`;
}

async function cacheRoot(): Promise<string | null> {
    try {
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
        return root ? normalizeCachePath(root) : null;
    } catch {
        return null;
    }
}

async function openDatabase(path: string): Promise<boolean> {
    if (openedPath === path) return true;
    const pending = opening;
    if (pending) {
        await pending;
        if (openedPath === path) return true;
    }
    const requested = path;
    let task: Promise<boolean> | undefined;
    task = (async () => {
        try {
            const status = await invoke<{ open?: boolean }>('browser_bookmarks_db_open', { dbPath: requested });
            if (status?.open) openedPath = requested;
            return Boolean(status?.open);
        } catch (error) {
            console.warn('[browser-bookmarks] open failed:', error);
            return false;
        } finally {
            if (opening === task) opening = null;
        }
    })();
    opening = task;
    return task;
}

function itemsFromPayload(payload: unknown): BookmarkItem[] {
    if (!Array.isArray(payload)) return [];
    const items: BookmarkItem[] = [];
    const seen = new Set<string>();
    for (const item of payload) {
        const row = item as { url?: unknown; title?: unknown };
        const url = typeof row?.url === 'string' ? row.url.trim() : '';
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const title = typeof row?.title === 'string' ? row.title.trim() : '';
        items.push({ url, title: title || url });
    }
    return items.slice(0, 200);
}

async function readSqlite(scope: string): Promise<{ present: boolean; items: BookmarkItem[] } | null> {
    try {
        const payload = await invoke<unknown>('browser_bookmarks_db_get', { scope });
        if (payload == null) return { present: false, items: [] };
        return { present: true, items: itemsFromPayload(payload) };
    } catch (error) {
        console.warn('[browser-bookmarks] read failed:', error);
        return null;
    }
}

async function writeSqlite(path: string, scope: string, items: BookmarkItem[]): Promise<boolean> {
    if (!(await openDatabase(path))) return false;
    if (openedPath !== path) return false;
    try {
        await invoke('browser_bookmarks_db_set', { scope, payload: items.slice(0, 200), updatedAt: Date.now() });
        return true;
    } catch (error) {
        console.warn('[browser-bookmarks] write failed:', error);
        return false;
    }
}

function mirrorDirectory(scope: string, root: string, items: BookmarkItem[]): void {
    try {
        localStorage.setItem(bookmarkDirectoryKey(scope, root), JSON.stringify(items.slice(0, 200)));
    } catch {
        /* 目录回退写失败时，SQLite 仍是这份缓存目录的真源 */
    }
}

function dropLegacy(scope: string): void {
    try {
        if (scope !== MAIN_KEY) {
            localStorage.removeItem(scope);
            return;
        }
        const stale: string[] = [];
        for (let index = 0; index < localStorage.length; index += 1) {
            const key = localStorage.key(index);
            if (!key || !key.startsWith(`${MAIN_KEY}:`) || key.startsWith(CONVERSATION_PREFIX) || key.includes('@')) continue;
            stale.push(key);
        }
        localStorage.removeItem(MAIN_KEY);
        for (const key of stale) localStorage.removeItem(key);
    } catch {
        /* 旧记录留着时，下次对齐还会再试一次 */
    }
}

async function commit(scope: string, items: BookmarkItem[], version: number): Promise<void> {
    const root = await cacheRoot();
    if (!root || versions.get(scope) !== version) return;
    const path = cacheFile(root);
    if (!(await writeSqlite(path, scope, items))) return;
    if (versions.get(scope) !== version) return;
    const current = await cacheRoot();
    if (current !== root) return;
    mirrorDirectory(scope, root, items);
}

/** 先记下这份列表，再写入当前缓存目录的 SQLite。写入完成前本地记录留着，失败也不丢。 */
export function persistBrowserBookmarks(scope: string, items: BookmarkItem[]): void {
    const version = (versions.get(scope) ?? 0) + 1;
    versions.set(scope, version);
    memory.set(scope, items.slice(0, 200));
    const run = (tails.get(scope) ?? Promise.resolve()).then(() => commit(scope, items, version));
    tails.set(scope, run);
    void run.finally(() => {
        if (tails.get(scope) === run) tails.delete(scope);
    });
}

/** 按当前缓存目录把 SQLite 和本地回退对齐。库里有记录时以库为准，空数组也算删光。 */
export async function alignBrowserBookmarks(scope: string, embedded: boolean): Promise<BookmarkItem[] | null> {
    const key = bookmarkStorageKey(scope, embedded);
    const root = await cacheRoot();
    if (!root) return null;
    const path = cacheFile(root);
    if (openedPath && openedPath !== path) {
        openedPath = null;
        memory.clear();
        epoch += 1;
    }
    const epochAtStart = epoch;
    const versionAtStart = versions.get(key) ?? 0;
    if (!(await openDatabase(path))) return null;
    if (epoch !== epochAtStart || (versions.get(key) ?? 0) !== versionAtStart) return memory.get(key) ?? null;
    const sqlite = await readSqlite(key);
    if (epoch !== epochAtStart || (versions.get(key) ?? 0) !== versionAtStart) return memory.get(key) ?? null;
    const choice = chooseBookmarkSnapshot(sqlite, readStoredBookmarks(bookmarkDirectoryKey(key, root)), readStoredBookmarks(key));
    if (choice.writeSqlite) {
        if (!(await writeSqlite(path, key, choice.writeSqlite))) return choice.items;
        if (epoch !== epochAtStart || (versions.get(key) ?? 0) !== versionAtStart) return memory.get(key) ?? null;
    }
    if (epoch !== epochAtStart) return null;
    if (choice.dropLegacy) dropLegacy(key);
    mirrorDirectory(key, root, choice.items);
    memory.set(key, choice.items);
    return choice.items;
}
