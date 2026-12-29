/**
 * 资源缓存队列 - 异步批量缓存，不阻塞主线程
 * 
 * 工作原理：
 * 1. 缓存请求进入队列
 * 2. 使用 requestIdleCallback 在浏览器空闲时处理
 * 3. 批量写入 IndexedDB，减少事务开销
 * 4. 支持优先级和去重
 */

import { assetStore, type AssetRecord } from './assetStore';

export interface CacheQueueItem {
    id: string;
    url: string;
    type: 'image' | 'video' | 'audio' | '3d';
    priority: number; // 0-100，越高越优先
    timestamp: number;
    retries: number;
}

interface CacheQueueConfig {
    // 批量处理的最大项数
    batchSize?: number;
    // 最大重试次数
    maxRetries?: number;
    // 单个项的超时时间（ms）
    itemTimeout?: number;
    // 队列处理的最大时间（ms）
    maxProcessTime?: number;
}

class AssetCacheQueue {
    private queue: Map<string, CacheQueueItem> = new Map();
    private processing = false;
    private idleCallbackId: number | null = null;
    private config: Required<CacheQueueConfig>;
    private stats = {
        queued: 0,
        processed: 0,
        failed: 0,
        skipped: 0
    };
    private paused = false; // 【新增】暂停标志

    constructor(config: CacheQueueConfig = {}) {
        this.config = {
            batchSize: config.batchSize ?? 5,
            maxRetries: config.maxRetries ?? 3,
            itemTimeout: config.itemTimeout ?? 30000,
            maxProcessTime: config.maxProcessTime ?? 5000
        };
    }

    /**
     * 添加资源到缓存队列
     * 如果已存在相同ID，则更新优先级
     */
    enqueue(
        id: string,
        url: string,
        type: CacheQueueItem['type'] = 'image',
        priority: number = 50
    ): void {
        // 去重：如果已存在，只更新优先级
        if (this.queue.has(id)) {
            const existing = this.queue.get(id)!;
            if (priority > existing.priority) {
                existing.priority = priority;
            }
            return;
        }

        // 添加到队列
        this.queue.set(id, {
            id,
            url,
            type,
            priority: Math.max(0, Math.min(100, priority)),
            timestamp: Date.now(),
            retries: 0
        });

        this.stats.queued++;

        // 触发处理
        this.scheduleProcessing();
    }

    /**
     * 批量添加资源到队列
     */
    enqueueBatch(
        items: Array<{ id: string; url: string; type?: CacheQueueItem['type']; priority?: number }>
    ): void {
        items.forEach(item => {
            this.enqueue(item.id, item.url, item.type || 'image', item.priority || 50);
        });
    }

    /**
     * 获取队列大小
     */
    getQueueSize(): number {
        return this.queue.size;
    }

    /**
     * 获取统计信息
     */
    getStats() {
        return { ...this.stats };
    }

    /**
     * 清空队列
     */
    clear(): void {
        this.queue.clear();
        if (this.idleCallbackId !== null) {
            cancelIdleCallback(this.idleCallbackId);
            this.idleCallbackId = null;
        }
        this.processing = false;
    }

    /**
     * 暂停队列处理
     */
    pause(): void {
        this.paused = true;
        if (this.idleCallbackId !== null) {
            cancelIdleCallback(this.idleCallbackId);
            this.idleCallbackId = null;
        }
        console.log('[AssetCacheQueue] 队列已暂停');
    }

    /**
     * 恢复队列处理
     */
    resume(): void {
        this.paused = false;
        if (this.queue.size > 0) {
            this.scheduleProcessing();
        }
        console.log('[AssetCacheQueue] 队列已恢复');
    }

    /**
     * 调度处理
     */
    private scheduleProcessing(): void {
        if (this.processing || this.queue.size === 0 || this.paused) {
            return;
        }

        // 优先使用 requestIdleCallback（浏览器空闲时处理）
        if (typeof requestIdleCallback !== 'undefined') {
            this.idleCallbackId = requestIdleCallback(
                () => this.processQueue(),
                { timeout: this.config.itemTimeout }
            );
        } else {
            // 降级方案：使用 setTimeout
            setTimeout(() => this.processQueue(), 0);
        }
    }

    /**
     * 处理队列中的资源
     */
    private async processQueue(): Promise<void> {
        if (this.processing || this.queue.size === 0) {
            return;
        }

        this.processing = true;
        const startTime = Date.now();

        try {
            // 按优先级排序
            const items = Array.from(this.queue.values())
                .sort((a, b) => b.priority - a.priority)
                .slice(0, this.config.batchSize);

            // 处理批次
            for (const item of items) {
                // 检查超时
                if (Date.now() - startTime > this.config.maxProcessTime) {
                    console.log('[AssetCacheQueue] 处理时间超限，暂停处理');
                    break;
                }

                // 【修复】processItem 返回 true 表示失败且已重新入队等待重试；
                // 只有「成功/跳过/重试耗尽」才从队列移除，避免重试项被立即删掉。
                const shouldRetry = await this.processItem(item);
                if (!shouldRetry) {
                    this.queue.delete(item.id);
                }
            }
        } catch (error) {
            console.error('[AssetCacheQueue] 处理队列出错:', error);
        } finally {
            this.processing = false;
            this.idleCallbackId = null;

            // 如果还有待处理项，继续调度
            if (this.queue.size > 0) {
                this.scheduleProcessing();
            }
        }
    }

    /**
     * 处理单个项
     * 【Vidu 修复】当 URL 与已缓存的 remoteUrl 不同时（同一 task 返回新视频），强制重新下载覆盖旧缓存
     */
    private async processItem(item: CacheQueueItem): Promise<boolean> {
        // 返回 true = 失败且已重新入队等待重试；false = 成功/跳过/重试耗尽，调用方从队列移除。
        try {
            const existing = await assetStore.getAssetRecord(item.id);
            if (existing) {
                if (existing.remoteUrl === item.url) {
                    this.stats.skipped++;
                    return false;
                }
                // URL 已变化（如 Vidu 刷新返回新视频），需要重新下载覆盖
            }

            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                await localCacheManager.ensureRestored();
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(item.id)) {
                    this.stats.skipped++;
                    return false;
                }
                // 视频：禁止 resolveLocalBlobByRemoteUrl（整文件进 JS）；已落盘或同 remoteUrl 直接跳过
                if (item.type === 'video' && localCacheManager.isAvailable()) {
                    const hitByRemote = localCacheManager.findAssetIdsByRemoteUrl(item.url).length > 0;
                    if (hitByRemote) {
                        this.stats.skipped++;
                        console.log(`[AssetCacheQueue] ✅ 本地已有同 URL 视频，跳过 Bypass CORS: ${item.id}`);
                        return false;
                    }
                    try {
                        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                        if (isCanvasLocalCacheMode()) {
                            const { downloadUrlToLocal } = await import('./helpers');
                            await downloadUrlToLocal(item.url, item.id);
                            this.stats.processed++;
                            void import('./historyOssBackup')
                                .then(({ ensureHistoryVideoPreviewThumbnailForAssetId }) => {
                                    void ensureHistoryVideoPreviewThumbnailForAssetId(item.id).catch(() => {});
                                })
                                .catch(() => {});
                            return false;
                        }
                    } catch (e) {
                        console.warn('[AssetCacheQueue] video downloadUrlToLocal failed:', item.id, e);
                    }
                }
                if (item.type !== 'video') {
                    const { resolveLocalBlobByRemoteUrl } = await import('./historyLocalAssetResolve');
                    const localBlob = await resolveLocalBlobByRemoteUrl(item.url);
                    if (localBlob?.size) {
                        const ok = await assetStore.saveBlobAsset(item.id, localBlob, item.url);
                        if (ok) {
                            this.stats.processed++;
                            console.log(`[AssetCacheQueue] ✅ 本地 manifest 命中，跳过下载: ${item.id}`);
                            return false;
                        }
                    }
                }
            } catch {
                /* ignore */
            }

            const success = await assetStore.saveAsset(item.id, item.url);

            if (success) {
                this.stats.processed++;
                console.log(`[AssetCacheQueue] ✅ 缓存完成: ${item.id}`);
                if (item.type === 'video') {
                    void import('./historyOssBackup')
                        .then(({ ensureHistoryVideoPreviewThumbnailForAssetId }) => {
                            void ensureHistoryVideoPreviewThumbnailForAssetId(item.id).catch(() => {});
                        })
                        .catch(() => {});
                }
                return false;
            }
            // 失败：未达最大重试则重新入队（processQueue 不再删除），否则计失败
            if (item.retries < this.config.maxRetries) {
                item.retries++;
                this.queue.set(item.id, item);
                console.debug(`[AssetCacheQueue] 缓存失败，重试 ${item.retries}/${this.config.maxRetries}: ${item.id}`);
                return true;
            }
            this.stats.failed++;
            console.error(`[AssetCacheQueue] ❌ 缓存失败（已达最大重试）: ${item.id}`);
            return false;
        } catch (error) {
            this.stats.failed++;
            console.error(`[AssetCacheQueue] ❌ 处理项出错: ${item.id}`, error);
            return false;
        }
    }
}

// 导出单例
export const assetCacheQueue = new AssetCacheQueue({
    batchSize: 5,           // 每批处理5个
    maxRetries: 2,          // 最多重试2次
    itemTimeout: 30000,     // 单项30秒超时
    maxProcessTime: 5000    // 每批最多处理5秒
});
