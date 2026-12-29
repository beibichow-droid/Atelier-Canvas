import type { Theme } from '../types';

type ThemeHostWindow = Pick<Window, 'location'> & {
    __TAURI_INTERNALS__?: unknown;
    __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
    __LINGO_SIDECAR__?: unknown;
};

/** 深色侧栏 / .sketch-toolbar-dark */
export const TITLEBAR_BACKGROUND_DARK = '#212121';
/** 浅色侧栏 / .sketch-toolbar */
export const TITLEBAR_BACKGROUND_LIGHT = '#ffffff';
export const TITLEBAR_HEIGHT_PX = 32;

export function toNativeWindowTheme(theme: Theme): 'dark' | 'light' {
    return theme === 'light' ? 'light' : 'dark';
}

export function toTitlebarBackground(theme: Theme): string {
    return theme === 'light' ? TITLEBAR_BACKGROUND_LIGHT : TITLEBAR_BACKGROUND_DARK;
}

/** Real Tauri window chrome only. Electron native shell shares some Tauri flags but not this title bar. */
export function canSyncNativeWindowTheme(win?: ThemeHostWindow | null): boolean {
    if (!win) return false;
    if ('__TAURI__' in win) return true;
    if (win.location?.protocol === 'tauri:') return true;
    const internals = win.__TAURI_INTERNALS__ as { invoke?: unknown } | undefined;
    if (!internals?.invoke) return false;
    if (win.__LINGO_ELECTRON_NATIVE_SHELL__ && !win.__LINGO_SIDECAR__) return false;
    return true;
}

let themeSwitchReleaseHandle: number | null = null;

export function applyDocumentColorScheme(theme: Theme, root: HTMLElement, body?: HTMLElement | null): void {
    const isDark = theme !== 'light';
    const win = typeof window !== 'undefined' ? window : null;

    // 切换瞬间抑制全局 transition/animation：避免画布上成百个节点同时跑颜色渐变造成掉帧卡顿。
    const canAnimate = win && typeof root.classList.contains === 'function';
    const alreadyThemed = canAnimate && (root.classList.contains('theme-dark') || root.classList.contains('theme-light'));
    if (canAnimate && alreadyThemed) {
        root.classList.add('theme-switching');
        if (themeSwitchReleaseHandle !== null) win.cancelAnimationFrame(themeSwitchReleaseHandle);
        // 颜色类切换生效后，下一帧再移除抑制类，恢复正常过渡。
        themeSwitchReleaseHandle = win.requestAnimationFrame(() => {
            themeSwitchReleaseHandle = win.requestAnimationFrame(() => {
                root.classList.remove('theme-switching');
                themeSwitchReleaseHandle = null;
            });
        });
    }

    root.classList.toggle('theme-dark', isDark);
    root.classList.toggle('theme-light', !isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    if (body) body.style.backgroundColor = isDark ? '#09090b' : '#f4f4f5';
}

export async function syncNativeWindowTheme(theme: Theme): Promise<boolean> {
    if (typeof window === 'undefined' || !canSyncNativeWindowTheme(window)) {
        return false;
    }
    try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().setTheme(toNativeWindowTheme(theme));
        return true;
    } catch {
        return false;
    }
}
