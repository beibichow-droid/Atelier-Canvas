/**
 * 性能面板（P 键）显示偏好
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';

export type PerformancePanelMode = 'off' | 'full';

const MODE_EVENT = 'performancePanelModeChanged';

function readMode(): PerformancePanelMode {
    if (typeof localStorage === 'undefined') return 'off';
    try {
        const v = localStorage.getItem(STORAGE_KEYS.PERFORMANCE_PANEL_MODE);
        // 旧版 compact 状态条已移除，迁移为关闭
        if (v === 'compact') return 'off';
        if (v === 'full') return 'full';
    } catch {
        /* ignore */
    }
    return 'off';
}

let cachedMode: PerformancePanelMode | null = null;

export function getPerformancePanelMode(): PerformancePanelMode {
    if (cachedMode == null) cachedMode = readMode();
    return cachedMode;
}

export function setPerformancePanelMode(mode: PerformancePanelMode): void {
    cachedMode = mode;
    if (typeof localStorage !== 'undefined') {
        try {
            if (mode === 'off') {
                localStorage.removeItem(STORAGE_KEYS.PERFORMANCE_PANEL_MODE);
            } else {
                localStorage.setItem(STORAGE_KEYS.PERFORMANCE_PANEL_MODE, mode);
            }
        } catch {
            /* ignore */
        }
    }
    window.dispatchEvent(new CustomEvent(MODE_EVENT));
}

export function subscribePerformancePanelMode(listener: (mode: PerformancePanelMode) => void): () => void {
    const handler = () => listener(getPerformancePanelMode());
    window.addEventListener(MODE_EVENT, handler);
    listener(getPerformancePanelMode());
    return () => window.removeEventListener(MODE_EVENT, handler);
}

export function closePerformancePanel(): void {
    setPerformancePanelMode('off');
}

/** 启动时清除旧版 compact 持久化 */
export function migrateLegacyCompactPerformancePanel(): void {
    if (typeof localStorage === 'undefined') return;
    try {
        if (localStorage.getItem(STORAGE_KEYS.PERFORMANCE_PANEL_MODE) === 'compact') {
            localStorage.removeItem(STORAGE_KEYS.PERFORMANCE_PANEL_MODE);
            cachedMode = 'off';
        }
    } catch {
        /* ignore */
    }
}

const LEGACY_CANVAS_MEDIA_TILE_STORAGE_KEYS = [
    STORAGE_KEYS.CANVAS_MEDIA_TILES,
    STORAGE_KEYS.CANVAS_MEDIA_TILE_BACKEND,
    STORAGE_KEYS.CANVAS_UNIFIED_GL,
    STORAGE_KEYS.CANVAS_COMPOSITOR,
    STORAGE_KEYS.CANVAS_VIDEO_TILE_FRAMES,
] as const;

const LEGACY_RENDER_BUDGET_STORAGE_KEYS = [
    'qiaodoumayi_force_canvas_2k_render',
    'qiaodoumayi_canvas_render_budget',
    'qiaodoumayi_performance_render_scale_hud',
] as const;

/** 启动时清除已下线的 Phase2/3 媒体瓦片调试偏好 */
export function migrateCanvasMediaTileDebugPrefs(): void {
    if (typeof localStorage === 'undefined') return;
    try {
        for (const key of LEGACY_CANVAS_MEDIA_TILE_STORAGE_KEYS) {
            localStorage.removeItem(key);
        }
        for (const key of LEGACY_RENDER_BUDGET_STORAGE_KEYS) {
            localStorage.removeItem(key);
        }
    } catch {
        /* ignore */
    }
}
