import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const values = new Map<string, string>();
beforeEach(() => {
    vi.resetModules(); values.clear();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
});
afterEach(() => vi.unstubAllGlobals());

it('compatibly owns legacy homepage records without importing canvas history and preserves explicit foreign records through mutations', async () => {
    const homeKey = 'qiaodoumayi_studio_home_threads';
    const canvasHistory = '[{"id":"canvas-thread","mode":"local-skill","messages":[{"content":"画布历史"}]}]';
    values.set('qiaodoumayi_chat_sessions', canvasHistory);
    const foreign = { id: 'foreign', kind: 'local-skill', title: '画布记录', rootPath: 'D:/same', updatedAt: 3, binding: { surfaceKind: 'canvas' } };
    values.set(homeKey, JSON.stringify([{ id: 'legacy-chat', kind: 'chat', title: '首页旧聊天', updatedAt: 1 },
        { id: 'legacy-skill', kind: 'local-skill', title: '首页旧技能', rootPath: 'D:/same', updatedAt: 2 }, foreign]));
    const store = await import('./studioHomeThreads');
    expect(store.getStudioHomeThreads().map(item => item.id)).toEqual(['legacy-chat', 'legacy-skill']);
    expect(store.getStudioHomeThreads().every(item => item.surfaceKind === 'studio-home')).toBe(true);
    store.renameStudioHomeThread('legacy-skill', '只改首页名称');
    store.archiveStudioHomeThread('foreign');
    store.removeStudioHomeThread('foreign');
    store.upsertStudioHomeThread({ id: 'canvas-new', kind: 'local-skill', rootPath: 'D:/same', surfaceKind: 'canvas' });
    const persisted = JSON.parse(values.get(homeKey)!);
    expect(persisted.find((item: { id: string }) => item.id === 'foreign')).toEqual(foreign);
    expect(store.getStudioHomeThreads().some(item => item.id === 'canvas-new')).toBe(false);
    expect(values.get('qiaodoumayi_chat_sessions')).toBe(canvasHistory);
    store.removeStudioHomeThread('legacy-skill');
    expect(store.getStudioHomeThreads().map(item => item.id)).toEqual(['legacy-chat']);
    expect(JSON.parse(values.get(homeKey)!).find((item: { id: string }) => item.id === 'foreign')).toEqual(foreign);
});

it('does not change the product ownership of an existing homepage conversation', async () => {
    const store = await import('./studioHomeThreads');
    store.upsertStudioHomeThread({ id: 'chat', kind: 'chat', title: '普通对话' });
    store.upsertStudioHomeThread({ id: 'chat', kind: 'local-skill', title: '不得转换', rootPath: 'D:/same' });
    expect(store.getStudioHomeThreads()).toEqual([expect.objectContaining({ id: 'chat', kind: 'chat', title: '普通对话', surfaceKind: 'studio-home' })]);
    expect(store.getStudioHomeThreads()[0].rootPath).toBeUndefined();
});
