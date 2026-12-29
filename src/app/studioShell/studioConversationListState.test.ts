import { beforeEach, describe, expect, it, vi } from 'vitest';
import { conversationWorkspaceKey, deriveConversationList, moveConversationBefore, owningConversationWorkspace, previewConversationThreads, readConversationView, reconcileConversationOrder, selectHomeSidebarThreads, STUDIO_CONVERSATION_VIEW_KEY, threadWorkspacePath, updateConversationView } from './studioConversationListState';
import type { StudioHomeThread } from './studioHomeThreads';

const thread = (id: string, rootPath?: string, patch: Partial<StudioHomeThread> = {}): StudioHomeThread => ({ id, title: id, kind: rootPath ? 'local-skill' : 'chat', rootPath, updatedAt: 10, ...patch });
beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
});

describe('homepage conversation list projection', () => {
    it('nests only the closest registered ancestor and keeps similar prefixes separate', () => {
        const roots = ['D:\\work', 'D:/work/app', 'D:/work/app/src', 'D:/work-old'];
        expect(owningConversationWorkspace('d:\\WORK\\app\\src', roots)).toBe('D:/work/app');
        expect(owningConversationWorkspace('D:/work-old', roots)).toBeUndefined();
        const list = deriveConversationList([thread('deep', roots[2])], roots, { ...readConversationView(), groupBy: 'workspace-tree', orderBy: 'manual' });
        expect(list.groups.map(group => group.path)).toEqual([roots[0], roots[3]]);
        expect(list.groups[0].children[0].children[0].threads[0].id).toBe('deep');
    });

    it('keeps a conversation folder under its workspace instead of treating it as a separate workspace', () => {
        const folder = 'D:/registered/开心撞撞_20261116';
        expect(threadWorkspacePath(folder, ['D:/registered'])).toBe('D:/registered');
        expect(threadWorkspacePath('D:/registered', ['D:/registered'])).toBe('D:/registered');
        const list = deriveConversationList([thread('chat-a', folder), thread('legacy', 'D:/registered')], ['D:/registered'], readConversationView());
        expect(list.groups[0].threads.map(item => item.id)).toEqual(['chat-a', 'legacy']);
        expect(list.ungrouped).toEqual([]);
        expect(selectHomeSidebarThreads([thread('chat-a', folder)], ['D:/registered']).map(item => item.id)).toEqual(['chat-a']);
    });

    it('retains unregistered workspace conversations in the ungrouped and flat lists', () => {
        const conversations = [thread('removed', 'D:/removed'), thread('kept', 'D:/registered'), thread('chat')];
        const list = deriveConversationList(conversations, ['D:/registered'], readConversationView());
        expect(list.ungrouped.map(item => item.id)).toEqual(['removed']);
        expect(list.visible).toHaveLength(2);
        expect(deriveConversationList(conversations, ['D:/registered'], readConversationView(), '', 'chat').visible.map(item => item.id)).toEqual(['chat']);
        expect(deriveConversationList(conversations, ['D:/removed', 'D:/registered'], readConversationView()).groups.find(group => group.path === 'D:/removed')?.threads[0].id).toBe('removed');
    });

    it('filters archives without destroying manual membership and restores their previous positions', () => {
        const conversations = [thread('a', 'D:/one'), thread('b', 'D:/one', { archived: true }), thread('c', 'D:/one')];
        const manual = { ...readConversationView(), orderBy: 'manual' as const, threadOrder: ['c', 'b', 'a'] };
        const hidden = deriveConversationList(conversations, ['D:/one', 'D:/empty'], manual);
        expect(hidden.visible.map(item => item.id)).toEqual(['c', 'a']);
        expect(hidden.threadOrder).toEqual(['c', 'b', 'a']);
        expect(deriveConversationList(conversations, ['D:/one', 'D:/empty'], { ...manual, archivedFilter: 'only' }).groups.map(group => group.path)).toEqual(['D:/one']);
        expect(deriveConversationList(conversations, ['D:/one'], { ...manual, archivedFilter: 'all' }).visible.map(item => item.id)).toEqual(['c', 'b', 'a']);
    });

    it('preserves saved manual order through updates and reconciles new or removed members', () => {
        expect(reconcileConversationOrder(['a', 'b', 'new'], ['b', 'gone', 'b', 'a'])).toEqual(['b', 'a', 'new']);
        expect(moveConversationBefore(['a', 'b', 'c'], ['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
        const conversations = [thread('a', 'D:/one', { updatedAt: 100 }), thread('b', 'D:/two', { updatedAt: 200 })];
        const manual = { ...readConversationView(), orderBy: 'manual' as const, threadOrder: ['a', 'b'], workspaceOrder: ['d:/one', 'd:/two'] };
        expect(deriveConversationList(conversations, ['D:/two', 'D:/one'], manual).visible.map(item => item.id)).toEqual(['a', 'b']);
        const recent = deriveConversationList(conversations, ['D:/one', 'D:/two'], { ...manual, orderBy: 'updated' });
        expect(recent.visible.map(item => item.id)).toEqual(['b', 'a']);
        expect(recent.groups.map(group => group.path)).toEqual(['D:/one', 'D:/two']);
    });

    it('keeps workspace registry order when another workspace receives a newer conversation', () => {
        const preferences = { ...readConversationView(), orderBy: 'updated' as const, workspaceOrder: ['d:/one', 'd:/two'] };
        const conversations = [thread('one', 'D:/one', { updatedAt: 10 }), thread('two', 'D:/two', { updatedAt: 20 })];
        const before = deriveConversationList(conversations, ['D:/two', 'D:/one'], preferences);
        const after = deriveConversationList([conversations[0], { ...conversations[1], updatedAt: 999 }], ['D:/two', 'D:/one'], preferences);
        expect(before.groups.map(group => group.path)).toEqual(['D:/one', 'D:/two']);
        expect(after.groups.map(group => group.path)).toEqual(['D:/one', 'D:/two']);
        expect(after.visible[0].id).toBe('two');
    });

    it('searches the saved display name and title with the archive filter applied', () => {
        const conversations = [thread('live', 'D:/app', { title: '生成动画' }), thread('archive', 'D:/app', { archived: true })];
        const preferences = { ...readConversationView(), workspaceNames: { [conversationWorkspaceKey('D:/app')]: '动画项目' } };
        expect(deriveConversationList(conversations, ['D:/app'], preferences, '动\0画项目').visible.map(item => item.id)).toEqual(['live']);
        expect(deriveConversationList(conversations, ['D:/app'], { ...preferences, archivedFilter: 'only' }, '动画项目').visible.map(item => item.id)).toEqual(['archive']);
        expect(deriveConversationList(conversations, ['D:/app'], preferences, '生成').visible[0].id).toBe('live');
    });

    it('counts five idle rows while preserving a selected or running row past the limit', () => {
        const conversations = Array.from({ length: 9 }, (_, index) => thread(String(index)));
        expect(previewConversationThreads(conversations, false, '8', item => item.id === '7').map(item => item.id)).toEqual(['0', '1', '2', '3', '4', '7', '8']);
        expect(previewConversationThreads(conversations, true, '8', () => false)).toHaveLength(9);
    });

    it('persists homepage-only view settings and validates stored choices', () => {
        updateConversationView({ groupBy: 'flat', orderBy: 'manual', archivedFilter: 'all', workspaceNames: { 'd:/app': '新名称' }, threadOrder: ['a', 'b'] });
        expect(readConversationView()).toMatchObject({ groupBy: 'flat', orderBy: 'manual', archivedFilter: 'all', workspaceNames: { 'd:/app': '新名称' }, threadOrder: ['a', 'b'] });
        localStorage.setItem(STUDIO_CONVERSATION_VIEW_KEY, JSON.stringify({ groupBy: 'invented', archivedFilter: 'bad', threadOrder: ['a', 4, 'a'], workspaceNames: { path: 2 } }));
        expect(readConversationView()).toMatchObject({ groupBy: 'workspace', archivedFilter: 'hide', threadOrder: ['a'], workspaceNames: {} });
    });

    it('keeps complete homepage manual membership while each product searches and filters only its own conversations', () => {
        const conversations = [thread('skill', 'D:/same'), thread('chat'), thread('canvas', 'D:/same', { surfaceKind: 'canvas' })];
        const preferences = { ...readConversationView(), archivedFilter: 'all' as const, threadOrder: ['chat', 'canvas', 'skill'] };
        const skill = deriveConversationList(conversations, ['D:/same'], preferences, '', 'local-skill');
        const chat = deriveConversationList(conversations, ['D:/same'], preferences, '', 'chat');
        expect(skill.visible.map(item => item.id)).toEqual(['skill']);
        expect(chat.visible.map(item => item.id)).toEqual(['chat']);
        expect(deriveConversationList(conversations, ['D:/same'], preferences, '', 'home').visible.map(item => item.id)).toEqual(['skill', 'chat']);
        localStorage.setItem('qiaodoumayi_chat_sessions_index', JSON.stringify([{ id: 'chat', title: '画布对话' }, { id: 'canvas-skill', title: '画布技能', localSkillRootPath: 'E:/测试' }]));
        localStorage.setItem('qiaodoumayi_studio_home_chat_threads', JSON.stringify({ 'home-only': [{ role: 'user', content: '首页' }] }));
        const mixed = [thread('skill', 'D:/same'), thread('home-only'), thread('canvas-chat'), thread('canvas-skill', 'E:/测试'), thread('pathed-chat', 'E:/测试', { kind: 'chat' })];
        expect(selectHomeSidebarThreads(mixed, ['D:/same']).map(item => item.id)).toEqual(['skill', 'home-only']);
        expect(chat.groups).toEqual([]);
        expect(skill.threadOrder).toEqual(['chat', 'skill']);
        expect(chat.threadOrder).toEqual(skill.threadOrder);
        expect(deriveConversationList(conversations, ['D:/same'], preferences, 'chat', 'local-skill').visible).toEqual([]);
        expect(deriveConversationList(conversations, ['D:/same'], preferences, 'skill', 'chat').visible).toEqual([]);
    });
});
