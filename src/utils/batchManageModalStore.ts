/**
 * 批量素材管理弹窗开合状态（模块级 store）
 *
 * 目的：从生成历史点开「批量素材管理」时不经由 App 的 useState，
 * 避免整棵画布树随开合重渲染；画布保持挂载，仅由 App 订阅冻结视频。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let batchManageOpen = false;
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

export function getBatchManageOpen(): boolean {
    return batchManageOpen;
}

export function setBatchManageOpen(next: boolean | ((prev: boolean) => boolean)): void {
    const value = typeof next === 'function' ? next(batchManageOpen) : next;
    if (value === batchManageOpen) return;
    batchManageOpen = value;
    if (value) {
        void import('./panelHydrateGrace').then(({ markPanelHydrateGrace, PANEL_OPEN_GRACE_MS }) => {
            markPanelHydrateGrace(PANEL_OPEN_GRACE_MS);
        }).catch(() => {});
    } else {
        void import('./panelHydrateGrace').then(({ markPanelHydrateGrace, PANEL_CLOSE_GRACE_MS }) => {
            markPanelHydrateGrace(PANEL_CLOSE_GRACE_MS);
        }).catch(() => {});
    }
    emit();
}

export function openBatchManagePanel(): void {
    setBatchManageOpen(true);
}

export function closeBatchManagePanel(): void {
    setBatchManageOpen(false);
}

export function subscribeBatchManageOpen(listener: Listener): () => void {
    return subscribe(listener);
}

/** 仅订阅开合；挂在 AppModalStack 等轻量子树，勿在 App 根用 useSyncExternalStore */
export function useBatchManageOpen(): boolean {
    return useSyncExternalStore(subscribe, getBatchManageOpen, getBatchManageOpen);
}
