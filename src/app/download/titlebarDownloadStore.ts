/**
 * 标题栏状态（模块级 store）：下载进度，以及原先在画布上方弹出的提示（项目打开/保存、下载结果等）。
 *
 * 只有 TitlebarDownloadStatus 订阅；进度和提示更新不会让画布树重渲染。
 */
import { useSyncExternalStore } from 'react';

export type TitlebarNoticeType = 'done' | 'error' | 'warning' | 'info';

export type TitlebarDownloadState =
    | { phase: 'idle' }
    | { phase: 'running'; id: string; message: string; progress: number; noticeKey: string; cancellable: boolean; detail?: string }
    | { phase: TitlebarNoticeType; id: string; message: string; detail?: string; noticeKey: string };

const listeners = new Set<() => void>();
let state: TitlebarDownloadState = { phase: 'idle' };
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
let finishedAt = 0;

function set(next: TitlebarDownloadState): void {
    clearTimeout(hideTimer);
    state = next;
    listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** 自绘标题栏已挂载（DesktopTitlebar 写入 data-desktop-titlebar）。 */
export function isTitlebarDownloadAvailable(): boolean {
    return typeof document !== 'undefined' && document.documentElement.dataset.desktopTitlebar === 'true';
}

/** 下载进行中时，其他提示不抢占标题栏，避免进度被盖掉。 */
export function isTitlebarDownloadRunning(): boolean {
    return state.phase === 'running' && state.noticeKey === 'download';
}

export function getTitlebarDownload(): TitlebarDownloadState {
    return state;
}

export function titlebarDownloadStart(message: string, progress = 0): string {
    const id = `titlebar_download_${++seq}`;
    set({ phase: 'running', id, message, progress, noticeKey: 'download', cancellable: true });
    return id;
}

export function titlebarDownloadUpdate(id: string, patch: { message: string; progress: number }): void {
    if (state.phase !== 'running' || state.id !== id) return;
    if (state.message === patch.message && state.progress === patch.progress) return;
    set({ ...state, ...patch });
}

export function titlebarDownloadRemove(id: string): void {
    if (state.phase !== 'idle' && state.id === id) set({ phase: 'idle' });
}

/** 文案沿用 toast 格式：第一行为主文字，其余行（如保存位置）作为浅色补充显示在后面。 */
export function titlebarDownloadFinish(type: TitlebarNoticeType, message: string, duration = 4000, noticeKey = 'download'): string {
    const [first, ...rest] = message.split('\n');
    const id = `titlebar_download_${++seq}`;
    set({ phase: type, id, message: first, detail: rest.join('\n') || undefined, noticeKey });
    finishedAt = Date.now();
    if (duration > 0) hideTimer = setTimeout(() => titlebarDownloadRemove(id), duration);
    return id;
}

/**
 * 不可取消的进度提示（项目保存/加载）。由组件订阅进度后推入，done/error/idle 阶段的清理交回调用方。
 * 下载进行中时不覆盖下载进度。
 */
export function titlebarProgressSet(noticeKey: string, message: string, progress: number, detail?: string): void {
    if (isTitlebarDownloadRunning()) return;
    // 完成提示刚出现时，保存状态可能还要再渲染一帧才落下，别让旧进度把它盖回去
    if (state.phase !== 'idle' && state.phase !== 'running' && state.noticeKey === noticeKey && Date.now() - finishedAt < 600) return;
    const id = `titlebar_${noticeKey}`;
    if (state.phase === 'running' && state.id === id && state.message === message
        && state.progress === progress && state.detail === detail) return;
    set({ phase: 'running', id, message, progress, noticeKey, cancellable: false, detail });
}

/** 收起某个进度提示（仅当它仍是当前显示的那条）。 */
export function titlebarProgressClear(noticeKey: string): void {
    if (state.phase === 'running' && state.noticeKey === noticeKey && !state.cancellable) set({ phase: 'idle' });
}

export function useTitlebarDownload(): TitlebarDownloadState {
    return useSyncExternalStore(subscribe, getTitlebarDownload, getTitlebarDownload);
}
