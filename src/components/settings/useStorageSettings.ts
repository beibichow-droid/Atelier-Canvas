import { useCallback, useEffect, useRef, useState } from 'react';
import { open as dialogOpen } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { exists } from '@tauri-apps/plugin-fs';
import { assetStore } from '../../utils/assetStore';
import { contentStore } from '../../utils/contentStore';
import { thumbnailStore } from '../../utils/thumbnailStore';
import { useCacheDirectory, localCacheManager, getResolvedCacheRootAbsolutePath } from '../../hooks/useCacheDirectory';
import { isElectronNativeShell } from '../../utils/tauriProxy';
import {
    isProjectManagerAutosaveEnabled,
    setProjectManagerAutosaveEnabled,
} from '../../hooks/useProjectManagerAutosave';
import type { HistoryItem } from '../../types';
import { CACHE_LOCATION_UNAVAILABLE_EVENT, getUnavailableCacheLocation } from '../../utils/cacheStorageGuard';
import { tUi } from '../../i18n/uiLanguage';


export const formatBytesForStorage = (bytes: number): string => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const index = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
    return `${parseFloat((bytes / Math.pow(k, index)).toFixed(2))} ${sizes[index]}`;
};

export function useStorageSettings(active: boolean, history: HistoryItem[] = []) {
    const [storageUsage, setStorageUsage] = useState({ totalSize: 0, count: 0, formattedSize: '0 B' });
    const [diskCacheUsage, setDiskCacheUsage] = useState({
        totalSize: 0,
        count: 0,
        formattedSize: '0 B',
        freeBytes: 0,
        lowSpace: false,
    });
    const [isLoading, setIsLoading] = useState(false);
    const [isClearingDerivedDisk, setIsClearingDerivedDisk] = useState(false);
    const [memoryUsage, setMemoryUsage] = useState<{
        used: number;
        total: number;
        ratio: number;
        formatted: string;
    } | null>(null);
    const [systemMemoryInfo, setSystemMemoryInfo] = useState<{
        total_memory_gb: number;
        platform: string;
        message: string;
    } | null>(null);
    const [downloadDirectory, setDownloadDirectory] = useState('');
    const [isSelectingDirectory, setIsSelectingDirectory] = useState(false);
    const {
        config: cacheConfig,
        selectDirectory: selectCacheDirectory,
        setEnabled: setCacheEnabled,
        syncHistory: syncCacheHistory,
        manager: cacheManager,
    } = useCacheDirectory();
    const [isSyncingHistory, setIsSyncingHistory] = useState(false);
    const [cacheSyncResult, setCacheSyncResult] = useState<string | null>(null);
    const [projectMgrAutosaveEnabled, setProjectMgrAutosaveEnabled] = useState(() =>
        isProjectManagerAutosaveEnabled(),
    );
    const [isCleaningMemory, setIsCleaningMemory] = useState(false);
    const [memoryCleanupResult, setMemoryCleanupResult] = useState<string | null>(null);
    const [cacheLocationUnavailable, setCacheLocationUnavailable] = useState(() =>
        getUnavailableCacheLocation(),
    );

    useEffect(() => {
        const sync = () => setCacheLocationUnavailable(getUnavailableCacheLocation());
        window.addEventListener(CACHE_LOCATION_UNAVAILABLE_EVENT, sync);
        return () => window.removeEventListener(CACHE_LOCATION_UNAVAILABLE_EVENT, sync);
    }, []);

    useEffect(() => {
        if (!active) return;

        const STORAGE_LOAD_TIMEOUT_MS = 8000;

        const loadStorageUsage = async () => {
            setIsLoading(true);
            try {
                const fetchAllUsage = async () => {
                    const [assetUsage, contentUsage, thumbnailUsage] = await Promise.all([
                        assetStore.getStorageUsage().catch((err) => {
                            console.error('[StorageSettings] Failed to load assetStore usage:', err);
                            return { totalSize: 0, count: 0 };
                        }),
                        contentStore.getStats().catch((err) => {
                            console.error('[StorageSettings] Failed to load contentStore stats:', err);
                            return { totalSize: 0, count: 0 };
                        }),
                        thumbnailStore.getStorageUsage().catch((err) => {
                            console.error('[StorageSettings] Failed to load thumbnailStore usage:', err);
                            return { totalSize: 0, count: 0 };
                        }),
                    ]);
                    const diskUsage = cacheManager.getStats();
                    let diskDetail = { ...diskUsage, freeBytes: 0, lowSpace: false };
                    const cachePath = cacheManager.getDirectoryPathTauri();
                    if (cachePath) {
                        try {
                            const detail = await invoke<{
                                totalSize: number;
                                fileCount: number;
                                freeBytes: number;
                                lowSpace: boolean;
                            }>('get_cache_disk_usage', { path: cachePath });
                            diskDetail = {
                                totalSize: detail.totalSize,
                                count: detail.fileCount,
                                formattedSize: formatBytesForStorage(detail.totalSize),
                                freeBytes: detail.freeBytes,
                                lowSpace: detail.lowSpace,
                            };
                        } catch {
                            /* manifest stats remain available */
                        }
                    }
                    setDiskCacheUsage(diskDetail);

                    const totalSize =
                        (assetUsage.totalSize || 0) + (contentUsage.totalSize || 0) + (thumbnailUsage.totalSize || 0);
                    const count = (assetUsage.count || 0) + (contentUsage.count || 0) + (thumbnailUsage.count || 0);
                    return {
                        totalSize,
                        count,
                        formattedSize: formatBytesForStorage(totalSize),
                    };
                };

                const timeoutPromise = new Promise<{ totalSize: number; count: number; formattedSize: string }>(
                    (resolve) => {
                        setTimeout(() => resolve({ totalSize: 0, count: 0, formattedSize: '0 B' }), STORAGE_LOAD_TIMEOUT_MS);
                    },
                );

                const usage = await Promise.race([fetchAllUsage(), timeoutPromise]);
                setStorageUsage(usage);
            } catch (error) {
                console.error('[StorageSettings] Failed to load storage usage:', error);
                setStorageUsage({ totalSize: 0, count: 0, formattedSize: '0 B' });
            } finally {
                setIsLoading(false);
            }
        };

        void loadStorageUsage();
    }, [active, cacheManager]);

    const handleSelectCacheDirectory = useCallback(async () => {
        await selectCacheDirectory();
    }, [selectCacheDirectory]);

    const handleSyncHistory = useCallback(async () => {
        if (!cacheConfig.enabled || !history || history.length === 0) return;
        setIsSyncingHistory(true);
        setCacheSyncResult(null);
        try {
            await syncCacheHistory(history);
            setCacheSyncResult(`已同步 ${history.length} 条历史记录到本地缓存`);
            setTimeout(() => setCacheSyncResult(null), 3000);
        } catch (error) {
            setCacheSyncResult('同步失败：' + (error instanceof Error ? error.message : String(error)));
            setTimeout(() => setCacheSyncResult(null), 5000);
        } finally {
            setIsSyncingHistory(false);
        }
    }, [cacheConfig.enabled, history, syncCacheHistory]);

    useEffect(() => {
        if (!active) return;
        const savedDirectory = localStorage.getItem('qiaodoumayi_download_directory');
        setDownloadDirectory(savedDirectory || 'Qiaodoumayi_Media');
    }, [active]);

    const handleOpenFolder = useCallback(async (path: string) => {
        if (!path?.trim()) return;
        try {
            await invoke('open_folder_in_explorer', { path: path.trim() });
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            alert(
                msg.includes('Cannot find module') || msg.includes('tauri') ? tUi("此功能需在桌面应用中运行，请使用 Tauri 启动。") : tUi("打开文件夹失败：{0}", msg),
            );
        }
    }, []);

    const handleOpenResourceCacheRootFolder = useCallback(async () => {
        const resolved = await getResolvedCacheRootAbsolutePath();
        const pathToOpen = (resolved || cacheConfig.directoryPath || '').trim();
        if (!pathToOpen) {
            alert(tUi("未配置资源缓存目录"));
            return;
        }
        await handleOpenFolder(pathToOpen);
    }, [cacheConfig.directoryPath, handleOpenFolder]);

    const handleSelectDownloadDirectory = async () => {
        setIsSelectingDirectory(true);
        try {
            const selected = await dialogOpen({
                directory: true,
                multiple: false,
                title: '选择下载目录',
            });

            if (selected && typeof selected === 'string') {
                try {
                    await exists(selected);
                } catch (accessError) {
                    console.warn('[StorageSettings] 目录访问测试失败，但继续保存:', accessError);
                }
                localStorage.setItem('qiaodoumayi_download_directory', selected);
                setDownloadDirectory(selected);
                alert(tUi("下载目录设置成功！\n\n目录：{0}\n\n注意：如果下载时遇到权限问题，请选择系统默认目录（如文档、下载等）。", selected));
            }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            if (errorMessage.includes('not allowed') || errorMessage.includes('Permissions')) {
                alert(
                    tUi("权限错误：对话框功能未授权\n\n请确保：\n1. 已重启 Tauri 开发服务器\n2. capabilities/default.json 包含 dialog 权限\n3. 如果是打包版本，请重新打包\n\n错误详情：{0}", errorMessage),
                );
            } else if (errorMessage.includes('Cannot find module')) {
                alert(tUi("此功能需要在 Tauri 桌面应用中使用。\n\n当前环境：浏览器模式\n请使用 \"npm run tauri dev\" 启动桌面应用。"));
            } else {
                alert(tUi("选择目录失败：{0}", errorMessage));
            }
        } finally {
            setIsSelectingDirectory(false);
        }
    };

    const memoryUpdateCountRef = useRef(0);
    const lastMemoryRef = useRef<{ used: number; total: number } | null>(null);
    useEffect(() => {
        if (!active) return;

        const updateMemory = async () => {
            try {
                const { memoryMonitor } = await import('../../utils/memoryMonitor');
                const usage = memoryMonitor.getMemoryUsage();
                if (!usage) return;
                memoryUpdateCountRef.current += 1;
                const next = { used: usage.used, total: usage.total };
                const prev = lastMemoryRef.current;
                const forceUpdate = memoryUpdateCountRef.current % 3 === 0;
                const ratioChange = prev ? Math.abs(usage.ratio - prev.used / prev.total) : 1;
                if (!prev || forceUpdate || ratioChange >= 0.03) {
                    lastMemoryRef.current = next;
                    setMemoryUsage(usage);
                }

                try {
                    const { getSystemMemoryInfo } = await import('../../utils/memoryBypass');
                    setSystemMemoryInfo(await getSystemMemoryInfo());
                } catch (error) {
                    console.warn('[StorageSettings] Failed to get system memory info:', error);
                }
            } catch (error) {
                console.error('[StorageSettings] Failed to get memory usage:', error);
            }
        };

        void updateMemory();
        const interval = setInterval(updateMemory, 5000);
        return () => clearInterval(interval);
    }, [active]);

    const handleClearAll = async () => {
        if (storageUsage.count === 0 || isLoading) return;
        setIsLoading(true);
        try {
            await Promise.all([
                assetStore.clearAll().catch((err) => {
                    console.error('[StorageSettings] Failed to clear assetStore:', err);
                }),
                contentStore.clear().catch((err) => {
                    console.error('[StorageSettings] Failed to clear contentStore:', err);
                }),
                thumbnailStore.clear().catch((err) => {
                    console.error('[StorageSettings] Failed to clear thumbnailStore:', err);
                }),
            ]);
            contentStore.clearMemoryCache();
            thumbnailStore.clearMemoryCache();
            setStorageUsage({ totalSize: 0, count: 0, formattedSize: '0 B' });
        } catch (error) {
            console.error('[StorageSettings] Failed to clear cache:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const handleClearDerivedDiskCache = async () => {
        if (!cacheManager.isAvailable() || isClearingDerivedDisk || isLoading) return;
        if (
            !confirm(
                tUi("确定要清理派生磁盘缓存吗？\n\n将删除 thumbnails/ 下可重建的缩略图与预览，不会删除 local/ 用户原图、images/videos/audio 主素材，也不会删除 project management 项目目录。\n清理后缩略图会在下次打开时按需重新生成。", ),
            )
        ) {
            return;
        }

        setIsClearingDerivedDisk(true);
        try {
            await localCacheManager.flushPendingAssets();
            const result = await localCacheManager.clearDerivedDiskCache();
            const cachePath = cacheManager.getDirectoryPathTauri();
            if (cachePath) {
                try {
                    const detail = await invoke<{
                        totalSize: number;
                        fileCount: number;
                        freeBytes: number;
                        lowSpace: boolean;
                    }>('get_cache_disk_usage', { path: cachePath });
                    setDiskCacheUsage({
                        totalSize: detail.totalSize,
                        count: detail.fileCount,
                        formattedSize: formatBytesForStorage(detail.totalSize),
                        freeBytes: detail.freeBytes,
                        lowSpace: detail.lowSpace,
                    });
                } catch {
                    const diskUsage = cacheManager.getStats();
                    setDiskCacheUsage((prev) => ({
                        ...prev,
                        count: diskUsage.count,
                        totalSize: diskUsage.totalSize,
                        formattedSize: diskUsage.formattedSize,
                    }));
                }
            }
            alert(tUi("派生磁盘缓存已清理：移除 {0} 条索引，约释放 {1}。", result.removedAssets, formatBytesForStorage(result.freedBytes)));
        } catch (error) {
            console.error('[StorageSettings] Failed to clear derived disk cache:', error);
            alert(tUi("清理失败：{0}", error instanceof Error ? error.message : String(error)));
        } finally {
            setIsClearingDerivedDisk(false);
        }
    };

    const handleCleanupMemory = async () => {
        setIsCleaningMemory(true);
        setMemoryCleanupResult(null);
        try {
            const { memoryCleanupDebugger } = await import('../../utils/memoryCleanupDebugger');
            const result = await memoryCleanupDebugger.cleanupMemory();

            if (result.before && result.after) {
                const gcHint = result.gcAvailable
                    ? '（等效 DevTools 拍快照的 Major GC）'
                    : '（当前环境无 window.gc，已尽力释放缓存引用；Tauri 窗口内可强制 Major GC）';
                setMemoryCleanupResult(
                    `内存清理完成：释放了 ${result.freedMB.toFixed(2)} MB (${result.before.jsHeapUsedMB.toFixed(1)}MB → ${result.after.jsHeapUsedMB.toFixed(1)}MB)${gcHint}`,
                );
                const currentStats = await memoryCleanupDebugger.getMemoryStats();
                if (currentStats) {
                    const ratio = currentStats.jsHeapUsed / currentStats.jsHeapLimit;
                    setMemoryUsage({
                        used: currentStats.jsHeapUsed,
                        total: currentStats.jsHeapLimit,
                        ratio,
                        formatted: `${currentStats.jsHeapUsedMB.toFixed(1)} MB / ${currentStats.jsHeapLimitMB.toFixed(1)} MB (${(ratio * 100).toFixed(1)}%)`,
                    });
                }
            } else {
                setMemoryCleanupResult('内存清理成功（已释放缓存与 WebGL contexts）');
            }
        } catch (error) {
            console.error('[StorageSettings] Failed to cleanup memory:', error);
            setMemoryCleanupResult(`清理失败: ${error instanceof Error ? error.message : '未知错误'}`);
        } finally {
            setIsCleaningMemory(false);
        }
    };

    const handleToggleProjectAutosave = (on: boolean) => {
        setProjectManagerAutosaveEnabled(on);
        setProjectMgrAutosaveEnabled(on);
    };

    return {
        storageUsage,
        diskCacheUsage,
        isLoading,
        isClearingDerivedDisk,
        memoryUsage,
        systemMemoryInfo,
        downloadDirectory,
        isSelectingDirectory,
        cacheConfig,
        cacheManager,
        isSyncingHistory,
        cacheSyncResult,
        projectMgrAutosaveEnabled,
        isCleaningMemory,
        memoryCleanupResult,
        isNativeShell: isElectronNativeShell(),
        cacheReady: cacheConfig.enabled && localCacheManager.isAvailable(),
        cacheNeedsAuth: cacheConfig.enabled && !localCacheManager.isAvailable(),
        cacheLocationUnavailable,
        handleSelectCacheDirectory,
        handleSyncHistory,
        handleOpenFolder,
        handleOpenResourceCacheRootFolder,
        handleSelectDownloadDirectory,
        handleClearAll,
        handleClearDerivedDiskCache,
        handleCleanupMemory,
        handleToggleProjectAutosave,
        setCacheEnabled,
    };
}
