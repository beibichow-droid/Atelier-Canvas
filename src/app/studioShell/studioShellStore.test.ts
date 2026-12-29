import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clampStudioSidebarWidth,
    consumeStudioIntent,
    createStudioCanvas,
    formatStudioProjectTime,
    getStudioIntent,
    foldStudioSidebar,
    getStudioSidebarCollapsed,
    getStudioSidebarHidden,
    getStudioView,
    goStudioHome,
    openStudioBrowserFromGeneration,
    openStudioBrowserFromHome,
    returnStudioConversationFromBrowser,
    returnStudioOriginFromBrowser,
    setStudioSidebarCollapsed,
    studioBrowserReturnTitle,
    studioBrowserReturnsHome,
    openStudioProject,
    openStudioCloudProject,
    setStudioActiveCanvasId,
    getStudioActiveCanvasId,
    setStudioSidebarWidth,
    setStudioView,
    getStudioSidebarWidth,
    STUDIO_SIDEBAR_W_DEFAULT,
    STUDIO_SIDEBAR_W_MAX,
    STUDIO_SIDEBAR_W_MIN,
    submitStudioHomePrompt,
    subscribeStudioShell,
} from './studioShellStore';
import { createStudioWorkspaceWithCanvas } from './studioProjectTreeStore';
import { getWorkspaceSurface } from '../workspaceBrowser/workspaceSurfaceStore';

vi.mock('./studioProjectTreeStore', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./studioProjectTreeStore')>();
    return {
        ...actual,
        createStudioWorkspaceWithCanvas: vi.fn(),
    };
});

describe('studioShellStore', () => {
    beforeEach(() => {
        goStudioHome();
        consumeStudioIntent();
        setStudioActiveCanvasId(null);
        setStudioSidebarWidth(STUDIO_SIDEBAR_W_DEFAULT);
        vi.mocked(createStudioWorkspaceWithCanvas).mockReset();
    });

    it('does not invalidate the shell when switching tasks within the open home conversation', () => {
        goStudioHome(false);
        const listener = vi.fn();
        const unsubscribe = subscribeStudioShell(listener);
        goStudioHome(false);
        expect(listener).not.toHaveBeenCalled();
        goStudioHome();
        expect(listener).toHaveBeenCalledTimes(1);
        setStudioView('canvas');
        listener.mockClear();
        goStudioHome(false);
        expect(listener).toHaveBeenCalledTimes(1);
        unsubscribe();
    });

    it('formats recent project time', () => {
        const now = Date.parse('2026-09-19T12:00:00.000Z');
        expect(formatStudioProjectTime(now, now)).toBe('刚刚');
        expect(formatStudioProjectTime(now - 5 * 60 * 1000, now)).toBe('5 分钟前');
        expect(formatStudioProjectTime(now - 3 * 60 * 60 * 1000, now)).toBe('3 小时前');
    });

    it('opens a project by switching to canvas with an intent', () => {
        openStudioProject('project_1', '角色');
        expect(getStudioView()).toBe('canvas');
        expect(getStudioActiveCanvasId()).toBe('project_1');
        expect(consumeStudioIntent()).toEqual({ type: 'open-project', id: 'project_1', name: '角色' });
        expect(getStudioIntent()).toEqual({ type: 'none' });
    });

    it('treats an empty home submit as just entering the canvas', () => {
        submitStudioHomePrompt('   ');
        expect(getStudioView()).toBe('canvas');
        expect(consumeStudioIntent()).toEqual({ type: 'none' });
    });

    it('keeps a written home prompt for the canvas agent', () => {
        submitStudioHomePrompt('画一张三视图');
        expect(getStudioView()).toBe('canvas');
        expect(consumeStudioIntent()).toEqual({ type: 'agent-prompt', text: '画一张三视图' });
    });

    it('creates a default workspace and canvas then opens it', async () => {
        vi.mocked(createStudioWorkspaceWithCanvas).mockResolvedValueOnce({
            canvasId: 'canvas-new',
            canvasName: '未命名画布',
            project: { id: 'proj-new', name: '未命名项目', canvasIds: ['canvas-new'], collapsed: false },
        });
        openStudioProject('project_1', '角色');
        consumeStudioIntent();
        await createStudioCanvas();
        expect(getStudioView()).toBe('canvas');
        expect(getStudioActiveCanvasId()).toBe('canvas-new');
        expect(consumeStudioIntent()).toEqual({ type: 'open-project', id: 'canvas-new', name: '未命名画布' });
    });

    it('falls back to a blank canvas when a default workspace cannot be saved', async () => {
        vi.mocked(createStudioWorkspaceWithCanvas).mockRejectedValueOnce(new Error('请先授权'));
        await createStudioCanvas();
        expect(getStudioView()).toBe('canvas');
        expect(getStudioActiveCanvasId()).toBeNull();
        expect(consumeStudioIntent()).toEqual({ type: 'new-canvas' });
    });

    it('returns to the live canvas without opening the project again', () => {
        openStudioProject('project_1', '角色');
        consumeStudioIntent();
        goStudioHome(false);
        openStudioProject('project_1', '角色');
        expect(getStudioView()).toBe('canvas');
        expect(getStudioActiveCanvasId()).toBe('project_1');
        expect(getStudioIntent()).toEqual({ type: 'none' });
    });

    it('still emits a project intent when already on the canvas', () => {
        setStudioView('canvas');
        openStudioProject('project_2', '分镜');
        expect(getStudioView()).toBe('canvas');
        expect(consumeStudioIntent()).toEqual({ type: 'open-project', id: 'project_2', name: '分镜' });
    });

    it('can return to home without leftover intents', () => {
        setStudioView('projects');
        goStudioHome();
        expect(getStudioView()).toBe('home');
        expect(getStudioIntent()).toEqual({ type: 'none' });
    });

    it('can open a project with a follow-up prompt', () => {
        openStudioProject('project_3', '宗门', '梳理这个项目的创作脉络');
        expect(getStudioView()).toBe('canvas');
        expect(consumeStudioIntent()).toEqual({
            type: 'open-project',
            id: 'project_3',
            name: '宗门',
            prompt: '梳理这个项目的创作脉络',
        });
    });

    it('keeps the project library visible until a cloud download finishes', () => {
        setStudioView('projects');
        openStudioCloudProject('project_4', '云端分镜');
        expect(getStudioView()).toBe('projects');
        expect(getStudioActiveCanvasId()).toBeNull();
        expect(consumeStudioIntent()).toEqual({
            type: 'open-project',
            id: 'project_4',
            name: '云端分镜',
            fromCloud: true,
        });
    });

    it('clamps the sidebar width when dragging the resize rail', () => {
        setStudioSidebarWidth(120);
        expect(getStudioSidebarWidth()).toBe(STUDIO_SIDEBAR_W_MIN);
        setStudioSidebarWidth(980);
        expect(getStudioSidebarWidth()).toBe(STUDIO_SIDEBAR_W_MAX);
        setStudioSidebarWidth(STUDIO_SIDEBAR_W_DEFAULT);
        expect(getStudioSidebarWidth()).toBe(STUDIO_SIDEBAR_W_DEFAULT);
    });

    it('keeps room for the main workspace when the window is narrow', () => {
        expect(clampStudioSidebarWidth(440, 720)).toBe(400);
        expect(clampStudioSidebarWidth(120, 720)).toBe(STUDIO_SIDEBAR_W_MIN);
        expect(clampStudioSidebarWidth(440, 1280)).toBe(STUDIO_SIDEBAR_W_MAX);
    });

    it('returns from the browser to the same conversation', () => {
        goStudioHome(false);
        openStudioBrowserFromHome();
        expect(getStudioView()).toBe('canvas');
        expect(getWorkspaceSurface()).toBe('browser');
        expect(studioBrowserReturnsHome()).toBe(true);
        expect(studioBrowserReturnTitle()).toBe('回到对话');
        returnStudioConversationFromBrowser();
        expect(getStudioView()).toBe('home');
        expect(getWorkspaceSurface()).toBe('canvas');
        expect(studioBrowserReturnsHome()).toBe(false);
        expect(studioBrowserReturnTitle()).toBeNull();
    });

    it('returns from the browser to 言绘', () => {
        setStudioView('generation');
        openStudioBrowserFromGeneration();
        expect(getStudioView()).toBe('canvas');
        expect(getWorkspaceSurface()).toBe('browser');
        expect(studioBrowserReturnsHome()).toBe(false);
        expect(studioBrowserReturnTitle()).toBe('回到言绘');
        returnStudioOriginFromBrowser();
        expect(getStudioView()).toBe('generation');
        expect(getWorkspaceSurface()).toBe('canvas');
        expect(studioBrowserReturnTitle()).toBeNull();
    });

    it('keeps the docked sidebar open when entering the canvas', () => {
        setStudioSidebarCollapsed(false);
        setStudioView('home');
        setStudioView('canvas');
        expect(getStudioSidebarCollapsed()).toBe(false);
    });

    it('cycles the icon rail, the wide sidebar, then fully hidden', () => {
        setStudioSidebarCollapsed(false);
        setStudioSidebarCollapsed(true);
        foldStudioSidebar();
        expect(getStudioSidebarCollapsed()).toBe(false);
        expect(getStudioSidebarHidden()).toBe(false);
        foldStudioSidebar();
        expect(getStudioSidebarCollapsed()).toBe(true);
        expect(getStudioSidebarHidden()).toBe(true);
        foldStudioSidebar();
        expect(getStudioSidebarCollapsed()).toBe(true);
        expect(getStudioSidebarHidden()).toBe(false);
    });

    it('migrates legacy 248/240/216/208/226px widths once while preserving custom widths', async () => {
        const makeStorage = (initial: Record<string, string>) => {
            const data = new Map(Object.entries(initial));
            return {
                getItem: (key: string) => data.get(key) ?? null,
                setItem: (key: string, value: string) => { data.set(key, value); },
                removeItem: (key: string) => { data.delete(key); },
                data,
            };
        };
        const loadStoreWith = async (initial: Record<string, string>) => {
            vi.resetModules();
            const storage = makeStorage(initial);
            vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 1280 }));
            vi.stubGlobal('localStorage', storage);
            const mod = await import('./studioShellStore');
            return { mod, storage };
        };
        try {
            for (const legacyWidth of ['248', '240', '216', '208', '226']) {
                const legacy = await loadStoreWith({ qiaodoumayi_studio_sidebar_w: legacyWidth });
                expect(legacy.mod.getStudioSidebarWidth()).toBe(238);
                expect(legacy.storage.getItem('qiaodoumayi_studio_sidebar_w')).toBe('238');
                expect(legacy.storage.getItem('qiaodoumayi_studio_sidebar_w_v5')).toBe('1');
            }

            const fresh = await loadStoreWith({});
            expect(fresh.mod.getStudioSidebarWidth()).toBe(238);

            const custom = await loadStoreWith({ qiaodoumayi_studio_sidebar_w: '320' });
            expect(custom.mod.getStudioSidebarWidth()).toBe(320);

            const postMigration = await loadStoreWith({
                qiaodoumayi_studio_sidebar_w: '226',
                qiaodoumayi_studio_sidebar_w_v5: '1',
            });
            expect(postMigration.mod.getStudioSidebarWidth()).toBe(226);
        } finally {
            vi.unstubAllGlobals();
            vi.resetModules();
        }
    });
});
