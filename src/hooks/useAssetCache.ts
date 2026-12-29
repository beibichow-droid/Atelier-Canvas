// 自动缓存资源逻辑 Hook
// 提取 IndexedDB 自动缓存逻辑
// 【修复】blob URL 必须缓存，否则刷新后历史图片无法显示；远程 URL 加入队列异步下载

import { useEffect, useRef } from 'react';
import type { HistoryItem } from '../types';
import { assetStore } from '../utils/assetStore';
import { ensureHistoryItemAssetsDownloaded } from '../utils/assetDownloader';
interface UseAssetCacheProps {
    history: HistoryItem[];
}

// 【修复】跟踪已处理的历史记录ID，防止重复处理和持续访问
const processedHistoryIds = new Set<string>();
const ASSET_CACHE_CONCURRENCY = 2;
let activeAssetCacheJobs = 0;
const assetCacheWaiters: Array<() => void> = [];

async function acquireAssetCacheSlot(): Promise<() => void> {
    if (activeAssetCacheJobs >= ASSET_CACHE_CONCURRENCY) {
        await new Promise<void>((resolve) => assetCacheWaiters.push(resolve));
    }
    activeAssetCacheJobs += 1;
    let released = false;
    return () => {
        if (released) return;
        released = true;
        activeAssetCacheJobs = Math.max(0, activeAssetCacheJobs - 1);
        assetCacheWaiters.shift()?.();
    };
}

export function useAssetCache({
    history,
}: UseAssetCacheProps) {
    const previousHistoryRef = useRef<Set<string>>(new Set());
    
    // 自动缓存生成的资源到 IndexedDB
    // 【优化】只处理 blob URL，HTTP/HTTPS URL 已在生成时下载
    useEffect(() => {
        // 获取当前历史记录的ID集合
        const currentHistoryIds = new Set(history.map(h => h.id));
        const previousHistoryIds = previousHistoryRef.current;
        
        // 检测被删除的项目
        const deletedIds = new Set<string>();
        previousHistoryIds.forEach(id => {
            if (!currentHistoryIds.has(id)) {
                deletedIds.add(id);
                // 从已处理集合中移除，允许重新添加时重新处理
                processedHistoryIds.delete(id);
            }
        });
        
        // 更新前一个历史记录集合
        previousHistoryRef.current = currentHistoryIds;
        
        // 遍历历史记录，找到已完成但未缓存的 blob URL 资源
        history.forEach(async (item) => {
            // 【修复】跳过已删除的项目
            if (deletedIds.has(item.id)) {
                return;
            }
            
            // 【修复】跳过已处理过的项目，防止重复处理
            if (processedHistoryIds.has(item.id)) {
                return;
            }
            
            if (item.status === 'completed') {
                processedHistoryIds.add(item.id);
                const releaseSlot = await acquireAssetCacheSlot();
                try {
                // 标记为已处理
                
                // 收集所有需要缓存的 blob URL
                const blobUrlsToCache: Array<{ url: string; id: string }> = [];
                
                // 【修复重复缓存】当历史项已有 _assetId 时，原图已存 assetStore，不再用 item.id 存一份缩略图
                const hasMainAssetId = !!(item as any)._assetId;
                const mjAssetIds = (item as any)._mjAssetIds as string[] | undefined;
                
                // 1. 主 URL - 只处理 blob URL；若已有 _assetId 则跳过，避免同一张图缓存两份
                // 若已有独立 thumbnailUrl，则 item.url 的 blob 多为列表缩略图，禁止写入主 assetId（会污染原图槽位）
                if (item.url && typeof item.url === 'string' && item.url.startsWith('blob:')) {
                    if (!hasMainAssetId) {
                        const thumbOnly =
                            Boolean(item.thumbnailUrl) &&
                            item.thumbnailUrl !== item.url &&
                            item.url.startsWith('blob:');
                        if (!thumbOnly) {
                            blobUrlsToCache.push({ url: item.url, id: item.id });
                        }
                    }
                }
                
                // 2. MJ/Jimeng 的多张图片（mjImages 数组）- 只处理 blob URL；若已有 _mjAssetIds 则跳过
                if (item.mjImages && Array.isArray(item.mjImages)) {
                    item.mjImages.forEach((imgUrl, index) => {
                        if (imgUrl && typeof imgUrl === 'string' && imgUrl.startsWith('blob:')) {
                            const alreadyCachedAs = mjAssetIds?.[index];
                            if (!alreadyCachedAs) {
                                blobUrlsToCache.push({ 
                                    url: imgUrl, 
                                    id: `${item.id}_mj_${index}`
                                });
                            }
                        }
                    });
                }
                
                // 3. 音频 URL - 只处理 blob URL（确保 audioUrl 是字符串）
                if (item.audioUrl && typeof item.audioUrl === 'string' && item.audioUrl !== item.url && item.audioUrl.startsWith('blob:')) {
                    blobUrlsToCache.push({ url: item.audioUrl, id: `${item.id}_audio` });
                }
                
                // 4. 远程 URL 加入下载队列（全局 OSS 批次不下载，与本地缓存分开）
                // 本地缓存视频：生成路径已 Rust 直写磁盘；再 enqueue 会疯狂 download_file_bypass_cors 涨堆
                if (item.url && typeof item.url === 'string' && (item.url.startsWith('http://') || item.url.startsWith('https://'))) {
                    void Promise.all([
                        import('../utils/globalOssMaterial'),
                        import('../utils/canvasStorageMode'),
                    ]).then(([{ historyItemSkipsLocalAssetRestore }, { isCanvasLocalCacheMode }]) => {
                        if (historyItemSkipsLocalAssetRestore(item)) return;
                        if (isCanvasLocalCacheMode() && (item.type === 'video' || /\.mp4(\?|$)/i.test(item.url || ''))) {
                            return;
                        }
                        ensureHistoryItemAssetsDownloaded(item, item.id).catch(() => {
                            // 【修复】远程下载失败时移除已处理标记，允许后续历史变更时重试
                            processedHistoryIds.delete(item.id);
                        });
                    });
                }
                
                // 缓存所有 blob URL
                for (const { url, id } of blobUrlsToCache) {
                    try {
                        // 检查是否已缓存
                        const isCached = await assetStore.hasAsset(id);
                        if (isCached) {
                            continue;
                        }

                        // blob URL 需要 fetch 后转为 Blob 再缓存到 IndexedDB
                        // 【修复】blob URL 必须缓存，否则刷新后失效导致历史图片无法显示
                        try {
                            const response = await fetch(url);
                            if (!response.ok) throw new Error(`HTTP ${response.status}`);
                            const blob = await response.blob();
                            
                            const success = await assetStore.saveBlobAsset(id, blob, url);
                            if (success) {
                                // console.log('[useAssetCache] ✅ 本地缓存成功:', id);
                            }
                        } catch (blobError) {
                            // 静默处理 blob 缓存失败（通常是因为 blob URL 已失效）
                            processedHistoryIds.delete(item.id); // 允许重试
                        }
                    } catch (error) {
                        // 静默处理缓存错误
                        // console.error('[useAssetCache] ❌ 缓存错误:', id, error);
                    }
                }
                } finally {
                    releaseSlot();
                }
            }
        });
    }, [history]); // 监听历史记录变化
}
