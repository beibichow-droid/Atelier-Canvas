/**
 * 顶栏「日志」开合状态（模块级 store）
 *
 * 与设置/存储一样：不经由 App 的 useState，避免整棵画布树随开合重渲染。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let consoleOpen = false;
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getConsolePanelOpen(): boolean {
    return consoleOpen;
}

export function setConsolePanelOpen(next: boolean | ((prev: boolean) => boolean)): void {
    const value = typeof next === 'function' ? next(consoleOpen) : next;
    if (value === consoleOpen) return;
    consoleOpen = value;
    emit();
}

export function openConsolePanel(): void {
    setConsolePanelOpen(true);
}

export function closeConsolePanel(): void {
    setConsolePanelOpen(false);
}

export function toggleConsolePanel(): void {
    setConsolePanelOpen((prev) => !prev);
}

/** 仅订阅控制台开合；挂在 AppModalStack 等轻量子树，勿在 App 根调用 */
export function useConsolePanelOpen(): boolean {
    return useSyncExternalStore(subscribe, getConsolePanelOpen, getConsolePanelOpen);
}
