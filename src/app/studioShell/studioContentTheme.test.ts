import { describe, expect, it } from 'vitest';
import { studioContentTheme } from './studioContentTheme';
import { studioSidebarTone, studioSurfaceLuminance } from './studioSidebarTheme';
import { STUDIO_DESIGN_THEMES, type StudioDesignThemeId } from './studioDesignThemes';
import { CREATOR_THEMES } from './studioCreatorTheme';

describe('Studio content palette', () => {
    it('covers the same 50 archive styles, keeping paper as the existing urban-sketch choice', () => {
        const globalStyles = Object.keys(STUDIO_DESIGN_THEMES).map(id => id === 'paper' ? 'urban-sketch' : id).sort();
        expect(globalStyles).toHaveLength(50);
        expect(globalStyles).toEqual(CREATOR_THEMES.map(theme => theme.id).sort());
    });
    it.each(Object.keys(STUDIO_DESIGN_THEMES) as StudioDesignThemeId[])('keeps %s text and semantic states readable on all surfaces', mode => {
        const { vars } = studioContentTheme({ mode, customColor: '#000000' });
        const chatBackground = vars['--studio-chat-bg']!;
        expect(studioSurfaceLuminance(chatBackground)).toBeLessThan(studioSurfaceLuminance(vars['--studio-content-bg']));
        for (const text of ['--studio-content-text-1', '--studio-content-text-2', '--studio-content-text-3', '--studio-content-text-4', '--studio-content-error', '--studio-content-success', '--studio-content-warning'] as const) {
            for (const bg of [vars['--studio-content-bg'], vars['--studio-content-surface'], vars['--studio-content-raised'], chatBackground]) {
                const a = studioSurfaceLuminance(vars[text]), b = studioSurfaceLuminance(bg);
                expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
            }
        }
        const preset = STUDIO_DESIGN_THEMES[mode];
        const a = studioSurfaceLuminance(preset.accent), b = studioSurfaceLuminance(preset.onAccent);
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
    });
    it('preserves the original dark background and composer before customization', () => {
        const { vars } = studioContentTheme({ mode: 'dark', customColor: '#dbeafe' });
        expect(vars['--studio-content-bg']).toBe('#000000');
        expect(vars['--studio-content-surface']).toBe('#1d1d1d');
        expect(vars['--studio-content-raised']).toBe('#232329');
    });

    it.each(['#191919', '#ffffff', '#1e293b', '#dbeafe', '#f1e5d0', '#777777', '#808080', '#ff8800', '#ff0000', '#008080', '#000000'])('keeps text readable on every surface for %s', customColor => {
        const { vars } = studioContentTheme({ mode: 'custom', customColor });
        const backgrounds = [vars['--studio-content-bg'], vars['--studio-content-surface'], vars['--studio-content-raised']];
        expect(new Set(backgrounds).size).toBeGreaterThan(1);
        for (const text of ['--studio-content-text-1', '--studio-content-text-2', '--studio-content-text-3', '--studio-content-text-4', '--studio-content-error', '--studio-content-success', '--studio-content-warning'] as const) {
            for (const bg of backgrounds) {
                const a = studioSurfaceLuminance(vars[text]), b = studioSurfaceLuminance(bg);
                expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
            }
        }
    });

    it('follows the selected sidebar mode and preserves custom hue', () => {
        expect(studioContentTheme({ mode: 'light', customColor: '#000000' }).isDark).toBe(false);
        expect(studioContentTheme({ mode: 'dark', customColor: '#ffffff' }).isDark).toBe(true);
        expect(studioSidebarTone('#808080')).toBe('light');
        const { vars } = studioContentTheme({ mode: 'custom', customColor: '#1e293b' });
        for (const key of ['--studio-content-bg', '--studio-content-surface'] as const) {
            const [r, g, b] = [1, 3, 5].map(index => parseInt(vars[key].slice(index, index + 2), 16));
            expect(b).toBeGreaterThan(g);
            expect(g).toBeGreaterThan(r);
        }
    });
});
