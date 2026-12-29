/**
 * 资源下载器 - 确保生成的资源立即下载到本地
 * 解决远程URL过期问题（通常2天后失效）
 * 
 * 【优化】使用异步缓存队列，不阻塞主线程
 */

import { assetStore } from './assetStore';
import { assetCacheQueue } from './assetCacheQueue';
import type { HistoryItem } from '../types';

/**
 * 从URL中提取文件名
 */
const extractFilename = (url: string, type: HistoryItem['type']): string => {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        const filename = pathname.split('/').pop();
        if (filename && filename.includes('.')) {
            return filename.split('?')[0];
        }
    } catch {
        // URL解析失败，使用默认名称
    }
    
    const ext = type === 'video' ? 'mp4' : type === 'audio' ? 'mp3' : 'png';
    return `${type}_${Date.now()}.${ext}`;
};

/**
 * 【Vidu 修复】Vidu S3 每次刷新返回新预签名 URL，需用 URL 相关 assetId 避免旧缓存覆盖新视频显示
 */
export function getViduVideoAssetId(taskId: string, url: string): string {
    const suffix = (url.split('/').pop() || url).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36);
    return `${taskId}_vidu_${suffix || Date.now()}`;
}

/** 判断是否为 Vidu S3 视频 URL */
function isViduS3VideoUrl(url: string): boolean {
    const u = url.toLowerCase();
    return (u.includes('prod-ss-vidu') || u.includes('prod-sa-vidu') || (u.includes('amazonaws') && u.includes('vidu')));
}

/**
 * 检测URL的资源类型
 */
const detectAssetType = (url: string): 'image' | 'video' | 'audio' => {
    const lowerUrl = url.toLowerCase();
    
    // 视频检测
    if (lowerUrl.includes('.mp4') || lowerUrl.includes('.webm') || 
        lowerUrl.includes('.mov') || lowerUrl.includes('video') ||
        lowerUrl.includes('/v/')) {
        return 'video';
    }
    
    // 音频检测
    if (lowerUrl.includes('.mp3') || lowerUrl.includes('.wav') ||
        lowerUrl.includes('.ogg') || lowerUrl.includes('.m4a') ||
        lowerUrl.includes('.aac') || lowerUrl.includes('.flac') ||
        lowerUrl.includes('audio')) {
        return 'audio';
    }
    
    // 默认为图片
    return 'image';
};

/**
 * 确保历史记录项中的所有资源都已下载
 * 这是主要的入口函数，在生成完成时调用
 * @param item 历史记录项（部分字段即可）
 * @param taskId 任务ID（用于生成资源ID）
 */
export async function ensureHistoryItemAssetsDownloaded(
    item: Partial<HistoryItem>,
    taskId: string
): Promise<void> {
    try {
        const { historyItemSkipsLocalAssetRestore } = await import('./globalOssMaterial');
        if (historyItemSkipsLocalAssetRestore(item as import('../types').HistoryItem)) {
            return;
        }
    } catch {
        /* ignore */
    }

    // 本地缓存视频：禁止进队列触发 Bypass CORS / IDB 整文件；应由 downloadUrlToLocal Rust 直写
    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (
            isCanvasLocalCacheMode() &&
            (item.type === 'video' ||
                (typeof item.url === 'string' && /\.(mp4|webm|mov)(\?|$)/i.test(item.url)))
        ) {
            console.log(`[AssetDownloader] 跳过本地缓存视频二次入队: ${taskId}`);
            return;
        }
    } catch {
        /* ignore */
    }

    // 【优化】使用批量加入队列，不阻塞主线程
    const queueItems: Array<{ id: string; url: string; type?: HistoryItem['type']; priority?: number }> = [];
    
    // 1. 主URL（最高优先级）
    if (item.url) {
        const type = item.type || detectAssetType(item.url);
        const audioAssetId =
            (item as { _audioAssetId?: string })._audioAssetId || item._assetId;
        let assetId = taskId;
        if (type === 'video' && isViduS3VideoUrl(item.url)) {
            assetId = getViduVideoAssetId(taskId, item.url);
        } else if (type === 'audio' && audioAssetId) {
            assetId = String(audioAssetId);
        }
        queueItems.push({
            id: assetId,
            url: item.url,
            type,
            priority: 100 // 最高优先级
        });
    }
    
    // 2. 音频URL（高优先级；与主 URL 相同时跳过，避免重复下载）
    if (item.audioUrl && item.audioUrl !== item.url) {
        const audioAssetId =
            (item as { _audioAssetId?: string })._audioAssetId || item._assetId;
        queueItems.push({
            id: audioAssetId ? String(audioAssetId) : `${taskId}_audio`,
            url: item.audioUrl,
            type: 'audio',
            priority: 80
        });
    }
    
    // 3. MJ多图/多视频（中等优先级）
    // 【MJ Video】根据 item.type 判断是图片还是视频
    if (item.mjImages && Array.isArray(item.mjImages)) {
        const mjItemType = item.type === 'video' ? 'video' : 'image';
        item.mjImages.forEach((mediaUrl, index) => {
            if (mediaUrl && typeof mediaUrl === 'string') {
                queueItems.push({
                    id: `${taskId}_mj_${index}`,
                    url: mediaUrl,
                    type: mjItemType,
                    priority: 60
                });
            }
        });
    }
    
    // 4. MJ原图（中等优先级）
    if (item.mjOriginalUrl) {
        queueItems.push({
            id: `${taskId}_mj_original`,
            url: item.mjOriginalUrl,
            type: 'image',
            priority: 60
        });
    }
    
    // 5. 缩略图（低优先级）
    if (item.thumbnailUrl) {
        queueItems.push({
            id: `${taskId}_thumbnail`,
            url: item.thumbnailUrl,
            type: 'image',
            priority: 30
        });
    }
    
    let filteredItems = queueItems;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable()) {
            const manifest = localCacheManager.getManifest();
            const manifestAssets = manifest?.assets ?? {};
            filteredItems = queueItems.filter((q) => {
                if (localCacheManager.hasAsset(q.id)) return false;
                if (!q.url) return true;
                return !Object.values(manifestAssets).some((meta) => meta?.remoteUrl === q.url);
            });
        }
    } catch {
        /* ignore */
    }

    // 本地缓存模式统一走 Rust 流式直写磁盘。
    // 旧队列会调用 download_file_bypass_cors，把完整图片 Vec<u8> 经 IPC 返回 JS，
    // 与生成完成时的 downloadUrlToLocal 并行重复下载；4K 图会因此产生多份 Uint8Array/Blob。
    try {
        const { isCanvasLocalCacheMode, isRemoteHttpUrl, isTauriAssetProtocolUrl } = await import(
            './canvasStorageMode'
        );
        // thumbnailUrl 常已是 convertFileSrc（asset.localhost）；再 enqueue 会触发 Rust TCP 10061。
        filteredItems = filteredItems.filter((q) => {
            const u = String(q.url || '').trim();
            if (!u) return false;
            if (isTauriAssetProtocolUrl(u)) return false;
            if (u.startsWith('blob:') || u.startsWith('data:')) return true;
            return isRemoteHttpUrl(u);
        });
        if (isCanvasLocalCacheMode() && filteredItems.length > 0) {
            const { downloadUrlToLocal } = await import('./helpers');
            await Promise.allSettled(
                filteredItems.map((q) =>
                    downloadUrlToLocal(
                        q.url,
                        q.id,
                        extractFilename(q.url, q.type || detectAssetType(q.url)),
                    ),
                ),
            );
            window.dispatchEvent(
                new CustomEvent('allAssetsDownloadComplete', {
                    detail: { taskId, queued: filteredItems.length, directToDisk: true },
                }),
            );
            return;
        }
    } catch (error) {
        console.warn('[AssetDownloader] Rust 直写调度失败，回退旧缓存队列:', error);
    }

    // 【优化】批量加入队列，立即返回，不等待完成
    if (filteredItems.length > 0) {
        assetCacheQueue.enqueueBatch(filteredItems);
        console.log(`[AssetDownloader] 📥 任务 ${taskId}: ${filteredItems.length} 个资源已加入缓存队列`);

        // 等待本地缓存就绪后自动云端备份（图片主资源与缩略图并行下载，任一路径均可调度）
        const assetIds = filteredItems
            .filter((q) => !q.id.startsWith('preview_') && !q.id.endsWith('_thumbnail'))
            .map((q) => q.id);
        if (assetIds.length > 0) {
            void import('./historyOssBackup').then(({ scheduleHistoryOssAutoUpload }) => {
                scheduleHistoryOssAutoUpload(taskId, assetIds);
            }).catch((err) => {
                console.warn('[AssetDownloader] 调度历史云端备份失败:', err);
            });
        }
        
        // 触发事件（立即触发，不等待缓存完成）
        const event = new CustomEvent('allAssetsDownloadComplete', {
            detail: { taskId, queued: filteredItems.length }
        });
        window.dispatchEvent(event);
    }
}

/**
 * 批量确保多个资源已下载
 * @param urls URL数组
 * @param baseAssetId 基础资源ID
 * @param type 资源类型
 * @param filenamePrefix 文件名前缀
 */
export async function ensureAssetsDownloaded(
    urls: string[],
    baseAssetId: string,
    type: 'image' | 'video' | 'audio' = 'image',
    filenamePrefix?: string
): Promise<void> {
    // 【优化】批量加入队列
    const queueItems = urls.map((url, index) => ({
        id: `${baseAssetId}_${index}`,
        url,
        type,
        priority: 50
    }));
    
    if (queueItems.length > 0) {
        assetCacheQueue.enqueueBatch(queueItems);
        console.log(`[AssetDownloader] 📥 批量添加 ${queueItems.length} 个资源到缓存队列`);
    }
}
