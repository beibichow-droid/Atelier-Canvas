/**
 * 收缩态左侧工具栏钉住的工具（5–8 个）
 * 本地：localStorage；资源缓存根目录：Toolbar sidebar pins.json
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';
import { TOOLBAR_OVERFLOW_ENTRIES } from './toolbarOverflowOrder';

export const TOOLBAR_SIDEBAR_PINS_CHANGED_EVENT = 'qiaodoumayi-toolbar-sidebar-pins-changed';

export const SIDEBAR_PIN_MIN = 5;
export const SIDEBAR_PIN_MAX = 8;

export const SIDEBAR_ONLY_ENTRIES: { key: string; label: string }[] = [
    { key: 'text', label: '文本工具' },
    { key: 'doodle', label: '涂鸦画笔' },
    { key: 'history', label: '生成历史' },
    { key: 'pose-library', label: '本地资料查阅' },
    { key: 'project-panel', label: '项目管理' },
];

export const SIDEBAR_PIN_ENTRIES: { key: string; label: string }[] = [
    ...SIDEBAR_ONLY_ENTRIES,
    ...TOOLBAR_OVERFLOW_ENTRIES.filter((entry) => !SIDEBAR_ONLY_ENTRIES.some((item) => item.key === entry.key)),
];

export const DEFAULT_SIDEBAR_PINNED_KEYS: readonly string[] = [
    'text',
    'doodle',
    'history',
    'pose-library',
    'project-panel',
    'image-fusion',
];

const ALLOWED = new Set(SIDEBAR_PIN_ENTRIES.map((entry) => entry.key));

export interface ToolbarSidebarPinsFileV1 {
    version: 1;
    pinnedKeys: string[];
    updatedAt?: string;
}

function parseStoredPinnedKeys(raw: string | null): string[] | null {
    if (raw == null || raw === '') return null;
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
            return parsed as string[];
        }
        if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { pinnedKeys?: unknown }).pinnedKeys)) {
            const arr = (parsed as { pinnedKeys: unknown[] }).pinnedKeys;
            if (arr.every((item) => typeof item === 'string')) return arr as string[];
        }
    } catch {
        /* ignore */
    }
    return null;
}

export function normalizeSidebarPinnedKeys(raw: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const key of raw ?? []) {
        if (ALLOWED.has(key) && !seen.has(key)) {
            seen.add(key);
            out.push(key);
        }
        if (out.length >= SIDEBAR_PIN_MAX) break;
    }
    for (const key of DEFAULT_SIDEBAR_PINNED_KEYS) {
        if (out.length >= SIDEBAR_PIN_MIN) break;
        if (!seen.has(key) && ALLOWED.has(key)) {
            seen.add(key);
            out.push(key);
        }
    }
    for (const entry of SIDEBAR_PIN_ENTRIES) {
        if (out.length >= SIDEBAR_PIN_MIN) break;
        if (!seen.has(entry.key)) {
            seen.add(entry.key);
            out.push(entry.key);
        }
    }
    return out.slice(0, SIDEBAR_PIN_MAX);
}

export function sidebarPinCountValid(keys: string[]): boolean {
    return keys.length >= SIDEBAR_PIN_MIN && keys.length <= SIDEBAR_PIN_MAX;
}

export function loadToolbarSidebarPinsFromLocalStorage(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.LEFT_TOOLBAR_SIDEBAR_PINS);
        return normalizeSidebarPinnedKeys(parseStoredPinnedKeys(raw));
    } catch {
        return normalizeSidebarPinnedKeys([...DEFAULT_SIDEBAR_PINNED_KEYS]);
    }
}

export async function loadToolbarSidebarPinsFromCacheDirectory(): Promise<string[] | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const disk = await localCacheManager.loadToolbarSidebarPins();
    if (!disk?.pinnedKeys?.length) return null;
    return normalizeSidebarPinnedKeys(disk.pinnedKeys);
}

export async function saveToolbarSidebarPinsToStorage(pinnedKeys: string[]): Promise<string[]> {
    const normalized = normalizeSidebarPinnedKeys(pinnedKeys);
    const payload: ToolbarSidebarPinsFileV1 = {
        version: 1,
        pinnedKeys: normalized,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(STORAGE_KEYS.LEFT_TOOLBAR_SIDEBAR_PINS, JSON.stringify(payload, null, 0));
    } catch (error) {
        console.warn('[toolbarSidebarPins] localStorage save failed', error);
    }
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.saveToolbarSidebarPins(payload);
    window.dispatchEvent(
        new CustomEvent(TOOLBAR_SIDEBAR_PINS_CHANGED_EVENT, { detail: { pinnedKeys: normalized } }),
    );
    return normalized;
}
