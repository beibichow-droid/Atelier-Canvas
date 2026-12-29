import type { CanvasNode } from '../../types';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { assetStore } from '../../utils/assetStore';
import { thumbnailStore } from '../../utils/thumbnailStore';
import { detectImageSize } from '../../utils/imageOptimizer';
import type { ImportProgress } from './projectImportPreparation';

function getThumbnailPreloadLimit(): number {
    let memoryGB = 8;
    try {
        const injected = (window as any).__qdmSystemMemoryGB;
        const deviceMemory = (navigator as any).deviceMemory;
        if (typeof injected === 'number' && injected > 0) {
            memoryGB = injected;
        } else if (typeof deviceMemory === 'number' && deviceMemory > 0) {
            memoryGB = deviceMemory;
        }
    } catch {
        /* ignore */
    }
    return Math.max(2, Math.min(8, memoryGB >= 16 ? 8 : memoryGB >= 8 ? 5 : 3));
}

const thumbnailPreloadSleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));


export function scheduleImportedProjectCache(projectData: any, processedNodes: CanvasNode[], isCurrent: () => boolean, onProgress?: ImportProgress) {
    const schedule = (callback: () => void, delay: number) => setTimeout(() => { if (isCurrent()) callback(); }, delay);
    schedule(() => {
        onProgress?.(0, '', 'import');
        console.log(`[useProjectIO] ✅ 项目加载成功！`);

        // 【新增】导入后将资源写入本地缓存 + IndexedDB，确保持久化
        schedule(async () => {
            try {
                const cacheAvailable = localCacheManager.isAvailable();
                let cachedCount = 0;

                // 持久化节点中的 blob: URL 资源
                for (const node of processedNodes) {
                    if (!isCurrent()) return;
                    if (node.content && typeof node.content === 'string' && node.content.startsWith('blob:')) {
                        try {
                            const resp = await fetch(node.content);
                            if (!resp.ok) continue;
                            const blob = await resp.blob();
                            if (!isCurrent()) return;
                            const assetId = (node.settings as any)?._assetId || node.id;

                            // 保存到 IndexedDB（同时触发 cache listener）
                            await assetStore.saveBlobAsset(assetId, blob, node.content);

                            // 直接写入本地缓存（确保双写）
                            if (cacheAvailable && isCurrent()) {
                                await localCacheManager.saveAsset(assetId, blob, blob.type || 'application/octet-stream');
                                cachedCount++;
                            }
                        } catch {
                            // 单个资源失败不影响整体
                        }
                    }
                }

                // 持久化历史记录中的 blob: URL 资源
                const historyData = projectData.history || [];
                for (const item of historyData) {
                    if (!isCurrent()) return;
                    const histAssetId = (item as any)._assetId as string | undefined;
                    if (histAssetId && item.url && item.url.startsWith('blob:')) {
                        try {
                            const resp = await fetch(item.url);
                            if (!resp.ok) continue;
                            const blob = await resp.blob();
                            if (!isCurrent()) return;
                            await assetStore.saveBlobAsset(histAssetId, blob, item.url);
                            if (cacheAvailable && isCurrent()) {
                                await localCacheManager.saveAsset(histAssetId, blob, blob.type || 'application/octet-stream');
                                cachedCount++;
                            }
                        } catch {
                            // 忽略单个失败
                        }
                    }
                }

                // 同步历史记录到本地缓存
                if (isCurrent() && cacheAvailable && historyData.length > 0) {
                    await localCacheManager.syncHistory(historyData);
                }

                if (cachedCount > 0) {
                    console.log(`[useProjectIO] ✅ 导入后缓存了 ${cachedCount} 个资源到本地目录`);
                }
            } catch (err) {
                console.warn('[useProjectIO] 导入后资源缓存失败（不影响使用）:', err);
            }
        }, 2000); // 延迟 2 秒，避免阻塞 UI

        schedule(() => {
            const imageNodes = processedNodes.filter(node => {
                if (!node.content || typeof node.content !== 'string' || !node.content.startsWith('data:image')) {
                    return false;
                }
                const size = detectImageSize(node.content);
                return size !== 'small' && size !== '8k';
            });

            if (imageNodes.length > 0) {
                const limit = getThumbnailPreloadLimit();
                const candidates = imageNodes.slice(0, limit);
                console.log(`[useProjectIO] 🖼️ 开始后台生成 ${candidates.length}/${imageNodes.length} 张图片的缩略图...`);

                void (async () => {
                    let processed = 0;
                    for (const node of candidates) {
                        if (!isCurrent()) return;
                        try {
                            if (node.content && !thumbnailStore.hasThumbnail(node.id)) {
                                await thumbnailStore.storeWithThumbnails(node.id, node.content);
                                processed++;
                            }
                        } catch {
                            // ignore single thumbnail error
                        }
                        await thumbnailPreloadSleep(120);
                    }
                    console.log(`[useProjectIO] ✅ 缩略图生成完成: ${processed}/${candidates.length}`);
                })();
            }
        }, 1000);
    }, 500);
}
