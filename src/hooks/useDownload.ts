// 下载状态管理 Hook
// 管理下载进度和状态

import { useState, useCallback, useRef } from 'react';
import { tUi } from '../i18n/uiLanguage';


/**
 * 取消令牌类
 */
class CancellationToken {
    private _cancelled = false;

    cancel() {
        this._cancelled = true;
    }

    get isCancelled() {
        return this._cancelled;
    }

    throwIfCancelled() {
        if (this._cancelled) {
            throw new Error('操作已取消');
        }
    }
}

interface DownloadProgress {
    current: number;
    total: number;
}

export function useDownload() {
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadProgress, setDownloadProgress] = useState<DownloadProgress>({ 
        current: 0, 
        total: 0 
    });
    const cancellationTokenRef = useRef<CancellationToken | null>(null);

    /**
     * 取消当前下载操作。
     * 立即清 UI 占用，但保留 cancelled token，供进行中的循环识别并退出。
     */
    const cancelDownload = useCallback(() => {
        if (cancellationTokenRef.current) {
            cancellationTokenRef.current.cancel();
            console.log('[useDownload] 用户取消下载');
        }
        setIsDownloading(false);
        setDownloadProgress({ current: 0, total: 0 });
    }, []);

    // 下载单个文件
    const handleDownloadFile = useCallback(async (url: string, name: string, type: 'image' | 'video' | 'audio') => {
        setIsDownloading(true);
        setDownloadProgress({ current: 0, total: 1 });
        
        try {
            let downloadUrl = url;
            if (/^https?:\/\//i.test(downloadUrl)) {
                const { resolvePreviewDownloadUrl } = await import('../utils/globalOssMaterial');
                downloadUrl = resolvePreviewDownloadUrl(downloadUrl, { mediaType: type });
            }

            let blob: Blob;
            // 【4K 优化】预览用缩略 blob URL 时，取回原图再下载
            if (downloadUrl.startsWith('blob:') && type === 'image') {
                const { getFullBlobForDisplayUrl } = await import('../utils/helpers');
                const fullBlob = await getFullBlobForDisplayUrl(downloadUrl);
                if (fullBlob) {
                    blob = fullBlob;
                } else {
                    const response = await fetch(downloadUrl);
                    blob = await response.blob();
                }
            } else if (downloadUrl.startsWith('data:')) {
                const response = await fetch(downloadUrl);
                blob = await response.blob();
            } else if (downloadUrl.startsWith('blob:')) {
                const response = await fetch(downloadUrl);
                blob = await response.blob();
            } else if (type === 'video' && /^https?:\/\//i.test(downloadUrl)) {
                const { downloadWithFallback } = await import('../utils/tauriDownloader');
                blob = await downloadWithFallback(downloadUrl, 300000);
                if (!blob.type) {
                    blob = new Blob([await blob.arrayBuffer()], { type: 'video/mp4' });
                }
            } else {
                const response = await fetch(downloadUrl);
                blob = await response.blob();
            }

            if (type === 'video') {
                const { isPlausibleVideoDownloadBlob } = await import('../utils/downloadMediaValidation');
                if (!(await isPlausibleVideoDownloadBlob(blob))) {
                    throw new Error(
                        `视频数据无效（${(blob.size / 1024).toFixed(1)}KB），可能下载到了封面缩略图，请重试`
                    );
                }
            }

            // 创建下载链接
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = objectUrl;
            link.download = name;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(objectUrl);

            setDownloadProgress({ current: 1, total: 1 });
        } catch (error) {
            console.error(`下载失败: ${name}`, error);
            alert(tUi("下载失败: {0}", error instanceof Error ? error.message : '未知错误'));
        } finally {
            setIsDownloading(false);
            setDownloadProgress({ current: 0, total: 0 });
        }
    }, []);

    // 开始下载
    const startDownload = useCallback((total: number = 0) => {
        // 创建新的取消令牌
        const cancellationToken = new CancellationToken();
        cancellationTokenRef.current = cancellationToken;
        
        setIsDownloading(true);
        setDownloadProgress({ current: 0, total });
    }, []);

    // 更新下载进度
    const updateDownloadProgress = useCallback((current: number, total?: number) => {
        setDownloadProgress(prev => ({ 
            current, 
            total: total ?? prev.total 
        }));
    }, []);

    // 完成下载
    const finishDownload = useCallback(() => {
        setIsDownloading(false);
        setDownloadProgress({ current: 0, total: 0 });
        cancellationTokenRef.current = null;
    }, []);

    // 重置下载状态
    const resetDownload = useCallback(() => {
        setIsDownloading(false);
        setDownloadProgress({ current: 0, total: 0 });
        cancellationTokenRef.current = null;
    }, []);

    // 获取取消令牌
    const getCancellationToken = useCallback(() => {
        return cancellationTokenRef.current;
    }, []);

    return {
        isDownloading,
        downloadProgress,
        setIsDownloading,
        setDownloadProgress,
        handleDownloadFile,
        startDownload,
        updateDownloadProgress,
        finishDownload,
        resetDownload,
        cancelDownload,
        getCancellationToken,
    };
}
