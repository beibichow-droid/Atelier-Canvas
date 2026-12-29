/**
 * ContentStore - 大型内容存储管理器
 * 
 * 核心功能：
 * 1. 将大型 base64 内容存储到 IndexedDB
 * 2. 节点数据中只保存引用 ID (content_ref:xxx)
 * 3. 按需加载内容，减少内存占用
 * 4. 支持 LRU 缓存策略
 * 5. 集成缩略图系统，自动生成缩略图
 * 6. 【多节点素材优化】超大内容可存入 Rust 后端内存，不占 JS 堆
 * 7. 【设备分档】缓存上限/Rust 双写阈值由 utils/deviceTier 按机器档位决定，
 *    16GB 集显机自动收紧，避免 Rust 进程吃满系统内存
 */

import { invoke } from '@tauri-apps/api/core';
import { thumbnailStore } from './thumbnailStore';
import { getDeviceTierConfig } from './deviceTier';
import { yieldToMain } from './yieldToMain';

const DB_NAME = 'qiaodoumayi_content_store';
const DB_VERSION = 1;
const STORE_NAME = 'contents';

// 内容大小阈值：超过此大小的内容将存储到 IndexedDB (50KB)
const SIZE_THRESHOLD = 50 * 1024;

// 图片大小阈值：超过此大小的图片将生成缩略图 (100KB)
const THUMBNAIL_THRESHOLD = 100 * 1024;

// 【设备分档】Rust 后端缓存阈值改为读 deviceTier
//   high: 2MB / mid: 3MB / low: 5MB（low 端机收紧，避免 Rust 进程吃内存）
const DEVICE_TIER = getDeviceTierConfig();
const RUST_CACHE_SIZE_THRESHOLD = DEVICE_TIER.rustCacheDualWriteThreshold;

// 内存缓存：LRU 策略
// 【设备分档】不再按 Win/Mac 分别给一个 hard-coded 上限，统一交给 deviceTier 决定
const memoryCache = new Map<string, string>();
const MAX_MEMORY_CACHE_SIZE = DEVICE_TIER.contentCacheMaxBytes;
const MAX_MEMORY_CACHE_ITEMS = DEVICE_TIER.contentCacheMaxItems;
let currentMemoryCacheSize = 0;
const accessOrder: string[] = [];

interface ContentRecord {
    id: string;
    content: string;
    type: 'image' | 'video' | 'audio' | 'unknown';
    size: number;
    createdAt: number;
}

/** 同一 id 并发 get 时共用一个 Promise，避免导入后多节点重复请求导致卡顿 */
const getInFlight = new Map<string, Promise<string | null>>();

/** 超大内容单独缓存（不占主缓存配额），【设备分档】低端机自动减少上限 */
const LARGE_CACHE_MAX = DEVICE_TIER.largeContentCacheMax;
// 大内容不能只按“条数”限制：高配档 80 条 × 40~50MB Base64 会直接逼近
// WebView2/V8 的约 4GB 单渲染进程堆上限。总字节预算取主缓存的 2 倍，
// 并设置硬上限，避免物理内存越大的机器反而允许 V8 缓存得越激进。
const LARGE_CACHE_MAX_BYTES = Math.min(
    192 * 1024 * 1024,
    Math.max(32 * 1024 * 1024, MAX_MEMORY_CACHE_SIZE * 2),
);
const largeContentCache = new Map<string, string>();
const largeContentOrder: string[] = [];
let currentLargeContentCacheSize = 0;

class ContentStore {
    private db: IDBDatabase | null = null;
    private initPromise: Promise<void> | null = null;
    private initFailed: boolean = false;

    /**
     * 初始化 IndexedDB（带超时处理）
     */
    async init(): Promise<void> {
        // 如果之前初始化失败，直接返回（降级模式）
        if (this.initFailed) {
            console.warn('[ContentStore] IndexedDB init previously failed, running in degraded mode');
            return;
        }
        
        // 如果数据库已打开，检查 object store 是否存在
        if (this.db) {
            if (this.db.objectStoreNames.contains(STORE_NAME)) {
                return; // object store 存在，直接返回
            }
            // object store 不存在，需要重新初始化（升级版本）
            console.warn('[ContentStore] Object store not found, reinitializing...');
            this.db.close();
            this.db = null;
            this.initPromise = null;
        }
        
        if (this.initPromise) return this.initPromise;

        // 添加超时处理（5秒）
        const timeoutPromise = new Promise<void>((_, reject) => {
            setTimeout(() => {
                reject(new Error('IndexedDB initialization timeout (5s)'));
            }, 5000);
        });

        const initDbPromise = new Promise<void>((resolve, reject) => {
            try {
                // 检查 IndexedDB 是否可用
                if (typeof indexedDB === 'undefined') {
                    console.warn('[ContentStore] IndexedDB not available');
                    resolve(); // 不抛错，允许应用继续运行
                    return;
                }
                
                // 先尝试打开数据库，检查是否需要升级
                const checkRequest = indexedDB.open(DB_NAME);
                
                checkRequest.onsuccess = () => {
                    const db = checkRequest.result;
                    const needsUpgrade = !db.objectStoreNames.contains(STORE_NAME);
                    const currentVersion = db.version;
                    db.close();
                    
                    if (needsUpgrade) {
                        // 需要升级版本以创建 object store
                        console.log('[ContentStore] Object store missing, upgrading database...');
                        const upgradeRequest = indexedDB.open(DB_NAME, currentVersion + 1);
                        
                        upgradeRequest.onerror = () => {
                            console.error('[ContentStore] Failed to upgrade IndexedDB:', upgradeRequest.error);
                            reject(upgradeRequest.error);
                        };
                        
                        upgradeRequest.onsuccess = () => {
                            this.db = upgradeRequest.result;
                            console.log('[ContentStore] IndexedDB upgraded and initialized');
                            resolve();
                        };
                        
                        upgradeRequest.onupgradeneeded = (event) => {
                            const upgradeDb = (event.target as IDBOpenDBRequest).result;
                            if (!upgradeDb.objectStoreNames.contains(STORE_NAME)) {
                                const store = upgradeDb.createObjectStore(STORE_NAME, { keyPath: 'id' });
                                store.createIndex('type', 'type', { unique: false });
                                store.createIndex('createdAt', 'createdAt', { unique: false });
                                console.log('[ContentStore] Object store created during upgrade');
                            }
                        };
                    } else {
                        // 不需要升级，直接打开
                        const openRequest = indexedDB.open(DB_NAME, currentVersion);
                        
                        openRequest.onerror = () => {
                            console.error('[ContentStore] Failed to open IndexedDB:', openRequest.error);
                            reject(openRequest.error);
                        };
                        
                        openRequest.onsuccess = () => {
                            this.db = openRequest.result;
                            console.log('[ContentStore] IndexedDB initialized');
                            resolve();
                        };
                    }
                };
                
                checkRequest.onerror = () => {
                    console.error('[ContentStore] Failed to check IndexedDB:', checkRequest.error);
                    reject(checkRequest.error);
                };
                
                checkRequest.onupgradeneeded = (event) => {
                    // 数据库不存在，创建新的
                    const db = (event.target as IDBOpenDBRequest).result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                        store.createIndex('type', 'type', { unique: false });
                        store.createIndex('createdAt', 'createdAt', { unique: false });
                        console.log('[ContentStore] Object store created (new database)');
                    }
                };
            } catch (error) {
                console.error('[ContentStore] Error during IndexedDB init:', error);
                reject(error);
            }
        });

        this.initPromise = Promise.race([initDbPromise, timeoutPromise]).catch((error) => {
            console.error('[ContentStore] IndexedDB init failed:', error);
            this.initFailed = true;
            // 不抛出错误，允许应用继续运行（降级模式）
        });

        return this.initPromise;
    }

    /**
     * 生成内容 ID
     */
    generateId(): string {
        return `content_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * 检测内容类型
     */
    detectType(content: string): 'image' | 'video' | 'audio' | 'unknown' {
        if (content.startsWith('data:image')) return 'image';
        if (content.startsWith('data:video')) return 'video';
        if (content.startsWith('data:audio')) return 'audio';
        if (content.match(/\.(jpg|jpeg|png|gif|webp|bmp)$/i)) return 'image';
        if (content.match(/\.(mp4|webm|ogg|mov)$/i)) return 'video';
        if (content.match(/\.(mp3|wav|ogg|m4a|aac)$/i)) return 'audio';
        return 'unknown';
    }

    /**
     * 估算内容大小（字节）
     */
    estimateSize(content: string): number {
        return content.length * 2; // JS 字符串每个字符 2 字节
    }

    /**
     * 检查内容是否应该存储到 IndexedDB
     */
    shouldStore(content: string): boolean {
        if (!content) return false;
        // 只存储 base64 数据
        if (!content.startsWith('data:')) return false;
        return this.estimateSize(content) > SIZE_THRESHOLD;
    }

    /**
     * 检查是否是内容引用
     */
    isContentRef(value: string | undefined): boolean {
        return typeof value === 'string' && value.startsWith('content_ref:');
    }

    /**
     * 从引用中提取 ID
     */
    extractId(ref: string): string {
        return ref.replace('content_ref:', '');
    }

    /**
     * 创建内容引用
     */
    createRef(id: string): string {
        return `content_ref:${id}`;
    }

    /**
     * 更新内存缓存 LRU
     */
    private updateMemoryCache(id: string, content: string) {
        const size = this.estimateSize(content);
        
        // 如果单个内容超过主缓存限制，不放入主缓存，改由 addToLargeCache 单独存（避免刷屏日志 + 反复读库）
        if (size > MAX_MEMORY_CACHE_SIZE / 2) {
            this.addToLargeCache(id, content);
            return;
        }

        // 清理缓存以腾出空间（同时检查大小和数量限制）
        while ((currentMemoryCacheSize + size > MAX_MEMORY_CACHE_SIZE || memoryCache.size >= MAX_MEMORY_CACHE_ITEMS) && accessOrder.length > 0) {
            const oldestId = accessOrder.shift();
            if (oldestId && memoryCache.has(oldestId)) {
                const oldContent = memoryCache.get(oldestId);
                if (oldContent) {
                    currentMemoryCacheSize -= this.estimateSize(oldContent);
                }
                memoryCache.delete(oldestId);
            }
        }

        // 更新访问顺序
        const existingIndex = accessOrder.indexOf(id);
        if (existingIndex > -1) {
            accessOrder.splice(existingIndex, 1);
        }
        accessOrder.push(id);

        // 存储到缓存
        if (!memoryCache.has(id)) {
            memoryCache.set(id, content);
            currentMemoryCacheSize += size;
        }
    }

    /** 超大内容单独 LRU 缓存，最多 LARGE_CACHE_MAX 项，避免导入工程后反复读库 */
    private addToLargeCache(id: string, content: string): void {
        const size = this.estimateSize(content);
        const existing = largeContentCache.get(id);

        // 单条内容已经超过整个预算时不做常驻缓存；本次调用方仍会拿到内容，
        // 后续若再次需要则按需从 IDB/磁盘读取。
        if (size > LARGE_CACHE_MAX_BYTES) {
            if (existing !== undefined) {
                currentLargeContentCacheSize -= this.estimateSize(existing);
                largeContentCache.delete(id);
            }
            const idx = largeContentOrder.indexOf(id);
            if (idx > -1) largeContentOrder.splice(idx, 1);
            return;
        }

        if (existing !== undefined) {
            currentLargeContentCacheSize -= this.estimateSize(existing);
            largeContentCache.delete(id);
            const idx = largeContentOrder.indexOf(id);
            if (idx > -1) largeContentOrder.splice(idx, 1);
        }

        while (
            (largeContentOrder.length >= LARGE_CACHE_MAX ||
                currentLargeContentCacheSize + size > LARGE_CACHE_MAX_BYTES) &&
            largeContentOrder.length > 0
        ) {
            const oldest = largeContentOrder.shift();
            if (!oldest) continue;
            const evicted = largeContentCache.get(oldest);
            if (evicted !== undefined) {
                currentLargeContentCacheSize -= this.estimateSize(evicted);
                largeContentCache.delete(oldest);
            }
        }
        largeContentCache.set(id, content);
        largeContentOrder.push(id);
        currentLargeContentCacheSize += size;
    }

    /**
     * 存储内容到 IndexedDB
     * 如果是大型图片，同时生成缩略图
     */
    async store(content: string): Promise<string> {
        await this.init();
        
        const id = this.generateId();
        const size = this.estimateSize(content);
        const type = this.detectType(content);
        
        // 如果是大型图片，异步生成缩略图
        if (type === 'image' && size > THUMBNAIL_THRESHOLD) {
            // 不等待缩略图生成完成，异步执行
            thumbnailStore.storeWithThumbnails(id, content).catch(err => {
                console.warn('[ContentStore] Failed to generate thumbnails:', err);
            });
        }
        
        // 如果 IndexedDB 不可用或 object store 不存在，只使用内存缓存
        if (!this.db || !this.db.objectStoreNames.contains(STORE_NAME)) {
            console.warn('[ContentStore] IndexedDB not available, using memory cache only');
            this.updateMemoryCache(id, content);
            return id;
        }

        const record: ContentRecord = {
            id,
            content,
            type,
            size,
            createdAt: Date.now()
        };

        console.log('[ContentStore] Storing content:', id, 'size:', content.length, 'type:', record.type);

        return new Promise((resolve, reject) => {
            try {
                const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.put(record);

                request.onsuccess = () => {
                    console.log('[ContentStore] Content stored successfully:', id);
                    // 同时存入内存缓存
                    this.updateMemoryCache(id, content);
                    // 【多节点素材优化】超大内容同时写入 Rust 后端缓存
                    if (size > RUST_CACHE_SIZE_THRESHOLD) {
                        invoke('rust_cache_set', { id, value: content }).catch(err => {
                            console.warn('[ContentStore] Rust cache set failed:', err);
                        });
                    }
                    resolve(id);
                };

                request.onerror = () => {
                    console.error('[ContentStore] Failed to store content:', request.error);
                    // 降级到内存缓存
                    this.updateMemoryCache(id, content);
                    resolve(id);
                };
            } catch (error) {
                console.warn('[ContentStore] Store failed, using memory cache:', error);
                this.updateMemoryCache(id, content);
                resolve(id);
            }
        });
    }

    /**
     * 将裁切/拆分/扩图得到的图片 URL（https、blob 或 data URL）存入 contentStore，返回 content_ref
     * 用于画布显示缩略图、下载/灯箱用原图
     */
    private async fetchImageBlobForStore(url: string): Promise<Blob> {
        if (url.startsWith('data:')) {
            const res = await fetch(url);
            return res.blob();
        }
        const isTauri =
            typeof window !== 'undefined' &&
            ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
        const needsTauriFetch =
            isTauri &&
            (url.startsWith('http://') || url.startsWith('https://')) &&
            (() => {
                try {
                    const h = new URL(url).hostname.toLowerCase();
                    return h.includes('aliyuncs.com');
                } catch {
                    return /aliyuncs\.com/i.test(url);
                }
            })();
        if (needsTauriFetch) {
            try {
                const { downloadWithFallback } = await import('./tauriDownloader');
                return await downloadWithFallback(url, 120000);
            } catch {
                /* 降级 fetch */
            }
        }
        if (url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
        }
        throw new Error('不支持的图片 URL');
    }

    async storeImageUrlAsRef(url: string): Promise<string> {
        if (this.isContentRef(url)) return url;
        let dataUrl = url;
        if (url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) {
            const blob = await this.fetchImageBlobForStore(url);
            await yieldToMain();
            dataUrl = await new Promise<string>((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(fr.result as string);
                fr.onerror = reject;
                fr.readAsDataURL(blob);
            });
            if (url.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    /* ignore */
                }
            }
        }
        if (!dataUrl.startsWith('data:')) return url;
        const id = await this.store(dataUrl);
        // store() already schedules thumbnail generation for large images. Do not
        // enqueue the same Base64 a second time (it doubles decode/worker peaks).
        return this.createRef(id);
    }

    /**
     * 根据缩放级别获取合适质量的内容
     * @param id 内容 ID
     * @param zoom 当前缩放级别（可选）
     */
    async getForZoom(id: string, zoom?: number): Promise<string | null> {
        // 如果指定了缩放级别，尝试使用缩略图系统
        if (zoom !== undefined && zoom < 0.8) {
            const imageForZoom = await thumbnailStore.getImageForZoom(id, zoom);
            if (imageForZoom) {
                return imageForZoom;
            }
        }
        
        // 否则返回原图
        return this.get(id);
    }

    /**
     * 仅从内存/大内容缓存同步读取，不访问 IndexedDB。
     * 用于节点重挂（缩放拖动画布后回到视窗）时立即恢复已加载内容，避免闪 loading 和卡顿。
     */
    getFromCacheSync(id: string): string | null {
        if (memoryCache.has(id)) {
            const existingIndex = accessOrder.indexOf(id);
            if (existingIndex > -1) accessOrder.splice(existingIndex, 1);
            accessOrder.push(id);
            return memoryCache.get(id) || null;
        }
        if (largeContentCache.has(id)) {
            const idx = largeContentOrder.indexOf(id);
            if (idx > -1) largeContentOrder.splice(idx, 1);
            largeContentOrder.push(id);
            return largeContentCache.get(id) || null;
        }
        return null;
    }

    /**
     * 从 IndexedDB 获取内容
     * 【导入优化】同一 id 的并发 get 共用一个 Promise，避免多节点同时请求同一内容导致卡顿与刷屏
     */
    async get(id: string): Promise<string | null> {
        // 同步命中内存缓存直接返回，不进入 in-flight
        if (memoryCache.has(id)) {
            const existingIndex = accessOrder.indexOf(id);
            if (existingIndex > -1) accessOrder.splice(existingIndex, 1);
            accessOrder.push(id);
            return memoryCache.get(id) || null;
        }
        // 超大内容缓存命中也直接返回，避免反复读库导致卡顿
        if (largeContentCache.has(id)) {
            const idx = largeContentOrder.indexOf(id);
            if (idx > -1) largeContentOrder.splice(idx, 1);
            largeContentOrder.push(id);
            return largeContentCache.get(id) || null;
        }

        const existing = getInFlight.get(id);
        if (existing) return existing;

        const promise = this.getInternal(id);
        getInFlight.set(id, promise);
        promise.finally(() => {
            getInFlight.delete(id);
        });
        return promise;
    }

    private async getInternal(id: string): Promise<string | null> {
        try {
            const rustValue = await invoke<string | null>('rust_cache_get', { id });
            if (rustValue != null && rustValue.length > 0) {
                this.updateMemoryCache(id, rustValue);
                return rustValue;
            }
        } catch (_) {}

        if (memoryCache.has(id)) {
            const existingIndex = accessOrder.indexOf(id);
            if (existingIndex > -1) accessOrder.splice(existingIndex, 1);
            accessOrder.push(id);
            return memoryCache.get(id) || null;
        }

        await this.init();
        if (!this.db || !this.db.objectStoreNames.contains(STORE_NAME)) {
            return null;
        }

        return new Promise((resolve) => {
            try {
                const transaction = this.db!.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(id);
                request.onsuccess = () => {
                    const record = request.result as ContentRecord | undefined;
                    if (record) {
                        this.updateMemoryCache(id, record.content);
                        resolve(record.content);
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
     * 删除内容
     */
    async delete(id: string): Promise<void> {
        // 【多节点素材优化】从 Rust 后端缓存删除
        try {
            await invoke('rust_cache_remove', { id });
        } catch (_) {}
        // 从内存缓存删除
        if (memoryCache.has(id)) {
            const content = memoryCache.get(id);
            if (content) {
                currentMemoryCacheSize -= this.estimateSize(content);
            }
            memoryCache.delete(id);
            const index = accessOrder.indexOf(id);
            if (index > -1) {
                accessOrder.splice(index, 1);
            }
        }
        const deletedLarge = largeContentCache.get(id);
        if (deletedLarge !== undefined) {
            currentLargeContentCacheSize -= this.estimateSize(deletedLarge);
            largeContentCache.delete(id);
        }
        const largeIndex = largeContentOrder.indexOf(id);
        if (largeIndex > -1) {
            largeContentOrder.splice(largeIndex, 1);
        }

        await this.init();
        if (!this.db || !this.db.objectStoreNames.contains(STORE_NAME)) return;

        return new Promise((resolve) => {
            try {
                const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                store.delete(id);

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => {
                    console.warn('[ContentStore] Delete failed:', transaction.error);
                    resolve();
                };
                transaction.onabort = () => {
                    console.warn('[ContentStore] Delete aborted:', transaction.error);
                    resolve();
                };
            } catch (error) {
                console.warn('[ContentStore] Delete failed:', error);
                resolve();
            }
        });
    }

    /**
     * 清空所有内容
     */
    async clear(): Promise<void> {
        // 清空内存缓存
        memoryCache.clear();
        accessOrder.length = 0;
        currentMemoryCacheSize = 0;
        largeContentCache.clear();
        largeContentOrder.length = 0;
        currentLargeContentCacheSize = 0;

        try {
            const { clearRustCache } = await import('./rustCacheHelper');
            await clearRustCache();
        } catch (_) {}

        await this.init();
        if (!this.db) return;

        // 检查 object store 是否存在
        if (!this.db.objectStoreNames.contains(STORE_NAME)) {
            console.warn('[ContentStore] Object store not found, skipping clear');
            return;
        }

        return new Promise((resolve, reject) => {
            try {
                const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.clear();

                request.onsuccess = () => {
                    console.log('[ContentStore] All contents cleared');
                    resolve();
                };
                request.onerror = () => reject(request.error);
            } catch (error) {
                console.warn('[ContentStore] Failed to clear, object store may not exist:', error);
                resolve(); // 不抛错，允许继续
            }
        });
    }

    /**
     * 获取存储统计信息
     */
    async getStats(): Promise<{ count: number; totalSize: number; memoryCacheSize: number }> {
        await this.init();
        if (!this.db || !this.db.objectStoreNames.contains(STORE_NAME)) {
            return { count: 0, totalSize: 0, memoryCacheSize: currentMemoryCacheSize };
        }

        return new Promise((resolve) => {
            try {
                const transaction = this.db!.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const countRequest = store.count();
                let totalSize = 0;

                const cursorRequest = store.openCursor();
                cursorRequest.onsuccess = (event) => {
                    const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
                    if (cursor) {
                        totalSize += (cursor.value as ContentRecord).size;
                        cursor.continue();
                    }
                };

                countRequest.onsuccess = () => {
                    // 等待游标完成
                    transaction.oncomplete = () => {
                        resolve({
                            count: countRequest.result,
                            totalSize,
                            memoryCacheSize: currentMemoryCacheSize
                        });
                    };
                };

                countRequest.onerror = () => {
                    console.warn('[ContentStore] getStats count error');
                    resolve({ count: 0, totalSize: 0, memoryCacheSize: currentMemoryCacheSize });
                };
            } catch (error) {
                console.warn('[ContentStore] getStats failed:', error);
                resolve({ count: 0, totalSize: 0, memoryCacheSize: currentMemoryCacheSize });
            }
        });
    }

    /**
     * 内存缓存明细（供堆占用诊断，不扫 IDB）
     */
    getMemoryCacheDetails(): {
        hotCount: number;
        hotBytes: number;
        largeCount: number;
        largeBytesEstimate: number;
        largeByteBudget: number;
    } {
        return {
            hotCount: memoryCache.size,
            hotBytes: currentMemoryCacheSize,
            largeCount: largeContentCache.size,
            largeBytesEstimate: currentLargeContentCacheSize,
            largeByteBudget: LARGE_CACHE_MAX_BYTES,
        };
    }

    /**
     * 清空内存缓存（保留 IndexedDB 数据）
     * 【Win10/11 优化】同时清理 largeContentCache，避免闲置/紧急清理时仍保留大图
     */
    clearMemoryCache(): void {
        memoryCache.clear();
        accessOrder.length = 0;
        currentMemoryCacheSize = 0;
        largeContentCache.clear();
        largeContentOrder.length = 0;
        currentLargeContentCacheSize = 0;
        import('./rustCacheHelper').then(({ clearRustCache }) => clearRustCache()).catch(() => {});
        console.log('[ContentStore] Memory cache cleared');
    }

    /**
     * 按 LRU 裁剪内存缓存（保留 keepRatio 比例，IndexedDB 不受影响）
     */
    trimMemoryCache(keepRatio: number = 0.5): number {
        const ratio = Math.min(1, Math.max(0, keepRatio));
        let removed = 0;

        const trimMap = (map: Map<string, string>, order: string[]) => {
            const target = Math.ceil(map.size * ratio);
            while (map.size > target && order.length > 0) {
                const oldestId = order.shift();
                if (!oldestId || !map.has(oldestId)) continue;
                const old = map.get(oldestId);
                if (old) currentMemoryCacheSize -= this.estimateSize(old);
                map.delete(oldestId);
                removed += 1;
            }
        };

        trimMap(memoryCache, accessOrder);
        currentMemoryCacheSize = Math.max(0, currentMemoryCacheSize);

        const largeTarget = Math.ceil(largeContentCache.size * ratio);
        while (largeContentCache.size > largeTarget && largeContentOrder.length > 0) {
            const oldest = largeContentOrder.shift();
            if (!oldest) continue;
            const content = largeContentCache.get(oldest);
            if (content !== undefined) {
                currentLargeContentCacheSize -= this.estimateSize(content);
                largeContentCache.delete(oldest);
                removed += 1;
            }
        }

        currentLargeContentCacheSize = Math.max(0, currentLargeContentCacheSize);

        return removed;
    }
}

export const contentStore = new ContentStore();
export default contentStore;
