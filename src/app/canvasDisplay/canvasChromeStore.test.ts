import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../config/nodeDefaults';
import { CANVAS_BG_COLOR_DEFAULT_DARK, CANVAS_BG_COLOR_DEFAULT_LIGHT } from '../../constants/canvasBackground';
import { notifyCanvasChromeChanged, readCanvasChrome } from './canvasChromeStore';
import { DEFAULT_STUDIO_SIDEBAR_THEME, setStudioSidebarTheme } from '../studioShell/studioSidebarTheme';
import { STUDIO_DESIGN_THEMES, type StudioDesignThemeId } from '../studioShell/studioDesignThemes';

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

describe('canvasChromeStore', () => {
    beforeEach(() => {
        installMemoryStorage();
        notifyCanvasChromeChanged();
    });

    afterEach(() => {
        setStudioSidebarTheme(DEFAULT_STUDIO_SIDEBAR_THEME);
        vi.unstubAllGlobals();
    });

    it('uses the dark canvas background by default', () => {
        expect(readCanvasChrome()).toEqual({
            theme: 'dark',
            isDark: true,
            background: CANVAS_BG_COLOR_DEFAULT_DARK,
        });
    });

    it('syncs home workspace color with the light canvas background, including custom hex', () => {
        localStorage.setItem(STORAGE_KEYS.THEME, JSON.stringify('dark'));
        setStudioSidebarTheme('light');
        localStorage.setItem(STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT, JSON.stringify('#dfdfdf'));
        expect(readCanvasChrome().background).toBe(CANVAS_BG_COLOR_DEFAULT_LIGHT);
        localStorage.setItem(STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT, JSON.stringify('#f4e4d4'));
        expect(readCanvasChrome()).toEqual({
            theme: 'light',
            isDark: false,
            background: '#f4e4d4',
        });
    });

    it('uses the global dark mode even when the old canvas preference is light', () => {
        localStorage.setItem(STORAGE_KEYS.THEME, JSON.stringify('light'));
        setStudioSidebarTheme('dark');
        expect(readCanvasChrome()).toEqual({ theme: 'dark', isDark: true, background: CANVAS_BG_COLOR_DEFAULT_DARK });
    });

    it.each([['#dbeafe', 'light'], ['#1e293b', 'dark']] as const)('shares the custom base color %s with the canvas', (customColor, theme) => {
        setStudioSidebarTheme({ mode: 'custom', customColor });
        expect(readCanvasChrome()).toEqual({ theme, isDark: theme === 'dark', background: customColor });
    });

    it.each(Object.keys(STUDIO_DESIGN_THEMES) as StudioDesignThemeId[])('temporarily applies %s without overwriting saved canvas colors or mode', mode => {
        localStorage.setItem(STORAGE_KEYS.THEME, JSON.stringify('dark'));
        localStorage.setItem(STORAGE_KEYS.CANVAS_BG_COLOR_DARK, JSON.stringify('#24364a'));
        localStorage.setItem(STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT, JSON.stringify('#deeabc'));
        setStudioSidebarTheme(mode);
        const preset = STUDIO_DESIGN_THEMES[mode];
        expect(readCanvasChrome()).toEqual({ theme: preset.tone, isDark: preset.tone === 'dark', background: preset.background });
        expect(localStorage.getItem(STORAGE_KEYS.THEME)).toBe('"dark"');
        expect(localStorage.getItem(STORAGE_KEYS.CANVAS_BG_COLOR_LIGHT)).toBe('"#deeabc"');
        setStudioSidebarTheme('dark');
        expect(readCanvasChrome()).toEqual({ theme: 'dark', isDark: true, background: '#24364a' });
    });
});
