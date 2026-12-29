import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { FlowImageSize } from '../../config/flowWebModels';
const tabOwners = new Map<string, string>();
let legacyHost = false;
let visibleScope = '';
const missingCommand = (error: unknown, command: string) => String(error).includes(command) && /not found|unknown|未找到|不存在|not allowed/i.test(String(error));

export type WorkspaceBrowserTabState = {
    id: string;
    url: string;
    title: string;
    status: 'loading' | 'complete' | 'error' | string;
};

export type WorkspaceBrowserBounds = {
    x: number;
    y: number;
    width: number;
    height: number;
    clipLeft?: number;
    punch?: { x: number; y: number; width: number; height: number; radius?: number } | null;
};

function commandBounds(bounds: WorkspaceBrowserBounds) {
    return {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        clipLeft: bounds.clipLeft ?? 0,
        punchX: bounds.punch?.x ?? 0,
        punchY: bounds.punch?.y ?? 0,
        punchWidth: bounds.punch?.width ?? 0,
        punchHeight: bounds.punch?.height ?? 0,
        punchRadius: bounds.punch?.radius ?? 0,
    };
}

function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && Boolean((window as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__?.invoke);
}

async function run(cmd: string, args?: Record<string, unknown>): Promise<void> {
    if (!isTauriRuntime()) return;
    const id = typeof args?.id === 'string' ? args.id : undefined;
    const scope = id ? tabOwners.get(id) : undefined;
    if (id && !scope) throw new Error('浏览器标签没有会话归属');
    await invoke(cmd, { ...args, ...(id ? { scope } : {}) });
}

export const workspaceBrowserBridge = {
    async reset() {},
    scoped(scope: string) {
        if (!scope) throw new Error('浏览器需要明确的会话归属');
        const owned = (id: string) => { if (tabOwners.get(id) !== scope) throw new Error('浏览器标签属于另一会话'); };
        const methods = Object.fromEntries(['navigate', 'setBounds', 'show', 'hide', 'destroy', 'reload', 'back', 'forward', 'setZoom', 'eval', 'evaluate', 'screenshot', 'press', 'clearData', 'clearCache'].map(name => [name, (id: string, ...args: unknown[]) => {
            if ((name === 'hide' || name === 'destroy') && !tabOwners.has(id)) return Promise.resolve();
            owned(id);
            return (workspaceBrowserBridge[name as keyof typeof workspaceBrowserBridge] as (...args: unknown[]) => unknown)(id, ...args);
        }])) as Pick<typeof workspaceBrowserBridge, 'navigate' | 'setBounds' | 'show' | 'hide' | 'destroy' | 'reload' | 'back' | 'forward' | 'setZoom' | 'eval' | 'evaluate' | 'screenshot' | 'press' | 'clearData' | 'clearCache'>;
        return { ...workspaceBrowserBridge, ...methods,
            async flowDownload(id: string, arm = false, imageSize?: FlowImageSize, video = false) {
                owned(id);
                return invoke<string | null>('workspace_browser_flow_download', { id, scope, arm, imageSize, video });
            },
            /** Poll a Flow image download as raw bytes; an empty array means it is not finished yet. */
            async flowDownloadBytes(id: string) {
                owned(id);
                const raw = await invoke<unknown>('workspace_browser_flow_download_bytes', { id, scope });
                if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
                if (raw instanceof Uint8Array) return raw;
                if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);
                throw new Error('Flow 下载返回了无法识别的数据。');
            },
            async geminiVideoDownload(id: string, arm = false) {
                owned(id);
                return invoke<string | null>('workspace_browser_gemini_video_download', { id, scope, arm });
            },
            async geminiImageDownload(id: string, arm = false) {
                owned(id);
                return invoke<string | null>('workspace_browser_gemini_image_download', { id, scope, arm });
            },
            async geminiMusicDownload(id: string, arm = false) {
                owned(id);
                return invoke<string | null>('workspace_browser_gemini_music_download', { id, scope, arm });
            },
            async show(id: string) { owned(id); visibleScope = scope; await workspaceBrowserBridge.show(id); },
            async setOcclusion(occluded: boolean) {
                // Tab discovery and visibility control can be available independently.
                try { await run('workspace_browser_set_occlusion', { scope, occluded }); }
                catch (error) {
                    if (!missingCommand(error, 'workspace_browser_set_occlusion')) throw error;
                    if (occluded) await Promise.all([...tabOwners].filter(([, owner]) => owner === scope).map(([id]) => workspaceBrowserBridge.hide(id)));
                }
            },
            async onStateChanged(cb: (state: WorkspaceBrowserTabState) => void) {
                return workspaceBrowserBridge.onStateChanged(state => { if (tabOwners.get(state.id) === scope) cb(state); });
            },
            async reset() {
                if (!isTauriRuntime()) return;
                let ids: string[];
                try { ids = await invoke<string[]>('workspace_browser_owned_tabs', { scope }); }
                catch (error) {
                    if (!missingCommand(error, 'workspace_browser_owned_tabs')) throw error;
                    legacyHost = true;
                    ids = [...tabOwners].filter(([, owner]) => owner === scope).map(([id]) => id);
                }
                // A previous host may still be disposing, or another host may be live in this scope.
                // Only native tabs with no renderer owner are orphans.
                await Promise.all(ids.filter(id => !tabOwners.has(id)).map(id => { tabOwners.set(id, scope); return workspaceBrowserBridge.destroy(id); }));
            },
            async resumeGeminiMusicTab(id: string) {
                const ids = await invoke<string[]>('workspace_browser_owned_tabs', { scope });
                if (!/^wsb-gemini-job-[a-f0-9-]{36}$/i.test(id) || !ids.includes(id)) throw new Error('原 Gemini 音乐标签页已关闭，请到 Gemini 对话下载这首音乐。');
                tabOwners.set(id, scope);
            },
            async create(id: string, url: string, bounds: WorkspaceBrowserBounds) {
                if (tabOwners.has(id) && tabOwners.get(id) !== scope) throw new Error('浏览器标签属于其他会话');
                tabOwners.set(id, scope);
                await workspaceBrowserBridge.create(id, url, bounds);
            },
            async onOpenTab(cb: (url: string) => void) {
                if (!isTauriRuntime()) return () => {};
                return listen<{ scope: string; url: string } | string>('workspace-browser-open-tab', event => {
                    if (typeof event.payload === 'string') { if (legacyHost && visibleScope === scope) cb(event.payload); }
                    else if (event.payload?.scope === scope) cb(event.payload.url);
                });
            },
        };
    },
    get native() {
        return isTauriRuntime();
    },
    async create(id: string, url: string, bounds: WorkspaceBrowserBounds) {
        await run('workspace_browser_create', { id, url, ...commandBounds(bounds) });
    },
    async navigate(id: string, url: string) {
        await run('workspace_browser_navigate', { id, url });
    },
    async setBounds(id: string, bounds: WorkspaceBrowserBounds) {
        await run('workspace_browser_set_bounds', { id, ...commandBounds(bounds) });
    },
    async show(id: string) {
        await run('workspace_browser_show', { id });
    },
    async hide(id: string) {
        await run('workspace_browser_hide', { id });
    },
    async destroy(id: string) {
        await run('workspace_browser_destroy', { id });
        tabOwners.delete(id);
    },
    async reload(id: string) {
        await run('workspace_browser_reload', { id });
    },
    async back(id: string) {
        await run('workspace_browser_back', { id });
    },
    async forward(id: string) {
        await run('workspace_browser_forward', { id });
    },
    async setZoom(id: string, factor: number) {
        await run('workspace_browser_set_zoom', { id, factor });
    },
    async eval(id: string, js: string) {
        await run('workspace_browser_eval', { id, js });
    },
    async evaluate(id: string, js: string): Promise<Record<string, unknown>> {
        if (!isTauriRuntime()) throw new Error('页面工具需要桌面浏览器');
        const scope = tabOwners.get(id);
        if (!scope) throw new Error('浏览器标签没有会话归属');
        return invoke('workspace_browser_evaluate', { id, scope, js });
    },
    async screenshot(id: string): Promise<string> {
        if (!isTauriRuntime()) return '';
        const scope = tabOwners.get(id);
        if (!scope) throw new Error('浏览器标签没有会话归属');
        return invoke<string>('workspace_browser_screenshot', { id, scope });
    },
    async press(id: string, key: string): Promise<void> {
        if (!isTauriRuntime()) throw new Error('按键工具需要桌面浏览器');
        await run('workspace_browser_press', { id, key });
    },
    async importChromeBookmarks(): Promise<Array<{ url: string; title: string }>> {
        if (!isTauriRuntime()) return [];
        return invoke('workspace_browser_import_chrome_bookmarks');
    },
    async clearData(id: string) {
        await run('workspace_browser_clear_data', { id });
    },
    async clearCache(id: string) {
        await run('workspace_browser_clear_cache', { id });
    },
    async setOcclusion(occluded: boolean) {
        await run('workspace_browser_set_occlusion', { occluded });
    },
    async onStateChanged(cb: (state: WorkspaceBrowserTabState) => void): Promise<() => void> {
        if (!isTauriRuntime()) return () => {};
        return listen<WorkspaceBrowserTabState>('workspace-browser-state', (event) => {
            if (event.payload) cb(event.payload);
        });
    },
    async onOpenTab(cb: (url: string) => void): Promise<() => void> {
        if (!isTauriRuntime()) return () => {};
        return listen<string>('workspace-browser-open-tab', (event) => {
            if (event.payload) cb(event.payload);
        });
    },
};
