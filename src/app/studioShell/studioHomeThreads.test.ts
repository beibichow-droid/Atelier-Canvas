import { beforeEach, describe, expect, it } from 'vitest';
import {
    getStudioHomeThreads,
    archiveStudioHomeThread,
    pinStudioHomeThread,
    removeStudioHomeThread,
    renameStudioHomeThread,
    upsertStudioHomeThread,
    STUDIO_HOME_THREADS_LS_KEY,
} from './studioHomeThreads';
import { deriveConversationList, previewConversationThreads, readConversationView } from './studioConversationListState';

function clearThreads() {
    for (const thread of getStudioHomeThreads().slice()) removeStudioHomeThread(thread.id);
}

describe('studioHomeThreads', () => {
    beforeEach(clearThreads);

    it('changes recency only for a newer message and preserves ties during metadata saves', () => {
        upsertStudioHomeThread({ id: 'older', kind: 'chat', updatedAt: 10 });
        upsertStudioHomeThread({ id: 'newer', kind: 'chat', updatedAt: 20 });
        upsertStudioHomeThread({ id: 'older', kind: 'chat', updatedAt: 10 });
        upsertStudioHomeThread({ id: 'older', kind: 'chat' });
        expect(getStudioHomeThreads().map(({ id, updatedAt }) => ({ id, updatedAt }))).toEqual([
            { id: 'newer', updatedAt: 20 }, { id: 'older', updatedAt: 10 },
        ]);
        upsertStudioHomeThread({ id: 'older', kind: 'chat', updatedAt: 20 });
        expect(getStudioHomeThreads().map(thread => thread.id)).toEqual(['newer', 'older']);
        upsertStudioHomeThread({ id: 'older', kind: 'chat', updatedAt: 30 });
        upsertStudioHomeThread({ id: 'older', kind: 'chat', updatedAt: 5 });
        expect(getStudioHomeThreads().map(({ id, updatedAt }) => ({ id, updatedAt }))).toEqual([
            { id: 'older', updatedAt: 30 }, { id: 'newer', updatedAt: 20 },
        ]);
    });

    it('pins a conversation above newer unpinned threads and keeps rename across upsert', () => {
        upsertStudioHomeThread({ id: 'older', kind: 'chat', title: '干活' });
        upsertStudioHomeThread({ id: 'newer', kind: 'chat', title: '分析一下这个画面' });
        expect(getStudioHomeThreads().map((thread) => thread.id)).toEqual(['newer', 'older']);

        pinStudioHomeThread('older');
        expect(getStudioHomeThreads()[0]).toMatchObject({ id: 'older', pinned: true });

        renameStudioHomeThread('older', '本地干活');
        upsertStudioHomeThread({ id: 'older', kind: 'chat', title: '会被覆盖的标题' });
        upsertStudioHomeThread({ id: 'newer', kind: 'chat', title: '更新后的对话' });
        expect(getStudioHomeThreads().map((thread) => ({ id: thread.id, title: thread.title, pinned: thread.pinned }))).toEqual([
            { id: 'older', title: '本地干活', pinned: true },
            { id: 'newer', title: '更新后的对话', pinned: undefined },
        ]);

        pinStudioHomeThread('older');
        removeStudioHomeThread('newer');
        expect(getStudioHomeThreads()).toEqual([
            expect.objectContaining({ id: 'older', title: '本地干活' }),
        ]);
        expect(getStudioHomeThreads()[0].pinned).toBeFalsy();
    });

    it('archives without deleting, unpins and stays archived through runtime updates', () => {
        const data = new Map<string, string>();
        const previous = globalThis.localStorage;
        globalThis.localStorage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) } as Storage;
        try {
            upsertStudioHomeThread({ id: 'saved', kind: 'local-skill', title: '记录', rootPath: 'D:/app' });
            pinStudioHomeThread('saved');
            archiveStudioHomeThread('saved');
            upsertStudioHomeThread({ id: 'saved', kind: 'local-skill', title: '后台更新', rootPath: 'D:/app' });
            pinStudioHomeThread('saved');
            expect(getStudioHomeThreads().find(item => item.id === 'saved')).toMatchObject({ archived: true, rootPath: 'D:/app' });
            expect(getStudioHomeThreads().find(item => item.id === 'saved')?.pinned).toBeFalsy();
            expect(JSON.parse(data.get(STUDIO_HOME_THREADS_LS_KEY)!)[0].archived).toBe(true);
            archiveStudioHomeThread('saved', false);
            expect(getStudioHomeThreads().find(item => item.id === 'saved')?.archived).toBeFalsy();
        } finally { globalThis.localStorage = previous; }
    });

    it('restores an archived conversation into the unarchived list and retains the hidden preview count', () => {
        const data = new Map<string, string>();
        const previous = globalThis.localStorage;
        globalThis.localStorage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) } as Storage;
        try {
            for (let index = 1; index <= 7; index++) upsertStudioHomeThread({ id: String(index), kind: 'local-skill', title: `会话${index}`, rootPath: 'D:/app' });
            upsertStudioHomeThread({ id: 'current', kind: 'local-skill', title: '当前新建', rootPath: 'D:/app' });
            archiveStudioHomeThread('5');
            archiveStudioHomeThread('7');
            const preferences = { ...readConversationView(), orderBy: 'manual' as const, threadOrder: ['current', '6', '5', '4', '3', '2', '1', '7'] };
            expect(deriveConversationList(getStudioHomeThreads(), ['D:/app'], { ...preferences, archivedFilter: 'only' }).visible.map(item => item.id)).toEqual(['5', '7']);
            archiveStudioHomeThread('5', false);
            const restored = deriveConversationList(getStudioHomeThreads(), ['D:/app'], { ...preferences, archivedFilter: 'hide' });
            expect(restored.visible.map(item => item.id)).toContain('5');
            expect(restored.visible.map(item => item.id)).not.toContain('7');
            const preview = previewConversationThreads(restored.groups[0].threads, false, 'current', () => false);
            expect(preview.map(item => item.id)).toContain('5');
            expect(restored.groups[0].threads.length - preview.length).toBe(1);
            expect(JSON.parse(data.get(STUDIO_HOME_THREADS_LS_KEY)!).find((item: { id: string }) => item.id === '5').archived).toBeUndefined();
            expect(deriveConversationList(getStudioHomeThreads(), ['D:/app'], { ...preferences, archivedFilter: 'only' }).visible.map(item => item.id)).toEqual(['7']);
        } finally { globalThis.localStorage = previous; }
    });
});
