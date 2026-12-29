import { expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
    effects: [] as Array<() => void | (() => void)>,
    handlers: new Map<string, (event: { payload: { kind: string; id: string } }) => void>(),
    threads: [
        { id: 'chat-1', kind: 'chat', title: '对话', updatedAt: 1, archived: false },
        { id: 'harness-1', kind: 'local-skill', title: 'Harness', rootPath: 'D:/creative', updatedAt: 2, archived: false },
    ],
    invoke: vi.fn(async (command: string) => command === 'system_tray_available'),
    openChat: vi.fn(), openHarness: vi.fn(), openProject: vi.fn(), mode: vi.fn(), home: vi.fn(), error: vi.fn(), stop: vi.fn(),
}));
vi.mock('react', () => ({ useEffect: (fn: () => void) => mocks.effects.push(fn), useRef: (current: unknown) => ({ current }) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ listen: async (event: string, callback: never) => { mocks.handlers.set(event, callback); return mocks.stop; } }) }));
vi.mock('../windowTheme', () => ({ canSyncNativeWindowTheme: () => true }));
vi.mock('../../utils/localSkillRoots', () => ({ loadKnownLocalSkillWorkspaces: () => ['D:/creative'], sameLocalSkillRoot: (a: string, b: string) => a === b }));
vi.mock('../../utils/toastStore', () => ({ toastError: mocks.error }));
vi.mock('./studioHomeThreads', () => ({ getStudioHomeThreads: () => mocks.threads, isStudioHomeConversation: () => true, subscribeStudioHomeThreads: () => mocks.stop }));
vi.mock('./studioActivity', () => ({ studioActivitySnapshot: () => ({ chat: new Set(), skill: new Set(), canvas: new Set() }), subscribeStudioActivity: () => mocks.stop }));
vi.mock('./studioHomeChat', () => ({ openStudioHomeChat: mocks.openChat }));
vi.mock('./studioHomeLocalSkill', () => ({ openStudioHomeLocalSkillRoot: mocks.openHarness }));
vi.mock('./studioHomeMode', () => ({ setStudioHomeProductMode: mocks.mode }));
vi.mock('./studioShellStore', () => ({ goStudioHome: mocks.home, openStudioProject: mocks.openProject }));
import { useStudioSystemTray } from './useStudioSystemTray';

it('opens exact project/chat/Harness IDs using existing routes and rejects a subsequently archived thread', async () => {
    vi.stubGlobal('window', {});
    const projects = [{ id: 'project-1', name: '画布', nodeCount: 1, updatedAt: 1 }];
    useStudioSystemTray(projects, { '--studio-content-surface': '#1d1d1d' });
    const cleanups = mocks.effects.map(effect => effect());
    await vi.waitFor(() => expect(mocks.handlers.has('atelier-tray-open')).toBe(true));
    const open = (kind: string, id: string) => mocks.handlers.get('atelier-tray-open')!({ payload: { kind, id } });
    open('project', 'project-1');
    expect(mocks.openProject).toHaveBeenCalledWith('project-1', '画布');
    open('chat', 'chat-1');
    expect(mocks.mode).toHaveBeenLastCalledWith('chat');
    expect(mocks.openChat).toHaveBeenCalledWith('chat-1');
    open('harness', 'harness-1');
    expect(mocks.mode).toHaveBeenLastCalledWith('local-skill');
    expect(mocks.openHarness).toHaveBeenCalledWith('D:/creative', 'harness-1', true);
    expect(mocks.home).toHaveBeenLastCalledWith(false);
    mocks.threads[1].archived = true;
    open('harness', 'harness-1');
    expect(mocks.openHarness).toHaveBeenCalledTimes(1);
    expect(mocks.error).toHaveBeenCalled();
    cleanups.forEach(cleanup => cleanup?.());
    expect(mocks.stop).toHaveBeenCalledTimes(3);
});
