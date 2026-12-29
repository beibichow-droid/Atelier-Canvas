import { useMemo } from 'react';
import { resolveStudioSidebarSurface, studioSidebarTone, studioSurfaceLuminance, useStudioSidebarTheme, type StudioSidebarTheme } from './studioSidebarTheme';
import { studioDesignTheme } from './studioDesignThemes';

function mix(base: string, ink: string, amount: number): string {
    return '#' + [1, 3, 5].map(index => Math.round(
        parseInt(base.slice(index, index + 2), 16) * (1 - amount) + parseInt(ink.slice(index, index + 2), 16) * amount,
    ).toString(16).padStart(2, '0')).join('');
}

function contrast(a: string, b: string): number {
    const x = studioSurfaceLuminance(a), y = studioSurfaceLuminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function studioContentTheme(theme: StudioSidebarTheme) {
    const preset = studioDesignTheme(theme.mode);
    if (preset) {
        const chatBackground = mix(preset.background, '#000000', preset.tone === 'dark' ? 0.22 : 0.06);
        // Calculated once per theme change, including secondary text on the deeper chat surface.
        const readable = (color: string) => {
            while (contrast(color, chatBackground) < 4.5) color = mix(color, preset.ink, 0.1);
            return color;
        };
        return {
            isDark: preset.tone === 'dark',
            vars: {
                '--studio-content-bg': preset.background,
                '--studio-content-surface': preset.surface,
                '--studio-content-raised': preset.raised,
                '--studio-chat-bg': chatBackground,
                '--studio-content-text-1': preset.ink,
                '--studio-content-text-2': readable(preset.secondary),
                '--studio-content-text-3': readable(preset.muted),
                '--studio-content-text-4': readable(preset.muted),
                '--studio-content-error': readable(preset.error),
                '--studio-content-success': readable(preset.success),
                '--studio-content-warning': readable(preset.warning),
                '--studio-content-border': preset.border,
                '--studio-content-border-strong': preset.borderStrong,
                '--studio-content-hover': preset.hover,
                '--studio-content-scheme': preset.tone,
                '--studio-design-accent': preset.accent,
                '--studio-design-on-accent': preset.onAccent,
                '--studio-design-decoration': preset.decoration,
                '--studio-design-heading': preset.heading,
                '--studio-design-radius': `${preset.radius}px`,
            },
        };
    }
    const base = resolveStudioSidebarSurface(theme);
    const isDark = studioSidebarTone(base) === 'dark';
    const isDefault = theme.mode === 'dark';
    const ink = isDark ? '#fafafa' : '#171717';
    let surface = isDefault ? '#1d1d1d' : mix(base, '#ffffff', isDark ? 0.08 : 0.48);
    // Saturated and middle-tone custom colors need room for readable secondary text.
    while (isDark && studioSurfaceLuminance(surface) > 0.12) surface = mix(surface, '#000000', 0.05);
    const background = isDefault ? '#000000' : isDark ? mix(surface, '#000000', 0.24) : mix(mix(base, '#ffffff', 0.18), '#171717', 0.04);
    const raised = isDefault ? '#232329' : isDark ? mix(surface, '#ffffff', 0.04) : mix(base, '#ffffff', 0.66);
    const readable = (amount: number, tint = background) => {
        let color = mix(tint, ink, amount);
        while (amount < 1 && [background, surface, raised].some(bg => contrast(color, bg) < 4.5)) {
            amount = Math.min(1, amount + 0.02);
            color = mix(tint, ink, amount);
        }
        return color;
    };
    return {
        isDark,
        vars: {
            '--studio-content-bg': background,
            '--studio-content-surface': surface,
            '--studio-content-raised': raised,
            '--studio-content-text-1': ink,
            '--studio-content-text-2': readable(0.78),
            '--studio-content-text-3': readable(0.6),
            '--studio-content-text-4': readable(0.54),
            '--studio-content-error': readable(0, '#e46b65'),
            '--studio-content-success': readable(0, '#49a87a'),
            '--studio-content-warning': readable(0, '#b28a42'),
            '--studio-content-border': isDefault ? '#ffffff14' : mix(surface, ink, 0.16),
            '--studio-content-border-strong': isDefault ? '#ffffff24' : mix(surface, ink, 0.28),
            '--studio-content-hover': isDefault ? '#ffffff0f' : mix(surface, ink, 0.06),
            '--studio-content-scheme': isDark ? 'dark' : 'light',
        },
    };
}

export function useStudioContentTheme() {
    const theme = useStudioSidebarTheme();
    return useMemo(() => studioContentTheme(theme), [theme]);
}
