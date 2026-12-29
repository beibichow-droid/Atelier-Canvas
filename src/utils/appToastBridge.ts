/** App 层 Toast 桥接：供深层组件触发右下角提示（与节点下载一致） */

export type AppToastType = 'success' | 'error' | 'warning' | 'info';

type AppToastHandler = (type: AppToastType, message: string, duration?: number) => void;

let handler: AppToastHandler | null = null;

export function registerAppToast(fn: AppToastHandler | null): void {
    handler = fn;
}

export function showAppToast(type: AppToastType, message: string, duration?: number): void {
    handler?.(type, message, duration);
}
