/**
 * 设置 / 本地存储管理弹窗开合状态（模块级 store）
 *
 * 目的：点击顶栏「设置」时不经由 App 的 useState，避免整棵画布树随开合重渲染，
 * 造成面板弹出卡顿。存储已迁入素材管理，旧「打开存储」入口统一前往素材管理。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let settingsOpen = false;
let storageManageOpen = false;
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

export function getSettingsOpen(): boolean {
    return settingsOpen;
}

export function getStorageManageOpen(): boolean {
    return storageManageOpen;
}

export function setSettingsOpen(next: boolean | ((prev: boolean) => boolean)): void {
    const value = typeof next === 'function' ? next(settingsOpen) : next;
    if (value === settingsOpen) return;
    settingsOpen = value;
    emit();
}

export function setStorageManageOpen(next: boolean | ((prev: boolean) => boolean)): void {
    const value = typeof next === 'function' ? next(storageManageOpen) : next;
    if (value) {
        openStorageManagePanel();
        return;
    }
    if (value === storageManageOpen) return;
    storageManageOpen = value;
    emit();
}

export type SettingsPanelTabHint = 'ApiAccess' | 'Chat' | 'Image' | 'Video' | '3D' | 'Music' | 'Speech' | 'Directories' | 'Canvas' | 'Privacy' | 'Network' | 'Language';

const SETTINGS_TAB_HINTS: readonly SettingsPanelTabHint[] = ['ApiAccess', 'Chat', 'Image', 'Video', '3D', 'Music', 'Speech', 'Directories', 'Canvas', 'Privacy', 'Network', 'Language'];

export function isSettingsPanelTabHint(value: unknown): value is SettingsPanelTabHint {
    return SETTINGS_TAB_HINTS.includes(value as SettingsPanelTabHint);
}

let settingsTabHint: SettingsPanelTabHint | null = null;

export const SETTINGS_TAB_HINT_EVENT = 'qiaodoumayi-settings-tab';

export function openSettingsPanel(tab?: SettingsPanelTabHint): void {
    if (isSettingsPanelTabHint(tab)) {
        settingsTabHint = tab;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(SETTINGS_TAB_HINT_EVENT, { detail: tab }));
        }
    }
    setSettingsOpen(true);
}

export function consumeSettingsTabHint(): SettingsPanelTabHint | null {
    const next = settingsTabHint;
    settingsTabHint = null;
    return next;
}

export function openStorageManagePanel(): void {
    closeSettingsPanel();
    void import('../app/studioShell/studioShellStore').then(({ setStudioView }) => setStudioView('materials'));
}

export function closeSettingsPanel(): void {
    setSettingsOpen(false);
}

export function closeStorageManagePanel(): void {
    setStorageManageOpen(false);
}

export function closeSettingsAndStoragePanels(): void {
    let changed = false;
    if (settingsOpen) {
        settingsOpen = false;
        changed = true;
    }
    if (storageManageOpen) {
        storageManageOpen = false;
        changed = true;
    }
    if (changed) emit();
}

/** 仅订阅「设置」开合；挂在 AppModalStack 等轻量子树，勿在 App 根调用 */
export function useSettingsOpen(): boolean {
    return useSyncExternalStore(subscribe, getSettingsOpen, getSettingsOpen);
}

let settingsPanelAlive = false;
const aliveListeners = new Set<Listener>();

function subscribeAlive(listener: Listener): () => void {
    aliveListeners.add(listener);
    return () => {
        aliveListeners.delete(listener);
    };
}

/** 设置面板完成首次挂载。占位壳据此卸下，避免和正式面板叠两层。 */
export function markSettingsPanelAlive(): void {
    if (settingsPanelAlive) return;
    settingsPanelAlive = true;
    aliveListeners.forEach((listener) => listener());
}

export function useSettingsPanelAlive(): boolean {
    return useSyncExternalStore(subscribeAlive, () => settingsPanelAlive, () => settingsPanelAlive);
}

/** 仅订阅「存储」开合；挂在 AppModalStack 等轻量子树，勿在 App 根调用 */
export function useStorageManageOpen(): boolean {
    return useSyncExternalStore(subscribe, getStorageManageOpen, getStorageManageOpen);
}
