import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNodeOperations } from '../../hooks/useNodeOperations';
import { toastLoading, updateToast, removeToast, toastCanvasNotice } from '../../utils/toastStore';
import { createDownloadNotifications, downloadFolderHint, type DownloadNotificationPorts } from './downloadNotifications';
import { isTitlebarDownloadAvailable, titlebarDownloadRemove, titlebarDownloadStart, titlebarDownloadUpdate } from './titlebarDownloadStore';

type Options = Omit<Parameters<typeof useNodeOperations>[0],
    'onDownloadStart' | 'onDownloadProgress' | 'onDownloadComplete' | 'onDownloadError'> & {
    cancelDownload(): void;
};

/** App supplies document/selection ports; this feature owns notification and cancellation wiring. */
export function useCanvasDownloadOperations({ cancelDownload, ...options }: Options) {
    const ports = useRef<DownloadNotificationPorts>(null!);
    const notificationsRef = useRef<ReturnType<typeof createDownloadNotifications>>();
    if (!notificationsRef.current) notificationsRef.current = createDownloadNotifications(() => ports.current);
    const notifications = notificationsRef.current;
    const operations = useNodeOperations({ ...options,
        onDownloadStart: notifications.onDownloadStart,
        onDownloadProgress: notifications.onDownloadProgress,
        onDownloadComplete: notifications.onDownloadComplete,
        onDownloadError: notifications.onDownloadError,
    });
    useLayoutEffect(() => {
        // 桌面端有自绘标题栏时进度和结果显示在标题栏；浏览器预览没有标题栏，继续用画布提示。
        const inTitlebar = isTitlebarDownloadAvailable();
        ports.current = {
            ...(inTitlebar
                ? { loading: titlebarDownloadStart, update: titlebarDownloadUpdate, remove: titlebarDownloadRemove }
                : { loading: toastLoading, update: updateToast, remove: removeToast }),
            success: (message, duration) => toastCanvasNotice(message, { duration, noticeKey: 'download' }),
            error: (message, duration) => toastCanvasNotice(message, { type: 'error', duration, noticeKey: 'download' }),
            isCancelled: () => Boolean(options.getCancellationToken?.()?.isCancelled),
            cancel: () => { cancelDownload(); operations.abortDownload(); },
            folderHint: () => downloadFolderHint(
                localStorage.getItem('qiaodoumayi_download_directory'), navigator.userAgent),
        };
    });
    useEffect(() => {
        const closed = (event: Event) => notifications.close((event as CustomEvent<{ id?: string }>).detail?.id);
        window.addEventListener('qdm-loading-toast-closed', closed);
        return () => window.removeEventListener('qdm-loading-toast-closed', closed);
    }, [notifications]);
    return { ...operations, abortActiveDownloadUi: notifications.abort };
}
