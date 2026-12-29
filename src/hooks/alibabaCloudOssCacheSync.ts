/**
 * 阿里云 OSS 配置：localStorage 与资源缓存目录 `Alibaba Cloud OSS/` 双向同步
 */

import {
    MEDIA_HOSTING_OSS_STORAGE_KEY,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    hasMeaningfulMediaHostingStorage,
    invalidateOssConfigCacheExternal,
    loadMediaHostingStorage,
    mergeMediaHostingStorageLayers,
    type MediaHostingStorageV2,
} from '../utils/mediaHostingOss';
import { localCacheManager } from './useCacheDirectory';

function writeLocalStorageMediaHosting(storage: MediaHostingStorageV2): void {
    localStorage.setItem(MEDIA_HOSTING_OSS_STORAGE_KEY, JSON.stringify(storage));
    // 直写绕过 saveMediaHostingStorage，需手动失效模块级配置缓存（P1）
    invalidateOssConfigCacheExternal();
}

function emitOssConfigChanged(): void {
    queueMicrotask(() => {
        window.dispatchEvent(new CustomEvent(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT));
    });
}

/**
 * 资源缓存目录就绪：按 profile 合并磁盘与 localStorage。
 * 空的 WebView 配置不能回写磁盘，否则会把已有图床密钥盖掉。
 */
export async function syncMediaHostingOssWithCacheDirectory(): Promise<void> {
    if (!localCacheManager.isAvailable()) return;

    try {
        const local = loadMediaHostingStorage();
        const disk = await localCacheManager.loadAliyunOssConfig();
        const localOk = hasMeaningfulMediaHostingStorage(local);
        const diskOk = hasMeaningfulMediaHostingStorage(disk);

        if (!localOk && diskOk && disk) {
            writeLocalStorageMediaHosting(disk);
            emitOssConfigChanged();
            return;
        }
        if (localOk && !diskOk) {
            writeLocalStorageMediaHosting(local);
            await localCacheManager.saveAliyunOssConfig(local);
            emitOssConfigChanged();
            return;
        }
        if (!localOk && !diskOk) return;

        const merged = mergeMediaHostingStorageLayers(disk, local);
        merged.provider = local.provider;
        writeLocalStorageMediaHosting(merged);
        await localCacheManager.saveAliyunOssConfig(merged);
        emitOssConfigChanged();
    } catch {
        /* ignore */
    }
}

/** 将当前 localStorage 中的图床配置写入资源缓存（保存设置时调用） */
export async function pushMediaHostingOssToCacheDirectory(cfg: MediaHostingStorageV2): Promise<void> {
    if (!localCacheManager.isAvailable()) return;
    try {
        await localCacheManager.saveAliyunOssConfig(cfg);
    } catch {
        /* ignore */
    }
}
