import { useSyncExternalStore } from 'react';
import { studioDesignTheme, type StudioDesignThemeId } from './studioDesignThemes';

export type StudioSidebarThemeMode = 'dark' | 'light' | 'custom' | StudioDesignThemeId;

export type StudioSidebarTheme = {
    mode: StudioSidebarThemeMode;
    customColor: string;
};

export type StudioSidebarTone = 'dark' | 'light';

export const STUDIO_SIDEBAR_BG_DARK = '#191919';
export const STUDIO_SIDEBAR_BG_LIGHT = '#ffffff';
export const STUDIO_SIDEBAR_CUSTOM_DEFAULT = '#2f3a4a';
export const STUDIO_SIDEBAR_THEME_KEY = 'qiaodoumayi_studio_sidebar_theme';

export const DEFAULT_STUDIO_SIDEBAR_THEME: StudioSidebarTheme = {
    mode: 'dark',
    customColor: STUDIO_SIDEBAR_CUSTOM_DEFAULT,
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const isThemeMode = (value: unknown): value is StudioSidebarThemeMode =>
    typeof value === 'string' && (['dark', 'light', 'custom'].includes(value) || !!studioDesignTheme(value));

export function normalizeSidebarHex(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim().toLowerCase();
    if (!HEX.test(raw)) return null;
    if (raw.length === 4) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
    return raw;
}

export function parseStudioSidebarTheme(raw: unknown): StudioSidebarTheme {
    if (isThemeMode(raw)) {
        return { ...DEFAULT_STUDIO_SIDEBAR_THEME, mode: raw };
    }
    if (!raw || typeof raw !== 'object') return DEFAULT_STUDIO_SIDEBAR_THEME;
    const record = raw as { mode?: unknown; customColor?: unknown };
    const mode: StudioSidebarThemeMode =
        isThemeMode(record.mode) ? record.mode : 'dark';
    return {
        mode,
        customColor: normalizeSidebarHex(typeof record.customColor === 'string' ? record.customColor : '') ?? STUDIO_SIDEBAR_CUSTOM_DEFAULT,
    };
}

function readTheme(): StudioSidebarTheme {
    try {
        const raw = localStorage.getItem(STUDIO_SIDEBAR_THEME_KEY);
        if (!raw) return DEFAULT_STUDIO_SIDEBAR_THEME;
        if (isThemeMode(raw)) return parseStudioSidebarTheme(raw);
        return parseStudioSidebarTheme(JSON.parse(raw));
    } catch {
        return DEFAULT_STUDIO_SIDEBAR_THEME;
    }
}

let theme: StudioSidebarTheme = typeof window === 'undefined' ? DEFAULT_STUDIO_SIDEBAR_THEME : readTheme();
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

function persist(next: StudioSidebarTheme): void {
    try {
        localStorage.setItem(STUDIO_SIDEBAR_THEME_KEY, JSON.stringify(next));
    } catch {
        /* ignore */
    }
}

export function subscribeStudioSidebarTheme(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioSidebarTheme(): StudioSidebarTheme {
    return theme;
}

export function setStudioSidebarTheme(next: StudioSidebarTheme | StudioSidebarThemeMode): void {
    const parsed = typeof next === 'string'
        ? { ...theme, mode: next }
        : parseStudioSidebarTheme(next);
    if (parsed.mode === theme.mode && parsed.customColor === theme.customColor) return;
    theme = parsed;
    persist(theme);
    emit();
}

export function setStudioSidebarThemeMode(mode: StudioSidebarThemeMode): void {
    setStudioSidebarTheme({ ...theme, mode });
}

export function setStudioSidebarCustomColor(color: string): void {
    const customColor = normalizeSidebarHex(color);
    if (!customColor) return;
    setStudioSidebarTheme({ mode: 'custom', customColor });
}

if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key === STUDIO_SIDEBAR_THEME_KEY || event.key === null) {
            theme = readTheme();
            emit();
        }
    });
}

export function useStudioSidebarTheme(): StudioSidebarTheme {
    return useSyncExternalStore(subscribeStudioSidebarTheme, getStudioSidebarTheme, () => DEFAULT_STUDIO_SIDEBAR_THEME);
}

export function resolveStudioSidebarSurface(next: StudioSidebarTheme = theme): string {
    const preset = studioDesignTheme(next.mode);
    if (preset) return preset.shell;
    if (next.mode === 'light') return STUDIO_SIDEBAR_BG_LIGHT;
    if (next.mode === 'custom') return next.customColor;
    return STUDIO_SIDEBAR_BG_DARK;
}

export function studioSurfaceLuminance(surface: string): number {
    const hex = normalizeSidebarHex(surface);
    if (!hex) return 0;
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function studioSidebarTone(surface: string): StudioSidebarTone {
    return studioSurfaceLuminance(surface) > 0.179 ? 'light' : 'dark';
}

export function studioSidebarCssVars(next: StudioSidebarTheme = theme): Record<string, string> {
    const surface = resolveStudioSidebarSurface(next);
    const preset = studioDesignTheme(next.mode);
    if (preset) return {
        '--studio-sidebar-surface': surface, '--studio-shell-bg': surface,
        '--studio-text-1': preset.ink, '--studio-text-2': preset.secondary,
        '--studio-text-3': preset.muted, '--studio-text-4': preset.muted,
        '--studio-border': preset.border, '--studio-border-strong': preset.borderStrong,
    };
    const tone = studioSidebarTone(surface);
    if (tone === 'light') {
        return {
            '--studio-sidebar-surface': surface,
            '--studio-shell-bg': surface,
            '--studio-text-1': '#171717',
            '--studio-text-2': 'rgba(23, 23, 23, 0.74)',
            '--studio-text-3': 'rgba(23, 23, 23, 0.5)',
            '--studio-text-4': 'rgba(23, 23, 23, 0.34)',
            '--studio-border': 'rgba(23, 23, 23, 0.08)',
            '--studio-border-strong': 'rgba(23, 23, 23, 0.14)',
        };
    }
    return {
        '--studio-sidebar-surface': surface,
        '--studio-shell-bg': surface,
        '--studio-text-1': '#ffffff',
        '--studio-text-2': 'rgba(255, 255, 255, 0.74)',
        '--studio-text-3': 'rgba(255, 255, 255, 0.5)',
        '--studio-text-4': 'rgba(255, 255, 255, 0.32)',
        '--studio-border': 'rgba(255, 255, 255, 0.08)',
        '--studio-border-strong': 'rgba(255, 255, 255, 0.14)',
    };
}
