import { getDisplaySafeImageUrlSync } from './blobSerialization';
import { isBrowserOpaqueAssetUrl, lookupCanvasCardThumb } from './canvasCardThumbBridge';
import { isCanvasWebpExportSupported } from './globalOssMaterial';
import { volcengineTosDisplayUrl } from './ossFetchProxy';
import { shouldEncodeThumbnailAsPng } from './pngAlphaPreserve';
// 内联成 blob Worker：避免正式包单文件 + 自定义协议下模块 Worker 404，缩略图生成掉回主线程卡画布。
import ThumbnailWorker from '../workers/thumbnailWorker.ts?worker&inline';

/**
 * ThumbnailStore - 缩略图存储管理器
 * 
 * 核心功能：
 * 1. 显示用缩略图 / 提交用原图 分离处理
 * 2. 分层存储：缩略图(128px) / 预览图(256px) / 原图
 * 3. 仅对超过阈值的图片做缩略，小图直接显示
 * 4. 减少内存占用，提升大工程性能
 */

const DB_NAME = 'qiaodoumayi_thumbnail_store';
const DB_VERSION = 3; // 升级版本以支持新的 sizes store

// Store 名称
const STORES = {
    THUMBNAILS: 'thumbnails',    // 128px 缩略图（显示用，尽量小）
    PREVIEWS: 'previews',        // 256px 预览图（保留兼容）
    SIZES: 'sizes',              // 多尺寸缩略图存储（256px/512px/1024px/2048px）
    METADATA: 'metadata',        // 图片元信息
} as const;

// 【性能优化】显示用缩略图配置 - 尽量小以节省内存
const THUMBNAIL_CONFIG = {
    SIZE: 128,           // 显示用缩略图最大边 128px
    QUALITY: 0.5,        // 适度压缩
};

// 预览图配置（用于节点内展示，API 发送到预览窗口等；与 helpers.PREVIEW_CALLBACK_* 保持一致）
const PREVIEW_CONFIG = {
    MAX_SIZE: 256,       // 预览图最大边长 256px
    QUALITY: 0.36,
};
const PREVIEW_STALE_TOLERANCE_PX = 8;

// 【性能优化】仅对超过此像素尺寸的图片生成缩略图（宽或高 > 256 才缩放）
export const SCALE_THRESHOLD_PX = 256;
// 显示用推荐最大尺寸（列表/卡片等场景）
export const DISPLAY_THUMBNAIL_MAX = 150;

// 标准化缩略图尺寸（含 128px 用于小屏显示）
const STANDARD_THUMBNAIL_SIZES = [128, 256, 512, 1024, 2048] as const;
const THUMBNAIL_QUALITY_MAP: Record<number, number> = {
    128: 0.4,
    256: 0.55,
    512: 0.65,
    1024: 0.72,
    2048: 0.78,
};

// 内存缓存配置：【设备分档】统一交给 utils/deviceTier 决定上限
//   high: 500 缩略图 / 80 预览图
//   mid:  300 缩略图 / 50 预览图
//   low:  150 缩略图 / 25 预览图（16GB 集显机自动落到此档）
import { getDeviceTierConfig } from './deviceTier';
const DEVICE_TIER_THUMB = getDeviceTierConfig();
const CACHE_CONFIG = {
    MAX_THUMBNAILS: DEVICE_TIER_THUMB.thumbnailCacheMax,
    MAX_PREVIEWS: DEVICE_TIER_THUMB.previewCacheMax,
    /** 多尺寸缩略图内存缓存条数：随设备分档统一，不再硬编码 */
    MAX_SIZE_CACHE: DEVICE_TIER_THUMB.thumbnailCacheMax,
    // MAX_MEMORY_MB 仅用于诊断展示，按缩略图数量粗估（128px JPEG 约 0.1MB）
    MAX_MEMORY_MB: Math.round(DEVICE_TIER_THUMB.thumbnailCacheMax * 0.1 + DEVICE_TIER_THUMB.previewCacheMax * 0.5),
};

/** 按解码后 RGBA 计量，压力下砍半。ponytail: 全局预算，不做逐条引用计数。 */
const THUMB_DECODED_BUDGET_BYTES = 96 * 1024 * 1024;
let thumbnailDecodedPressure = false;
let usedDecodedBytes = 0;
const decodedBytesByCacheKey = new Map<string, number>();

export function setThumbnailDecodedPressure(on: boolean): void {
    thumbnailDecodedPressure = on;
}

function decodedBudgetBytes(): number {
    return thumbnailDecodedPressure ? Math.floor(THUMB_DECODED_BUDGET_BYTES / 2) : THUMB_DECODED_BUDGET_BYTES;
}

function estimateDecodedBytes(id: string, capPx: number): number {
    const meta = metadataCache.get(id);
    if (meta?.width && meta?.height) {
        const scale = Math.min(1, capPx / Math.max(meta.width, meta.height, 1));
        return Math.max(4096, Math.round(meta.width * scale * meta.height * scale * 4));
    }
    return capPx * capPx * 4;
}

function rememberDecoded(key: string, bytes: number): void {
    const prev = decodedBytesByCacheKey.get(key) || 0;
    usedDecodedBytes += bytes - prev;
    decodedBytesByCacheKey.set(key, bytes);
}

function forgetDecoded(key: string): void {
    const prev = decodedBytesByCacheKey.get(key) || 0;
    if (!prev) return;
    usedDecodedBytes = Math.max(0, usedDecodedBytes - prev);
    decodedBytesByCacheKey.delete(key);
}

interface ImageMetadata {
    id: string;
    originalSize: number;
    width: number;
    height: number;
    type: string;
    hasThumbnail: boolean;
    hasPreview: boolean;
    // 【深度优化】记录已生成的标准化尺寸
    availableSizes?: number[];
    createdAt: number;
    lastAccessed?: number; // 【深度工程优化】最后访问时间（用于LRU淘汰）
}

interface SizeThumbnailRecord {
    id: string;
    size: number;
    data: string;       // base64 或 blob URL
    size_bytes: number;
    createdAt: number;
}

interface ThumbnailRecord {
    id: string;
    data: string;       // base64 或 blob URL
    size: number;
}

/** 一次解码同时产出的 128 缩略图 + 256 预览图 + 原图像素尺寸 */
interface DualThumbResult {
    thumb: string;
    preview: string;
    width: number;
    height: number;
}

// 内存缓存
const thumbnailCache = new Map<string, string>();
const previewCache = new Map<string, string>();
// 【深度优化】多尺寸缩略图内存缓存：key = `${id}_${size}`
const sizeThumbnailCache = new Map<string, string>();
const metadataCache = new Map<string, ImageMetadata>();
// getPreview 尺寸校验结果缓存：key=id → 对应 data 字符串引用 + 是否 ≤264px，避免热路径每次命中重新解码
const previewCurrentityCache = new Map<string, { data: string; current: boolean }>();
const PREVIEW_CURRENTITY_CACHE_MAX = 1024;

// LRU 访问顺序
const thumbnailAccessOrder: string[] = [];
const previewAccessOrder: string[] = [];
const sizeThumbnailAccessOrder: string[] = [];

class ThumbnailStore {
    private db: IDBDatabase | null = null;
    private initPromise: Promise<void> | null = null;
    private initFailed = false;

    /**
     * 初始化 IndexedDB
     */
    async init(): Promise<void> {
        if (this.initFailed) return;
        if (this.db) return;
        if (this.initPromise) return this.initPromise;

        this.initPromise = new Promise<void>((resolve, reject) => {
            try {
                if (typeof indexedDB === 'undefined') {
                    console.warn('[ThumbnailStore] IndexedDB not available');
                    resolve();
                    return;
                }

                const request = indexedDB.open(DB_NAME, DB_VERSION);

                request.onerror = () => {
                    console.error('[ThumbnailStore] Failed to open IndexedDB:', request.error);
                    this.initFailed = true;
                    resolve();
                };

                request.onsuccess = () => {
                    this.db = request.result;
                    console.log('[ThumbnailStore] IndexedDB initialized');
                    resolve();
                };

                request.onupgradeneeded = (event) => {
                    const db = (event.target as IDBOpenDBRequest).result;
                    
                    // 创建缩略图 store
                    if (!db.objectStoreNames.contains(STORES.THUMBNAILS)) {
                        db.createObjectStore(STORES.THUMBNAILS, { keyPath: 'id' });
                    }
                    
                    // 创建预览图 store
                    if (!db.objectStoreNames.contains(STORES.PREVIEWS)) {
                        db.createObjectStore(STORES.PREVIEWS, { keyPath: 'id' });
                    }
                    
                    // 【深度优化】创建多尺寸缩略图 store（复合主键：id + size）
                    if (!db.objectStoreNames.contains(STORES.SIZES)) {
                        const sizesStore = db.createObjectStore(STORES.SIZES, { keyPath: ['id', 'size'] });
                        sizesStore.createIndex('byId', 'id', { unique: false });
                        sizesStore.createIndex('bySize', 'size', { unique: false });
                    }
                    
                    // 创建元信息 store
                    if (!db.objectStoreNames.contains(STORES.METADATA)) {
                        const metaStore = db.createObjectStore(STORES.METADATA, { keyPath: 'id' });
                        metaStore.createIndex('createdAt', 'createdAt', { unique: false });
                    }
                    
                    console.log('[ThumbnailStore] Object stores created');
                };
            } catch (error) {
                console.error('[ThumbnailStore] Init error:', error);
                this.initFailed = true;
                resolve();
            }
        });

        // 添加超时
        const timeout = new Promise<void>((_, reject) => {
            setTimeout(() => reject(new Error('Timeout')), 5000);
        });

        try {
            await Promise.race([this.initPromise, timeout]);
        } catch {
            this.initFailed = true;
        }
    }

    /**
     * 生成缩略图 ID
     */
    generateId(originalId: string, type: 'thumb' | 'preview'): string {
        return `${type}_${originalId}`;
    }

    // 【深度工程优化】Worker实例（懒加载）
    private workerRef: Worker | null = null;
    private workerReady = false;
    private workerBusy = false;
    private workerQueue: Array<{
        id: string;
        imageData: string;
        maxSize: number;
        quality: number;
        resolve: (data: string) => void;
        reject: (error: Error) => void;
        /** 派发时刻开始计时的超时句柄（仅当前正在执行项持有） */
        timeoutId?: ReturnType<typeof setTimeout>;
    }> = [];

    /** Worker 单任务超时：派发后仍未返回则降级主线程，避免 Worker 挂起导致队列永久卡死 */
    private static readonly WORKER_ITEM_TIMEOUT_MS = 10_000;

    /** 双尺寸生成（generate-dual）在途任务：与单图 workerQueue 分离，按 id 归集结果 */
    private dualPending = new Map<
        string,
        {
            resolve: (r: DualThumbResult) => void;
            reject: (e: Error) => void;
            timeoutId?: ReturnType<typeof setTimeout>;
            imageData: string;
            thumbSize: number;
            thumbQuality: number;
            previewSize: number;
            previewQuality: number;
        }
    >();

    private dispatchNextWorkerItem(): void {
        if (this.workerBusy || !this.workerReady || !this.workerRef) return;
        const item = this.workerQueue[0];
        if (!item) return;
        this.workerBusy = true;
        // 派发时刻才开始计时：排队中的项不参与超时，避免长队列被误判。
        item.timeoutId = setTimeout(() => {
            this.workerQueue = this.workerQueue.filter((q) => q.id !== item.id);
            this.workerBusy = false;
            this.generateThumbnailMainThread(item.imageData, item.maxSize, item.quality)
                .then(item.resolve)
                .catch(item.reject);
            this.dispatchNextWorkerItem();
        }, ThumbnailStore.WORKER_ITEM_TIMEOUT_MS);
        this.workerRef.postMessage({
            type: 'generate',
            id: item.id,
            imageData: item.imageData,
            maxSize: item.maxSize,
            quality: item.quality,
        });
    }
    
    /**
     * 初始化Worker（懒加载）
     */
    private async initWorker(): Promise<Worker | null> {
        if (this.workerRef && this.workerReady) {
            return this.workerRef;
        }
        
        // 检查是否支持OffscreenCanvas和Worker
        if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') {
            console.warn('[ThumbnailStore] OffscreenCanvas or Worker not supported, falling back to main thread');
            return null;
        }
        
        try {
            this.workerRef = new ThumbnailWorker();
            
            this.workerRef.onmessage = (e: MessageEvent<{ type: string; id: string; thumbnailData: string; error?: string }>) => {
                const result = e.data as {
                    type: string;
                    id: string;
                    thumbnailData?: string;
                    thumbData?: string;
                    previewData?: string;
                    sourceWidth?: number;
                    sourceHeight?: number;
                    error?: string;
                };
                if (result.type === 'dual-result') {
                    const pending = this.dualPending.get(result.id);
                    if (pending) {
                        if (pending.timeoutId) clearTimeout(pending.timeoutId);
                        this.dualPending.delete(result.id);
                        if (result.error) {
                            this.generateDualMainThread(
                                pending.imageData,
                                pending.thumbSize,
                                pending.thumbQuality,
                                pending.previewSize,
                                pending.previewQuality,
                            )
                                .then(pending.resolve)
                                .catch(pending.reject);
                        } else {
                            pending.resolve({
                                thumb: result.thumbData || '',
                                preview: result.previewData || '',
                                width: result.sourceWidth || 0,
                                height: result.sourceHeight || 0,
                            });
                        }
                    }
                    return;
                }

                const queueItem = this.workerQueue.find(item => item.id === result.id);
                
                if (queueItem) {
                    if (queueItem.timeoutId) {
                        clearTimeout(queueItem.timeoutId);
                        queueItem.timeoutId = undefined;
                    }
                    if (result.error) {
                        // Worker 内报错（如旧环境 Image 不可用）：降级到主线程，避免控制台刷屏与卡顿
                        this.generateThumbnailMainThread(queueItem.imageData, queueItem.maxSize, queueItem.quality)
                            .then(queueItem.resolve)
                            .catch(queueItem.reject);
                    } else {
                        queueItem.resolve(result.thumbnailData || '');
                    }
                    // 从队列中移除
                    this.workerQueue = this.workerQueue.filter(item => item.id !== result.id);
                    this.workerBusy = false;
                    this.dispatchNextWorkerItem();
                }
            };
            
            this.workerRef.onerror = (error) => {
                console.error('[ThumbnailStore] Worker error:', error);
                this.workerRef?.terminate();
                // 清掉仍在计时/排队项的超时句柄，避免 worker 已销毁仍触发降级派发
                for (const item of this.workerQueue) {
                    if (item.timeoutId) clearTimeout(item.timeoutId);
                }
                // 降级到主线程处理队列中的任务
                const pending = this.workerQueue.splice(0);
                void (async () => {
                    for (const item of pending) {
                        try {
                            item.resolve(await this.generateThumbnailMainThread(
                                item.imageData,
                                item.maxSize,
                                item.quality,
                            ));
                        } catch (fallbackError) {
                            item.reject(fallbackError instanceof Error ? fallbackError : new Error(String(fallbackError)));
                        }
                    }
                })();
                // 双尺寸在途任务同样降级主线程
                for (const [, dual] of this.dualPending) {
                    if (dual.timeoutId) clearTimeout(dual.timeoutId);
                    this.generateDualMainThread(
                        dual.imageData,
                        dual.thumbSize,
                        dual.thumbQuality,
                        dual.previewSize,
                        dual.previewQuality,
                    )
                        .then(dual.resolve)
                        .catch(dual.reject);
                }
                this.dualPending.clear();
                this.workerRef = null;
                this.workerReady = false;
                this.workerBusy = false;
            };
            
            this.workerReady = true;
            return this.workerRef;
        } catch (error) {
            console.warn('[ThumbnailStore] Failed to create Worker, falling back to main thread:', error);
            return null;
        }
    }
    
    /**
     * 在主线程生成缩略图（降级方案）
     */
    private async generateThumbnailMainThread(
        imageData: string, 
        maxSize: number, 
        quality: number
    ): Promise<string> {
        imageData = this.loadableImageData(imageData);
        if (!imageData) return '';
        return new Promise((resolve, reject) => {
            const img = new Image();
            // blob/data 设 crossOrigin 会在部分 WebView2 下导致加载失败
            if (/^https?:\/\//i.test(imageData)) {
                img.crossOrigin = 'anonymous';
            }
            // 【修复】Chrome/WebView2 对 data URL 有 ~2MB 限制，超出会 net::ERR_INVALID_URL，先转为 blob URL
            const srcUrl = getDisplaySafeImageUrlSync(imageData);
            
            img.onload = () => {
                try {
                    if (srcUrl !== imageData) try { URL.revokeObjectURL(srcUrl); } catch { /* ignore */ }
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d', { alpha: true });
                    
                    if (!ctx) {
                        resolve(imageData);
                        return;
                    }
                    
                    // 计算缩放尺寸
                    let width = img.naturalWidth;
                    let height = img.naturalHeight;
                    
                    if (width > maxSize || height > maxSize) {
                        const ratio = Math.min(maxSize / width, maxSize / height);
                        width = Math.round(width * ratio);
                        height = Math.round(height * ratio);
                    }
                    
                    canvas.width = width;
                    canvas.height = height;
                    
                    // 启用图像平滑
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'medium';
                    ctx.drawImage(img, 0, 0, width, height);

                    const mimeType = shouldEncodeThumbnailAsPng({
                        imageData,
                        ctx,
                        width,
                        height,
                    })
                        ? 'image/png'
                        : isCanvasWebpExportSupported()
                          ? 'image/webp'
                          : 'image/jpeg';
                    const result = canvas.toDataURL(mimeType, quality);
                    resolve(result);
                } catch (err) {
                    console.warn('[ThumbnailStore] Generate thumbnail failed:', err);
                    resolve(imageData);
                }
            };
            
            img.onerror = () => {
                console.warn('[ThumbnailStore] Image load failed');
                if (srcUrl !== imageData) try { URL.revokeObjectURL(srcUrl); } catch { /* ignore */ }
                resolve(imageData);
            };
            img.src = srcUrl;
        });
    }

    /** 主线程双尺寸生成（降级方案）：一次 decode 原图，绘制 128 与 256 两个 canvas */
    private async generateDualMainThread(
        imageData: string,
        thumbSize: number,
        thumbQuality: number,
        previewSize: number,
        previewQuality: number,
    ): Promise<DualThumbResult> {
        imageData = this.loadableImageData(imageData);
        if (!imageData) return { thumb: '', preview: '', width: 0, height: 0 };
        return new Promise((resolve) => {
            const img = new Image();
            if (/^https?:\/\//i.test(imageData)) {
                img.crossOrigin = 'anonymous';
            }
            const srcUrl = getDisplaySafeImageUrlSync(imageData);

            img.onload = () => {
                try {
                    if (srcUrl !== imageData) try { URL.revokeObjectURL(srcUrl); } catch { /* ignore */ }
                    const render = (maxSize: number, quality: number): string => {
                        let width = img.naturalWidth;
                        let height = img.naturalHeight;
                        if (width > maxSize || height > maxSize) {
                            const ratio = Math.min(maxSize / width, maxSize / height);
                            width = Math.round(width * ratio);
                            height = Math.round(height * ratio);
                        }
                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d', { alpha: true });
                        if (!ctx) return imageData;
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'medium';
                        ctx.drawImage(img, 0, 0, width, height);
                        const outMime = shouldEncodeThumbnailAsPng({
                            imageData,
                            ctx,
                            width,
                            height,
                        })
                            ? 'image/png'
                            : isCanvasWebpExportSupported()
                              ? 'image/webp'
                              : 'image/jpeg';
                        return canvas.toDataURL(outMime, quality);
                    };
                    resolve({
                        thumb: render(thumbSize, thumbQuality),
                        preview: render(previewSize, previewQuality),
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                    });
                } catch (err) {
                    console.warn('[ThumbnailStore] Generate dual thumbnail failed:', err);
                    resolve({ thumb: imageData, preview: imageData, width: img.naturalWidth, height: img.naturalHeight });
                }
            };

            img.onerror = () => {
                console.warn('[ThumbnailStore] Image load failed (dual)');
                if (srcUrl !== imageData) try { URL.revokeObjectURL(srcUrl); } catch { /* ignore */ }
                resolve({ thumb: imageData, preview: imageData, width: 0, height: 0 });
            };
            img.src = srcUrl;
        });
    }

    private dualActiveCount = 0;
    private readonly dualMaxConcurrency = 2;
    private dualSlotWaiters: Array<() => void> = [];

    private acquireDualSlot(): Promise<void> {
        if (this.dualActiveCount < this.dualMaxConcurrency) {
            this.dualActiveCount++;
            return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
            this.dualSlotWaiters.push(() => {
                this.dualActiveCount++;
                resolve();
            });
        });
    }

    private releaseDualSlot(): void {
        this.dualActiveCount = Math.max(0, this.dualActiveCount - 1);
        const next = this.dualSlotWaiters.shift();
        if (next) next();
    }

    /**
     * 一次解码同时生成 128 缩略图 + 256 预览图（优先 Worker 单次 createImageBitmap）。
     * storeWithThumbnails 走此路径，避免原图被重复 fetch + decode 三次。
     * 【性能】通过 dualMaxConcurrency=2 限制并发解码数，防止批量导入 4K 图造成 GB 级内存尖峰。
     */
    async generateThumbnailAndPreview(
        imageData: string,
        thumbSize: number = THUMBNAIL_CONFIG.SIZE,
        thumbQuality: number = THUMBNAIL_CONFIG.QUALITY,
        previewSize: number = PREVIEW_CONFIG.MAX_SIZE,
        previewQuality: number = PREVIEW_CONFIG.QUALITY,
    ): Promise<DualThumbResult> {
        imageData = this.loadableImageData(imageData);
        if (!imageData) return { thumb: '', preview: '', width: 0, height: 0 };
        await this.acquireDualSlot();
        try {
            const worker = await this.initWorker();
            if (worker && this.workerReady) {
                return await new Promise<DualThumbResult>((resolve, reject) => {
                    const id = `dual_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                    const timeoutId = setTimeout(() => {
                        this.dualPending.delete(id);
                        this.generateDualMainThread(imageData, thumbSize, thumbQuality, previewSize, previewQuality)
                            .then(resolve)
                            .catch(reject);
                    }, 30_000);
                    this.dualPending.set(id, {
                        resolve,
                        reject,
                        timeoutId,
                        imageData,
                        thumbSize,
                        thumbQuality,
                        previewSize,
                        previewQuality,
                    });
                    worker.postMessage({
                        type: 'generate-dual',
                        id,
                        imageData,
                        thumbSize,
                        thumbQuality,
                        previewSize,
                        previewQuality,
                    });
                });
            }
            if (typeof requestIdleCallback !== 'undefined') {
                return await new Promise<DualThumbResult>((resolve) => {
                    requestIdleCallback(() => {
                        this.generateDualMainThread(imageData, thumbSize, thumbQuality, previewSize, previewQuality)
                            .then(resolve)
                            .catch(() => resolve({ thumb: imageData, preview: imageData, width: 0, height: 0 }));
                    });
                });
            }
            return await this.generateDualMainThread(imageData, thumbSize, thumbQuality, previewSize, previewQuality);
        } finally {
            this.releaseDualSlot();
        }
    }
    
    /**
     * 【深度工程优化】从原图生成缩略图（优先使用Worker）
     */
    async generateThumbnail(imageData: string, maxSize: number = THUMBNAIL_CONFIG.SIZE, quality: number = THUMBNAIL_CONFIG.QUALITY): Promise<string> {
        // 火山 TOS 没有 CORS 头，Worker 里直接 fetch 会刷 “Access to image/fetch”。
        imageData = this.loadableImageData(imageData);
        if (!imageData) return '';
        // 尝试使用Worker
        const worker = await this.initWorker();
        
        if (worker && this.workerReady) {
            return new Promise((resolve, reject) => {
                const id = `thumb_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                
                // 添加到队列
                this.workerQueue.push({
                    id,
                    imageData,
                    maxSize,
                    quality,
                    resolve,
                    reject,
                });
                
                // 发送消息到Worker
                this.dispatchNextWorkerItem();
                
                // 超时处理（5秒）
                /* Legacy per-item timeout disabled: queued work is dispatched one at a time.
                setTimeout(() => {
                    const queueItem = this.workerQueue.find(item => item.id === id);
                    if (false && queueItem) {
                        this.workerQueue = this.workerQueue.filter(item => item.id !== id);
                        // 降级到主线程
                        this.generateThumbnailMainThread(imageData, maxSize, quality)
                            .then(resolve)
                            .catch(reject);
                    }
                }, 5000); */
            });
        }
        
        // 降级：使用requestIdleCallback分批处理（如果浏览器支持）
        if (typeof requestIdleCallback !== 'undefined') {
            return new Promise((resolve) => {
                requestIdleCallback(() => {
                    this.generateThumbnailMainThread(imageData, maxSize, quality)
                        .then(resolve)
                        .catch(() => resolve(imageData));
                });
            });
        }
        
        // 最终降级：直接在主线程处理
        return this.generateThumbnailMainThread(imageData, maxSize, quality);
    }

    /**
     * 获取图片尺寸
     */
    /** asset://素材编号浏览器无法加载。能对上项目图时换成公网地址，否则直接跳过。 */
    private loadableImageData(imageData: string): string {
        const raw = volcengineTosDisplayUrl(String(imageData || '').trim());
        if (!raw || !isBrowserOpaqueAssetUrl(raw)) return raw;
        const known = lookupCanvasCardThumb(raw);
        return known && !isBrowserOpaqueAssetUrl(known) ? known : '';
    }

    async getImageDimensions(imageData: string): Promise<{ width: number; height: number }> {
        const src = this.loadableImageData(imageData);
        if (!src) return { width: 0, height: 0 };
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                resolve({ width: img.naturalWidth, height: img.naturalHeight });
            };
            img.onerror = () => {
                resolve({ width: 0, height: 0 });
            };
            img.src = src;
        });
    }

    private async isPreviewDataCurrent(data: string): Promise<boolean> {
        const dims = await this.getImageDimensions(data);
        if (dims.width <= 0 || dims.height <= 0) return true;
        return Math.max(dims.width, dims.height) <= PREVIEW_CONFIG.MAX_SIZE + PREVIEW_STALE_TOLERANCE_PX;
    }

    /** 带缓存的尺寸校验：同 id 且 data 引用不变时复用上次解码结论，避免 getPreview 热路径反复解码 */
    private async isPreviewDataCurrentCached(id: string, data: string): Promise<boolean> {
        const known = previewCurrentityCache.get(id);
        if (known && known.data === data) return known.current;
        const current = await this.isPreviewDataCurrent(data);
        previewCurrentityCache.set(id, { data, current });
        while (previewCurrentityCache.size > PREVIEW_CURRENTITY_CACHE_MAX) {
            const oldestKey = previewCurrentityCache.keys().next().value as string | undefined;
            if (!oldestKey) break;
            previewCurrentityCache.delete(oldestKey);
        }
        return current;
    }

    /**
     * 【深度优化】生成并存储标准化尺寸缩略图（256px/512px/1024px/2048px）
     * 永久缓存到IndexedDB，避免重复resize
     */
    async generateAndStoreStandardSizes(id: string, originalData: string): Promise<void> {
        await this.init();
        
        if (!originalData.startsWith('data:image')) {
            return;
        }
        
        const dimensions = await this.getImageDimensions(originalData);
        const originalWidth = dimensions.width;
        const originalHeight = dimensions.height;
        
        // 只对超过 SCALE_THRESHOLD_PX 的图生成多尺寸，且只生成小于等于原图尺寸的
        const needsStandardSizes = originalWidth > SCALE_THRESHOLD_PX || originalHeight > SCALE_THRESHOLD_PX;
        const sizesToGenerate = needsStandardSizes
            ? STANDARD_THUMBNAIL_SIZES.filter(size => originalWidth > size || originalHeight > size)
            : [];
        
        if (sizesToGenerate.length === 0) {
            return; // 原图太小，不需要生成缩略图
        }
        
        try {
            // 并行生成所有尺寸的缩略图
            const thumbnailPromises = sizesToGenerate.map(size => 
                this.generateThumbnail(originalData, size, THUMBNAIL_QUALITY_MAP[size] || 0.7)
                    .then(data => ({ size, data }))
            );
            
            const thumbnails = await Promise.all(thumbnailPromises);
            
            // 存储到IndexedDB
            if (this.db) {
                const transaction = this.db.transaction([STORES.SIZES, STORES.METADATA], 'readwrite');
                const sizesStore = transaction.objectStore(STORES.SIZES);
                const metaStore = transaction.objectStore(STORES.METADATA);
                
                // 存储每个尺寸的缩略图（使用复合主键）
                thumbnails.forEach(({ size, data }) => {
                    const record: SizeThumbnailRecord = {
                        id,
                        size,
                        data,
                        size_bytes: data.length * 2,
                        createdAt: Date.now(),
                    };
                    // 使用复合主键 [id, size] 存储
                    sizesStore.put(record);
                    
                    // 更新内存缓存
                    const cacheKey = `${id}_${size}`;
                    this.updateSizeThumbnailCache(cacheKey, data);
                });
                
                // 更新元信息，记录可用的尺寸
                const metadata = metadataCache.get(id) || {
                    id,
                    originalSize: originalData.length * 2,
                    width: originalWidth,
                    height: originalHeight,
                    type: 'image',
                    hasThumbnail: false,
                    hasPreview: false,
                    availableSizes: [],
                    createdAt: Date.now(),
                };
                metadata.availableSizes = thumbnails.map(t => t.size);
                metadataCache.set(id, metadata);
                metaStore.put(metadata);
                
                await new Promise<void>((resolve, reject) => {
                    transaction.oncomplete = () => resolve();
                    transaction.onerror = () => reject(transaction.error);
                });
            }
            
            console.log(`[ThumbnailStore] ✅ Stored ${thumbnails.length} standard sizes for ${id}:`, sizesToGenerate);
        } catch (error) {
            console.warn('[ThumbnailStore] Failed to generate standard sizes:', error);
        }
    }
    
    /**
     * 【深度工程优化】更新元数据访问时间（用于 LRU 淘汰）
     */
    private async updateAccessTime(id: string): Promise<void> {
        const meta = metadataCache.get(id);
        if (meta) {
            meta.lastAccessed = Date.now();
        }
    }
    
    /**
     * 【深度优化】获取最匹配的已缓存缩略图尺寸
     * 根据目标尺寸选择最接近的已缓存尺寸
     */
    async getBestMatchThumbnail(id: string, targetSize: number): Promise<string | null> {
        await this.init();
        
        // 【深度工程优化】更新访问时间（异步，不阻塞）
        this.updateAccessTime(id).catch(() => {});
        
        // 检查内存缓存
        const cacheKey = `${id}_${targetSize}`;
        if (sizeThumbnailCache.has(cacheKey)) {
            const idx = sizeThumbnailAccessOrder.indexOf(cacheKey);
            if (idx > -1) {
                sizeThumbnailAccessOrder.splice(idx, 1);
                sizeThumbnailAccessOrder.push(cacheKey);
            }
            return sizeThumbnailCache.get(cacheKey) || null;
        }
        
        // 查找最匹配的尺寸（选择小于等于targetSize的最大尺寸，或大于targetSize的最小尺寸）
        const metadata = metadataCache.get(id);
        const availableSizes = metadata?.availableSizes || [];
        
        if (availableSizes.length === 0 && this.db) {
            // 从IndexedDB加载元信息
            const meta = await new Promise<ImageMetadata | null>((resolve) => {
                try {
                    const transaction = this.db!.transaction([STORES.METADATA], 'readonly');
                    const store = transaction.objectStore(STORES.METADATA);
                    const request = store.get(id);
                    request.onsuccess = () => resolve(request.result || null);
                    request.onerror = () => resolve(null);
                } catch {
                    resolve(null);
                }
            });
            
            if (meta) {
                metadataCache.set(id, meta);
                availableSizes.push(...(meta.availableSizes || []));
            }
        }
        
        // 选择最匹配的尺寸
        let bestSize: number | null = null;
        if (availableSizes.length > 0) {
            // 优先选择小于等于targetSize的最大尺寸
            const smallerSizes = availableSizes.filter(s => s <= targetSize);
            if (smallerSizes.length > 0) {
                bestSize = Math.max(...smallerSizes);
            } else {
                // 如果没有更小的，选择大于targetSize的最小尺寸
                bestSize = Math.min(...availableSizes);
            }
        }
        
        if (!bestSize) {
            return null;
        }
        
        // 从IndexedDB加载
        if (this.db) {
            return new Promise((resolve) => {
                try {
                    const transaction = this.db!.transaction([STORES.SIZES], 'readonly');
                    const store = transaction.objectStore(STORES.SIZES);
                    // 使用复合主键查询
                    const request = store.get([id, bestSize]);
                    
                    request.onsuccess = () => {
                        const record = request.result as SizeThumbnailRecord | undefined;
                        if (record) {
                            const cacheKey = `${id}_${bestSize}`;
                            this.updateSizeThumbnailCache(cacheKey, record.data);
                            resolve(record.data);
                        } else {
                            resolve(null);
                        }
                    };
                    
                    request.onerror = () => resolve(null);
                } catch {
                    resolve(null);
                }
            });
        }
        
        return null;
    }
    
    /**
     * 更新多尺寸缩略图缓存（LRU）
     */
    private updateSizeThumbnailCache(cacheKey: string, data: string): void {
        const idx = sizeThumbnailAccessOrder.indexOf(cacheKey);
        if (idx > -1) {
            sizeThumbnailAccessOrder.splice(idx, 1);
        }
        sizeThumbnailAccessOrder.push(cacheKey);
        
        // 清理超出限制的缓存（随设备分档）
        const MAX_SIZE_CACHE = CACHE_CONFIG.MAX_SIZE_CACHE;
        while (sizeThumbnailCache.size >= MAX_SIZE_CACHE && sizeThumbnailAccessOrder.length > 0) {
            const oldKey = sizeThumbnailAccessOrder.shift();
            if (oldKey) {
                sizeThumbnailCache.delete(oldKey);
            }
        }
        
        sizeThumbnailCache.set(cacheKey, data);
    }

    /** http(s)/blob/data 图片源统一转为 data URL，供缩略图生成使用 */
    private async normalizeImageSourceToDataUrl(source: string): Promise<string | null> {
        const s = String(source || '').trim();
        if (!s) return null;
        if (s.startsWith('data:image')) return s;
        if (s.startsWith('blob:') || s.startsWith('http://') || s.startsWith('https://')) {
            try {
                const res = await fetch(s);
                if (!res.ok) return null;
                const blob = await res.blob();
                if (!blob.type.startsWith('image/')) return null;
                return await new Promise<string>((resolve, reject) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(fr.result as string);
                    fr.onerror = () => reject(fr.error);
                    fr.readAsDataURL(blob);
                });
            } catch {
                return null;
            }
        }
        return null;
    }

    /** 直接写入 256px 预览图（WebP data URL），与本地 thumbnails/preview_* 一致 */
    async storePreviewOnly(id: string, previewDataUrl: string): Promise<void> {
        if (!previewDataUrl.startsWith('data:image')) return;
        await this.init();
        this.updatePreviewCache(id, previewDataUrl);
        if (!this.db) return;
        const transaction = this.db.transaction([STORES.PREVIEWS], 'readwrite');
        transaction.objectStore(STORES.PREVIEWS).put({
            id,
            data: previewDataUrl,
            size: previewDataUrl.length * 2,
        });
        await new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }

    /**
     * 存储图片的缩略图和预览图
     * 【性能优化】仅对超过阈值（尺寸>256px 或 体积>50KB）的图片生成缩略图
     */
    async storeWithThumbnails(id: string, originalData: string): Promise<void> {
        await this.init();

        const dataUrl = await this.normalizeImageSourceToDataUrl(originalData);
        if (!dataUrl) return;

        const originalSize = dataUrl.length * 2;
        
        try {
            // 一次解码同时产出 128 缩略图 + 256 预览图 + 原图像素尺寸（Worker 单次 createImageBitmap）。
            // 旧实现 = getImageDimensions 解码 1 次 + 两次 generateThumbnail 各解码 1 次，共 3 次，现收敛为 1 次。
            const { thumb: thumbnail, preview, width, height } =
                await this.generateThumbnailAndPreview(
                    dataUrl,
                    THUMBNAIL_CONFIG.SIZE,
                    THUMBNAIL_CONFIG.QUALITY,
                    PREVIEW_CONFIG.MAX_SIZE,
                    PREVIEW_CONFIG.QUALITY,
                );
            const needsThumbnail =
                originalSize >= 50 * 1024 || // 体积 > 50KB
                width > SCALE_THRESHOLD_PX ||
                height > SCALE_THRESHOLD_PX;
            
            if (!needsThumbnail) {
                // 小图不生成缩略图；用户拖入的原图已由 assetStore → local/ 只存一份，此处不再写磁盘避免重复文件
                return;
            }
            
            // 【与旧版一致】不再在 storeWithThumbnails 中生成 256/512/1024/2048 标准尺寸，仅保留 64 缩略图 + 400 预览图，避免导入后主线程大量生成导致帧率掉到 15。旧版无 STANDARD_THUMBNAIL_SIZES。
            // this.generateAndStoreStandardSizes(id, originalData).catch(...) 已禁用
            
            // 存储元信息
            const metadata: ImageMetadata = {
                id,
                originalSize,
                width,
                height,
                type: 'image',
                hasThumbnail: true,
                hasPreview: true,
                createdAt: Date.now(),
            };
            
            // 存储到 IndexedDB
            if (this.db) {
                const transaction = this.db.transaction(
                    [STORES.THUMBNAILS, STORES.PREVIEWS, STORES.METADATA],
                    'readwrite'
                );
                
                const thumbStore = transaction.objectStore(STORES.THUMBNAILS);
                const previewStore = transaction.objectStore(STORES.PREVIEWS);
                const metaStore = transaction.objectStore(STORES.METADATA);
                
                thumbStore.put({ id, data: thumbnail, size: thumbnail.length * 2 });
                previewStore.put({ id, data: preview, size: preview.length * 2 });
                metaStore.put(metadata);
                
                await new Promise<void>((resolve, reject) => {
                    transaction.oncomplete = () => resolve();
                    transaction.onerror = () => reject(transaction.error);
                });
            }
            
            // 更新内存缓存
            this.updateThumbnailCache(id, thumbnail);
            this.updatePreviewCache(id, preview);
            metadataCache.set(id, metadata);
            
            // 【资源缓存】仅保存 256px 预览图到 thumbnails/（local/ 只保留用户原图，避免与 preview_* 重复）
            import('../hooks/useCacheDirectory').then(({ localCacheManager }) => {
                if (localCacheManager.isAvailable()) {
                    localCacheManager.saveThumbnail(id, preview, 'preview').catch((e) => {
                        console.warn('[ThumbnailStore] 预览图(256px)保存到本地失败:', e);
                    });
                }
            }).catch((e) => {
                console.warn('[ThumbnailStore] 加载 LocalCacheManager 失败:', e);
            });
            
            console.log('[ThumbnailStore] Stored thumbnails for:', id, 
                'thumb:', Math.round(thumbnail.length / 1024), 'KB',
                'preview:', Math.round(preview.length / 1024), 'KB');
                
        } catch (error) {
            console.warn('[ThumbnailStore] Store failed:', error);
        }
    }

    /**
     * 更新缩略图缓存（LRU）
     */
    private updateThumbnailCache(id: string, data: string): void {
        const idx = thumbnailAccessOrder.indexOf(id);
        if (idx > -1) thumbnailAccessOrder.splice(idx, 1);
        thumbnailAccessOrder.push(id);
        rememberDecoded(`thumb:${id}`, estimateDecodedBytes(id, THUMBNAIL_CONFIG.SIZE));

        while (
            (thumbnailCache.size >= CACHE_CONFIG.MAX_THUMBNAILS || usedDecodedBytes > decodedBudgetBytes()) &&
            thumbnailAccessOrder.length > 0
        ) {
            const oldId = thumbnailAccessOrder[0];
            if (!oldId || oldId === id) break;
            thumbnailAccessOrder.shift();
            thumbnailCache.delete(oldId);
            forgetDecoded(`thumb:${oldId}`);
        }

        thumbnailCache.set(id, data);
    }

    /**
     * 更新预览图缓存（LRU）
     */
    private updatePreviewCache(id: string, data: string): void {
        previewCurrentityCache.delete(id);
        const idx = previewAccessOrder.indexOf(id);
        if (idx > -1) previewAccessOrder.splice(idx, 1);
        previewAccessOrder.push(id);
        rememberDecoded(`preview:${id}`, estimateDecodedBytes(id, PREVIEW_CONFIG.MAX_SIZE));

        while (
            (previewCache.size >= CACHE_CONFIG.MAX_PREVIEWS || usedDecodedBytes > decodedBudgetBytes()) &&
            previewAccessOrder.length > 0
        ) {
            const oldId = previewAccessOrder[0];
            if (!oldId || oldId === id) break;
            previewAccessOrder.shift();
            previewCache.delete(oldId);
            previewCurrentityCache.delete(oldId);
            forgetDecoded(`preview:${oldId}`);
        }

        previewCache.set(id, data);
    }

    /**
     * 获取缩略图
     */
    async getThumbnail(id: string): Promise<string | null> {
        // 先检查内存缓存
        if (thumbnailCache.has(id)) {
            // 更新访问顺序
            const idx = thumbnailAccessOrder.indexOf(id);
            if (idx > -1) {
                thumbnailAccessOrder.splice(idx, 1);
                thumbnailAccessOrder.push(id);
            }
            return thumbnailCache.get(id) || null;
        }
        
        // 从 IndexedDB 加载
        await this.init();
        if (!this.db) return null;
        
        return new Promise((resolve) => {
            try {
                const transaction = this.db!.transaction([STORES.THUMBNAILS], 'readonly');
                const store = transaction.objectStore(STORES.THUMBNAILS);
                const request = store.get(id);
                
                request.onsuccess = () => {
                    const record = request.result as ThumbnailRecord | undefined;
                    if (record) {
                        this.updateThumbnailCache(id, record.data);
                        resolve(record.data);
                    } else {
                        resolve(null);
                    }
                };
                
                request.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    }

    /**
     * 获取预览图
     */
    async getPreview(id: string): Promise<string | null> {
        // 先检查内存缓存
        if (previewCache.has(id)) {
            const idx = previewAccessOrder.indexOf(id);
            if (idx > -1) {
                previewAccessOrder.splice(idx, 1);
                previewAccessOrder.push(id);
            }
            const cached = previewCache.get(id) || null;
            if (cached && !(await this.isPreviewDataCurrentCached(id, cached))) {
                previewCache.delete(id);
                previewCurrentityCache.delete(id);
                const staleIdx = previewAccessOrder.indexOf(id);
                if (staleIdx > -1) previewAccessOrder.splice(staleIdx, 1);
                await this.deletePreviewOnly(id);
                return null;
            }
            return cached;
        }
        
        // 从 IndexedDB 加载
        await this.init();
        if (!this.db) return null;
        
        return new Promise((resolve) => {
            try {
                const transaction = this.db!.transaction([STORES.PREVIEWS], 'readonly');
                const store = transaction.objectStore(STORES.PREVIEWS);
                const request = store.get(id);
                
                request.onsuccess = () => {
                    const record = request.result as ThumbnailRecord | undefined;
                    if (record) {
                        // 先写内存缓存再校验：updatePreviewCache 会清 currentity 缓存，随后 isPreviewDataCurrentCached 重建，
                        // 保证下次内存命中能直接复用校验结论、不再解码。
                        this.updatePreviewCache(id, record.data);
                        void this.isPreviewDataCurrentCached(id, record.data).then((current) => {
                            if (!current) {
                                void this.deletePreviewOnly(id);
                                resolve(null);
                                return;
                            }
                            resolve(record.data);
                        });
                    } else {
                        resolve(null);
                    }
                };
                
                request.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    }

    private async deletePreviewOnly(id: string): Promise<void> {
        previewCache.delete(id);
        previewCurrentityCache.delete(id);
        const previewIdx = previewAccessOrder.indexOf(id);
        if (previewIdx > -1) previewAccessOrder.splice(previewIdx, 1);

        await this.init();
        if (!this.db) return;

        try {
            const transaction = this.db.transaction([STORES.PREVIEWS], 'readwrite');
            transaction.objectStore(STORES.PREVIEWS).delete(id);
            await new Promise<void>((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
            });
        } catch (error) {
            console.warn('[ThumbnailStore] Delete preview failed:', error);
        }
    }

    /**
     * 根据缩放级别获取合适的图片
     * @param id 图片ID
     * @param zoom 当前缩放级别
     * @param originalData 原图数据（如果有）
     */
    async getImageForZoom(id: string, zoom: number, originalData?: string): Promise<string | null> {
        // zoom < 0.3: 使用缩略图
        if (zoom < 0.3) {
            const thumb = await this.getThumbnail(id);
            if (thumb) return thumb;
        }
        
        // 0.3 <= zoom < 0.8: 使用预览图
        if (zoom < 0.8) {
            const preview = await this.getPreview(id);
            if (preview) return preview;
        }
        
        // zoom >= 0.8: 使用原图
        return originalData || null;
    }

    /**
     * 检查是否有缩略图
     */
    hasThumbnail(id: string): boolean {
        return thumbnailCache.has(id) || metadataCache.get(id)?.hasThumbnail === true;
    }

    /**
     * 检查是否有预览图
     */
    hasPreview(id: string): boolean {
        return previewCache.has(id) || metadataCache.get(id)?.hasPreview === true;
    }

    /**
     * 删除图片的所有缩略图
     */
    async delete(id: string): Promise<void> {
        thumbnailCache.delete(id);
        previewCache.delete(id);
        previewCurrentityCache.delete(id);
        metadataCache.delete(id);
        
        const thumbIdx = thumbnailAccessOrder.indexOf(id);
        if (thumbIdx > -1) thumbnailAccessOrder.splice(thumbIdx, 1);
        
        const previewIdx = previewAccessOrder.indexOf(id);
        if (previewIdx > -1) previewAccessOrder.splice(previewIdx, 1);

        const sizeCachePrefix = `${id}_`;
        for (const cacheKey of Array.from(sizeThumbnailCache.keys())) {
            if (cacheKey.startsWith(sizeCachePrefix)) {
                sizeThumbnailCache.delete(cacheKey);
            }
        }
        for (let i = sizeThumbnailAccessOrder.length - 1; i >= 0; i--) {
            if (sizeThumbnailAccessOrder[i].startsWith(sizeCachePrefix)) {
                sizeThumbnailAccessOrder.splice(i, 1);
            }
        }
        
        await this.init();
        if (!this.db) return;
        
        try {
            const transaction = this.db.transaction(
                [STORES.THUMBNAILS, STORES.PREVIEWS, STORES.METADATA, STORES.SIZES],
                'readwrite'
            );
            
            transaction.objectStore(STORES.THUMBNAILS).delete(id);
            transaction.objectStore(STORES.PREVIEWS).delete(id);
            transaction.objectStore(STORES.METADATA).delete(id);

            const sizesIndex = transaction.objectStore(STORES.SIZES).index('byId');
            const sizeCursorRequest = sizesIndex.openKeyCursor(IDBKeyRange.only(id));
            sizeCursorRequest.onsuccess = () => {
                const cursor = sizeCursorRequest.result;
                if (cursor) {
                    transaction.objectStore(STORES.SIZES).delete(cursor.primaryKey);
                    cursor.continue();
                }
            };

            await new Promise<void>((resolve, reject) => {
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });
        } catch (error) {
            console.warn('[ThumbnailStore] Delete failed:', error);
        }
    }

    /**
     * 清空所有缓存
     */
    async clear(): Promise<void> {
        thumbnailCache.clear();
        previewCache.clear();
        previewCurrentityCache.clear();
        metadataCache.clear();
        sizeThumbnailCache.clear(); // 清理多尺寸缓存
        thumbnailAccessOrder.length = 0;
        previewAccessOrder.length = 0;
        sizeThumbnailAccessOrder.length = 0;
        
        await this.init();
        if (!this.db) return;
        
        try {
            // 需要包含 STORES.SIZES
            const transaction = this.db.transaction(
                [STORES.THUMBNAILS, STORES.PREVIEWS, STORES.METADATA, STORES.SIZES],
                'readwrite'
            );
            
            transaction.objectStore(STORES.THUMBNAILS).clear();
            transaction.objectStore(STORES.PREVIEWS).clear();
            transaction.objectStore(STORES.METADATA).clear();
            transaction.objectStore(STORES.SIZES).clear();
            
            console.log('[ThumbnailStore] All data cleared (including sizes)');
        } catch (error) {
            console.warn('[ThumbnailStore] Clear failed:', error);
        }
    }

    /**
     * 获取 thumbnailStore 中各个 store 存储的总项数和大小
     */
    async getStorageUsage(): Promise<{ totalSize: number; count: number }> {
        await this.init();
        if (!this.db) return { totalSize: 0, count: 0 };

        const scanStore = (storeName: string): Promise<{ totalSize: number; count: number }> =>
            new Promise((resolve) => {
                let totalSize = 0;
                let count = 0;
                try {
                    const transaction = this.db!.transaction(storeName, 'readonly');
                    const request = transaction.objectStore(storeName).openCursor();
                    request.onsuccess = () => {
                        const cursor = request.result;
                        if (!cursor) return;
                        const record = cursor.value as Record<string, unknown>;
                        count += 1;
                        if (storeName === STORES.SIZES) {
                            totalSize += typeof record.size_bytes === 'number'
                                ? record.size_bytes
                                : typeof record.data === 'string' ? record.data.length * 2 : 0;
                        } else if (storeName === STORES.METADATA) {
                            totalSize += JSON.stringify(record).length * 2;
                        } else {
                            totalSize += typeof record.size === 'number'
                                ? record.size
                                : typeof record.data === 'string' ? record.data.length * 2 : 0;
                        }
                        cursor.continue();
                    };
                    request.onerror = () => resolve({ totalSize, count });
                    transaction.oncomplete = () => resolve({ totalSize, count });
                    transaction.onerror = () => resolve({ totalSize, count });
                    transaction.onabort = () => resolve({ totalSize, count });
                } catch {
                    resolve({ totalSize, count });
                }
            });

        let totalSize = 0;
        let count = 0;
        for (const storeName of [STORES.THUMBNAILS, STORES.PREVIEWS, STORES.SIZES, STORES.METADATA]) {
            const usage = await scanStore(storeName);
            totalSize += usage.totalSize;
            count += usage.count;
        }
        return { totalSize, count };
        /* Previous getAll-based implementation intentionally disabled. It loaded
           four complete stores concurrently just to calculate their sizes.
        return new Promise((resolve) => {
            try {
                // 读取 THUMBNAILS, PREVIEWS, SIZES, METADATA
                const transaction = this.db!.transaction(
                    [STORES.THUMBNAILS, STORES.PREVIEWS, STORES.SIZES, STORES.METADATA],
                    'readonly'
                );

                const thumbStore = transaction.objectStore(STORES.THUMBNAILS);
                const previewStore = transaction.objectStore(STORES.PREVIEWS);
                const sizesStore = transaction.objectStore(STORES.SIZES);
                const metaStore = transaction.objectStore(STORES.METADATA);

                const req1 = thumbStore.getAll();
                const req2 = previewStore.getAll();
                const req3 = sizesStore.getAll();
                const req4 = metaStore.getAll();

                let completed = 0;
                let totalSize = 0;
                let totalCount = 0;

                const checkComplete = () => {
                    completed++;
                    if (completed === 4) {
                        resolve({ totalSize, count: totalCount });
                    }
                };

                req1.onsuccess = () => {
                    const records = req1.result || [];
                    totalCount += records.length;
                    for (const r of records) {
                        totalSize += typeof r.size === 'number' ? r.size : (r.data ? r.data.length * 2 : 0);
                    }
                    checkComplete();
                };
                req1.onerror = checkComplete;

                req2.onsuccess = () => {
                    const records = req2.result || [];
                    totalCount += records.length;
                    for (const r of records) {
                        totalSize += typeof r.size === 'number' ? r.size : (r.data ? r.data.length * 2 : 0);
                    }
                    checkComplete();
                };
                req2.onerror = checkComplete;

                req3.onsuccess = () => {
                    const records = req3.result || [];
                    totalCount += records.length;
                    for (const r of records) {
                        totalSize += typeof r.size_bytes === 'number' ? r.size_bytes : (r.data ? r.data.length * 2 : 0);
                    }
                    checkComplete();
                };
                req3.onerror = checkComplete;

                req4.onsuccess = () => {
                    const records = req4.result || [];
                    totalCount += records.length;
                    for (const r of records) {
                        totalSize += JSON.stringify(r).length * 2;
                    }
                    checkComplete();
                };
                req4.onerror = checkComplete;

            } catch (error) {
                console.error('[ThumbnailStore] Failed to get storage usage:', error);
                resolve({ totalSize: 0, count: 0 });
            }
        }); */
    }

    /**
     * 获取缓存统计
     */
    getStats(): { thumbnails: number; previews: number; metadata: number; sizeVariants: number } {
        return {
            thumbnails: thumbnailCache.size,
            previews: previewCache.size,
            metadata: metadataCache.size,
            sizeVariants: sizeThumbnailCache.size,
        };
    }

    /**
     * 清空内存缓存（保留 IndexedDB）
     */
    async clearMemoryCache(): Promise<void> {
        console.log('[ThumbnailStore] Clearing memory cache');
        if (this.workerQueue.length > 0) {
            for (const item of this.workerQueue) {
                if (item.timeoutId) clearTimeout(item.timeoutId);
            }
            const pending = this.workerQueue.splice(0);
            this.workerRef?.terminate();
            this.workerRef = null;
            this.workerReady = false;
            this.workerBusy = false;
            for (const item of pending) {
                item.reject(new Error('Thumbnail work cancelled by memory cleanup'));
            }
        }
        if (this.dualPending.size > 0) {
            for (const [, dual] of this.dualPending) {
                if (dual.timeoutId) clearTimeout(dual.timeoutId);
                dual.reject(new Error('Thumbnail work cancelled by memory cleanup'));
            }
            this.dualPending.clear();
        }
        thumbnailCache.clear();
        previewCache.clear();
        previewCurrentityCache.clear();
        metadataCache.clear();
        thumbnailAccessOrder.length = 0;
        previewAccessOrder.length = 0;
        decodedBytesByCacheKey.clear();
        usedDecodedBytes = 0;
        this.clearSizeThumbnailCache(); // 【Win10/11 优化】同时清理多尺寸缓存，减轻内存
    }

    /**
     * 按 LRU 裁剪内存缓存（保留 keepRatio 比例）
     */
    async trimMemoryCache(keepRatio: number = 0.5): Promise<number> {
        const ratio = Math.min(1, Math.max(0, keepRatio));
        let removed = 0;

        const trim = (map: Map<string, string>, order: string[], kind: 'thumb' | 'preview' | 'size') => {
            const target = Math.ceil(map.size * ratio);
            while (map.size > target && order.length > 0) {
                const id = order.shift();
                if (!id) continue;
                if (map.delete(id)) {
                    forgetDecoded(`${kind}:${id}`);
                    removed += 1;
                }
            }
        };

        trim(thumbnailCache, thumbnailAccessOrder, 'thumb');
        trim(previewCache, previewAccessOrder, 'preview');
        trim(sizeThumbnailCache, sizeThumbnailAccessOrder, 'size');
        while (usedDecodedBytes > decodedBudgetBytes() && thumbnailAccessOrder.length > 0) {
            const id = thumbnailAccessOrder.shift();
            if (!id) continue;
            if (thumbnailCache.delete(id)) {
                forgetDecoded(`thumb:${id}`);
                removed += 1;
            }
        }
        while (usedDecodedBytes > decodedBudgetBytes() && previewAccessOrder.length > 0) {
            const id = previewAccessOrder.shift();
            if (!id) continue;
            if (previewCache.delete(id)) {
                previewCurrentityCache.delete(id);
                forgetDecoded(`preview:${id}`);
                removed += 1;
            }
        }
        // 预览图被裁剪后，对应的尺寸校验缓存一并作废，避免残留旧引用
        previewCurrentityCache.clear();

        const metaTarget = Math.ceil(metadataCache.size * ratio);
        while (metadataCache.size > metaTarget) {
            const firstKey = metadataCache.keys().next().value as string | undefined;
            if (!firstKey) break;
            metadataCache.delete(firstKey);
            removed += 1;
        }

        return removed;
    }

    /**
     * 预加载指定 ID 列表的缩略图
     */
    async preloadThumbnails(ids: string[]): Promise<void> {
        await this.init();
        if (!this.db) return;
        
        const idsToLoad = ids.filter(id => !thumbnailCache.has(id));
        if (idsToLoad.length === 0) return;
        
        console.log('[ThumbnailStore] Preloading', idsToLoad.length, 'thumbnails');
        
        try {
            const transaction = this.db.transaction([STORES.THUMBNAILS], 'readonly');
            const store = transaction.objectStore(STORES.THUMBNAILS);
            
            await Promise.all(idsToLoad.map(id => {
                return new Promise<void>((resolve) => {
                    const request = store.get(id);
                    request.onsuccess = () => {
                        const record = request.result as ThumbnailRecord | undefined;
                        if (record) {
                            this.updateThumbnailCache(id, record.data);
                        }
                        resolve();
                    };
                    request.onerror = () => resolve();
                });
            }));
        } catch (error) {
            console.warn('[ThumbnailStore] Preload failed:', error);
        }
    }
    
    /**
     * 【深度优化】清空多尺寸缩略图缓存（保留IndexedDB）
     */
    clearSizeThumbnailCache(): void {
        sizeThumbnailCache.clear();
        sizeThumbnailAccessOrder.length = 0;
    }
}

export const thumbnailStore = new ThumbnailStore();
export default thumbnailStore;
