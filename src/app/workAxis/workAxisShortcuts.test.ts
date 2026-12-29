import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { CANVAS_CONFIG } from '../../config/canvas';
import { WORKAXIS_CANVAS_EVENT, readWorkAxisShortcut, relativeWorkAxisThread, type WorkAxisCanvasRequest } from './workAxisShortcuts';

const state = vi.hoisted(() => ({ view: 'home', mode: 'chat', draft: '', expanded: false, modal: false, modalHidden: false, busy: false,
    chatId: 'one', skillId: 'harness-one', root: 'D:/work', focused: false,
    threads: [{ id: 'one', kind: 'chat' }, { id: 'two', kind: 'chat' }, { id: 'archived', kind: 'chat', archived: true }],
}));
vi.mock('../../components/UI/Toast', () => ({ toastInfo: vi.fn(), toastError: vi.fn() }));
vi.mock('../studioShell/studioShellStore', () => ({
    getStudioView: () => state.view,
    goStudioHome: vi.fn(() => { state.view = 'home'; }),
    goStudioCanvas: vi.fn(() => { state.view = 'canvas'; }),
    goStudioProjects: vi.fn(() => { state.view = 'projects'; }),
    setStudioView: vi.fn(value => { state.view = value; }),
}));
vi.mock('../studioShell/studioHomeMode', () => ({ getStudioHomeProductMode: () => state.mode,
    setStudioHomeProductMode: vi.fn(value => { state.mode = value; }) }));
vi.mock('../studioShell/studioHomeChat', () => ({
    getStudioHomeChat: () => ({ threadId: state.chatId, messages: [{ text: 'existing' }] }),
    openStudioHomeChat: vi.fn(id => { state.chatId = id; }), beginNewStudioHomeChat: vi.fn(),
}));
vi.mock('../studioShell/studioHomeLocalSkill', () => ({
    getStudioHomeLocalSkillNavigation: () => ({ rootPath: state.root, threadId: state.skillId, workspaces: ['D:/work'] }),
    bindStudioHomeLocalSkillRoot: vi.fn(async (_root, id) => { state.skillId = id; return state.root; }),
    createStudioHomeLocalSkillThread: vi.fn(),
}));
vi.mock('../studioShell/studioHomeThreads', () => ({ getStudioHomeThreads: () => state.threads }));
vi.mock('../studioShell/studioConversationListState', () => ({
    selectHomeSidebarThreads: (threads: unknown[]) => threads,
    readConversationView: () => ({}),
    deriveConversationList: (threads: Array<{ kind: string }>, _roots: unknown, _view: unknown, _query: string, mode: string) => ({ visible: threads.filter(t => t.kind === mode) }),
}));
import { installWorkAxisShortcuts } from './useWorkAxisShortcuts';
import { runWorkAxisCanvasCommand } from './useWorkAxisCanvas';
import { toastInfo } from '../../components/UI/Toast';
import { beginNewStudioHomeChat, openStudioHomeChat } from '../studioShell/studioHomeChat';

let dispose = () => {};
const key = (code: string, modifiers: Partial<KeyboardEvent> = {}) => Object.assign(new Event('keydown', { cancelable: true }), {
    code, key: code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false, isComposing: false, ...modifiers,
}) as KeyboardEvent;
const press = (code: string, shifted = false) => window.dispatchEvent(key(code, shifted ? { ctrlKey: true, shiftKey: true } : {}));
beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(state, { view: 'home', mode: 'chat', draft: '', expanded: false, modal: false, modalHidden: false, busy: false, chatId: 'one', focused: false });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', {
        activeElement: null,
        body: { dataset: {}, matches: () => state.busy },
        querySelector: (selector: string) => selector.endsWith('textarea')
            ? { focus: () => { state.focused = true; } }
            : { querySelector: () => ({ value: state.draft }), dataset: { composerLayout: state.expanded ? 'expanded' : 'single-line' } },
        querySelectorAll: () => state.modal ? [{ closest: () => state.modalHidden ? {} : null }] : [],
    });
});
afterEach(() => { dispose(); vi.unstubAllGlobals(); });

it('only accepts dedicated F13-F24 and exact modified auxiliary keys', () => {
    expect(readWorkAxisShortcut(key('F13'))).toBe('home');
    expect(readWorkAxisShortcut(key('', { key: 'F20' }))).toBe('save');
    expect(readWorkAxisShortcut(key('F13', { ctrlKey: true, shiftKey: true }))).toBe('dial-left');
    for (const props of [{ repeat: true }, { isComposing: true }, { altKey: true }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }])
        expect(readWorkAxisShortcut(key('F13', props))).toBeNull();
    const consumed = key('F13'); consumed.preventDefault(); expect(readWorkAxisShortcut(consumed)).toBeNull();
    for (const code of ['KeyS', 'KeyZ', 'Enter', 'Escape', 'ArrowUp', 'F12']) expect(readWorkAxisShortcut(key(code))).toBeNull();
});
it('routes every requested workspace without creating or clearing a conversation', () => {
    dispose = installWorkAxisShortcuts();
    for (const [code, view] of [['F13','home'],['F16','generation'],['F17','plugins'],['F18','profile'],['F19','canvas'],['F21','projects']]) {
        press(code); expect(state.view).toBe(view);
    }
    press('F14'); expect(state.mode).toBe('local-skill'); expect(state.view).toBe('home');
    press('F15'); expect(state.mode).toBe('chat'); expect(beginNewStudioHomeChat).not.toHaveBeenCalled();
    press('F22'); expect(beginNewStudioHomeChat).toHaveBeenCalledOnce();
});
it('preserves unsent text, attachments, quotes and modal ownership', () => {
    dispose = installWorkAxisShortcuts();
    state.draft = 'keep my draft'; press('F16'); press('F14', true);
    expect(state.view).toBe('home'); expect(openStudioHomeChat).not.toHaveBeenCalled();
    state.draft = ''; state.expanded = true; press('F19'); expect(state.view).toBe('home');
    state.expanded = false; state.modal = true; press('F17'); expect(state.view).toBe('home');
});
it('ignores the mounted help dialog while its parent is hidden or inert, but blocks an open dialog', () => {
    dispose = installWorkAxisShortcuts();
    state.modal = true; state.modalHidden = true;
    press('F17'); expect(state.view).toBe('plugins');
    state.modalHidden = false;
    press('F16'); expect(state.view).toBe('plugins');
});
it('dial changes the current conversation type, wraps and excludes archived rows', async () => {
    dispose = installWorkAxisShortcuts();
    press('F14', true); await Promise.resolve(); expect(state.chatId).toBe('two');
    press('F14', true); await Promise.resolve(); expect(state.chatId).toBe('one');
    press('F13', true); await Promise.resolve(); expect(state.chatId).toBe('two');
    press('F15', true); expect(state.focused).toBe(true);
    expect(relativeWorkAxisThread([], '', 1)).toBeUndefined();
    expect(relativeWorkAxisThread([{ id:'a' },{ id:'b' }], 'missing', -1)?.id).toBe('b');
});
it('dial delegates to canvas actions, and disposal removes the shortcut listener', () => {
    state.view = 'canvas'; const commands: string[] = [];
    window.addEventListener(WORKAXIS_CANVAS_EVENT, event => { const detail = (event as CustomEvent<WorkAxisCanvasRequest>).detail; commands.push(detail.command); detail.handled = true; });
    dispose = installWorkAxisShortcuts();
    press('F13', true); press('F14', true); press('F15', true); press('F20'); press('F16', true);
    expect(commands).toEqual(['zoom-out', 'zoom-in', 'fit', 'save', 'pan-up']);
    dispose(); press('F13'); expect(state.view).toBe('canvas');
});
function canvasFixture() {
    return { enabled: true, zoomLocked: false, viewRef: { current: { x: 20, y: 30, zoom: 1 } }, nodesRef: { current: [] },
        viewport: { width: 900, height: 600 }, save: vi.fn(async () => {}), undo: vi.fn(), redo: vi.fn(), zoom: vi.fn(), commitView: vi.fn() };
}
it('canvas commands reuse save/history callbacks, clamp zoom, pan and honor locks', () => {
    state.view = 'canvas'; const actions = canvasFixture();
    const run = (command: WorkAxisCanvasRequest['command']) => runWorkAxisCanvasCommand({ command, handled: false }, actions);
    run('save'); run('undo'); run('redo'); expect(actions.save).toHaveBeenCalledOnce(); expect(actions.undo).toHaveBeenCalledOnce(); expect(actions.redo).toHaveBeenCalledOnce();
    run('pan-right'); expect(actions.commitView).toHaveBeenLastCalledWith({ x: -60, y: 30, zoom: 1 });
    actions.viewRef.current.zoom = CANVAS_CONFIG.MAX_ZOOM; run('zoom-in'); expect(actions.zoom).toHaveBeenLastCalledWith(CANVAS_CONFIG.MAX_ZOOM);
    actions.zoomLocked = true; actions.zoom.mockClear(); run('zoom-out'); expect(actions.zoom).not.toHaveBeenCalled(); expect(toastInfo).toHaveBeenCalled();
});
it('does not save or move a hidden, loading, dragging, or text-editing canvas', () => {
    const actions = canvasFixture();
    for (const condition of ['hidden', 'loading', 'dragging', 'editing']) {
        state.view = condition === 'hidden' ? 'home' : 'canvas'; actions.enabled = condition !== 'loading'; state.busy = condition === 'dragging';
        Object.assign(document, { activeElement: condition === 'editing' ? { tagName: 'TEXTAREA' } : null });
        const request: WorkAxisCanvasRequest = { command: 'save', handled: false }; runWorkAxisCanvasCommand(request, actions); expect(request.handled).toBe(false);
    }
    expect(actions.save).not.toHaveBeenCalled();
});
it('mounts the two adapters without replacing the existing keyboard owners', () => {
    const root = readFileSync('src/app/studioShell/StudioRoot.tsx', 'utf8');
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(root).toContain('useWorkAxisShortcuts();'); expect(app).toContain('useWorkAxisCanvas({');
    expect(app).toContain('useKeyboardShortcuts(toCanvasKeyboardHost({');
});
