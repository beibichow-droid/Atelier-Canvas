import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_DESIGN_THEMES, type StudioDesignThemeId } from './studioDesignThemes';
import {
    DEFAULT_STUDIO_SIDEBAR_THEME,
    STUDIO_SIDEBAR_BG_DARK,
    STUDIO_SIDEBAR_BG_LIGHT,
    STUDIO_SIDEBAR_CUSTOM_DEFAULT,
    STUDIO_SIDEBAR_THEME_KEY,
    getStudioSidebarTheme,
    normalizeSidebarHex,
    parseStudioSidebarTheme,
    resolveStudioSidebarSurface,
    setStudioSidebarCustomColor,
    setStudioSidebarTheme,
    setStudioSidebarThemeMode,
    studioSidebarCssVars,
    studioSidebarTone,
} from './studioSidebarTheme';

function installMemoryStorage() {
    const mem: Record<string, string> = {};
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => mem[key] ?? null,
        setItem: (key: string, value: string) => {
            mem[key] = String(value);
        },
        removeItem: (key: string) => {
            delete mem[key];
        },
    });
    return mem;
}

describe('studioSidebarTheme', () => {
    let mem: Record<string, string>;

    beforeEach(() => {
        mem = installMemoryStorage();
        setStudioSidebarTheme(DEFAULT_STUDIO_SIDEBAR_THEME);
    });

    afterEach(() => {
        setStudioSidebarTheme(DEFAULT_STUDIO_SIDEBAR_THEME);
        vi.unstubAllGlobals();
    });

    it('normalizes 3-digit and 6-digit hex colors', () => {
        expect(normalizeSidebarHex('#fff')).toBe('#ffffff');
        expect(normalizeSidebarHex(' #2F3A4A ')).toBe('#2f3a4a');
        expect(normalizeSidebarHex('red')).toBeNull();
    });

    it('parses stored themes and falls back to the current dark sidebar', () => {
        expect(parseStudioSidebarTheme(null)).toEqual(DEFAULT_STUDIO_SIDEBAR_THEME);
        expect(parseStudioSidebarTheme('light')).toEqual({ ...DEFAULT_STUDIO_SIDEBAR_THEME, mode: 'light' });
        expect(parseStudioSidebarTheme({ mode: 'custom', customColor: '#ABC' })).toEqual({
            mode: 'custom',
            customColor: '#aabbcc',
        });
        expect(parseStudioSidebarTheme({ mode: 'custom', customColor: 'nope' }).customColor).toBe(STUDIO_SIDEBAR_CUSTOM_DEFAULT);
    });

    it('resolves light as pure white and dark as the current sidebar color', () => {
        expect(resolveStudioSidebarSurface({ mode: 'dark', customColor: '#123456' })).toBe(STUDIO_SIDEBAR_BG_DARK);
        expect(resolveStudioSidebarSurface({ mode: 'light', customColor: '#123456' })).toBe(STUDIO_SIDEBAR_BG_LIGHT);
        expect(resolveStudioSidebarSurface({ mode: 'custom', customColor: '#4b5563' })).toBe('#4b5563');
    });

    it('picks light or dark ink from the sidebar surface only', () => {
        expect(studioSidebarTone(STUDIO_SIDEBAR_BG_DARK)).toBe('dark');
        expect(studioSidebarTone(STUDIO_SIDEBAR_BG_LIGHT)).toBe('light');
        expect(studioSidebarTone('#f8fafc')).toBe('light');
        expect(studioSidebarTone('#0f172a')).toBe('dark');
    });

    it('scopes css variables to the sidebar surface', () => {
        expect(studioSidebarCssVars({ mode: 'light', customColor: '#123456' })['--studio-sidebar-surface']).toBe('#ffffff');
        expect(studioSidebarCssVars({ mode: 'dark', customColor: '#123456' })['--studio-text-1']).toBe('#ffffff');
        expect(studioSidebarCssVars({ mode: 'light', customColor: '#123456' })['--studio-text-1']).toBe('#171717');
        expect(studioSidebarCssVars({ mode: 'custom', customColor: '#e2e8f0' })['--studio-shell-bg']).toBe('#e2e8f0');
    });

    it('persists mode and custom color without touching the canvas theme key', () => {
        setStudioSidebarThemeMode('light');
        expect(getStudioSidebarTheme().mode).toBe('light');
        setStudioSidebarCustomColor('#cbd5e1');
        expect(getStudioSidebarTheme()).toEqual({ mode: 'custom', customColor: '#cbd5e1' });
        expect(JSON.parse(mem[STUDIO_SIDEBAR_THEME_KEY] || '{}')).toEqual({
            mode: 'custom',
            customColor: '#cbd5e1',
        });
        expect(STUDIO_SIDEBAR_THEME_KEY).not.toBe('qiaodoumayi_theme');
    });

    it.each(Object.keys(STUDIO_DESIGN_THEMES) as StudioDesignThemeId[])('persists %s and keeps the previous custom color', mode => {
        setStudioSidebarCustomColor('#617c68');
        setStudioSidebarThemeMode(mode);
        expect(parseStudioSidebarTheme(JSON.parse(mem[STUDIO_SIDEBAR_THEME_KEY]))).toEqual({ mode, customColor: '#617c68' });
        expect(parseStudioSidebarTheme(mode).mode).toBe(mode);
        expect(studioSidebarTone(resolveStudioSidebarSurface())).toBe(STUDIO_DESIGN_THEMES[mode].tone);
        setStudioSidebarThemeMode('custom');
        expect(resolveStudioSidebarSurface()).toBe('#617c68');
    });
});
