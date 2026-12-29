import { useSyncExternalStore } from 'react';
import { flowProjectPath } from './flowWebGeneration';
import { geminiAccountHome } from './geminiWebChat';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';

/** 网页渠道（Flow / Gemini）在内置浏览器里的连接状态。 */
export type WebChannelStatus = { ready: boolean; label: string };
export type WebChannelId = 'flow-web' | 'gemini-web';

const SESSION_PREFIX = 'workspace-browser-session:';
const POLL_MS = 2000;

function savedTabUrls(): string[] {
    const urls: string[] = [];
    try {
        for (const key of Object.keys(localStorage)) {
            if (!key.startsWith(SESSION_PREFIX)) continue;
            try {
                const saved = JSON.parse(localStorage.getItem(key) || 'null');
                for (const tab of Array.isArray(saved?.tabs) ? saved.tabs : []) {
                    if (typeof tab?.url === 'string') urls.push(tab.url);
                }
            } catch { /* 忽略损坏的会话记录 */ }
        }
    } catch { /* localStorage 不可用 */ }
    return urls;
}

function probe(): Record<WebChannelId, WebChannelStatus> | null {
    if (!workspaceBrowserBridge.native) return null;
    const urls = savedTabUrls();
    const projects = new Set(urls.map(url => flowProjectPath(url)).filter(Boolean) as string[]);
    const accounts = new Set(urls.map(url => geminiAccountHome(url)).filter(Boolean) as string[]);
    const firstProject = [...projects][0];
    const projectId = firstProject?.split('/project/')[1]?.slice(0, 8) || '';
    return {
        'flow-web': projects.size
            ? { ready: true, label: projects.size > 1 ? `已连接 ${projects.size} 个 Flow 项目` : projectId ? `已连接 Flow 项目 (${projectId}…)` : '已连接 Flow 项目' }
            : { ready: false, label: '未连接：请在内置浏览器登录 Flow 并打开一个项目' },
        'gemini-web': accounts.size
            ? { ready: true, label: accounts.size > 1 ? `已连接 ${accounts.size} 个 Gemini 账号` : '已连接 Gemini' }
            : { ready: false, label: '未连接：请在内置浏览器登录 Gemini' },
    };
}

let snapshot = probe();
let snapshotKey = JSON.stringify(snapshot);
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function refresh() {
    const next = probe();
    const key = JSON.stringify(next);
    if (key === snapshotKey) return;
    snapshot = next;
    snapshotKey = key;
    listeners.forEach(listener => listener());
}

function onStorage(event: StorageEvent) {
    if (!event.key || event.key.startsWith(SESSION_PREFIX)) refresh();
}

/** 有订阅者（渠道菜单打开）时才轮询；关闭后停止，避免空转。 */
function subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) {
        refresh();
        timer = setInterval(refresh, POLL_MS);
        window.addEventListener('storage', onStorage);
        window.addEventListener('focus', refresh);
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        if (timer) clearInterval(timer);
        timer = null;
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('focus', refresh);
    };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => null;

/** 监视 Flow / Gemini 网页渠道连接状态；非桌面端返回 null（不显示指示灯）。 */
export function useWebChannelStatus(): Record<WebChannelId, WebChannelStatus> | null {
    return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function isWebChannelId(value: string): value is WebChannelId {
    return value === 'flow-web' || value === 'gemini-web';
}
