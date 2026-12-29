/**
 * Toast 状态（模块级 store）
 *
 * 目的：success/error/loading 不经由 App useState，避免整棵画布树随 Toast 重渲染；
 * 仅 ToastContainer 订阅列表。
 */
import { useSyncExternalStore } from 'react';
import type { ToastItem, ToastType } from '../components/UI/Toast';
import { isTitlebarDownloadAvailable, isTitlebarDownloadRunning, titlebarDownloadFinish, titlebarDownloadRemove } from '../app/download/titlebarDownloadStore';

type Listener = () => void;

const listeners = new Set<Listener>();
let toasts: ToastItem[] = [];

function emit(): void {
    listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function replaceToasts(next: ToastItem[]): void {
    toasts = next;
    emit();
}

export function getToasts(): ToastItem[] {
    return toasts;
}

const TITLEBAR_TYPES = { success: 'done', error: 'error', warning: 'warning', info: 'info' } as const;

export function addToast(toast: Omit<ToastItem, 'id'>): string {
    // 右下角的成功/失败/警告/信息提示在有自绘标题栏时也改到标题栏；loading 带进度和 id 更新，仍留在右下角
    if (toast.type !== 'loading' && showInTitlebar('toast')) {
        // 标题栏胶囊没有关闭按钮，常驻提示（duration 0）改为 8 秒后自动收起
        const duration = toast.duration === 0 ? 8000 : toast.duration ?? 4000;
        return titlebarDownloadFinish(TITLEBAR_TYPES[toast.type], toast.message, duration, toast.noticeKey ?? 'toast');
    }
    const id = `toast_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const newToast: ToastItem = {
        ...toast,
        id,
        duration: toast.duration ?? (toast.type === 'loading' ? 0 : 4000),
    };
    replaceToasts([...toasts, newToast]);
    return id;
}

export function removeToast(id: string): void {
    titlebarDownloadRemove(id);
    const next = toasts.filter((t) => t.id !== id);
    if (next.length === toasts.length) return;
    replaceToasts(next);
}

export function updateToast(id: string, updates: Partial<Omit<ToastItem, 'id'>>): void {
    let changed = false;
    const next = toasts.map((t) => {
        if (t.id !== id) return t;
        changed = true;
        return { ...t, ...updates };
    });
    if (!changed) return;
    replaceToasts(next);
}

export function toastSuccess(message: string, duration?: number): string {
    return addToast({ type: 'success' as ToastType, message, duration });
}

/** 有自绘标题栏时画布提示显示在标题栏；下载结果总是占用，其他提示在下载进行中时退回画布上方。 */
function showInTitlebar(noticeKey: string): boolean {
    return isTitlebarDownloadAvailable() && (noticeKey === 'download' || !isTitlebarDownloadRunning());
}

export function toastProjectOpenSuccess(message: string): string {
    if (showInTitlebar('project')) return titlebarDownloadFinish('done', message, 2600, 'project');
    const existing = toasts.find(toast => toast.placement === 'canvas-top' && toast.noticeKey !== 'download');
    if (existing) removeToast(existing.id);
    return addToast({ type: 'success', message, placement: 'canvas-top', noticeKey: 'project', duration: 2600 });
}

/** 画布上方居中提示，颜色沿用项目打开/保存那条。 */
export function toastCanvasNotice(
    message: string,
    options?: { type?: 'success' | 'error'; duration?: number; noticeKey?: string },
): string {
    const noticeKey = options?.noticeKey ?? 'canvas-notice';
    if (showInTitlebar(noticeKey)) {
        return titlebarDownloadFinish(options?.type === 'error' ? 'error' : 'done', message, options?.duration ?? 4000, noticeKey);
    }
    const existing = toasts.find(toast => toast.noticeKey === noticeKey);
    if (existing) removeToast(existing.id);
    return addToast({
        type: options?.type ?? 'success',
        message,
        placement: 'canvas-top',
        noticeKey,
        duration: options?.duration ?? 4000,
    });
}

export function toastError(message: string, duration?: number): string {
    return addToast({ type: 'error' as ToastType, message, duration });
}

export function toastWarning(message: string, duration?: number): string {
    return addToast({ type: 'warning' as ToastType, message, duration });
}

export function toastInfo(message: string, duration?: number): string {
    return addToast({ type: 'info' as ToastType, message, duration });
}

export function toastLoading(message: string, progress?: number): string {
    return addToast({ type: 'loading' as ToastType, message, duration: 0, progress });
}

/** 仅 ToastContainer 等轻量子树订阅；勿在 App 根调用 */
export function useToasts(): ToastItem[] {
    return useSyncExternalStore(subscribe, getToasts, getToasts);
}

/** 兼容旧 useToast：会订阅列表。画布根请改用 toastSuccess 等模块函数。 */
export function useToast() {
    const list = useToasts();
    return {
        toasts: list,
        addToast,
        removeToast,
        updateToast,
        success: toastSuccess,
        error: toastError,
        warning: toastWarning,
        info: toastInfo,
        loading: toastLoading,
    };
}
