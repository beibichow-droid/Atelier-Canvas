import { afterEach, expect, it, vi } from 'vitest';

const startup = vi.hoisted(() => ({
    hydrate: vi.fn(), render: vi.fn(), loaded: vi.fn(),
}));
vi.mock('./utils/localStorageShortCache', () => ({}));
vi.mock('react-dom/client', () => ({ default: { createRoot: () => ({ render: startup.render }) } }));
vi.mock('./components/ErrorBoundary', () => ({ ErrorBoundary: () => null }));
vi.mock('./i18n/uiLanguage', () => ({ initializeUiLanguage: async () => {} }));
vi.mock('./utils/taskCompletionNotification', () => ({ startTaskCompletionNotifications: () => () => {} }));
vi.mock('./utils/ossFetchProxy', () => ({
    rewriteOssFetchArgs: (args: unknown) => args,
    installVolcengineTosImageLoader: () => {},
}));
vi.mock('./utils/appConsoleCapture', () => ({ installAppConsoleUnhandledRejectionCapture: () => {}, pushAppConsoleEntry: () => {} }));
vi.mock('./utils/memoryBypass', () => ({ getSystemMemoryInfo: async () => ({}) }));
vi.mock('./hooks/useCacheDirectory', () => ({ ensureCacheRootReadyForWrite: async () => true }));
vi.mock('./utils/cacheDirLocalStorage', () => ({ migrateAndHydrateDiskLocalStorage: startup.hydrate }));
vi.mock('./config', () => ({ apiConfigManager: { reloadFromStorage: () => {} } }));
vi.mock('./utils/productionStateSqlite', () => ({ preloadProductionStateSqlite: async () => false }));
vi.mock('./utils/memoryMonitor', () => ({ memoryMonitor: { start: () => {}, stop: () => {} } }));
vi.mock('./utils/memoryAudit', () => ({}));
vi.mock('./utils/performanceMonitor', () => ({}));

const originalConsole = { ...console };
afterEach(() => {
    Object.assign(console, originalConsole);
    vi.unstubAllGlobals();
});

it.each([true, false])('loads conversations after disk hydration (root initially present: %s)', async (rootPresent) => {
    vi.resetModules(); vi.clearAllMocks();
    vi.doMock('./app/studioShell/StudioRoot', async () => {
        const { getStudioHomeThreads } = await import('./app/studioShell/studioHomeThreads');
        startup.loaded(getStudioHomeThreads());
        return { StudioRoot: () => null };
    });
    const key = 'qiaodoumayi_studio_home_threads';
    const values = new Map([[key, '__QDMY_DISK_V1__']]);
    const saved = [{ id: 'existing', kind: 'local-skill', title: '已保存的对话', rootPath: 'E:/work', updatedAt: 1 }];
    vi.stubGlobal('localStorage', { getItem: (name: string) => values.get(name) ?? null });
    let finishHydration!: () => void;
    startup.hydrate.mockImplementation(() => new Promise<void>(resolve => {
        finishHydration = () => { values.set(key, JSON.stringify(saved)); resolve(); };
    }));
    const events = new Map<string, () => void>();
    const root = {};
    let mounted = rootPresent;
    vi.stubGlobal('document', { querySelector: () => null, getElementById: () => mounted ? root : null });
    vi.stubGlobal('window', {
        addEventListener: (name: string, listener: () => void) => events.set(name, listener),
        fetch: vi.fn(), requestIdleCallback: vi.fn(), setInterval: vi.fn(),
    });
    await import('./main');
    if (!rootPresent) { mounted = true; events.get('DOMContentLoaded')!(); }
    await vi.waitFor(() => expect(finishHydration).toBeTypeOf('function'));
    try {
        expect(startup.loaded).not.toHaveBeenCalled();
        expect(startup.render).not.toHaveBeenCalled();
    } finally {
        finishHydration();
        await vi.waitFor(() => expect(startup.render).toHaveBeenCalledOnce());
    }
    expect(startup.loaded).toHaveBeenCalledWith([expect.objectContaining(saved[0])]);
});
