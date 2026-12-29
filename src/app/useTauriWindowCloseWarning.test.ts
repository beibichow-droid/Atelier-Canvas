import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    effects: [] as Array<() => void | (() => void)>,
    listeners: new Map<string, () => Promise<void>>(),
    invoke: vi.fn(), destroy: vi.fn(), stop: vi.fn(), ask: vi.fn(),
}));
vi.mock('react', () => ({ useEffect: (fn: () => void) => mocks.effects.push(fn), useRef: (current: unknown) => ({ current }) }));
vi.mock('../hooks/useProjectManagerAutosave', () => ({ computeProjectAutosaveSignature: () => 'dirty' }));
vi.mock('./windowTheme', () => ({ canSyncNativeWindowTheme: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
    destroy: mocks.destroy,
    listen: async (event: string, handler: () => Promise<void>) => { mocks.listeners.set(event, handler); return mocks.stop; },
}) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: mocks.ask }));
import { useDesktopAppClose, useTauriWindowCloseWarning } from './useTauriWindowCloseWarning';

beforeEach(() => {
    vi.clearAllMocks(); mocks.effects.length = 0; mocks.listeners.clear();
    vi.stubGlobal('window', {});
    mocks.invoke.mockImplementation(async (command: string) => command === 'hide_to_system_tray');
});

it('window close hides; explicit tray exit uses the existing save confirmation, including cancel', async () => {
    useDesktopAppClose();
    const cleanups = mocks.effects.map(effect => effect()); mocks.effects.length = 0;
    await vi.waitFor(() => expect(mocks.listeners.has('tauri://close-requested')).toBe(true));
    const flush = vi.fn(async () => true);
    useTauriWindowCloseWarning({ nodesRef: { current: [{}] as never }, connectionsRef: { current: [] }, groupsRef: { current: [] },
        canvasTextBoxesRef: { current: [] }, canvasDoodleStrokesRef: { current: [] }, savedProjectSignatureRef: { current: '' },
        hasPendingProjectChanges: () => true, hasSavedProjectRef: { current: 'saved-project' }, flushProjectAutosave: flush });
    cleanups.push(...mocks.effects.map(effect => effect()));
    await mocks.listeners.get('tauri://close-requested')!();
    expect(mocks.invoke).toHaveBeenCalledWith('hide_to_system_tray');
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalledWith('quit_app');
    mocks.ask.mockResolvedValueOnce(false);
    await mocks.listeners.get('atelier-tray-quit')!();
    expect(mocks.invoke).not.toHaveBeenCalledWith('quit_app');
    mocks.ask.mockResolvedValueOnce(true);
    await mocks.listeners.get('atelier-tray-quit')!();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith('quit_app');
    cleanups.forEach(cleanup => cleanup?.());
    expect(mocks.stop).toHaveBeenCalledTimes(2);
});

it('retains normal close behavior when a system tray is unavailable', async () => {
    mocks.invoke.mockResolvedValue(false);
    useDesktopAppClose();
    const cleanups = mocks.effects.map(effect => effect());
    await vi.waitFor(() => expect(mocks.listeners.has('tauri://close-requested')).toBe(true));
    await mocks.listeners.get('tauri://close-requested')!();
    expect(mocks.invoke).toHaveBeenCalledWith('quit_app');
    cleanups.forEach(cleanup => cleanup?.());
});
