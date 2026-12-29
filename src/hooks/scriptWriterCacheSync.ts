/**
 * 剧本创作数据：localStorage 读写 + 推送到资源缓存 Screenwriting/（供 useScriptWriter 与 LocalCacheManager 调度共用，避免环依赖）
 */

import { localCacheManager } from './useCacheDirectory';

export const SW_STORAGE_PROJECTS = 'qiaodoumayi_script_projects';
export const SW_STORAGE_CURRENT = 'qiaodoumayi_script_current_id';
export const SW_STORAGE_STYLES = 'script_custom_styles';
/** 同页内剧本/风格写入 localStorage 后派发，供画布等轻量订阅方刷新 */
export const SCREENWRITING_UPDATED_EVENT = 'qiaodoumayi-screenwriting-updated';

export type ScreenwritingFileV1 = {
    version: 1;
    currentProjectId: string;
    projects: unknown[];
    customStyles: unknown[];
};

export function isScreenwritingFileV1(v: unknown): v is ScreenwritingFileV1 {
    if (!v || typeof v !== 'object') return false;
    const o = v as Record<string, unknown>;
    return (
        o.version === 1 &&
        typeof o.currentProjectId === 'string' &&
        Array.isArray(o.projects) &&
        Array.isArray(o.customStyles)
    );
}

/** 从 localStorage 组装与磁盘相同的快照结构 */
export function readScreenwritingFromLocalStorage(): ScreenwritingFileV1 {
    let projects: unknown[] = [];
    try {
        const raw = localStorage.getItem(SW_STORAGE_PROJECTS);
        projects = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(projects)) projects = [];
    } catch {
        projects = [];
    }

    let currentProjectId = '';
    try {
        currentProjectId = localStorage.getItem(SW_STORAGE_CURRENT) || '';
    } catch {
        currentProjectId = '';
    }

    let customStyles: unknown[] = [];
    try {
        const raw = localStorage.getItem(SW_STORAGE_STYLES);
        customStyles = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(customStyles)) customStyles = [];
    } catch {
        customStyles = [];
    }

    const firstId = (projects[0] as { id?: string } | undefined)?.id;
    if (!currentProjectId || !projects.some((p) => (p as { id?: string })?.id === currentProjectId)) {
        currentProjectId = firstId || '';
    }

    return { version: 1, currentProjectId, projects, customStyles };
}

export function writeScreenwritingToLocalStorage(data: ScreenwritingFileV1): void {
    try {
        localStorage.setItem(SW_STORAGE_PROJECTS, JSON.stringify(data.projects));
    } catch {
        /* ignore */
    }
    try {
        localStorage.setItem(SW_STORAGE_CURRENT, data.currentProjectId);
    } catch {
        /* ignore */
    }
    try {
        localStorage.setItem(SW_STORAGE_STYLES, JSON.stringify(data.customStyles));
    } catch {
        /* ignore */
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(SCREENWRITING_UPDATED_EVENT));
    }
}

/** 将当前 localStorage 中的剧本快照写入资源缓存（缓存根就绪时由 LocalCacheManager 调度） */
export async function pushScreenwritingLocalToCacheDirectory(): Promise<void> {
    if (!localCacheManager.isAvailable()) return;
    const snap = readScreenwritingFromLocalStorage();
    await localCacheManager.saveScreenwritingState(snap);
}
