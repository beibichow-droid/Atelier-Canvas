/**
 * 生成历史侧栏开合状态（模块级 store）
 *
 * 目的：点击「生成历史」时不经由 App / useModals 的 useState，避免整棵画布树随开合重渲染；
 * 同时同步 DOM data，让左侧工具栏让位不依赖 React 布局重算。
 * 关闭时仍走既有「冷索引」轻量逻辑，不常驻完整历史条目。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let historyPanelOpen = false;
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

/** 同步侧栏让位：开合立刻写到 documentElement，不经 App re-render */
export function syncHistoryPanelLayoutDom(open: boolean = historyPanelOpen): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (open) {
        root.dataset.historyPanelOpen = 'true';
        delete root.dataset.historyToolbarSnap;
        return;
    }
    // 关闭：先禁用侧栏工具栏 left 过渡，再撤让位，避免 300ms 滑回
    root.dataset.historyToolbarSnap = 'true';
    delete root.dataset.historyPanelOpen;
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            delete root.dataset.historyToolbarSnap;
        });
    });
}

export function getIsHistoryOpen(): boolean {
    return historyPanelOpen;
}

export function setHistoryOpen(next: boolean | ((prev: boolean) => boolean)): void {
    const value = typeof next === 'function' ? next(historyPanelOpen) : next;
    if (value === historyPanelOpen) return;
    historyPanelOpen = value;
    if (value) {
        // 打开即灌历史热窗口：宽限期内不做 session reclaim
        void import('./panelHydrateGrace').then(({ markPanelHydrateGrace, PANEL_OPEN_GRACE_MS }) => {
            markPanelHydrateGrace(PANEL_OPEN_GRACE_MS);
        }).catch(() => {});
    } else {
        // 关闭后立刻回画布：禁止清 NodePool / 阻塞 GC，否则拖动掉帧
        void import('./panelHydrateGrace').then(({ markPanelHydrateGrace, PANEL_CLOSE_GRACE_MS }) => {
            markPanelHydrateGrace(PANEL_CLOSE_GRACE_MS);
        }).catch(() => {});
    }
    // 先写 DOM，再 notify React：首帧侧栏壳 / 工具栏让位可与 paint 对齐
    syncHistoryPanelLayoutDom(value);
    emit();
}

export function openHistoryPanel(): void {
    setHistoryOpen(true);
}

export function closeHistoryPanel(): void {
    setHistoryOpen(false);
}

export function toggleHistoryPanel(): void {
    setHistoryOpen((prev) => !prev);
}

export function subscribeIsHistoryOpen(listener: Listener): () => void {
    return subscribe(listener);
}

/** 仅订阅生成历史开合；挂在 HistoryPanelHost / LeftToolbar / TopNavbar 等轻量子树，勿在 App 根调用 */
export function useIsHistoryOpen(): boolean {
    return useSyncExternalStore(subscribe, getIsHistoryOpen, getIsHistoryOpen);
}
