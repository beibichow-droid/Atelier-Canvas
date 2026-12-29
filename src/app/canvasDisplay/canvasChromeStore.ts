import { useSyncExternalStore } from 'react';
import { STORAGE_KEYS } from '../../config/nodeDefaults';
import { CANVAS_BG_COLOR_DEFAULT_DARK, CANVAS_BG_COLOR_DEFAULT_LIGHT } from '../../constants/canvasBackground';
import { getStudioSidebarTheme, resolveStudioSidebarSurface, studioSidebarTone, subscribeStudioSidebarTheme } from '../studioShell/studioSidebarTheme';
import { studioDesignTheme } from '../studioShell/studioDesignThemes';

export const CANVAS_CHROME_EVENT = 'qiaodoumayi-canvas-chrome';

export type CanvasChrome = {
    theme: 'dark' | 'light';
    isDark: boolean;
    background: string;
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const listeners = new Set<() => void>();

function readJson(key: string): unknown {
    try {
        const raw = localStorage.getItem(key);
        if (raw == null) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

export function normalizeCanvasHex(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim().toLowerCase();
    if (!HEX.test(raw)) return null;
    if (raw.length === 4) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
    return raw;
}

export function readCanvasChrome(): CanvasChrome {
    const sidebarTheme = getStudioSidebarTheme();
    const preset = studioDesignTheme(sidebarTheme.mode);
    if (preset) return { theme: preset.tone, isDark: preset.tone === 'dark', background: preset.background };
    const theme = studioSidebarTone(resolveStudioSidebarSurface(sidebarTheme));
    if (sidebarTheme.mode === 'custom') return { theme, isDark: theme === 'dark', background: sidebarTheme.customColor };
    const light = normalizeCanvasHex(readJson(STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT)) ?? CANVAS_BG_COLOR_DEFAULT_LIGHT;
    const dark = normalizeCanvasHex(readJson(STORAGE_KEYS.CANVAS_BG_COLOR_DARK)) ?? CANVAS_BG_COLOR_DEFAULT_DARK;
    return {
        theme,
        isDark: theme !== 'light',
        background: theme === 'light' ? light : dark,
    };
}

let snapshot: CanvasChrome = typeof window === 'undefined'
    ? { theme: 'dark', isDark: true, background: CANVAS_BG_COLOR_DEFAULT_DARK }
    : readCanvasChrome();

function refresh(): CanvasChrome {
    snapshot = readCanvasChrome();
    return snapshot;
}

export function notifyCanvasChromeChanged(): void {
    refresh();
    listeners.forEach((listener) => listener());
}

export function subscribeCanvasChrome(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getCanvasChrome(): CanvasChrome {
    return snapshot;
}

if (typeof window !== 'undefined') {
    subscribeStudioSidebarTheme(notifyCanvasChromeChanged);
    window.addEventListener('storage', (event) => {
        if (
            event.key === STORAGE_KEYS.THEME
            || event.key === STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT
            || event.key === STORAGE_KEYS.CANVAS_BG_COLOR_DARK
            || event.key === null
        ) {
            notifyCanvasChromeChanged();
        }
    });
    window.addEventListener(CANVAS_CHROME_EVENT, () => notifyCanvasChromeChanged());
}

export function useCanvasChrome(): CanvasChrome {
    return useSyncExternalStore(subscribeCanvasChrome, getCanvasChrome, () => snapshot);
}
