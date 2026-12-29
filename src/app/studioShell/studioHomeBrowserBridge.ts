import { workspaceBrowserBridge, type WorkspaceBrowserBounds, type WorkspaceBrowserTabState } from '../workspaceBrowser/workspaceBrowserBridge';

export type StudioHomeBrowserState = WorkspaceBrowserTabState & { canGoBack?: boolean; canGoForward?: boolean; error?: string };
type ElectronBrowserEvent = StudioHomeBrowserState & { scope: string };
type ElectronBrowserApi = {
    command: (action: string, args: Record<string, unknown>) => Promise<unknown>;
    onState: (callback: (state: ElectronBrowserEvent) => void) => () => void;
    onOpen: (callback: (event: { scope: string; url: string }) => void) => () => void;
};
export type StudioHomeBrowserBridge = Pick<ReturnType<typeof workspaceBrowserBridge.scoped>, 'native' | 'setZoom' | 'eval' | 'evaluate' | 'screenshot' | 'clearData' | 'clearCache' | 'importChromeBookmarks'> & {
    ready?: () => Promise<void>;
    reset: () => Promise<void>;
    create: (id: string, url: string, bounds: WorkspaceBrowserBounds) => Promise<void>;
    navigate: (id: string, url: string) => Promise<void>;
    destroy: (id: string) => Promise<void>;
    hide: (id: string) => Promise<void>;
    show: (id: string) => Promise<void>;
    setBounds: (id: string, bounds: WorkspaceBrowserBounds) => Promise<void>;
    setOcclusion: (occluded: boolean) => Promise<void>;
    back: (id: string) => Promise<void>;
    forward: (id: string) => Promise<void>;
    reload: (id: string) => Promise<void>;
    onStateChanged: (callback: (state: StudioHomeBrowserState) => void) => Promise<() => void>;
    onOpenTab: (callback: (url: string) => void) => Promise<() => void>;
};

/** A homepage host never resets another mounted browser or shares its native owner scope. */
export function createStudioHomeBrowserBridge(scope: string): StudioHomeBrowserBridge | null {
    if (!scope) throw new Error('浏览器需要明确的会话归属');
    if (typeof window === 'undefined') return null;
    const runtime = window as typeof window & {
        __LINGO_STUDIO_HOME_BROWSER__?: ElectronBrowserApi;
        __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
        __LINGO_SIDECAR__?: unknown;
    };
    const owner = `home-browser:${scope}`;
    const api = runtime.__LINGO_STUDIO_HOME_BROWSER__;
    if (api) {
        const command = async (action: string, args: Record<string, unknown> = {}) => { await api.command(action, { ...args, scope: owner }); };
        const tabCommand = (action: string) => (id: string) => command(action, { id });
        return {
            ...workspaceBrowserBridge,
            native: true,
            reset: async () => {},
            create: (id, url, bounds) => command('create', { id, url, bounds }),
            navigate: (id, url) => command('navigate', { id, url }),
            setBounds: (id, bounds) => command('bounds', { id, bounds }),
            show: tabCommand('show'), hide: tabCommand('hide'), destroy: tabCommand('destroy'),
            back: tabCommand('back'), forward: tabCommand('forward'), reload: tabCommand('reload'),
            setOcclusion: occluded => command('occlusion', { occluded }),
            setZoom: (id, factor) => command('zoom', { id, factor }),
            eval: (id, js) => command('eval', { id, js }),
            evaluate: (id, js) => api.command('eval', { id, js, scope: owner }) as Promise<Record<string, unknown>>,
            screenshot: async id => String(await api.command('screenshot', { id, scope: owner })),
            clearData: id => command('clear-data', { id }),
            clearCache: id => command('clear-cache', { id }),
            onStateChanged: async callback => api.onState(state => { if (state.scope === owner) callback(state); }),
            onOpenTab: async callback => api.onOpen(event => { if (event.scope === owner) callback(event.url); }),
        };
    }
    // Electron's Tauri compatibility shim does not implement native child webviews.
    if (runtime.__LINGO_ELECTRON_NATIVE_SHELL__ || runtime.__LINGO_SIDECAR__ || !workspaceBrowserBridge.native) return null;
    return workspaceBrowserBridge.scoped(owner);
}
