import { describe, expect, it } from 'vitest';
import {
    TITLEBAR_BACKGROUND_DARK,
    TITLEBAR_BACKGROUND_LIGHT,
    applyDocumentColorScheme,
    canSyncNativeWindowTheme,
    toNativeWindowTheme,
    toTitlebarBackground,
} from './windowTheme';

describe('windowTheme', () => {
    it('maps app theme to the native window theme', () => {
        expect(toNativeWindowTheme('dark')).toBe('dark');
        expect(toNativeWindowTheme('light')).toBe('light');
    });

    it('uses the sidebar chrome color for the titlebar', () => {
        expect(toTitlebarBackground('dark')).toBe(TITLEBAR_BACKGROUND_DARK);
        expect(toTitlebarBackground('light')).toBe(TITLEBAR_BACKGROUND_LIGHT);
        expect(TITLEBAR_BACKGROUND_DARK).toBe('#212121');
    });

    it('only syncs real Tauri window chrome', () => {
        expect(canSyncNativeWindowTheme(undefined)).toBe(false);
        expect(canSyncNativeWindowTheme({ location: { protocol: 'http:' } } as Window)).toBe(false);
        expect(canSyncNativeWindowTheme({
            __TAURI__: {},
            location: { protocol: 'https:' },
        } as unknown as Window)).toBe(true);
        expect(canSyncNativeWindowTheme({
            location: { protocol: 'tauri:' },
        } as unknown as Window)).toBe(true);
        expect(canSyncNativeWindowTheme({
            __TAURI_INTERNALS__: { invoke: () => undefined },
            __LINGO_ELECTRON_NATIVE_SHELL__: true,
            location: { protocol: 'https:' },
        } as unknown as Window)).toBe(false);
    });

    it('applies document classes and color-scheme for both themes', () => {
        const classes = new Set<string>();
        const root = {
            classList: {
                toggle: (name: string, force?: boolean) => {
                    if (force) classes.add(name);
                    else classes.delete(name);
                },
            },
            style: { colorScheme: '' },
        } as unknown as HTMLElement;
        const body = { style: { backgroundColor: '' } } as unknown as HTMLElement;

        applyDocumentColorScheme('dark', root, body);
        expect(classes.has('theme-dark')).toBe(true);
        expect(classes.has('theme-light')).toBe(false);
        expect(root.style.colorScheme).toBe('dark');
        expect(body.style.backgroundColor).toBe('#09090b');

        applyDocumentColorScheme('light', root, body);
        expect(classes.has('theme-dark')).toBe(false);
        expect(classes.has('theme-light')).toBe(true);
        expect(root.style.colorScheme).toBe('light');
        expect(body.style.backgroundColor).toBe('#f4f4f5');
    });
});
