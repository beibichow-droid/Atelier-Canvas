/**
 * IndexedDB Asset Store
 * 用于本地缓存图片、视频等媒体资源，解决远程 URL 过期问题
 */

import {
    acquireLocalObjectUrl,
    clearLocalObjectUrls,
    getBorrowedLocalObjectUrl,
    invalidateLocalObjectUrl,
    isManagedLocalObjectUrl,
    peekLocalObjectUrl,
    type LocalObjectUrlLease,
} from './localObjectUrlRegistry';

const DB_NAME = 'QiaodoumayiAssetCache';
const DB_VERSION = 2;
const STORE_NAME = 'assets';
const MAX_INDEXED_REMOTE_URL_LENGTH = 2048;
const IDB_REMOTE_URL_SANITIZED_FLAG = 'qiaodoumayi_asset_idb_sanitized_v2';

/**
 * 清洗准备写入 IndexedDB `remoteUrl` 索引字段的地址：
 * LevelDB（Chromium IndexedDB 底层）会将索引键（smallest_key/largest_key）写入 MANIFEST 文件；
 * 若将数 MB 的 `data:image/...;base64,...` 写入带索引的 `remoteUrl` 字段，每次 compaction 都会把整条
 * Base64 字符串追加到 MANIFEST-000001，数小时即可膨胀至 GB 级并卡死启动。
 * 仅允许短 http(s)/file/自定义协议标识入索引，一律拒绝 data:/blob: 及超长字符串。
 */
export function sanitizeAssetStoreRemoteUrl(url: string | undefined | null): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (raw.length > MAX_INDEXED_REMOTE_URL_LENGTH) return '';
    const lower = raw.slice(0, 16).toLowerCase();
    if (lower.startsWith('data:') || lower.startsWith('blob:')) return '';
    return raw;
}

/** saveBlobAsset：仅写 IndexedDB、不写本地缓存目录；silent 时不触发 assetStore 监听器（避免 dev 下二次落盘卡顿） */
export type SaveBlobAssetOptions = {
    idbOnly?: boolean;
    silent?: boolean;
    /** Explicitly replace an existing asset even when its source URL is unchanged. */
    forceReplace?: boolean;
};

function localObjectUrlKey(id: string): string {
    return `local-asset:${id}`;
}

async function blobsMatch(a: Blob, b: Blob): Promise<boolean> {
    if (a.size !== b.size || a.type !== b.type) return false;
    if (a === b) return true;
    const [left, right] = await Promise.all([
        crypto.subtle.digest('SHA-256', await a.arrayBuffer()),
        crypto.subtle.digest('SHA-256', await b.arrayBuffer()),
    ]);
    const la = new Uint8Array(left);
    const ra = new Uint8Array(right);
    return la.length === ra.length && la.every((value, index) => value === ra[index]);
}

export interface AssetRecord {
    id: string;              // 唯一标识（可以是 remoteUrl 的 hash 或自定义 ID）
    blob: Blob;              // 资源的二进制数据
    mimeType: string;        // MIME 类型（image/png, video/mp4 等）
    size: number;            // 文件大小（字节）
    remoteUrl: string;       // 原始远程 URL
    cachedAt: number;        // 缓存时间戳
    /** 资源缓存子目录覆盖：如 'local' 表示用户从本机/剪贴板导入，写入缓存根目录的 local/ 而非按 MIME 分类 */
    cacheSubdir?: string;
}

function isThumbnailAssetId(id: string): boolean {
    return id.startsWith('preview_') || id.startsWith('thumb_') || id.endsWith('_thumbnail');
}

class AssetStore {
    private db: IDBDatabase | null = null;
    private initPromise: Promise<void> | null = null;
    private initFailed: boolean = false;
    private listeners: Set<(assetId: string, record: AssetRecord) => void> = new Set();
    /** 本地目录管理器已注册镜像监听时，不再从 saveBlobAsset 重复发起第二次落盘。 */
    private localCacheMirrorListenerActive = false;

    setLocalCacheMirrorListenerActive(active: boolean): void {
        this.localCacheMirrorListenerActive = active;
    }

    /**
     * 添加资源保存监听器
     */
    addListener(callback: (assetId: string, record: AssetRecord) => void): () => void {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /**
     * 通知所有监听器
     */
    private notifyListeners(assetId: string, record: AssetRecord): void {
        this.listeners.forEach(callback => {
            try {
                callback(assetId, record);
            } catch (error) {
                console.error('[AssetStore] Listener error:', error);
            }
        });
    }

    /**
     * 写入资源缓存目录（可 await）。失败返回 false，不抛错。
     */
    private async _saveToLocalCacheAwaitable(
        assetId: string,
        blob: Blob,
        mimeType: string,
        remoteUrl?: string,
        cacheSubdir?: string,
        options?: { forceReplace?: boolean },
    ): Promise<boolean> {
        try {
            const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../hooks/useCacheDirectory');
            await ensureCacheRootReadyForWrite();
            if (!localCacheManager.isAvailable()) return false;
            const saved = await localCacheManager.saveAsset(assetId, blob, mimeType, remoteUrl, cacheSubdir, options);
            if (saved) {
                console.log(`[AssetStore] ✅ Saved to resource cache dir: ${assetId}`);
                // 【P0 修复】本机导入 await 落盘后同步持久化 manifest（增量写入，代价小），
                // 避免防抖窗口内退出导致索引丢失。
                await localCacheManager.flushManifest().catch(() => {});
            }
            return saved;
        } catch {
            return false;
        }
    }

    /**
     * 非本机导入等资源：异步镜像到本地缓存目录，不阻塞主流程
     */
    private _saveToLocalCache(
        assetId: string,
        blob: Blob,
        mimeType: string,
        remoteUrl?: string,
        cacheSubdir?: string,
        options?: { forceReplace?: boolean },
    ): void {
        void this._saveToLocalCacheAwaitable(assetId, blob, mimeType, remoteUrl, cacheSubdir, options);
    }

    /** 根据 manifest 相对路径推断写入缓存时使用的子目录覆盖（与 useCacheDirectory.saveAsset 一致） */
    private inferCacheSubdirFromManifestPath(fileName: string): string | undefined {
        const seg = fileName.split('/')[0];
        if (seg === 'local' || seg === 'thumbnails') return seg;
        return undefined;
    }

    /**
     * 初始化 IndexedDB（带超时处理）
     */
    async init(): Promise<void> {
        // 如果之前初始化失败，直接返回（降级模式）
        if (this.initFailed) {
            console.warn('[AssetStore] IndexedDB init previously failed, running in degraded mode');
            return;
        }
        
        if (this.db) return;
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
                    console.warn('[AssetStore] IndexedDB not available');
                    resolve(); // 不抛错，允许应用继续运行
                    return;
                }
                
                const request = indexedDB.open(DB_NAME, DB_VERSION);

                request.onerror = () => {
                    console.error('[AssetStore] Failed to open IndexedDB:', request.error);
                    reject(request.error);
                };

                request.onsuccess = () => {
                    this.db = request.result;
                    console.log('[AssetStore] IndexedDB initialized successfully');
                    this.scheduleLegacyRemoteUrlSanitize();
                    resolve();
                };

                request.onupgradeneeded = (event) => {
                    const db = (event.target as IDBOpenDBRequest).result;
                    const tx = (event.target as IDBOpenDBRequest).transaction;

                    // 创建对象存储（如果不存在）
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        const objectStore = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                        objectStore.createIndex('remoteUrl', 'remoteUrl', { unique: false });
                        objectStore.createIndex('cachedAt', 'cachedAt', { unique: false });
                        console.log('[AssetStore] Object store created');
                    } else if (event.oldVersion < 2 && tx) {
                        // v1 -> v2：重建 remoteUrl 索引，配合后台游标清理历史写入的 data: Base64 污染键，
                        // 阻断 LevelDB MANIFEST-000001 持续膨胀。
                        const objectStore = tx.objectStore(STORE_NAME);
                        if (objectStore.indexNames.contains('remoteUrl')) {
                            objectStore.deleteIndex('remoteUrl');
                        }
                        objectStore.createIndex('remoteUrl', 'remoteUrl', { unique: false });
                    }
                };
            } catch (error) {
                console.error('[AssetStore] Error during IndexedDB init:', error);
                reject(error);
            }
        });

        this.initPromise = Promise.race([initDbPromise, timeoutPromise]).catch((error) => {
            console.error('[AssetStore] IndexedDB init failed:', error);
            this.initFailed = true;
            // 不抛出错误，允许应用继续运行（降级模式）
        });

        return this.initPromise;
    }

    /** Clear both legacy and unified URL caches before replacing an asset. */
    private invalidateBlobUrlCacheFor(id: string): void {
        invalidateLocalObjectUrl(localObjectUrlKey(id));
    }

    /**
     * 直接保存 Blob 到 IndexedDB（用于 blob: URL）
     * 【Vidu 修复】当 same task 有新视频 URL 时，覆盖旧缓存并清除 blob 缓存，避免前端显示旧视频
     */
    async saveBlobAsset(
        id: string,
        blob: Blob,
        remoteUrl: string,
        cacheSubdir?: string,
        options?: SaveBlobAssetOptions
    ): Promise<boolean> {
        try {
            await this.init();
            const safeRemoteUrl = sanitizeAssetStoreRemoteUrl(remoteUrl);

            const existing = await this.getAsset(id);
            if (existing && !options?.forceReplace) {
                const sameContent = await blobsMatch(existing.blob, blob).catch(() => false);
                if (existing.remoteUrl === safeRemoteUrl && sameContent) {
                    console.log('[AssetStore] Asset already cached (same content):', id);
                    return true;
                }
            }
            if (existing) this.invalidateBlobUrlCacheFor(id);

            const mimeType = blob.type || 'application/octet-stream';
            const mergedSubdir = cacheSubdir !== undefined
                ? cacheSubdir
                : existing?.cacheSubdir || (isThumbnailAssetId(id) ? 'thumbnails' : undefined);

            /** 桌面拖入 / 剪贴板：显式 local 或 id 约定 */
            const isLocalUserImport =
                mergedSubdir === 'local' ||
                id.startsWith('local_') ||
                id.startsWith('local_clip_');

            const idbOnly = options?.idbOnly === true;

            // 本机导入或 Tauri 本地缓存模式下新生成的媒体：直接优先落盘到资源缓存目录，跳过向 IndexedDB 堆叠大 Blob
            let diskOk = false;
            let alreadyRegisteredOnDisk = false;
            let skipIdb = false;
            if (!idbOnly && this.isTauriEnvironment()) {
                if (isLocalUserImport) {
                    diskOk = await this._saveToLocalCacheAwaitable(id, blob, mimeType, safeRemoteUrl, mergedSubdir, {
                        forceReplace: options?.forceReplace === true || !!existing,
                    });
                    if (!diskOk) {
                        console.warn(
                            '[AssetStore] Tauri: 资源缓存目录不可用或写入失败，将降级使用 IndexedDB（请在设置中启用并选择缓存目录）:',
                            id
                        );
                    }
                    skipIdb = diskOk;
                } else {
                    try {
                        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                        const { localCacheManager } = await import('../hooks/useCacheDirectory');
                        if (isCanvasLocalCacheMode() && localCacheManager.isAvailable()) {
                            if (localCacheManager.hasAsset(id) && !options?.forceReplace) {
                                skipIdb = true;
                                alreadyRegisteredOnDisk = true;
                            } else {
                                diskOk = await this._saveToLocalCacheAwaitable(
                                    id,
                                    blob,
                                    mimeType,
                                    safeRemoteUrl,
                                    mergedSubdir,
                                    { forceReplace: options?.forceReplace === true || !!existing },
                                );
                                if (diskOk) {
                                    skipIdb = true;
                                    alreadyRegisteredOnDisk = true;
                                }
                            }
                        }
                    } catch {
                        /* ignore */
                    }
                }
            } else if (isLocalUserImport && !idbOnly) {
                diskOk = await this._saveToLocalCacheAwaitable(id, blob, mimeType, safeRemoteUrl, mergedSubdir, {
                    forceReplace: options?.forceReplace === true || !!existing,
                });
            }

            const record: AssetRecord = {
                id,
                blob,
                mimeType,
                size: blob.size,
                remoteUrl: safeRemoteUrl,
                cachedAt: Date.now(),
                ...(mergedSubdir ? { cacheSubdir: mergedSubdir } : {}),
            };

            if (!skipIdb) {
                await this.putAsset(record);
            }
            console.log(
                '[AssetStore] Blob asset cached successfully:',
                id,
                `(${(blob.size / 1024 / 1024).toFixed(2)} MB)`,
                skipIdb ? '[Tauri disk-only]' : idbOnly ? '[IDB-only]' : ''
            );

            // 已由 Rust 直写 + registerExistingAsset 登记的，不要再带完整 Blob 触发镜像写盘
            if (!options?.silent && !alreadyRegisteredOnDisk) {
                this.notifyListeners(id, record);
            }

            if (
                !alreadyRegisteredOnDisk &&
                !isLocalUserImport &&
                !idbOnly &&
                !this.localCacheMirrorListenerActive
            ) {
                this._saveToLocalCache(id, blob, mimeType, remoteUrl, mergedSubdir, {
                    forceReplace: options?.forceReplace === true || !!existing,
                });
            }

            return true;

        } catch (error) {
            // 静默处理保存失败（通常是 IndexedDB 问题或空间不足）
            // console.error('[AssetStore] Failed to save blob asset:', id, error);
            return false;
        }
    }

    /**
     * 下载远程资源并保存到 IndexedDB
     * 【Vidu 修复】同一 task 有新视频 URL 时覆盖旧缓存；Vidu S3 视频在 Tauri 下走后端下载绕过 CORS
     */
    async saveAsset(id: string, remoteUrl: string): Promise<boolean> {
        try {
            await this.init();

            const existing = await this.getAsset(id);
            if (existing) {
                if (existing.remoteUrl === remoteUrl) {
                    console.log('[AssetStore] Asset already cached (same URL):', id);
                    return true;
                }
                // 同一 task 返回新视频 URL，覆盖旧缓存
                this.invalidateBlobUrlCacheFor(id);
            }

            console.log('[AssetStore] Downloading asset:', remoteUrl);

            if (remoteUrl.startsWith('http://') || remoteUrl.startsWith('https://')) {
                try {
                    const { localCacheManager } = await import('../hooks/useCacheDirectory');
                    await localCacheManager.ensureRestored();
                    if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                        console.log('[AssetStore] Skip remote download, local cache hit:', id);
                        return true;
                    }
                    const looksVideo =
                        /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(remoteUrl) ||
                        /\/video\//i.test(remoteUrl) ||
                        remoteUrl.includes('webstatic.') ||
                        remoteUrl.includes('prod-ss-vidu') ||
                        remoteUrl.includes('prod-sa-vidu');
                    // 本地缓存模式：视频已由 Rust 直写磁盘时，禁止再读整段 mp4 进 JS/IDB
                    if (looksVideo && localCacheManager.isAvailable()) {
                        const hitByRemote =
                            localCacheManager.findAssetIdsByRemoteUrl(remoteUrl).length > 0;
                        if (hitByRemote || localCacheManager.hasAsset(id)) {
                            console.log('[AssetStore] Skip video Blob/IDB path (disk already has asset):', id);
                            return true;
                        }
                        try {
                            const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                            if (isCanvasLocalCacheMode()) {
                                const { downloadUrlToLocal } = await import('./helpers');
                                await downloadUrlToLocal(remoteUrl, id);
                                console.log('[AssetStore] Video routed to downloadUrlToLocal (no Bypass CORS Blob):', id);
                                return true;
                            }
                        } catch (e) {
                            console.warn('[AssetStore] video downloadUrlToLocal failed:', e);
                        }
                    }
                    // 图片才允许本地命中后复制 Blob；视频禁止 resolveLocalBlobByRemoteUrl（整文件进堆）
                    if (!looksVideo) {
                        const { resolveLocalBlobByRemoteUrl } = await import('./historyLocalAssetResolve');
                        const existingBlob = await resolveLocalBlobByRemoteUrl(remoteUrl);
                        if (existingBlob?.size) {
                            const mimeType = existingBlob.type || 'application/octet-stream';
                            await this.saveBlobAsset(id, existingBlob, remoteUrl, undefined, { silent: true });
                            console.log('[AssetStore] Skip remote download, reused local blob by URL:', id);
                            return true;
                        }
                    }
                } catch {
                    /* ignore */
                }
            }

            // 【缓存修复】blob URL 可能是显示用缩略图，需取回原图再保存，避免本地缓存全是缩略图
            if (remoteUrl.startsWith('blob:')) {
                try {
                    const { getAssetIdForDisplayBlobUrl } = await import('./helpers');
                    const originalAssetId = getAssetIdForDisplayBlobUrl(remoteUrl);
                    if (originalAssetId) {
                        const originalRecord = await this.getAsset(originalAssetId);
                        const originalBlob = originalRecord ? await this.getAssetBlob(originalAssetId) : null;
                        if (originalBlob) {
                            const mimeType = originalBlob.type || 'application/octet-stream';
                            const sub = isThumbnailAssetId(id) ? 'thumbnails' : originalRecord?.cacheSubdir;
                            const record: AssetRecord = {
                                id,
                                blob: originalBlob,
                                mimeType,
                                size: originalBlob.size,
                                remoteUrl: originalRecord?.remoteUrl || remoteUrl,
                                cachedAt: Date.now(),
                                ...(sub ? { cacheSubdir: sub } : {}),
                            };
                            await this.putAsset(record);
                            this.notifyListeners(id, record);
                            const cacheDedupUrl = (originalRecord?.remoteUrl && (originalRecord.remoteUrl.startsWith('http://') || originalRecord.remoteUrl.startsWith('https://')))
                                ? originalRecord.remoteUrl : undefined;
                            this._saveToLocalCache(id, originalBlob, mimeType, cacheDedupUrl, sub);
                            return true;
                        }
                    }
                } catch (e) {
                    console.warn('[AssetStore] Resolve original from display URL failed, fallback to fetch:', e);
                }
            }

            const isVideo = remoteUrl.includes('.mp4') || remoteUrl.includes('.webm') || 
                           remoteUrl.includes('video') || remoteUrl.includes('/v/') ||
                           remoteUrl.includes('amazonaws') || remoteUrl.includes('prod-sa-vidu') || remoteUrl.includes('prod-ss-vidu');
            
            const inferBlobMime = async (buf: Blob): Promise<Blob> => {
                if (buf.type && buf.type !== 'application/octet-stream') return buf;
                const ab = await buf.arrayBuffer();
                const u = remoteUrl.toLowerCase();
                if (isVideo || u.includes('.mp4') || u.includes('.webm')) {
                    return new Blob([ab], { type: 'video/mp4' });
                }
                if (u.includes('.png')) return new Blob([ab], { type: 'image/png' });
                if (u.includes('.webp')) return new Blob([ab], { type: 'image/webp' });
                if (u.includes('.gif')) return new Blob([ab], { type: 'image/gif' });
                if (u.includes('.jpg') || u.includes('.jpeg')) return new Blob([ab], { type: 'image/jpeg' });
                return new Blob([ab], { type: isVideo ? 'video/mp4' : 'image/png' });
            };

            // http(s) 统一走 downloadWithFallback：Tauri 后端 / dev image-proxy / 浏览器 fetch
            let blob: Blob;
            const isRemoteHttp =
                remoteUrl.startsWith('http://') || remoteUrl.startsWith('https://');
            if (isRemoteHttp) {
                try {
                    const { downloadWithFallback } = await import('./tauriDownloader');
                    blob = await inferBlobMime(await downloadWithFallback(remoteUrl, 120000));
                } catch (downloadErr) {
                    if (import.meta.env.DEV && /aliyuncs\.com/i.test(remoteUrl)) {
                        throw downloadErr;
                    }
                    console.warn('[AssetStore] Remote download failed, fallback to fetch:', downloadErr);
                    const response = await fetch(remoteUrl, { mode: 'cors', credentials: 'omit' });
                    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                    blob = await response.blob();
                }
            } else {
                const response = await fetch(remoteUrl, { mode: 'cors', credentials: 'omit' });
                if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                blob = await response.blob();
            }

            const mimeType = blob.type || (isVideo ? 'video/mp4' : 'application/octet-stream');

            // 保存到 IndexedDB
            const record: AssetRecord = {
                id,
                blob,
                mimeType,
                size: blob.size,
                remoteUrl,
                cachedAt: Date.now(),
                ...(isThumbnailAssetId(id) ? { cacheSubdir: 'thumbnails' } : {}),
            };

            await this.putAsset(record);
            console.log('[AssetStore] Asset cached successfully:', id, `(${(blob.size / 1024 / 1024).toFixed(2)} MB)`);
            
            // 通知监听器
            this.notifyListeners(id, record);

            // 【新增】直接保存到本地缓存目录
            if (!this.localCacheMirrorListenerActive) {
                this._saveToLocalCache(
                    id,
                    blob,
                    mimeType,
                    remoteUrl,
                    isThumbnailAssetId(id) ? 'thumbnails' : undefined
                );
            }
            
            return true;

        } catch (error) {
            // 调试用：Vidu S3 等资源可能因 CORS/网络失败，用 debug 避免刷屏
            console.debug('[AssetStore] Failed to save asset:', id, error);
            return false;
        }
    }

    /**
     * 【深度工程优化】检测是否为Tauri环境
     */
    private isTauriEnvironment(): boolean {
        return typeof window !== 'undefined' && (
            '__TAURI_INTERNALS__' in window ||
            '__TAURI__' in window ||
            window.location.protocol === 'tauri:'
        );
    }
    
    /**
     * 【深度工程优化】将Tauri文件路径转换为可访问的URL
     */
    private async convertTauriFileSrc(filePath: string): Promise<string> {
        if (!this.isTauriEnvironment()) {
            return filePath; // 非Tauri环境，直接返回
        }
        
        try {
            // 动态导入Tauri API
            const { convertFileSrc } = await import('@tauri-apps/api/core');
            return convertFileSrc(filePath);
        } catch (error) {
            console.warn('[AssetStore] Failed to convert Tauri file src:', error);
            return filePath; // 降级：返回原路径
        }
    }
    
    /**
     * 【深度工程优化】检查是否为绝对文件路径
     */
    private isAbsoluteFilePath(path: string): boolean {
        // Windows路径: C:\ 或 C:/
        if (path.match(/^[A-Za-z]:[\\\/]/)) return true;
        // Unix/Mac路径: /开头
        if (path.startsWith('/')) return true;
        return false;
    }
    
    /**
     * 获取资源展示 URL
     * 优先级：Tauri绝对路径 convertFileSrc → 本地缓存目录 convertFileSrc → 内存/IDB blob URL → null
     */
    async getAssetUrl(id: string, content?: string): Promise<string | null> {
        if (content && this.isTauriEnvironment() && this.isAbsoluteFilePath(content)) {
            return this.convertTauriFileSrc(content);
        }
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
                if (convertSrc) return convertSrc;
            }
        } catch {
            /* fall through */
        }
        return getBorrowedLocalObjectUrl(localObjectUrlKey(id), () => this.getAssetBlob(id));
    }

    async acquireAssetUrl(id: string, content?: string): Promise<LocalObjectUrlLease | null> {
        if (content && this.isTauriEnvironment() && this.isAbsoluteFilePath(content)) return null;
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
                if (convertSrc) {
                    return {
                        url: convertSrc,
                        managed: true,
                        release() {
                            /* convertFileSrc 无需 revoke */
                        },
                    };
                }
            }
        } catch {
            /* fall through */
        }
        return acquireLocalObjectUrl(localObjectUrlKey(id), () => this.getAssetBlob(id));
    }

    getCachedAssetUrlSync(id: string): string | null {
        return peekLocalObjectUrl(localObjectUrlKey(id));
    }

    isManagedBlobUrl(url: string): boolean {
        return isManagedLocalObjectUrl(url);
    }

    /**
     * 获取资源 Blob（用于导出）
     * 优先级：本地缓存目录 → IndexedDB → null
     */
    async getAssetBlob(id: string): Promise<Blob | null> {
        try {
            await this.init();

            // 【1】本地缓存目录优先
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                    const meta = localCacheManager.getAssetManifestMeta(id);
                    const looksVideo =
                        Boolean(meta?.mimeType?.startsWith('video/')) ||
                        /\.(mp4|webm|mov|m4v)(\?|$)/i.test(meta?.fileName || '') ||
                        /(?:^|\/)videos\//i.test(String(meta?.fileName || '').replace(/\\/g, '/'));
                    if (
                        looksVideo &&
                        typeof meta?.size === 'number' &&
                        meta.size > 2 * 1024 * 1024
                    ) {
                        console.warn(
                            '[AssetStore] getAssetBlob 将整段视频读入 JS 堆（仅上传/导出应走此路径）:',
                            id,
                            `${(meta.size / 1024 / 1024).toFixed(1)}MB`,
                        );
                    }
                    // 上传/导出显式放行视频；默认 readAsset 在本地缓存模式会拒整段视频
                    const result = await localCacheManager.readAsset(id, {
                        allowVideoBlob: looksVideo,
                    });
                    if (result) return result.blob;
                }
            } catch {
                // 本地缓存不可用
            }

            // 【2】IndexedDB 降级
            const record = await this.getAsset(id);
            if (record?.blob) return record.blob;

            return null;
        } catch (error) {
            return null;
        }
    }

    /**
     * 获取资源完整记录（用于导出，包含 MIME 类型）
     * 优先级：本地缓存目录 → IndexedDB → null
     */
    async getAssetRecord(id: string): Promise<AssetRecord | null> {
        try {
            await this.init();

            // 【1】本地缓存目录优先
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                    const result = await localCacheManager.readAsset(id);
                    if (result) {
                        const manifest = localCacheManager.getManifest();
                        const entry = manifest?.assets[id];
                        const inferred = entry?.fileName ? this.inferCacheSubdirFromManifestPath(entry.fileName) : undefined;
                        return {
                            id,
                            blob: result.blob,
                            mimeType: result.mimeType,
                            size: result.blob.size,
                            remoteUrl: entry?.remoteUrl || '',
                            cachedAt: entry?.cachedAt || Date.now(),
                            ...(inferred ? { cacheSubdir: inferred } : {}),
                        };
                    }
                }
            } catch {
                // 本地缓存不可用
            }

            // 【2】IndexedDB 降级
            const record = await this.getAsset(id);
            if (record) return record;

            return null;
        } catch (error) {
            return null;
        }
    }

    /**
     * 【Vidu 下载】通过 remoteUrl 查找已缓存的 Blob
     * Vidu S3 视频在缓存中的 id 为 viduAssetId，下载时只有 URL，需按 remoteUrl 查找
     * 预签名 URL 每次刷新不同，先用精确匹配，再用 pathname 匹配（同一 S3 对象）
     */
    async getAssetBlobByRemoteUrl(remoteUrl: string): Promise<Blob | null> {
        try {
            await this.init();
            if (!this.db) return null;

            let pathname = '';
            try {
                pathname = new URL(remoteUrl).pathname;
            } catch { /* ignore */ }

            // 1. 精确匹配 remoteUrl
            let record = await new Promise<AssetRecord | null>((resolve, reject) => {
                const tx = this.db!.transaction([STORE_NAME], 'readonly');
                const store = tx.objectStore(STORE_NAME);
                const idx = store.index('remoteUrl');
                const req = idx.get(remoteUrl);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });

            // 2. Vidu S3 预签名 URL 每次不同，用 pathname 匹配（同一视频）
            if (!record?.blob && pathname && (remoteUrl.includes('prod-ss-vidu') || remoteUrl.includes('prod-sa-vidu') || remoteUrl.includes('amazonaws'))) {
                const matchedId = await this.findAssetIdByRemotePathname(pathname);
                record = matchedId ? await this.getAsset(matchedId) : null;
            }

            if (record?.blob) return record.blob;

            // 3. 本地缓存目录（manifest 中有 remoteUrl 的 asset）
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable()) {
                    const manifest = localCacheManager.getManifest();
                    // 精确匹配走 remoteUrl 索引，避免每次 O(N) 全表扫描
                    const exactIds = localCacheManager.findAssetIdsByRemoteUrl(remoteUrl);
                    let matched: [string, unknown] | undefined;
                    for (const candId of exactIds) {
                        if (manifest?.assets[candId]) {
                            matched = [candId, manifest.assets[candId]];
                            break;
                        }
                    }
                    if (!matched && pathname) {
                        for (const candId of localCacheManager.findAssetIdsByRemotePathname(pathname)) {
                            if (manifest?.assets[candId]) {
                                matched = [candId, manifest.assets[candId]];
                                break;
                            }
                        }
                    }
                    if (matched) {
                        const [id] = matched;
                        const result = await localCacheManager.readAsset(id);
                        if (result) return result.blob;
                    }
                }
            } catch { /* ignore */ }

            return null;
        } catch {
            return null;
        }
    }

    /**
     * 检查资源是否已缓存
     */
    async hasAsset(id: string): Promise<boolean> {
        try {
            await this.init();
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                    return true;
                }
            } catch {
                /* ignore */
            }
            const record = await this.getAsset(id);
            return !!record;
        } catch (error) {
            // 静默处理检查失败（通常是 IndexedDB 访问问题）
            // console.error('[AssetStore] Failed to check asset:', id, error);
            return false;
        }
    }

    /**
     * 删除指定资源
     */
    async deleteAsset(id: string): Promise<boolean> {
        try {
            this.invalidateBlobUrlCacheFor(id);

            await this.init();

            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                    await localCacheManager.removeAsset(id);
                }
            } catch (e) {
                console.warn('[AssetStore] Failed to remove asset from local cache:', id, e);
            }

            if (!this.db) {
                console.log('[AssetStore] Asset deleted (local only / no IDB):', id);
                return true;
            }

            return new Promise((resolve, reject) => {
                const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
                const objectStore = transaction.objectStore(STORE_NAME);
                const request = objectStore.delete(id);

                request.onsuccess = () => {
                    console.log('[AssetStore] Asset deleted:', id);
                    resolve(true);
                };

                request.onerror = () => {
                    console.error('[AssetStore] Failed to delete asset:', id, request.error);
                    reject(request.error);
                };
            });

        } catch (error) {
            console.error('[AssetStore] Failed to delete asset:', id, error);
            return false;
        }
    }

    /**
     * 批量删除资源
     */
    async deleteAssets(ids: string[]): Promise<number> {
        let deletedCount = 0;
        for (const id of ids) {
            const success = await this.deleteAsset(id);
            if (success) deletedCount++;
        }
        return deletedCount;
    }

    /**
     * 获取所有已缓存的资源 ID
     */
    async getAllAssetIds(): Promise<string[]> {
        try {
            await this.init();
            if (!this.db) return [];

            return new Promise((resolve, reject) => {
                const transaction = this.db!.transaction([STORE_NAME], 'readonly');
                const objectStore = transaction.objectStore(STORE_NAME);
                const request = objectStore.getAllKeys();

                request.onsuccess = () => {
                    resolve(request.result as string[]);
                };

                request.onerror = () => {
                    console.error('[AssetStore] Failed to get all asset IDs:', request.error);
                    reject(request.error);
                };
            });

        } catch (error) {
            console.error('[AssetStore] Failed to get all asset IDs:', error);
            return [];
        }
    }

    /**
     * 获取存储统计信息
     */
    async getStorageUsage(): Promise<{ totalSize: number; count: number; formattedSize: string; blobUrlCacheSize: number }> {
        try {
            await this.init();
            if (!this.db) return { totalSize: 0, count: 0, formattedSize: '0 B', blobUrlCacheSize: 0 };

            const { totalSize, count } = await new Promise<{ totalSize: number; count: number }>((resolve, reject) => {
                const transaction = this.db!.transaction([STORE_NAME], 'readonly');
                const objectStore = transaction.objectStore(STORE_NAME);
                const request = objectStore.openCursor();
                let totalSize = 0;
                let count = 0;

                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) return;

                    const record = cursor.value as AssetRecord;
                    totalSize += typeof record.size === 'number' ? record.size : 0;
                    count += 1;
                    cursor.continue();
                };
                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => resolve({ totalSize, count });
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });

            return {
                totalSize,
                count,
                formattedSize: this.formatBytes(totalSize),
                blobUrlCacheSize: 0
            };

        } catch (error) {
            console.error('[AssetStore] Failed to get storage usage:', error);
            return { totalSize: 0, count: 0, formattedSize: '0 B', blobUrlCacheSize: 0 };
        }
    }

    /** Retire URL indexes; leased and legacy borrowed URLs remain valid. */
    clearBlobUrlCache(): void {
        clearLocalObjectUrls();
    }

    /**
     * 清空所有缓存
     */
    async clearAll(): Promise<boolean> {
        try {
            clearLocalObjectUrls({ force: true });
            
            await this.init();
            if (!this.db) return false;

            return new Promise((resolve, reject) => {
                const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
                const objectStore = transaction.objectStore(STORE_NAME);
                const request = objectStore.clear();

                request.onsuccess = () => {
                    console.log('[AssetStore] All assets cleared');
                    resolve(true);
                };

                request.onerror = () => {
                    console.error('[AssetStore] Failed to clear assets:', request.error);
                    reject(request.error);
                };
            });

        } catch (error) {
            console.error('[AssetStore] Failed to clear assets:', error);
            return false;
        }
    }

    // ========== 私有方法 ==========

    private async getAsset(id: string): Promise<AssetRecord | null> {
        if (!this.db) return null;

        return new Promise((resolve, reject) => {
            const transaction = this.db!.transaction([STORE_NAME], 'readonly');
            const objectStore = transaction.objectStore(STORE_NAME);
            const request = objectStore.get(id);

            request.onsuccess = () => {
                resolve(request.result || null);
            };

            request.onerror = () => {
                console.error('[AssetStore] Failed to get asset:', id, request.error);
                reject(request.error);
            };
        });
    }

    /** 后台一次性自愈：清洗历史写入 IndexedDB 的 data:/blob:/超长 remoteUrl 索引键，阻止 LevelDB MANIFEST 膨胀 */
    private scheduleLegacyRemoteUrlSanitize(): void {
        if (typeof window === 'undefined' || !this.db) return;
        try {
            if (window.localStorage?.getItem(IDB_REMOTE_URL_SANITIZED_FLAG) === '1') return;
        } catch {
            /* ignore */
        }
        const run = () => {
            if (!this.db) return;
            try {
                const tx = this.db.transaction([STORE_NAME], 'readwrite');
                const store = tx.objectStore(STORE_NAME);
                let cleaned = 0;
                const req = store.openCursor();
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) return;
                    const rec = cursor.value as AssetRecord | undefined;
                    if (rec && typeof rec.remoteUrl === 'string') {
                        const safe = sanitizeAssetStoreRemoteUrl(rec.remoteUrl);
                        if (safe !== rec.remoteUrl) {
                            cursor.update({ ...rec, remoteUrl: safe });
                            cleaned += 1;
                        }
                    }
                    cursor.continue();
                };
                tx.oncomplete = () => {
                    try {
                        window.localStorage?.setItem(IDB_REMOTE_URL_SANITIZED_FLAG, '1');
                    } catch {
                        /* ignore */
                    }
                    if (cleaned > 0) {
                        console.log(`[AssetStore] 已自愈清理 ${cleaned} 条 IndexedDB 超长/Base64 remoteUrl 索引键`);
                    }
                };
            } catch {
                /* ignore */
            }
        };
        setTimeout(run, 1800);
    }

    private async putAsset(record: AssetRecord): Promise<void> {
        if (!this.db) throw new Error('Database not initialized');
        // 统一在最终写库闸口清洗 remoteUrl，并拦截误把 data: 原文当 id 写入主键
        if (record.id.length > 512 || record.id.slice(0, 8).toLowerCase() === 'data:') {
            console.warn('[AssetStore] Blocked oversized/dataURL primary key from IndexedDB write');
            return;
        }
        const safeRemoteUrl = sanitizeAssetStoreRemoteUrl(record.remoteUrl);
        const safeRecord: AssetRecord =
            safeRemoteUrl === record.remoteUrl ? record : { ...record, remoteUrl: safeRemoteUrl };

        return new Promise((resolve, reject) => {
            const transaction = this.db!.transaction([STORE_NAME], 'readwrite');
            const objectStore = transaction.objectStore(STORE_NAME);
            const request = objectStore.put(safeRecord);

            request.onsuccess = () => {
                resolve();
            };

            request.onerror = () => {
                console.error('[AssetStore] Failed to put asset:', safeRecord.id, request.error);
                reject(request.error);
            };
        });
    }

    /**
     * Scan only the remoteUrl index keys. openKeyCursor() does not deserialize the
     * Blob value, so a signed-URL pathname lookup cannot pull the whole asset DB
     * into the renderer heap.
     */
    private async findAssetIdByRemotePathname(pathname: string): Promise<string | null> {
        if (!this.db || !pathname) return null;

        return new Promise((resolve) => {
            const transaction = this.db!.transaction([STORE_NAME], 'readonly');
            const index = transaction.objectStore(STORE_NAME).index('remoteUrl');
            const request = index.openKeyCursor();
            let matchedId: string | null = null;

            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor || matchedId) return;
                const candidate = typeof cursor.key === 'string' ? cursor.key : '';
                try {
                    if (candidate && new URL(candidate).pathname === pathname) {
                        matchedId = String(cursor.primaryKey);
                        return;
                    }
                } catch {
                    /* ignore malformed cached URL */
                }
                cursor.continue();
            };
            request.onerror = () => resolve(null);
            transaction.oncomplete = () => resolve(matchedId);
            transaction.onerror = () => resolve(null);
            transaction.onabort = () => resolve(null);
        });
    }

    private formatBytes(bytes: number): string {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
    }
}

// 导出单例
export const assetStore = new AssetStore();
