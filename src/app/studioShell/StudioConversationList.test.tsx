import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StudioHomeThread } from './studioHomeThreads';
import { readConversationView, type ConversationView } from './studioConversationListState';

const fixture = vi.hoisted(() => ({ threads: [] as StudioHomeThread[], roots: [] as string[], botRoots: [] as string[], sharedRoots: [] as string[], view: null as ConversationView | null, shellView: 'home' as 'home' | 'canvas', mode: 'local-skill' as 'chat' | 'local-skill', active: '', busy: new Set<string>() }));
vi.mock('./studioBots', () => ({ loadStudioBots: vi.fn(), useStudioBots: () => ({ sharedWorkspaces: fixture.sharedRoots }), studioBotWorkspaceRoots: () => fixture.botRoots }));
vi.mock('./studioHomeThreads', async importOriginal => ({ ...await importOriginal<typeof import('./studioHomeThreads')>(), useStudioHomeThreads: () => fixture.threads, pinStudioHomeThread: vi.fn(), archiveStudioHomeThread: vi.fn(), removeStudioHomeThread: vi.fn(), renameStudioHomeThread: vi.fn() }));
vi.mock('./studioShellStore', () => ({ goStudioHome: vi.fn(), useStudioShell: () => ({ homeLanding: false, view: fixture.shellView }), useStudioShellValue: (key: string) => ({ homeLanding: false, view: fixture.shellView } as Record<string, unknown>)[key], formatStudioProjectTime: () => '3 分钟前' }));
vi.mock('./studioHomeMode', () => ({ useStudioHomeProductMode: () => fixture.mode, setStudioHomeProductMode: vi.fn() }));
vi.mock('./studioHomeChat', () => ({ useStudioHomeChatThreadId: () => 'chat', beginNewStudioHomeChat: vi.fn(), openStudioHomeChat: vi.fn(), removeStudioHomeChatThread: vi.fn(), cancelStudioHomeChat: vi.fn() }));
vi.mock('../../utils/localSkillProcesses', () => ({ useBusyLocalSkillThreads: () => new Set(), stopLocalSkillThreadProcesses: vi.fn() }));
vi.mock('./studioActivity', () => ({ useStudioActivity: () => ({ chat: new Set(), skill: fixture.busy, canvas: new Set() }) }));
vi.mock('./studioHomeLocalSkill', () => ({
    useStudioHomeLocalSkillNavigation: () => ({ rootPath: 'D:/app', threadId: fixture.active, workspaces: fixture.roots }),
    bindStudioHomeLocalSkillRoot: vi.fn(), unregisterStudioHomeLocalSkillWorkspace: vi.fn(), cancelStudioHomeLocalSkill: vi.fn(),
    getStudioHomeLocalSkillCreatedFiles: vi.fn(), openStudioHomeLocalSkillRoot: vi.fn(), removeStudioHomeLocalSkillThread: vi.fn(), createStudioHomeLocalSkillThread: vi.fn(),
}));
vi.mock('./studioConversationListState', async importOriginal => ({ ...await importOriginal<typeof import('./studioConversationListState')>(), useConversationView: () => fixture.view }));
import { StudioConversationList } from './StudioConversationList';

beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    fixture.view = readConversationView();
    fixture.threads = [];
    fixture.roots = [];
    fixture.botRoots = [];
    fixture.sharedRoots = [];
    fixture.active = '';
    fixture.mode = 'local-skill';
    fixture.shellView = 'home';
    fixture.busy = new Set();
});
const render = () => renderToStaticMarkup(createElement(StudioConversationList));
const conversation = (id: string, archived = false): StudioHomeThread => ({ id, title: `任务${id}`, rootPath: 'D:/app', kind: 'local-skill', updatedAt: 1, archived });

describe('homepage conversation sidebar rendering', () => {
    it('highlights only the selected conversation and clears it when the canvas is shown', () => {
        fixture.roots = ['D:/app'];
        fixture.threads = [conversation('selected')];
        fixture.active = 'selected';
        const html = render();
        expect(html).toContain('studio-tree-canvas is-plain is-active');
        expect(html).not.toContain('studio-tree-folder is-active');
        fixture.shellView = 'canvas';
        expect(render()).not.toContain('studio-tree-canvas is-plain is-active');
    });
    it('hides legacy Bot-only registrations while retaining real Harness conversations and the active workspace', () => {
        fixture.roots = ['D:/bot-only', 'D:/shared', 'D:/app', 'D:/shared-empty'];
        fixture.botRoots = ['d:\\bot-only\\', 'D:/shared', 'D:/app', 'D:/shared-empty'];
        fixture.sharedRoots = ['D:/shared-empty'];
        fixture.threads = [{ ...conversation('shared'), rootPath: 'D:/shared', surfaceKind: 'studio-home' }];
        const html = render();
        expect(html).not.toContain('bot-only');
        expect(html).toContain('工作区操作 shared');
        expect(html).toContain('工作区操作 app');
        expect(html).toContain('任务shared');
        expect(html).toContain('工作区操作 shared-empty');
    });
    it('keeps one project heading, global search, organize and create menus reachable in an empty sidebar', () => {
        const html = render();
        expect(html.match(/class="studio-tree-heading"/g)).toHaveLength(1);
        expect(html).toContain('aria-label="全局搜索"');
        expect(html).toContain('aria-label="整理侧边栏"');
        expect(html).toContain('aria-label="新建项目或对话"');
        expect(html).toContain('aria-label="新建对话"');
    });

    it('renders the saved workspace display name, menu, new conversation and five-row preview', () => {
        fixture.roots = ['D:/app'];
        fixture.view!.workspaceNames = { 'd:/app': '显示名称' };
        fixture.threads = Array.from({ length: 9 }, (_, index) => conversation(String(index)));
        fixture.active = '8';
        fixture.busy.add('7');
        const html = render();
        expect(html).toContain('aria-label="工作区操作 显示名称"');
        expect(html).toContain('aria-label="在 显示名称 新建对话"');
        expect(html).toContain('展开显示（2）');
        expect(html).toContain('任务7');
        expect(html).toContain('任务8');
        expect(html).not.toContain('任务6');
    });

    it('hides archived rows by default and displays disabled rows with a restore action in archive-only mode', () => {
        fixture.roots = ['D:/app'];
        fixture.threads = [conversation('live'), conversation('archive', true)];
        expect(render()).not.toContain('任务archive');
        fixture.view!.archivedFilter = 'only';
        const html = render();
        expect(html).not.toContain('任务live');
        expect(html).toContain('aria-label="恢复对话 任务archive"');
        expect(html).toContain('已归档');
        expect(html).toMatch(/title="任务archive[^>]*disabled=""/);
    });

    it('keeps an unregistered local skill thread out of the homepage list', () => {
        localStorage.getItem = (key: string) => key === 'qiaodoumayi_studio_home_chat_threads' ? JSON.stringify({ 'home-chat': [{ role: 'user', content: '首页对话' }] }) : null;
        fixture.threads = [conversation('orphan'), { id: 'home-chat', kind: 'chat', title: '首页对话', updatedAt: 2 }];
        fixture.view!.groupBy = 'flat';
        fixture.view!.orderBy = 'manual';
        const html = render();
        expect(html).toContain('首页对话');
        expect(html).not.toContain('任务orphan');
        expect(html).toContain('draggable="true"');
        expect(html).not.toContain('工作区操作 app');
    });

    it('shows homepage chat and harness together and rejects canvas local skill records', () => {
        fixture.roots = ['D:/app'];
        localStorage.getItem = (key: string) => key === 'qiaodoumayi_studio_home_chat_threads' ? JSON.stringify({ 'home-chat': [{ role: 'user', content: '首页普通对话' }] }) : null;
        fixture.threads = [conversation('home-skill'), { id: 'home-chat', kind: 'chat', title: '首页普通对话', updatedAt: 2, surfaceKind: 'studio-home' },
            { ...conversation('canvas-skill'), surfaceKind: 'canvas' }];
        const html = render();
        expect(html).toContain('任务home-skill');
        expect(html).toContain('首页普通对话');
        expect(html).toContain('aria-expanded="true"');
        expect(html).toContain('title="折叠对话"');
        expect(html).toContain('aria-label="新建对话"');
        expect(html).not.toContain('canvas-skill');
        expect(html).toContain('aria-label="新建项目或对话"');
        fixture.view!.collapsedWorkspaces = ['homepage-chat'];
        const collapsed = render();
        expect(collapsed).toContain('title="展开对话"');
        expect(collapsed).not.toContain('首页普通对话');
        expect(collapsed).toContain('任务home-skill');
    });

    it('previews five ordinary conversations while keeping their dates in the hover title', () => {
        const chats = Array.from({ length: 9 }, (_, index) => ({ id: `chat-${index}`, kind: 'chat' as const, title: `普通对话${index}`, updatedAt: 100 - index }));
        localStorage.getItem = (key: string) => key === 'qiaodoumayi_studio_home_chat_threads' ? JSON.stringify(Object.fromEntries(chats.map(chat => [chat.id, []]))) : null;
        fixture.threads = chats;
        const html = render();
        expect(html).toContain('普通对话4');
        expect(html).not.toContain('普通对话5');
        expect(html).toContain('展开显示');
        expect(html).toContain('title="普通对话0\n3 分钟前"');
        fixture.view!.expandedThreadLists = ['homepage-chat'];
        expect(render()).toContain('普通对话8');
    });
});
