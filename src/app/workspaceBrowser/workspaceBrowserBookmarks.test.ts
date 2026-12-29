import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseBookmarkSnapshot, loadBookmarks, saveBookmarks } from './workspaceBrowserBookmarks';

function memoryStorage() {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
        removeItem: (key: string) => { values.delete(key); },
        key: (index: number) => [...values.keys()][index] ?? null,
        get length() { return values.size; },
    };
}

describe('workspace browser bookmarks', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('keeps the main browser bookmarks when the open scope changes', () => {
        vi.stubGlobal('localStorage', memoryStorage());
        saveBookmarks([{ url: 'https://zcool.com.cn/', title: '站酷' }], 'studio-home:unassigned');
        expect(loadBookmarks('canvas:another-project')).toEqual([{ url: 'https://zcool.com.cn/', title: '站酷' }]);
        saveBookmarks([
            { url: 'https://zcool.com.cn/', title: '站酷' },
            { url: 'https://www.bilibili.com/', title: '哔哩哔哩' },
        ], 'canvas:unassigned');
        expect(loadBookmarks('canvas:real-id')).toEqual([
            { url: 'https://zcool.com.cn/', title: '站酷' },
            { url: 'https://www.bilibili.com/', title: '哔哩哔哩' },
        ]);
    });

    it('folds older per-canvas bookmarks into the shared list once', () => {
        const storage = memoryStorage();
        storage.setItem('workspace-browser-bookmarks:studio-home:unassigned', JSON.stringify([
            { url: 'https://zcool.com.cn/', title: '站酷' },
            { title: 'not-a-bookmark' },
        ]));
        storage.setItem('workspace-browser-bookmarks:canvas:old', JSON.stringify([
            { url: 'https://zcool.com.cn/', title: '站酷旧标题' },
            { url: 'https://www.bilibili.com/', title: '哔哩哔哩' },
        ]));
        storage.setItem('workspace-browser-bookmarks:home-browser:thread-a', JSON.stringify([
            { url: 'https://conversation.example/', title: '会话书签' },
        ]));
        vi.stubGlobal('localStorage', storage);

        expect(loadBookmarks('canvas:new')).toEqual([
            { url: 'https://zcool.com.cn/', title: '站酷' },
            { url: 'https://www.bilibili.com/', title: '哔哩哔哩' },
        ]);
        expect(storage.getItem('workspace-browser-bookmarks:canvas:old')).toBeNull();
        expect(storage.getItem('workspace-browser-bookmarks:home-browser:thread-a')).toContain('conversation.example');

        saveBookmarks([{ url: 'https://www.bilibili.com/', title: '哔哩哔哩' }], 'canvas:new');
        storage.setItem('workspace-browser-bookmarks:canvas:old', JSON.stringify([
            { url: 'https://zcool.com.cn/', title: '站酷' },
        ]));
        expect(loadBookmarks('canvas:later')).toEqual([{ url: 'https://www.bilibili.com/', title: '哔哩哔哩' }]);
    });

    it('uses the cache-directory database as the source of truth', () => {
        const saved = [{ url: 'https://zcool.com.cn/', title: '站酷' }];
        const legacy = { present: true, items: saved };
        const empty = { present: false, items: [] };
        expect(chooseBookmarkSnapshot({ present: true, items: [] }, empty, legacy)).toEqual({
            items: [],
            writeSqlite: null,
            dropLegacy: true,
        });
        expect(chooseBookmarkSnapshot({ present: false, items: [] }, empty, legacy)).toEqual({
            items: saved,
            writeSqlite: saved,
            dropLegacy: true,
        });
        expect(chooseBookmarkSnapshot(null, empty, legacy)).toEqual({
            items: saved,
            writeSqlite: null,
            dropLegacy: false,
        });
        const directory = { present: true, items: [{ url: 'https://www.bilibili.com/', title: '哔哩哔哩' }] };
        expect(chooseBookmarkSnapshot({ present: false, items: [] }, directory, legacy)).toEqual({
            items: directory.items,
            writeSqlite: directory.items,
            dropLegacy: true,
        });
    });

    it('keeps conversation bookmarks on that conversation', () => {
        vi.stubGlobal('localStorage', memoryStorage());
        saveBookmarks([{ url: 'https://conversation.example/', title: '会话' }], 'home-browser:thread-a', true);
        expect(loadBookmarks('home-browser:thread-a', true)).toEqual([{ url: 'https://conversation.example/', title: '会话' }]);
        expect(loadBookmarks('home-browser:thread-b', true)).toEqual([]);
        expect(loadBookmarks('canvas:main')).toEqual([]);
    });
});
