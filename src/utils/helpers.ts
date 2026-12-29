// 通用工具函数

import { assetStore } from './assetStore';  // 【打包修复】静态导入，避免打包后动态 import 路径解析失败
import { contentStore } from './contentStore';  // 【打包修复】自由裁切/引用媒体等解析 content_ref 用
import { isBlobUrlRenderedInDom, isManagedLocalObjectUrl } from './localObjectUrlRegistry';
import { yieldToMain } from './yieldToMain';
import { awaitCanvasViewportGestureIdle, isCanvasViewInteracting } from './canvasDragState';
import {
    shouldInternRemoteGenUrlAsContentRef,
    shouldInternRemoteGenVideoAsContentRef,
} from './genImagePersistPolicy';
import { isVolcengineTosObjectUrl } from './ossFetchProxy';

/**
 * 防抖函数
 */
export function debounce<T extends unknown[]>(
    func: (...args: T) => void, 
    wait: number
): (...args: T) => void {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    
    return function executedFunction(...args: T) {
        const later = () => {
            timeout = null;
            func(...args);
        };
        if (timeout) clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * 节流函数
 */
export function throttle<T extends (...args: unknown[]) => unknown>(
    func: T, 
    limit: number
): (...args: Parameters<T>) => void {
    let inThrottle = false;
    
    return function executedFunction(...args: Parameters<T>) {
        if (!inThrottle) {
            func(...args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}

/**
 * 生成唯一 ID
 * 【修复】使用递增计数器确保即使在同一毫秒内多次调用也能生成唯一ID
 */
let idCounter = 0;
export function generateId(): string {
    // 使用 performance.now() 获取更高精度的时间戳（微秒级）
    // 加上递增计数器，确保即使在同一微秒内多次调用也能生成唯一ID
    const timestamp = performance.now();
    const counter = idCounter++;
    // 如果计数器溢出（超过 Number.MAX_SAFE_INTEGER），重置为0
    if (idCounter > Number.MAX_SAFE_INTEGER - 1000) {
        idCounter = 0;
    }
    return `${Math.floor(timestamp)}-${counter}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * 按 id 保留首次出现。无重复时返回原数组引用，避免无谓重渲染。
 */
export function keepFirstById<T extends { id: string }>(items: T[]): T[] {
    if (items.length < 2) return items;
    const seen = new Set<string>();
    const unique: T[] = [];
    for (const item of items) {
        const id = String(item.id);
        if (seen.has(id)) continue;
        seen.add(id);
        unique.push(item);
    }
    return unique.length === items.length ? items : unique;
}

/**
 * 深拷贝
 */
export function deepClone<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
}

/**
 * 格式化时间
 */
export function formatTime(date: Date = new Date()): string {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * 格式化日期时间
 */
export function formatDateTime(date: Date = new Date()): string {
    return date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}

/**
 * 格式化文件大小
 */
export function formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * 从项目名称或磁盘路径中提取显示名称（仅文件名/文件夹名，不含路径）
 * 导入时若后端传入完整路径，用于左上角只显示「文件名称」而非整条路径
 */
export function getDisplayProjectName(value: string, fallback = '未命名项目'): string {
    const t = (value || '').trim();
    if (!t) return fallback;
    const parts = t.split(/[/\\]/);
    const last = parts[parts.length - 1]?.trim();
    return last || t || fallback;
}

/**
 * 从 URL 中提取文件名
 */
export function getFilenameFromUrl(url: string): string | null {
    if (!url) return null;
    try {
        const urlWithoutQuery = url.split('?')[0];
        const parts = urlWithoutQuery.split('/');
        const filename = parts[parts.length - 1];
        const nameWithoutExt = filename.replace(/\.[^.]+$/, '');
        return nameWithoutExt || null;
    } catch {
        return null;
    }
}

/**
 * 安全的 JSON 解析
 */
export function safeJsonParse<T>(json: string, fallback: T): T {
    try {
        return JSON.parse(json) as T;
    } catch {
        return fallback;
    }
}

/**
 * 等待指定时间
 */
export function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 限制数值范围
 */
export function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

/**
 * 线性插值
 */
export function lerp(start: number, end: number, t: number): number {
    return start + (end - start) * t;
}

/**
 * 获取本地时间的ISO字符串（包含时区信息）
 * 返回格式：YYYY-MM-DDTHH:mm:ss.sss+08:00
 */
export function getLocalISOString(date: Date = new Date()): string {
    const offset = -date.getTimezoneOffset();
    const offsetHours = Math.floor(Math.abs(offset) / 60);
    const offsetMinutes = Math.abs(offset) % 60;
    const offsetSign = offset >= 0 ? '+' : '-';
    
    const pad = (num: number) => String(num).padStart(2, '0');
    
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    const ms = String(date.getMilliseconds()).padStart(3, '0');
    
    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${ms}${offsetSign}${pad(offsetHours)}:${pad(offsetMinutes)}`;
}

/**
 * 获取本地时间的时间戳字符串（用于文件名）
 * @param format - 'compact': YYYYMMDD_HHmmss, 'standard': YYYY-MM-DD_HH-mm-ss
 */
export function getLocalTimestamp(format: 'compact' | 'standard' = 'compact', date: Date = new Date()): string {
    const pad = (num: number) => String(num).padStart(2, '0');
    
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    const seconds = pad(date.getSeconds());
    
    if (format === 'standard') {
        return `${year}-${month}-${day}_${hours}-${minutes}-${seconds}`;
    }
    return `${year}${month}${day}_${hours}${minutes}${seconds}`;
}

/**
 * 获取本地时间的日期字符串（用于文件名，只包含日期）
 * 返回格式：YYYY-MM-DD
 */
export function getLocalDateString(date: Date = new Date()): string {
    const pad = (num: number) => String(num).padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    return `${year}-${month}-${day}`;
}

/**
 * 判断是否为 Vidu/S3 类视频 URL（用于优先走后端下载，解决开 VPN 时无法接收的问题）
 */
function isViduOrS3VideoUrl(url: string): boolean {
    const u = url.toLowerCase();
    return (u.includes('prod-ss-vidu') || (u.includes('s3') && u.includes('amazonaws'))) && (u.includes('.mp4') || u.includes('/video'));
}

/** 即梦 CDN 域名（vlabvod、dreamina、dreamnia 等），直连易 403/CORS 导致黑屏；v3/v9-dreamnia.jimeng.com 为 Seedance 回传 */
const JIMENG_CDN_HOSTS = [
    'vlabvod.com', 'dreamina.jimeng.com', 'dreamnia.jimeng.com', 'byteimg.com',
    'v3-dreamnia.jimeng.com', 'v9-dreamnia.jimeng.com'  // Seedance 子域，非 xxx.dreamnia 形式，需显式匹配
];

/**
 * 判断是否为即梦 CDN 视频 URL（需走代理才能在前端正常播放）
 */
export function isJimengCdnVideoUrl(url: string | null | undefined): boolean {
    if (!url || typeof url !== 'string') return false;
    try {
        const host = new URL(url).hostname.toLowerCase();
        return JIMENG_CDN_HOSTS.some(h => host === h || host.endsWith('.' + h));
    } catch {
        return false;
    }
}

/**
 * 获取视频展示 URL（历史即梦 CDN 视频无逆向代理时直接返回原 URL）
 */
export function getVideoDisplayUrl(
    url: string | null | undefined,
    _proxyBase?: string
): string {
    if (!url || typeof url !== 'string') return '';
    return url;
}

/**
 * 下载URL到本地（IndexedDB和本地文件系统）
 * 在获取URL的第一时间立即下载，避免URL失效
 * 支持 HTTP/HTTPS URL 和 Data URL
 * 【Vidu/开 VPN】在 Tauri 环境下优先使用后端下载，绕过浏览器 CORS/网络限制，并确保素材可缓存
 */
/**
 * 将远程生图结果写入本地（assetStore + content_ref），供连线/Agent 引用与项目保存后仍能显示缩略图。
 * 落盘文件名按模型族前缀命名（如 jimeng / mj / image）。
 */
export async function persistGenImageResultForDownstream(
    remoteUrl: string,
    opts: { nodeId: string; taskId: string; model?: string | null }
): Promise<{ displayUrl: string; assetId: string; fullUrl: string }> {
    const fullUrl = String(remoteUrl || '').trim();
    if (!fullUrl) throw new Error('生图结果 URL 为空');
    const { buildLocalGenImageAssetId, buildLocalGenImageCacheFileName } = await import('./downloadFileName');
    const assetId = buildLocalGenImageAssetId(opts.taskId, opts.model);
    await downloadUrlToLocal(fullUrl, assetId, buildLocalGenImageCacheFileName(opts.taskId, opts.model));

    let displayUrl = fullUrl;
    // Fal 等 HTTP(S) CDN：downloadUrlToLocal 已落盘。再 readAsDataURL 会在主线程造出数 MB
    // 字符串，窗口还原后立刻拖动画布就会掉帧。data/blob 回传仍需 intern 成 content_ref。
    if (shouldInternRemoteGenUrlAsContentRef(fullUrl)) {
        try {
            await awaitCanvasViewportGestureIdle();
            await yieldToMain();
            await contentStore.init();
            const ref = await contentStore.storeImageUrlAsRef(fullUrl);
            if (ref && contentStore.isContentRef(ref)) {
                displayUrl = ref;
            }
        } catch (e) {
            console.warn('[persistGenImageResultForDownstream] 写入 content_ref 失败，回退远程 URL:', e);
        }
    }

    return { displayUrl, assetId, fullUrl };
}

/**
 * 将远程生视频结果写入本地（Rust 直写 / assetStore），禁止 readAsDataURL 整段 mp4。
 * Fal 等 HTTP(S) CDN 展示继续用原链流式播放；data/blob 回传只留 assetId，由封面/convertFileSrc 上屏。
 */
export async function persistGenVideoResultForDownstream(
    remoteUrl: string,
    opts: { nodeId: string; taskId: string; model?: string | null }
): Promise<{ displayUrl: string; assetId: string; fullUrl: string }> {
    const fullUrl = String(remoteUrl || '').trim();
    if (!fullUrl) throw new Error('生视频结果 URL 为空');
    const assetId = String(opts.taskId || '').trim();
    if (!assetId) throw new Error('生视频任务 ID 为空');

    // 不等待画布松手：普通远程链虽已先上屏，但 data/blob 或受限外链只能靠本地结果展示。
    // downloadUrlToLocal 自带交互期单并发队列，因此这里仅让出一个调度点即可兼顾完成时效和 FPS。
    await yieldToMain();

    const { buildLocalGenVideoCacheFileName } = await import('./downloadFileName');
    await downloadUrlToLocal(fullUrl, assetId, buildLocalGenVideoCacheFileName(assetId, opts.model));

    // 视频禁止 intern（mp4 → data URL 会把主线程打穿）。HTTPS 用原链播；其它只留 assetId。
    const displayUrl =
        shouldInternRemoteGenVideoAsContentRef(fullUrl)
            ? fullUrl
            : /^https?:\/\//i.test(fullUrl)
              ? fullUrl
              : '';
    return { displayUrl, assetId, fullUrl };
}

type LocalDownloadQueueItem = {
    key: string;
    run: () => Promise<void>;
    resolve: () => void;
    reject: (error: unknown) => void;
};

const LOCAL_DOWNLOAD_MAX_CONCURRENCY = 2;
const localDownloadQueue: LocalDownloadQueueItem[] = [];
const localDownloadPromises = new Map<string, Promise<void>>();
let activeLocalDownloads = 0;
let localDownloadPumpTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * API 多任务回图会在很短时间内同时触发下载、IDB 写入和本地落盘。
 * 将整条链路限制为低并发。Rust 直写不占 JS 主线程，交互中也必须继续泵队列，
 * 否则生成完成后会卡在 99% 直到松手（大图 CDN 再叠加数十秒）。
 */
function pumpLocalDownloadQueue(): void {
    if (localDownloadPumpTimer) {
        clearTimeout(localDownloadPumpTimer);
        localDownloadPumpTimer = null;
    }
    const concurrency = isCanvasViewInteracting() ? 1 : LOCAL_DOWNLOAD_MAX_CONCURRENCY;
    if (activeLocalDownloads >= concurrency || localDownloadQueue.length === 0) return;

    while (
        activeLocalDownloads < concurrency &&
        localDownloadQueue.length > 0
    ) {
        const item = localDownloadQueue.shift()!;
        activeLocalDownloads++;
        void item.run()
            .then(item.resolve, item.reject)
            .finally(() => {
                activeLocalDownloads--;
                localDownloadPromises.delete(item.key);
                // 给浏览器至少一个调度点，不让连续完成的大图任务形成长任务。
                localDownloadPumpTimer = setTimeout(pumpLocalDownloadQueue, 24);
            });
    }
}

async function performDownloadUrlToLocal(
    url: string,
    assetId: string,
    filename?: string,
    cacheSubdir?: string,
): Promise<void> {
    // 检查 URL 类型
    if (!url) {
        return;
    }

    try {
        const { isTauriAssetProtocolUrl, isRemoteHttpUrl } = await import('./canvasStorageMode');
        // convertFileSrc → http://asset.localhost/... 仅 WebView 可解析；Rust reqwest 会 TCP 10061。
        // 已是本地磁盘预览/原图直链时无需再「下载」。
        if (isTauriAssetProtocolUrl(url)) {
            return;
        }

        const { isSpeechAudioAssetId, SPEECH_AUDIO_CACHE_SUBDIR, speechHistoryTaskIdFromAssetId } =
            await import('./speechAudioStorage');
        const resolvedSubdir =
            cacheSubdir ?? (isSpeechAudioAssetId(assetId) ? SPEECH_AUDIO_CACHE_SUBDIR : undefined);

        // ——— Phase1/2：本地缓存模式 + Tauri → Rust 直写磁盘，不经 JS Blob / IDB ———
        const isTauri =
            typeof window !== 'undefined' &&
            ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
        if (isTauri) {
            try {
                const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                if (isCanvasLocalCacheMode()) {
                    const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
                        '../hooks/useCacheDirectory'
                    );
                    await ensureCacheRootReadyForWrite();
                    const { getUnavailableCacheLocation } = await import('./cacheStorageGuard');
                    const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
                    if (!cacheRoot || !localCacheManager.isAvailable() || getUnavailableCacheLocation()) {
                        throw new Error(
                            '本地缓存目录不可用，无法落盘。请在设置中重新选择缓存目录后重试。',
                        );
                    }
                    {
                        const { invoke } = await import('@tauri-apps/api/core');
                        type DirectMeta = {
                            assetId: string;
                            relativePath: string;
                            absolutePath: string;
                            mimeType: string;
                            size: number;
                            fileName: string;
                            remoteUrl: string;
                        };

                        let meta: DirectMeta | null = null;
                        if (isRemoteHttpUrl(url)) {
                            meta = await invoke<DirectMeta>('download_url_to_local_asset', {
                                args: {
                                    url,
                                    assetId,
                                    cacheRoot,
                                    subdir: resolvedSubdir,
                                    fileNameHint: filename,
                                },
                            });
                        } else if (url.startsWith('data:')) {
                            // 小 dataURL 仍走 Rust；超过阈值走 plugin-fs，避免巨型字符串 IPC
                            meta = await writeDataUrlToLocalAssetPreferFs({
                                dataUrl: url,
                                assetId,
                                cacheRoot,
                                subdir: resolvedSubdir,
                                fileNameHint: filename,
                            });
                        } else {
                            // blob: / local-asset 等：图视频硬失败；音频等仍走下方 Blob 链
                            const looksVideoUrl =
                                (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
                                /\.mp4(\?|#|$)/i.test(url) ||
                                url.includes('/video') ||
                                isViduOrS3VideoUrl(url);
                            const looksImageUrl =
                                (filename && /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(filename)) ||
                                /\.(png|jpe?g|webp|gif|bmp|tiff?)(\?|#|$)/i.test(url) ||
                                /\/(?:images|thumbnails)\//i.test(url);
                            if (looksImageUrl || looksVideoUrl) {
                                throw new Error(
                                    `本地缓存模式无法落盘该 URL 类型: ${url.slice(0, 96)}`,
                                );
                            }
                        }

                        if (meta) {
                            await localCacheManager.registerExistingAsset({
                                assetId: meta.assetId || assetId,
                                relativePath: meta.relativePath,
                                mimeType: meta.mimeType,
                                size: meta.size,
                                remoteUrl: meta.remoteUrl || (isRemoteHttpUrl(url) ? url : undefined),
                                absolutePath: meta.absolutePath,
                            });
                            // 【P0 修复】落盘成功后立即持久化 manifest（增量 upsert，代价小），
                            // 避免 300ms 防抖窗口内退出导致「文件已落盘、索引丢失」的孤儿/断链。
                            await localCacheManager.flushManifest().catch(() => {});

                            const isImageMeta =
                                String(meta.mimeType || '').startsWith('image/') ||
                                (!String(meta.mimeType || '').startsWith('video/') &&
                                    !String(meta.mimeType || '').startsWith('audio/') &&
                                    /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(
                                        meta.fileName || meta.relativePath || '',
                                    ));
                            if (isImageMeta && meta.relativePath) {
                                // 同步等待 Rust preview，避免回传槽位轮询时仍无缩略图而空等
                                try {
                                    const { ensureLocalPreviewAfterRustDownload } = await import(
                                        './historyLocalAssetResolve'
                                    );
                                    await ensureLocalPreviewAfterRustDownload(
                                        meta.assetId || assetId,
                                        meta.relativePath,
                                    );
                                } catch {
                                    /* preview 非致命，展示链会再试 */
                                }
                            }

                            const isVideoMeta =
                                (meta.mimeType && meta.mimeType.startsWith('video/')) ||
                                (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
                                url.includes('.mp4') ||
                                url.includes('/video') ||
                                isViduOrS3VideoUrl(url);
                            if (isVideoMeta) {
                                // 本地缓存：落盘后抽封面；与 useGeneration 共用 ensure inflight，不会并行 ffmpeg
                                try {
                                    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                                    if (isCanvasLocalCacheMode()) {
                                        void import('./historyOssBackup')
                                            .then(({ ensureHistoryVideoPreviewThumbnailForAssetId }) =>
                                                ensureHistoryVideoPreviewThumbnailForAssetId(
                                                    meta.assetId || assetId,
                                                ),
                                            )
                                            .catch(() => {});
                                    }
                                } catch {
                                    /* ignore */
                                }
                                const historyTaskId = assetId.includes('_vidu_')
                                    ? assetId.split('_vidu_')[0]
                                    : assetId.replace(/_video$/i, '');
                                void import('./mediaHostingOss')
                                    .then(({ isGlobalOssUploadEnabled }) => {
                                        if (!isGlobalOssUploadEnabled()) return;
                                        return import('./historyOssBackup').then(
                                            ({
                                                scheduleHistoryOssAutoUpload,
                                                ensureHistoryVideoPreviewThumbnailForAssetId,
                                            }) => {
                                                void ensureHistoryVideoPreviewThumbnailForAssetId(assetId).catch(
                                                    () => {},
                                                );
                                                scheduleHistoryOssAutoUpload(historyTaskId, [assetId]);
                                            },
                                        );
                                    })
                                    .catch(() => {});
                            }

                            const isAudioMeta =
                                (meta.mimeType && meta.mimeType.startsWith('audio/')) ||
                                (filename && /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(filename));
                            if (isAudioMeta && isSpeechAudioAssetId(assetId)) {
                                const historyTaskId = speechHistoryTaskIdFromAssetId(assetId);
                                if (historyTaskId) {
                                    void import('./mediaHostingOss')
                                        .then(({ isGlobalOssUploadEnabled }) => {
                                            if (!isGlobalOssUploadEnabled()) return;
                                            return import('./historyOssBackup').then(
                                                ({ scheduleHistoryOssAutoUpload }) => {
                                                    scheduleHistoryOssAutoUpload(historyTaskId, [assetId]);
                                                },
                                            );
                                        })
                                        .catch(() => {});
                                }
                            }
                            return;
                        }

                        if (isRemoteHttpUrl(url) || url.startsWith('data:')) {
                            throw new Error(`本地缓存 Rust 直写未返回元数据: ${assetId}`);
                        }
                    }
                }
            } catch (directErr) {
                const looksVideo =
                    (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
                    /\.mp4(\?|#|$)/i.test(url) ||
                    url.includes('/video') ||
                    isViduOrS3VideoUrl(url);
                const looksImage =
                    (filename && /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(filename)) ||
                    /\.(png|jpe?g|webp|gif|bmp|tiff?)(\?|#|$)/i.test(url) ||
                    /\/(?:images|thumbnails)\//i.test(url) ||
                    url.startsWith('data:image') ||
                    /^https?:\/\//i.test(url);
                const errMsg = directErr instanceof Error ? directErr.message : String(directErr || '');
                let localMediaBanBlob = false;
                try {
                    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                    localMediaBanBlob =
                        isCanvasLocalCacheMode() &&
                        (looksVideo ||
                            looksImage ||
                            errMsg.includes('本地缓存目录不可用') ||
                            errMsg.includes('Rust 直写'));
                } catch {
                    /* ignore */
                }
                if (localMediaBanBlob) {
                    console.error(
                        `[downloadUrlToLocal] 本地缓存${looksVideo ? '视频' : '图片'} Rust 直写失败，禁止回退 Bypass CORS Blob（避免 JS 堆暴涨）:`,
                        assetId,
                        directErr,
                    );
                    throw directErr instanceof Error ? directErr : new Error(String(directErr));
                }
                console.warn(
                    '[downloadUrlToLocal] Rust 直写磁盘失败，回退 Blob 链路:',
                    assetId,
                    directErr,
                );
                // fall through to legacy Blob path（非本地缓存 / 非图视频）
            }
        }

        // 双保险：本地缓存视频/图片绝不经 download_file_bypass_cors 整文件进 JS
        {
            const looksVideo =
                (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
                /\.mp4(\?|#|$)/i.test(url) ||
                url.includes('/video') ||
                isViduOrS3VideoUrl(url);
            const looksImage =
                (filename && /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(filename)) ||
                /\.(png|jpe?g|webp|gif|bmp|tiff?)(\?|#|$)/i.test(url) ||
                /\/(?:images|thumbnails)\//i.test(url);
            if (looksVideo || looksImage) {
                const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                if (isCanvasLocalCacheMode()) {
                    throw new Error(
                        `[downloadUrlToLocal] 本地缓存${looksVideo ? '视频' : '图片'}未走 Rust 直写成功，已中止 Blob 回退: ${assetId}`,
                    );
                }
            }
        }

        let blob: Blob;

        // Data URL：直接 fetch（非 Tauri / 直写失败回退）
        if (url.startsWith('data:')) {
            const response = await fetch(url);
            blob = await response.blob();
        } else if (url.startsWith('http://') || url.startsWith('https://')) {
            // 【Vidu/开 VPN】Tauri 环境下优先走后端下载（不走浏览器 fetch），便于开 VPN 时也能收到并缓存
            // OSS 模式或直写不可用时仍走此旧链路（完整 Blob → IDB/目录）
            const useTauriFirst = typeof window !== 'undefined' && '__TAURI__' in window;
            if (useTauriFirst) {
                try {
                    const { downloadWithFallback } = await import('./tauriDownloader');
                    blob = await downloadWithFallback(url, 120000);
                    // 后端返回的 Blob 可能无 type，按 URL 推断以便正确扩展名
                    if (!blob.type && (url.includes('.mp4') || url.includes('/video') || isViduOrS3VideoUrl(url))) {
                        blob = new Blob([await blob.arrayBuffer()], { type: 'video/mp4' });
                    } else if (!blob.type && /\.(png|jpe?g|webp|gif)/i.test(url)) {
                        const lowerUrl = url.toLowerCase();
                        const mime = lowerUrl.includes('.png') ? 'image/png' : lowerUrl.includes('.webp') ? 'image/webp' : lowerUrl.includes('.gif') ? 'image/gif' : 'image/jpeg';
                        blob = new Blob([await blob.arrayBuffer()], { type: mime });
                    }
                } catch (tauriErr) {
                    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                    if (isCanvasLocalCacheMode() && /aliyuncs\.com/i.test(url)) {
                        // 勿静默成功：否则历史已 completed 但磁盘无文件 → 缩略图永久占位
                        throw new Error(
                            `[downloadUrlToLocal] 本地缓存模式下载阿里云外链失败: ${assetId} — ${
                                tauriErr instanceof Error ? tauriErr.message : String(tauriErr)
                            }`,
                        );
                    }
                    // 后端下载失败（如超时、网络），降级为浏览器 fetch
                    const response = await fetch(url);
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}`);
                    }
                    blob = await response.blob();
                }
            } else {
                const response = await fetch(url);
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                blob = await response.blob();
            }
        } else if (url.startsWith('blob:')) {
            const response = await fetch(url);
            blob = await response.blob();
        } else {
            return;
        }

        await assetStore.saveBlobAsset(assetId, blob, url, resolvedSubdir);

        // 视频落盘后调度生成历史 OSS 备份（与图片缩略图流程对称）
        const isVideoBlob =
            (blob.type && blob.type.startsWith('video/')) ||
            (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
            (url.includes('.mp4') || url.includes('/video') || isViduOrS3VideoUrl(url));
        if (isVideoBlob) {
            const historyTaskId = assetId.includes('_vidu_')
                ? assetId.split('_vidu_')[0]
                : assetId.replace(/_video$/i, '');
            void import('./mediaHostingOss')
                .then(({ isGlobalOssUploadEnabled }) => {
                    if (!isGlobalOssUploadEnabled()) return;
                    return import('./historyOssBackup').then(
                        ({ scheduleHistoryOssAutoUpload, ensureHistoryVideoPreviewThumbnailForAssetId }) => {
                            void ensureHistoryVideoPreviewThumbnailForAssetId(assetId).catch(() => {});
                            scheduleHistoryOssAutoUpload(historyTaskId, [assetId]);
                        }
                    );
                })
                .catch(() => {});
        }

        const isAudioBlob =
            (blob.type && blob.type.startsWith('audio/')) ||
            (filename && /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(filename));
        if (isAudioBlob && isSpeechAudioAssetId(assetId)) {
            const historyTaskId = speechHistoryTaskIdFromAssetId(assetId);
            if (historyTaskId) {
                void import('./mediaHostingOss')
                    .then(({ isGlobalOssUploadEnabled }) => {
                        if (!isGlobalOssUploadEnabled()) return;
                        return import('./historyOssBackup').then(({ scheduleHistoryOssAutoUpload }) => {
                            scheduleHistoryOssAutoUpload(historyTaskId, [assetId]);
                        });
                    })
                    .catch(() => {});
            }
        }

        // 【修复】不再自动保存到下载目录，避免画布有素材时触发不必要的缓存
        // 下载目录仅用于用户主动点击「下载」时的保存，自动缓存走 IndexedDB + 资源缓存目录
    } catch (error) {
        console.error(`[downloadUrlToLocal] ❌ 处理失败:`, error);
        const msg = error instanceof Error ? error.message : String(error || '');
        // 本地缓存图/视频：必须向上抛，避免「await 看似成功 → 历史 120s 后才报落盘失败」
        let localCache = false;
        try {
            const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
            localCache = isCanvasLocalCacheMode();
        } catch {
            /* ignore */
        }
        if (localCache) {
            const looksVideo =
                (filename && /\.(mp4|webm|mov|m4v)$/i.test(filename)) ||
                /\.mp4(\?|#|$)/i.test(url) ||
                url.includes('/video') ||
                isViduOrS3VideoUrl(url);
            const looksImage =
                (filename && /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(filename)) ||
                /\.(png|jpe?g|webp|gif|bmp|tiff?)(\?|#|$)/i.test(url) ||
                /\/(?:images|thumbnails)\//i.test(url) ||
                url.startsWith('data:image') ||
                /^https?:\/\//i.test(url);
            if (
                looksVideo ||
                looksImage ||
                msg.includes('本地缓存') ||
                msg.includes('Rust 直写')
            ) {
                throw error instanceof Error ? error : new Error(msg || '本地缓存落盘失败');
            }
        }
        // 本地缓存 + 阿里云外链失败必须向上抛，避免「completed 无盘文件」
        if (
            msg.includes('本地缓存模式下载阿里云') ||
            (msg.includes('本地缓存') && /aliyuncs\.com/i.test(url))
        ) {
            throw error instanceof Error ? error : new Error(msg);
        }
        // 其余场景不抛出，避免影响其他功能
    }
}

/** 根据文件头识别图片 MIME（不依赖扩展名 / Blob.type，用于 Tauri 落盘文件与错误后缀） */
export function sniffImageMimeFromUint8(u: Uint8Array): string | null {
    if (u.length < 12) return null;
    if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
    if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return 'image/gif';
    if (
        u[0] === 0x52 &&
        u[1] === 0x49 &&
        u[2] === 0x46 &&
        u[3] === 0x46 &&
        u[8] === 0x57 &&
        u[9] === 0x45 &&
        u[10] === 0x42 &&
        u[11] === 0x50
    ) {
        return 'image/webp';
    }
    return null;
}

/** 由图片 MIME 得到下载用扩展名 */
export function mimeToImageFileExtension(mime: string): string {
    const m = mime.split(';')[0].trim().toLowerCase();
    if (m === 'image/jpeg' || m === 'image/jpg' || m === 'image/pjpeg') return 'jpg';
    if (m === 'image/png') return 'png';
    if (m === 'image/webp') return 'webp';
    if (m === 'image/gif') return 'gif';
    if (m.startsWith('image/')) {
        const sub = m.slice('image/'.length).split('+')[0];
        if (sub === 'jpeg') return 'jpg';
        return sub.replace(/[^a-z0-9]/g, '') || 'png';
    }
    return 'png';
}

/** 预览用缩略图最大边长（尽量小），避免 4K 大图直接解码导致风扇狂转 */
const DISPLAY_IMAGE_MAX_DIM = 1024;
const DISPLAY_IMAGE_QUALITY = 0.75;
/** API 回传（Jimeng/MJ 等）到预览窗口的缩略图：256px + 0.36 质量，与 PREVIEW_CONFIG 一致 */
export const PREVIEW_CALLBACK_MAX_DIM = 512;
/** 略提清晰度；仍远低于 DISPLAY_IMAGE（1024），避免画布解码尖峰 */
export const PREVIEW_CALLBACK_QUALITY = 0.72;
/** 显示用 blob URL -> assetId，用于下载时取回原图 */
const displayUrlToAssetId = new Map<string, string>();
/** 显示用 blob URL -> 原图尺寸，用于界面显示「实际原图大小」 */
const displayUrlToDimensions = new Map<string, { width: number; height: number }>();
/** 生图缩略图 blob URL -> 原图在 Document 下的相对路径（Tauri 落盘，不依赖 IndexedDB） */
const displayUrlToLocalFullPath = new Map<string, string>();

/**
 * 【内存】displayUrl 注册表容量上限 + LRU：条目数 = 会话内累计生成/展示次数，
 * 无上限时随长会话单调膨胀（每个条目还间接 pin 住一个未 revoke 的显示 Blob）。
 * 超限逐出最旧映射，并顺带释放该 Blob（托管/仍渲染中的除外）。
 */
const MAX_DISPLAY_URL_MAPPINGS = 1000;
const displayUrlAccessOrder: string[] = [];

function evictDisplayUrlMapping(url: string): void {
    displayUrlToAssetId.delete(url);
    displayUrlToDimensions.delete(url);
    displayUrlToLocalFullPath.delete(url);
    if (url.startsWith('blob:') && !isManagedLocalObjectUrl(url) && !isBlobUrlRenderedInDom(url)) {
        try {
            URL.revokeObjectURL(url);
        } catch {
            /* ignore */
        }
    }
}

function touchDisplayUrlMapping(url: string): void {
    const idx = displayUrlAccessOrder.indexOf(url);
    if (idx > -1) displayUrlAccessOrder.splice(idx, 1);
    displayUrlAccessOrder.push(url);
    while (displayUrlAccessOrder.length > MAX_DISPLAY_URL_MAPPINGS) {
        const oldest = displayUrlAccessOrder.shift();
        if (oldest) evictDisplayUrlMapping(oldest);
    }
}

/** 从注册表移除某个显示 blob URL 的全部映射（不 revoke；由调用方决定是否释放） */
export function unregisterDisplayUrlMappings(url: string | null | undefined): void {
    const u = String(url || '').trim();
    if (!u) return;
    displayUrlToAssetId.delete(u);
    displayUrlToDimensions.delete(u);
    displayUrlToLocalFullPath.delete(u);
    const idx = displayUrlAccessOrder.indexOf(u);
    if (idx > -1) displayUrlAccessOrder.splice(idx, 1);
}

/**
 * 【内存】释放「未被任何系统托管的临时 blob URL」：非托管、未登记显示映射、且当前不在 DOM 中。
 * 供节点卸载 / 缓存淘汰等路径调用，避免裸 createObjectURL 的 Blob 永久滞留。
 */
export function releaseTransientBlobUrlIfUnprotected(url: string | null | undefined): void {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return;
    if (isManagedLocalObjectUrl(u)) return; // 注册表托管：由其自动淘汰负责
    if (displayUrlToAssetId.has(u)) return; // 已登记显示映射：由映射淘汰负责
    if (isBlobUrlRenderedInDom(u)) return; // 仍在屏幕上：不能 revoke
    try {
        URL.revokeObjectURL(u);
    } catch {
        /* ignore */
    }
}

export function registerDisplayUrlLocalFullPath(displayUrl: string, relPath: string): void {
    if (displayUrl?.startsWith('blob:') && relPath) {
        touchDisplayUrlMapping(displayUrl);
        displayUrlToLocalFullPath.set(displayUrl, relPath);
    }
}

const COMPACT_GEN_SUBDIR = 'Qiaodoumayi_CompactGen';

/**
 * Tauri：将已下载的原图 Blob 写入用户文档目录，生成预览用缩略 blob URL 并建立「缩略 -> 原图路径」映射（不写入 assetStore）
 */
export async function saveImageBlobAsCompactGenDisplay(
    blob: Blob,
    nodeId: string,
    taskId: string
): Promise<{ displayUrl: string; relPath: string; sizeLabel: string } | null> {
    if (typeof window === 'undefined' || !('__TAURI__' in window)) return null;
    if (!blob.type.startsWith('image/')) return null;

    const { mkdir, writeFile, exists, BaseDirectory } = await import('@tauri-apps/plugin-fs');
    const dims = await getImageDimensionsFromBlob(blob);
    const safeTask = String(taskId).replace(/[^\w.-]+/g, '_').slice(0, 64);
    const buf = await blob.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const sniffedMime = sniffImageMimeFromUint8(u8);
    const effectiveMime =
        blob.type && blob.type.startsWith('image/') ? blob.type : sniffedMime || 'image/png';
    const ext = mimeToImageFileExtension(effectiveMime);
    const fileName = `${safeTask}_${Date.now()}.${ext}`;
    const dir = `${COMPACT_GEN_SUBDIR}/${nodeId}`;
    const relPath = `${dir}/${fileName}`;

    const dirExists = await exists(dir, { baseDir: BaseDirectory.Document });
    if (!dirExists) {
        await mkdir(dir, { baseDir: BaseDirectory.Document, recursive: true });
    }
    await writeFile(relPath, u8, { baseDir: BaseDirectory.Document });

    const displayBlob = await resizeBlobForDisplay(blob, PREVIEW_CALLBACK_MAX_DIM, PREVIEW_CALLBACK_QUALITY);
    const displayUrl = URL.createObjectURL(displayBlob);
    registerDisplayUrlLocalFullPath(displayUrl, relPath);
    const sizeLabel =
        dims.width > 0 && dims.height > 0 ? `${dims.width} × ${dims.height}` : '';
    if (dims.width > 0 && dims.height > 0) {
        displayUrlToDimensions.set(displayUrl, { width: dims.width, height: dims.height });
    }
    return { displayUrl, relPath, sizeLabel };
}

/** Tauri：从远程图 URL 拉取原图并落盘 + 返回预览缩略 blob URL */
export async function saveRemoteImageAsCompactGenDisplay(
    remoteUrl: string,
    nodeId: string,
    taskId: string
): Promise<{ displayUrl: string; relPath: string; sizeLabel: string } | null> {
    if (typeof window === 'undefined' || !('__TAURI__' in window)) return null;
    if (!remoteUrl.startsWith('http://') && !remoteUrl.startsWith('https://')) return null;

    let blob: Blob | null = null;
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        blob = await downloadWithFallback(remoteUrl, 120000);
        if (!blob.type.startsWith('image/')) {
            const mime = remoteUrl.includes('.png')
                ? 'image/png'
                : remoteUrl.includes('.webp')
                  ? 'image/webp'
                  : 'image/jpeg';
            blob = new Blob([await blob.arrayBuffer()], { type: mime });
        }
    } catch {
        try {
            const response = await fetch(remoteUrl, { mode: 'cors', credentials: 'omit' });
            if (response.ok) blob = await response.blob();
        } catch {
            /* ignore */
        }
    }
    if (!blob || !blob.type.startsWith('image/')) return null;
    return saveImageBlobAsCompactGenDisplay(blob, nodeId, taskId);
}

export async function getImageDimensionsFromBlob(blob: Blob): Promise<{ width: number; height: number }> {
    if (!blob.type.startsWith('image/')) return Promise.resolve({ width: 0, height: 0 });
    const url = URL.createObjectURL(blob);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve({ width: 0, height: 0 });
        };
        img.src = url;
    });
}

/** 若传入的是显示用缩略图 blob URL，返回该图对应的原图尺寸（用于界面显示）；否则返回 null */
export function getOriginalDimensionsForDisplayUrl(displayUrl: string): { width: number; height: number } | null {
    return displayUrlToDimensions.get(displayUrl) ?? null;
}

export function getAssetIdForDisplayBlobUrl(blobUrl: string): string | null {
    if (!blobUrl?.startsWith('blob:')) return null;
    return displayUrlToAssetId.get(blobUrl) ?? null;
}

/** 注册「显示用缩略图 blob URL」到「原图 assetId」的映射，用于发送到画布/双击灯箱时取回原图 */
export function registerDisplayUrlAssetId(displayUrl: string, assetId: string): void {
    if (displayUrl?.startsWith('blob:') && assetId) {
        touchDisplayUrlMapping(displayUrl);
        displayUrlToAssetId.set(displayUrl, assetId);
    }
}

/** 打开项目前清空跨工程残留的 blob → assetId 映射，避免缩略图错绑 */
export function clearDisplayUrlBlobMappings(): void {
    displayUrlToAssetId.clear();
    displayUrlToDimensions.clear();
    displayUrlToLocalFullPath.clear();
    displayUrlAccessOrder.length = 0;
}

/** 空画布专用：映射已无任何节点消费者时，同时释放底层 Object URL。 */
export function releaseAllDisplayUrlBlobMappings(): number {
    const urls = new Set<string>([
        ...displayUrlToAssetId.keys(),
        ...displayUrlToDimensions.keys(),
        ...displayUrlToLocalFullPath.keys(),
    ]);
    clearDisplayUrlBlobMappings();
    for (const url of urls) {
        try {
            // 托管 URL 由 registry 统一管理，调用方不得 revoke（registry 会自动淘汰）
            if (url.startsWith('blob:') && !isManagedLocalObjectUrl(url)) {
                URL.revokeObjectURL(url);
            }
        } catch {
            /* ignore */
        }
    }
    return urls.size;
}

/**
 * 本地缓存：仅信任当前会话 registry / 已登记映射的 blob:。
 * 项目 JSON 里持久化的 blob 字符串在重新打开后必须走 assetId 重建，不能直出。
 */
export function isTrustedSessionBlobUrl(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return false;
    if (isManagedLocalObjectUrl(u)) return true;
    return !!getAssetIdForDisplayBlobUrl(u);
}

/** 跨会话失效的 blob:（未登记、未托管）——禁止当 img src / API 地址 */
export function isDeadSessionBlobUrl(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    return u.startsWith('blob:') && !isTrustedSessionBlobUrl(u);
}

/** 将图片 Blob 缩放到预览尺寸（仅用于显示，不用于保存）
 * 【性能】优先用 createImageBitmap 的 resize 选项，在解码时直接生成小图，避免 4K/大图完整解码导致风扇狂转
 */
function canvasHasTransparentPixels(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
    try {
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let i = 3; i < data.length; i += 16) {
            if (data[i] < 255) return true;
        }
    } catch {
        return false;
    }
    return false;
}

/** JPEG 没有 alpha，透明像素会被压成纯黑；PNG 源或带透明的图必须保留 PNG。 */
function pickDisplayEncodeType(blob: Blob, ctx: CanvasRenderingContext2D, w: number, h: number): string {
    if ((blob.type || '').toLowerCase().includes('png')) return 'image/png';
    return canvasHasTransparentPixels(ctx, w, h) ? 'image/png' : 'image/jpeg';
}

export async function resizeBlobForDisplay(blob: Blob, maxDim: number = DISPLAY_IMAGE_MAX_DIM, quality: number = DISPLAY_IMAGE_QUALITY): Promise<Blob> {
    if (!(blob.type || '').startsWith('image/')) return blob;

    const useCreateImageBitmap = typeof createImageBitmap === 'function';
    if (useCreateImageBitmap) {
        try {
            const bitmap = await createImageBitmap(blob, {
                resizeWidth: maxDim,
                resizeQuality: 'high'
            });
            const w = bitmap.width;
            const h = bitmap.height;
            if (w <= 0 || h <= 0) {
                bitmap.close();
                return blob;
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                bitmap.close();
                return blob;
            }
            ctx.drawImage(bitmap, 0, 0);
            bitmap.close();
            const encodeType = pickDisplayEncodeType(blob, ctx, w, h);
            const outBlob = await new Promise<Blob | null>((resolve) => {
                canvas.toBlob((b) => resolve(b), encodeType, quality);
            });
            return outBlob || blob;
        } catch {
            /* fallback to Image() path */
        }
    }

    const objectUrl = URL.createObjectURL(blob);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            let w = img.naturalWidth, h = img.naturalHeight;
            if (w <= maxDim && h <= maxDim) {
                resolve(blob);
                return;
            }
            const r = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * r);
            h = Math.round(h * r);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(blob);
                return;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            const encodeType = pickDisplayEncodeType(blob, ctx, w, h);
            canvas.toBlob((b) => (b ? resolve(b) : resolve(blob)), encodeType, quality);
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(blob);
        };
        img.src = objectUrl;
    });
}

/** 导入项目时：从原图 Blob 生成预览用缩略图（与当前设置一致：256px、0.36 质量），用于在其他电脑打开时预览窗口不卡顿；可写入项目内 thumbnails 文件夹 */
export async function createThumbnailBlobForPreview(blob: Blob): Promise<Blob | null> {
    if (!blob.type.startsWith('image/')) return null;
    return resizeBlobForDisplay(blob, PREVIEW_CALLBACK_MAX_DIM, PREVIEW_CALLBACK_QUALITY);
}

/**
 * 若传入的 URL 是「预览用缩略」的 blob URL，返回对应的原图 Blob（用于下载、发送到画布等）。
 * 否则返回 null，调用方按原 URL 自行拉取。
 * @param assetIdHint 可选：打包后内存映射可能丢失，传入节点保存的 assetId 可从 IndexedDB 取回原图
 * @param localRelPathHint 可选：精简生图节点 `_compactOriginalRelPath`，从文档目录读原图（Tauri，不依赖 IDB）
 */
export async function getFullBlobForDisplayUrl(
    displayUrl: string,
    assetIdHint?: string | null,
    localRelPathHint?: string | null
): Promise<Blob | null> {
    const relPath = localRelPathHint ?? displayUrlToLocalFullPath.get(displayUrl) ?? null;
    if (relPath && typeof window !== 'undefined' && '__TAURI__' in window) {
        try {
            const { readFile, BaseDirectory } = await import('@tauri-apps/plugin-fs');
            const bytes = await readFile(relPath, { baseDir: BaseDirectory.Document });
            const uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
            const head = uint8.byteLength >= 16 ? uint8.subarray(0, 16) : uint8;
            const sniffed = sniffImageMimeFromUint8(head);
            const lower = relPath.toLowerCase();
            const mimeFromName = lower.endsWith('.png')
                ? 'image/png'
                : lower.endsWith('.webp')
                  ? 'image/webp'
                  : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
                    ? 'image/jpeg'
                    : null;
            const mime = sniffed || mimeFromName || 'application/octet-stream';
            return new Blob([uint8], { type: mime });
        } catch (e) {
            console.warn('[getFullBlobForDisplayUrl] 从本地文件读取原图失败:', e);
        }
    }

    // 调用方显式传入的 assetId（如多版本画廊当前主图）优先于 blob 显示 URL 映射，避免切换版本后仍命中上一张原图
    const hintedId = typeof assetIdHint === 'string' ? assetIdHint.trim() : '';
    let assetId = hintedId || displayUrlToAssetId.get(displayUrl) || null;
    if (!assetId) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(assetId)) {
            const fromDisk = await localCacheManager.readAsset(assetId);
            if (fromDisk?.blob && fromDisk.blob.size > 0) return fromDisk.blob;
        }
    } catch {
        /* 回退 assetStore */
    }
    try {
        return await assetStore.getAssetBlob(assetId);
    } catch {
        return null;
    }
}

/**
 * 若传入的是缩略图 blob URL，返回原图的 blob URL（用于灯箱双击查看原图）。
 * 返回的 URL 需由调用方在适当时机 revoke，或留由 GC 回收。
 */
/**
 * 将图片 URL 解析为可用于 img src 的 URL（content_ref、显示用 blob 等需先解析）
 * 用于自由裁切弹窗等需要直接显示图片的场景
 */
export async function resolveImageUrlForDisplay(imageUrl: string): Promise<string> {
    if (!imageUrl) return imageUrl;
    if (imageUrl.startsWith('content_ref:')) {
        await contentStore.init();
        const contentId = contentStore.extractId(imageUrl);
        let resolved = await contentStore.get(contentId);
        if (!resolved) {
            await new Promise(r => setTimeout(r, 200));
            resolved = await contentStore.get(contentId);
        }
        if (resolved) return resolveImageUrlForDisplay(resolved);
    }
    if (imageUrl.startsWith('blob:')) {
        const fullBlob = await getFullBlobForDisplayUrl(imageUrl, null, null);
        if (fullBlob) return URL.createObjectURL(fullBlob);
    }
    const { isOssPublicHttpUrl } = await import('./globalOssMaterial');
    const { shouldMapOssUrlForDisplay, resolveOssPublicUrlForDisplay } = await import('./ossUrlLocalCache');
    if (shouldMapOssUrlForDisplay(imageUrl) && isOssPublicHttpUrl(imageUrl)) {
        const mapped = await resolveOssPublicUrlForDisplay(imageUrl);
        if (mapped) return mapped;
    }
    return imageUrl;
}

export async function getFullBlobUrlForDisplayUrl(
    displayUrl: string,
    assetIdHint?: string | null,
    localRelPathHint?: string | null
): Promise<string | null> {
    const blob = await getFullBlobForDisplayUrl(displayUrl, assetIdHint, localRelPathHint);
    if (!blob) return null;
    return URL.createObjectURL(blob);
}

/**
 * blob: 已失效（被 revoke 或缓存淘汰）时，按 assetId 从本地缓存 / IndexedDB 取回二进制并生成新的 object URL。
 * 顺序：缩略图→原图映射（registerDisplayUrlAssetId）→ 调用方传入的 assetId 列表。
 */
/** blob: 是否仍可 fetch（未 revoke / 未淘汰） */
export async function isBlobUrlAlive(url: string): Promise<boolean> {
    if (!url?.startsWith('blob:')) return true;
    try {
        const res = await fetch(url);
        return res.ok;
    } catch {
        return false;
    }
}

/**
 * 确保 blob: 可加载；失效时按 assetId 从本地缓存 / IndexedDB 恢复。
 * 非 blob URL 原样返回。
 */
export async function ensureResolvableBlobUrl(
    url: string,
    assetIdHints?: (string | null | undefined)[],
    localRelPathHints?: (string | null | undefined)[]
): Promise<string> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith('blob:')) return trimmed;
    if (await isBlobUrlAlive(trimmed)) return trimmed;
    const recovered = await recoverDeadBlobUrl(trimmed, assetIdHints, localRelPathHints);
    return recovered || '';
}

export async function recoverDeadBlobUrl(
    invalidUrl: string,
    assetIdHints?: (string | null | undefined)[],
    localRelPathHints?: (string | null | undefined)[]
): Promise<string | null> {
    if (!invalidUrl?.startsWith('blob:')) return null;

    // 托管 URL 被外部误 revoke 后，registry 仍可能持有 Blob；换发新 object URL
    try {
        const { rebindManagedLocalObjectUrl } = await import('./localObjectUrlRegistry');
        const rebound = rebindManagedLocalObjectUrl(invalidUrl);
        if (rebound) return rebound;
    } catch {
        /* ignore */
    }

    for (const rel of localRelPathHints || []) {
        if (!rel || typeof rel !== 'string') continue;
        if (typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window)) {
            try {
                const b = await getFullBlobForDisplayUrl(invalidUrl, null, rel);
                if (b && b.size > 0) {
                    return URL.createObjectURL(b);
                }
            } catch {
                /* ignore */
            }
        }
    }
    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();

        const seen = new Set<string>();
        const orderedIds: string[] = [];

        const mapped = getAssetIdForDisplayBlobUrl(invalidUrl);
        if (mapped) {
            seen.add(mapped);
            orderedIds.push(mapped);
        }
        for (const h of assetIdHints || []) {
            if (h && typeof h === 'string' && !seen.has(h)) {
                seen.add(h);
                orderedIds.push(h);
            }
        }

        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();

        for (const id of orderedIds) {
            // 先失效可能已被误 revoke 的托管 URL，再借出新 URL（避免返回死链）
            if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                try {
                    localCacheManager.invalidateAssetObjectUrl(id);
                    const fromDisk = await localCacheManager.readAssetAsUrl(id);
                    if (fromDisk) return fromDisk;
                } catch {
                    /* fall through */
                }
            }
            const blob = await assetStore.getAssetBlob(id);
            if (blob && blob.size > 0) {
                const fromStore = await assetStore.getAssetUrl(id);
                if (fromStore) return fromStore;
                return URL.createObjectURL(blob);
            }
        }
    } catch {
        /* ignore */
    }
    return null;
}

/** 导入画板时压缩目标约 1MB */
const CANVAS_IMAGE_COMPRESS_THRESHOLD = 800 * 1024; // 超过 800KB 时压缩

/**
 * 将图片 URL 压缩到约 1MB，用于导入画板时避免大图导致显示异常
 * 支持 blob:、data:、content_ref: 格式
 */
export async function compressImageForCanvas(imageUrl: string): Promise<string> {
    let resolvedUrl = imageUrl;
    if (imageUrl.startsWith('content_ref:')) {
        await contentStore.init();
        const contentId = contentStore.extractId(imageUrl);
        const resolved = await contentStore.get(contentId);
        if (!resolved) throw new Error(`content_ref 不存在: ${contentId}`);
        resolvedUrl = resolved;
    }
    const blob = await fetch(resolvedUrl).then(r => r.blob());
    if (blob.size <= CANVAS_IMAGE_COMPRESS_THRESHOLD) {
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }
    const { processLargeData } = await import('./largeDataProcessor');
    const base64 = await processLargeData('process_image', blob, {
        maxDimension: 1536,
        quality: 0.78,
    });
    return `data:image/jpeg;base64,${base64}`;
}

/** 缩图最长边默认像素，适合给 AI 反推用，省消耗且更快 */
const AI_THUMBNAIL_MAX_LONG_EDGE = 1024;

/**
 * 将图片等比缩小为缩图（创建小图副本），适合 4K 大图发给 AI 做反推，节省消耗且更快速
 * 优先走 thumbnailStore Worker（OffscreenCanvas），失败时回退主线程 canvas。
 */
export async function createThumbnailForAi(
    imageUrl: string,
    maxLongEdge: number = AI_THUMBNAIL_MAX_LONG_EDGE
): Promise<{ url: string; width: number; height: number }> {
    const { url: loadableUrl, revoke } = await getLoadableImageUrl(imageUrl);
    try {
        const { thumbnailStore } = await import('./thumbnailStore');
        const thumbDataUrl = await thumbnailStore.generateThumbnail(loadableUrl, maxLongEdge, 0.88);
        const dims = await probeThumbnailDataUrlDimensions(thumbDataUrl);
        return { url: thumbDataUrl, width: dims.width, height: dims.height };
    } catch {
        return createThumbnailForAiMainThread(loadableUrl, maxLongEdge);
    } finally {
        if (revoke && loadableUrl.startsWith('blob:')) {
            try {
                URL.revokeObjectURL(loadableUrl);
            } catch {
                /* ignore */
            }
        }
    }
}

export function downloadUrlToLocal(
    url: string,
    assetId: string,
    filename?: string,
    cacheSubdir?: string,
    /** 用户正在等的生成结果：插到下载队列最前，不排在项目恢复/历史补盘后面 */
    opts?: { front?: boolean },
): Promise<void> {
    if (!url) return Promise.resolve();
    const key = `${assetId}\n${url}\n${cacheSubdir || ''}`;
    const existing = localDownloadPromises.get(key);
    if (existing) return existing;

    let resolvePromise!: () => void;
    let rejectPromise!: (error: unknown) => void;
    const promise = new Promise<void>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });
    localDownloadPromises.set(key, promise);
    const item: LocalDownloadQueueItem = {
        key,
        run: () => performDownloadUrlToLocal(url, assetId, filename, cacheSubdir),
        resolve: resolvePromise,
        reject: rejectPromise,
    };
    if (opts?.front) localDownloadQueue.unshift(item);
    else localDownloadQueue.push(item);
    if (!localDownloadPumpTimer) {
        localDownloadPumpTimer = setTimeout(pumpLocalDownloadQueue, 0);
    }
    return promise;
}


/** 超过此长度的 dataURL/裸 base64 不经 IPC 字符串，改 JS 解码 + plugin-fs 写盘。 */
export const LOCAL_ASSET_IPC_DATA_URL_MAX_CHARS = 256 * 1024;

type DirectLocalAssetMeta = {
    assetId: string;
    relativePath: string;
    absolutePath: string;
    mimeType: string;
    size: number;
    fileName: string;
    remoteUrl: string;
};

function mimeToLocalAssetSubdir(mime: string): string {
    const m = String(mime || '').toLowerCase();
    if (m.startsWith('video/')) return 'videos';
    if (m.startsWith('audio/')) return 'audio';
    return 'images';
}

function decodeDataUrlOrBase64ToBytes(
    dataUrlOrBase64: string,
    mimeHint?: string,
): { mime: string; bytes: Uint8Array } {
    const trimmed = String(dataUrlOrBase64 || '').trim();
    if (!trimmed) throw new Error('data URL / base64 为空');
    let mime = String(mimeHint || '').trim() || 'application/octet-stream';
    let b64 = trimmed;
    if (trimmed.startsWith('data:')) {
        const comma = trimmed.indexOf(',');
        if (comma < 0) throw new Error('非法 data URL：缺少逗号');
        const header = trimmed.slice(5, comma);
        if (!/base64/i.test(header)) throw new Error('仅支持 base64 data URL');
        mime = header.split(';')[0].trim() || mime;
        b64 = trimmed.slice(comma + 1);
    }
    const cleaned = b64.replace(/\s+/g, '');
    // atob 分块，避免超大字符串一次展开失败
    const bin = atob(cleaned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (!bytes.length) throw new Error('base64 解码结果为空');
    const sniffed = sniffImageMimeFromUint8(bytes);
    if (sniffed) mime = sniffed;
    return { mime, bytes };
}

/** 大 dataURL（如 Flow 8K 原图）交给浏览器原生解码，避免主线程逐字符 atob 循环卡顿；失败回退 JS 解码。 */
async function decodeLargeDataUrlToBytes(
    dataUrl: string,
    mimeHint?: string,
): Promise<{ mime: string; bytes: Uint8Array }> {
    const trimmed = String(dataUrl || '').trim();
    if (trimmed.startsWith('data:') && /^data:[^,]*;base64,/i.test(trimmed) && typeof fetch === 'function') {
        try {
            const bytes = new Uint8Array(await (await fetch(trimmed)).arrayBuffer());
            if (bytes.length) {
                const header = trimmed.slice(5, trimmed.indexOf(','));
                const mime = sniffImageMimeFromUint8(bytes) || header.split(';')[0].trim() || mimeHint || 'application/octet-stream';
                return { mime, bytes };
            }
        } catch {
            /* 回退 JS 解码 */
        }
    }
    return decodeDataUrlOrBase64ToBytes(dataUrl, mimeHint);
}

function buildLocalAssetRelativePath(
    assetId: string,
    mime: string,
    subdir?: string,
    fileNameHint?: string,
): { relativePath: string; fileName: string } {
    const dir = String(subdir || mimeToLocalAssetSubdir(mime)).trim() || 'images';
    if (dir.includes('..') || dir.includes('/') || dir.includes('\\')) {
        throw new Error(`subdir 非法: ${dir}`);
    }
    const ext = mime.startsWith('image/')
        ? mimeToImageFileExtension(mime)
        : mime.startsWith('video/')
          ? (mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4')
          : mime.startsWith('audio/')
            ? 'mp3'
            : 'bin';
    let fileName: string;
    const hint = String(fileNameHint || '').trim();
    if (hint) {
        const base = hint.split(/[/\\]/).pop() || hint;
        if (base.includes('..')) throw new Error('fileNameHint 非法');
        const hasExt = /\.[a-z0-9]+$/i.test(base);
        fileName = hasExt ? base : `${base}.${ext}`;
    } else {
        const safe = assetId.replace(/[^\w.-]+/g, '_').slice(0, 48);
        fileName = `${safe}_${Date.now()}.${ext}`;
    }
    return { relativePath: `${dir}/${fileName}`.replace(/\\/g, '/'), fileName };
}

/**
 * 大 payload：JS 解码 + @tauri-apps/plugin-fs 写缓存目录，再 registerExistingAsset。
 * 小 payload 仍走 Rust write_data_url_to_local_asset（含魔数校正）。
 */
async function writeDataUrlToLocalAssetPreferFs(args: {
    dataUrl: string;
    assetId: string;
    cacheRoot: string;
    subdir?: string;
    mimeHint?: string;
    fileNameHint?: string;
    remoteUrl?: string;
}): Promise<DirectLocalAssetMeta> {
    const { dataUrl, assetId, cacheRoot, subdir, mimeHint, fileNameHint, remoteUrl } = args;
    const payloadChars = String(dataUrl || '').length;
    if (payloadChars <= LOCAL_ASSET_IPC_DATA_URL_MAX_CHARS) {
        const { invoke } = await import('@tauri-apps/api/core');
        return invoke<DirectLocalAssetMeta>('write_data_url_to_local_asset', {
            args: {
                dataUrl,
                assetId,
                cacheRoot,
                subdir,
                mimeHint,
                fileNameHint,
            },
        });
    }

    const { mime, bytes } = await decodeLargeDataUrlToBytes(dataUrl, mimeHint);
    const { relativePath, fileName } = buildLocalAssetRelativePath(assetId, mime, subdir, fileNameHint);
    const { writeFile, mkdir, exists } = await import('@tauri-apps/plugin-fs');
    const { join } = await import('@tauri-apps/api/path');
    const absolutePath = await join(cacheRoot, ...relativePath.split('/').filter(Boolean));
    const parent = await join(cacheRoot, ...relativePath.split('/').filter(Boolean).slice(0, -1));
    if (!(await exists(parent))) {
        await mkdir(parent, { recursive: true });
    }
    await writeFile(absolutePath, bytes);

    return {
        assetId,
        relativePath,
        absolutePath,
        mimeType: mime,
        size: bytes.byteLength,
        fileName,
        remoteUrl: remoteUrl || '',
    };
}

/**
 * 官方 Gemini 等回传裸 base64：直写本地缓存，禁止先拼 `data:mime;base64,`（会再复制一份巨型 UTF-16 字符串）。
 * Rust `write_data_url_to_local_asset` 已支持裸 base64 + mimeHint。
 */
export function downloadRawBase64ToLocal(
    base64: string,
    assetId: string,
    mimeType: string,
    filename?: string,
    cacheSubdir?: string,
): Promise<void> {
    const b64 = String(base64 || '').trim();
    if (!b64 || !assetId) return Promise.resolve();
    const mime = String(mimeType || 'image/png').trim() || 'image/png';
    const key = `${assetId}\nraw-b64:${mime}:${b64.length}\n${cacheSubdir || ''}`;
    const existing = localDownloadPromises.get(key);
    if (existing) return existing;

    let resolvePromise!: () => void;
    let rejectPromise!: (error: unknown) => void;
    const promise = new Promise<void>((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });
    localDownloadPromises.set(key, promise);
    localDownloadQueue.push({
        key,
        run: () => performWriteRawBase64ToLocal(b64, assetId, mime, filename, cacheSubdir),
        resolve: resolvePromise,
        reject: rejectPromise,
    });
    if (!localDownloadPumpTimer) {
        localDownloadPumpTimer = setTimeout(pumpLocalDownloadQueue, 0);
    }
    return promise;
}

async function performWriteRawBase64ToLocal(
    base64: string,
    assetId: string,
    mimeType: string,
    filename?: string,
    cacheSubdir?: string,
): Promise<void> {
    const isTauri =
        typeof window !== 'undefined' &&
        ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
    if (!isTauri) {
        // 非 Tauri：退回 data URL 旧链（浏览器无 Rust 直写）
        return performDownloadUrlToLocal(
            `data:${mimeType};base64,${base64}`,
            assetId,
            filename,
            cacheSubdir,
        );
    }

    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
    if (!isCanvasLocalCacheMode()) {
        return performDownloadUrlToLocal(
            `data:${mimeType};base64,${base64}`,
            assetId,
            filename,
            cacheSubdir,
        );
    }

    const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
        '../hooks/useCacheDirectory'
    );
    await ensureCacheRootReadyForWrite();
    const { getUnavailableCacheLocation } = await import('./cacheStorageGuard');
    const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
    if (!cacheRoot || !localCacheManager.isAvailable() || getUnavailableCacheLocation()) {
        return performDownloadUrlToLocal(
            `data:${mimeType};base64,${base64}`,
            assetId,
            filename,
            cacheSubdir,
        );
    }

    const { isSpeechAudioAssetId, SPEECH_AUDIO_CACHE_SUBDIR } = await import('./speechAudioStorage');
    const resolvedSubdir =
        cacheSubdir ?? (isSpeechAudioAssetId(assetId) ? SPEECH_AUDIO_CACHE_SUBDIR : undefined);

    const { invoke } = await import('@tauri-apps/api/core');
    type DirectMeta = {
        assetId: string;
        relativePath: string;
        absolutePath: string;
        mimeType: string;
        size: number;
        fileName: string;
        remoteUrl: string;
    };

    // 裸 base64：小包走 Rust；大包 JS 解码 + plugin-fs，避免 IPC 传整段字符串
    const meta = await writeDataUrlToLocalAssetPreferFs({
        dataUrl: base64,
        assetId,
        cacheRoot,
        subdir: resolvedSubdir,
        mimeHint: mimeType,
        fileNameHint: filename,
    });

    await localCacheManager.registerExistingAsset({
        assetId: meta.assetId || assetId,
        relativePath: meta.relativePath,
        mimeType: meta.mimeType || mimeType,
        size: meta.size,
        absolutePath: meta.absolutePath,
    });

    const isImageMeta =
        (meta.mimeType || mimeType).startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(meta.fileName || meta.relativePath || filename || '');
    if (isImageMeta && meta.relativePath) {
        try {
            const { ensureLocalPreviewAfterRustDownload } = await import('./historyLocalAssetResolve');
            await ensureLocalPreviewAfterRustDownload(meta.assetId || assetId, meta.relativePath);
        } catch {
            /* preview 非致命 */
        }
    }
}

async function probeThumbnailDataUrlDimensions(
    dataUrl: string,
): Promise<{ width: number; height: number }> {
    if (typeof createImageBitmap !== 'undefined') {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const bitmap = await createImageBitmap(blob);
        try {
            return { width: bitmap.width, height: bitmap.height };
        } finally {
            bitmap.close();
        }
    }
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            resolve({
                width: img.naturalWidth || 0,
                height: img.naturalHeight || 0,
            });
        };
        img.onerror = () => reject(new Error('缩略图尺寸探测失败'));
        img.src = dataUrl;
    });
}

function createThumbnailForAiMainThread(
    loadableUrl: string,
    maxLongEdge: number,
): Promise<{ url: string; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (/^https?:\/\//i.test(loadableUrl)) {
            img.crossOrigin = 'anonymous';
        }
        const timeout = setTimeout(() => {
            reject(new Error('图片加载超时'));
        }, 30000);
        img.onload = () => {
            clearTimeout(timeout);
            let w = img.naturalWidth;
            let h = img.naturalHeight;
            if (w <= 0 || h <= 0) {
                reject(new Error('图片尺寸无效'));
                return;
            }
            const scale = Math.min(1, maxLongEdge / Math.max(w, h));
            const newW = Math.round(w * scale);
            const newH = Math.round(h * scale);
            const canvas = document.createElement('canvas');
            canvas.width = newW;
            canvas.height = newH;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('无法创建 canvas'));
                return;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h, 0, 0, newW, newH);
            const url = canvas.toDataURL('image/jpeg', 0.88);
            resolve({ url, width: newW, height: newH });
        };
        img.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('图片加载失败'));
        };
        img.src = loadableUrl;
    });
}

/**
 * 下载URL并返回本地blob URL（用于预览）
 * 成功时一律返回本地 blob URL（与「桌面拖入后直接读成 Blob 显示」同路径，不再用远程 URL 解码）
 * 【修复】处理 CORS 跨域限制：使用 Image + Canvas 方式代替直接 fetch
 * 【4K 优化】大图保存原图到 IndexedDB，但返回缩略 blob URL 用于显示，减轻内存与 CPU
 * @param options.usePreviewQuality 为 true 时使用预览窗口缩略图质量（256px、0.25），用于 Jimeng/MJ 等 API 回传图
 */
export async function downloadAndGetLocalUrl(
    url: string,
    assetId: string,
    filename?: string,
    options?: { usePreviewQuality?: boolean }
): Promise<string> {
    // 如果已经是 blob URL 或 data URL，直接返回
    if (url.startsWith('blob:') || url.startsWith('data:')) {
        return url;
    }

    try {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        // convertFileSrc 仅 WebView 可读；再 fetch/wsrv 会 500/404，拖动节点时裂图
        if (isTauriAssetProtocolUrl(url)) return url;
    } catch {
        /* continue */
    }
    
    // 如果不是 HTTP/HTTPS URL，直接返回
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return url;
    }

    // 即梦 CDN：先尝试用原始 URL 直接拉取（利于浏览器缓存，历史已加载过的图可能命中），失败再用代理 URL
    const originalUrl = url;
    if (isJimengCdnVideoUrl(url)) {
        let blobFromRaw: Blob | null = null;
        try {
            const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
            if (r.ok) blobFromRaw = await r.blob();
        } catch {
            /* ignore */
        }
        if (!blobFromRaw) {
            try {
                blobFromRaw = await new Promise<Blob>((resolve, reject) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    const t = setTimeout(() => reject(new Error('timeout')), 15000);
                    img.onload = () => {
                        clearTimeout(t);
                        const canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth;
                        canvas.height = img.naturalHeight;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) { reject(new Error('no ctx')); return; }
                        ctx.drawImage(img, 0, 0);
                        canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob')), 'image/png');
                    };
                    img.onerror = () => { clearTimeout(t); reject(new Error('load fail')); };
                    img.src = url;
                });
            } catch {
                /* ignore */
            }
        }
        if (blobFromRaw) {
            try {
                await assetStore.saveBlobAsset(assetId, blobFromRaw, url);
                const isImageJimeng = blobFromRaw.type.startsWith('image/');
                if (isImageJimeng) {
                    const maxDim = options?.usePreviewQuality ? PREVIEW_CALLBACK_MAX_DIM : DISPLAY_IMAGE_MAX_DIM;
                    const quality = options?.usePreviewQuality ? PREVIEW_CALLBACK_QUALITY : DISPLAY_IMAGE_QUALITY;
                    const displayBlob = await resizeBlobForDisplay(blobFromRaw, maxDim, quality);
                    const displayUrl = URL.createObjectURL(displayBlob);
                    displayUrlToAssetId.set(displayUrl, assetId);
                    try {
                        const dims = await getImageDimensionsFromBlob(blobFromRaw);
                        if (dims.width > 0 && dims.height > 0) displayUrlToDimensions.set(displayUrl, dims);
                    } catch {
                        /* ignore */
                    }
                    return displayUrl;
                }
                return URL.createObjectURL(blobFromRaw);
            } catch (e) {
                console.warn('[downloadAndGetLocalUrl] 原始 URL 下载后保存失败:', e);
            }
        }
        url = getVideoDisplayUrl(url) || url;
    } else {
        const fetchUrl = getVideoDisplayUrl(url) || url;
        if (fetchUrl !== url) url = fetchUrl;
    }

    const { isTauriRuntime } = await import('./networkFetchMonitor');
    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');

    let blob: Blob | null = null;

    // Tauri：优先后端下载（与 downloadUrlToLocal 一致），避免 API 回传图 CORS 卡死
    if (isTauriRuntime() && /^https?:\/\//i.test(url)) {
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            blob = await downloadWithFallback(url, 120000);
            if (blob && !blob.type && /\.(png|jpe?g|webp|gif)/i.test(url)) {
                const mime = url.toLowerCase().includes('.png')
                    ? 'image/png'
                    : url.toLowerCase().includes('.webp')
                      ? 'image/webp'
                      : url.toLowerCase().includes('.gif')
                        ? 'image/gif'
                        : 'image/jpeg';
                blob = new Blob([await blob.arrayBuffer()], { type: mime });
            }
        } catch {
            /* 继续其他回退 */
        }
    }
    
    // oufun / Comfy 回传：常见为 http://<ip>:6001/generated/<id>.png
    // 这类静态文件通常不带 CORS header，直连 fetch / Image+Canvas 会触发 CORS/tainted canvas，
    // 甚至部分节点会返回 502；因此浏览器端直接优先走 wsrv.nl 代理，避免刷屏和反复失败。
    const preferWsrvProxy = (() => {
        try {
            const u = new URL(url);
            const isGeneratedPath = u.pathname.includes('/generated/');
            const isComfyPort = u.port === '6001';
            const isHttp = u.protocol === 'http:' || u.protocol === 'https:';
            return isHttp && isGeneratedPath && isComfyPort;
        } catch {
            return false;
        }
    })();
    
    // 阿里云 OSS / 火山 TOS：统一走 downloadWithFallback（Electron 主进程 / dev image-proxy），避免渲染进程 CORS
    const opaqueCdn = /aliyuncs\.com/i.test(url) || isVolcengineTosObjectUrl(url);
    if (!blob && /^https?:\/\//i.test(url) && opaqueCdn) {
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            blob = await downloadWithFallback(url, 120000);
        } catch {
            /* 继续走下方通用回退；TOS/OSS 不再直连，避免控制台 CORS */
        }
    }

    // 方式1：尝试直接 fetch（部分服务器支持 CORS）。无 CORS 头的 TOS/OSS 直连必失败，跳过。
    if (!blob && !preferWsrvProxy && !opaqueCdn) {
        try {
            const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
            if (response.ok) {
                blob = await response.blob();
            }
        } catch {
            console.log('[downloadAndGetLocalUrl] fetch CORS 失败，尝试 Image + Canvas 方式');
        }
    }
    // 方式1b：若是本机/同源代理 URL 且上面未拿到 blob，用默认 mode 再试一次（同源不必 CORS）
    if (!blob && typeof window !== 'undefined') {
        try {
            const u = new URL(url);
            const sameOrigin = u.origin === window.location.origin;
            if (sameOrigin && u.pathname.includes('/v1/videos/proxy')) {
                const res = await fetch(url);
                if (res.ok) blob = await res.blob();
            }
        } catch {
            /* ignore */
        }
    }
    
    // 方式2：使用 Image + Canvas 方式（绕过部分 CORS 限制）。TOS/OSS 没有 ACAO，设 crossOrigin 只会刷红字。
    if (!blob && !preferWsrvProxy && !opaqueCdn) {
        try {
            blob = await new Promise<Blob>((resolve, reject) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                
                const timeout = setTimeout(() => {
                    reject(new Error('图片加载超时'));
                }, 30000);
                
                img.onload = () => {
                    clearTimeout(timeout);
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = img.naturalWidth;
                        canvas.height = img.naturalHeight;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) {
                            reject(new Error('无法创建 canvas context'));
                            return;
                        }
                        ctx.drawImage(img, 0, 0);
                        
                        canvas.toBlob((b) => {
                            if (b) {
                                resolve(b);
                            } else {
                                reject(new Error('Canvas toBlob 失败'));
                            }
                        }, 'image/png');
                    } catch (e) {
                        reject(e);
                    }
                };
                
                img.onerror = () => {
                    clearTimeout(timeout);
                    reject(new Error('图片加载失败'));
                };
                
                img.src = url;
            });
        } catch (e) {
            console.warn('[downloadAndGetLocalUrl] Image + Canvas 方式也失败:', e);
        }
    }
    
    // 方式3：使用 wsrv.nl 代理（解决 MJ 等不支持 CORS 的源站）
    // 【修复】不要对「本机代理 URL」使用 wsrv.nl：如 http://localhost:5100/v1/videos/proxy?url=...
    // wsrv.nl 无法访问用户本机，会 404，导致四张图里有一张显示破
    const isLocalProxyUrl = typeof window !== 'undefined' && (() => {
        try {
            const u = new URL(url);
            const isProxyPath = u.pathname.includes('/v1/videos/proxy');
            const isLocalHost = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '';
            const isSameOrigin = u.origin === window.location.origin;
            return isProxyPath && (isLocalHost || isSameOrigin);
        } catch {
            return false;
        }
    })();
    if (!blob && !isLocalProxyUrl && !opaqueCdn && (url.startsWith('http://') || url.startsWith('https://'))) {
        try {
            const proxyUrl = `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=png`;
            console.log('[downloadAndGetLocalUrl] 尝试 wsrv.nl 代理下载...');
            const response = await fetch(proxyUrl, { mode: 'cors', credentials: 'omit' });
            if (response.ok) {
                blob = await response.blob();
                console.log('[downloadAndGetLocalUrl] ✅ wsrv.nl 代理下载成功');
            }
        } catch (e) {
            console.warn('[downloadAndGetLocalUrl] wsrv.nl 代理也失败:', e);
        }
    }
    
    // 如果成功获取到 blob
    if (blob) {
        try {
            await assetStore.saveBlobAsset(assetId, blob, url);
            
            // 【统一优化】1K/2K/4K 及 API 回传的缩略图均使用缩略 blob 显示，原图存 IndexedDB，减少内存占用
            const isImage = blob.type.startsWith('image/');
            if (isImage) {
                const maxDim = options?.usePreviewQuality ? PREVIEW_CALLBACK_MAX_DIM : DISPLAY_IMAGE_MAX_DIM;
                const quality = options?.usePreviewQuality ? PREVIEW_CALLBACK_QUALITY : DISPLAY_IMAGE_QUALITY;
                const displayBlob = await resizeBlobForDisplay(blob, maxDim, quality);
                const displayUrl = URL.createObjectURL(displayBlob);
                displayUrlToAssetId.set(displayUrl, assetId);
                try {
                    const dims = await getImageDimensionsFromBlob(blob);
                    if (dims.width > 0 && dims.height > 0) displayUrlToDimensions.set(displayUrl, dims);
                } catch {
                    /* ignore */
                }
                return displayUrl;
            }
            
            const localUrl = URL.createObjectURL(blob);
            return localUrl;
        } catch (error) {
            console.error(`[downloadAndGetLocalUrl] ❌ 保存失败:`, error);
        }
    }
    
    // 下载失败：本地缓存模式不返回 https 直链
    if (isCanvasLocalCacheMode()) {
        console.warn(`[downloadAndGetLocalUrl] 本地模式无法下载，不回退 https: ${url.slice(0, 80)}`);
        return '';
    }
    console.warn(`[downloadAndGetLocalUrl] ⚠️ 无法下载图片，返回原始 URL`);
    return url;
}

/**
 * 切割九宫格图片（3x3网格）
 * 用于MJ/Jimeng等模型返回的四图或九图拆切
 */
export interface CroppedImage {
    url: string;
    width: number;
    height: number;
}

/**
 * 将裁切结果转为「画布显示缩略图 + 下载取原图」格式
 * 原图存 assetStore，节点 content 用缩略图 URL，下载时通过 getFullBlobForDisplayUrl 取原图
 */
export async function prepareCropResultsForDisplay(
    croppedImages: CroppedImage[],
    assetIdPrefix: string
): Promise<CroppedImage[]> {
    await assetStore.init();
    const results = await Promise.all(croppedImages.map(async (img, i) => {
        try {
            const blob = await fetch(img.url).then(r => r.blob());
            const assetId = `${assetIdPrefix}_crop_${i}`;
            await assetStore.saveBlobAsset(assetId, blob, img.url);
            const displayBlob = await resizeBlobForDisplay(blob);
            const displayUrl = URL.createObjectURL(displayBlob);
            displayUrlToAssetId.set(displayUrl, assetId);
            try {
                const dims = await getImageDimensionsFromBlob(blob);
                if (dims.width > 0 && dims.height > 0) displayUrlToDimensions.set(displayUrl, dims);
            } catch {
                /* ignore */
            }
            return { url: displayUrl, width: img.width, height: img.height };
        } catch {
            return img;
        }
    }));
    return results;
}

/** 裁切区域（图片像素坐标） */
export interface CropRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * 将远程图片转为可用的 Blob URL（供 canvas 使用）
 * 【修复】处理 CORS 跨域限制：使用 Image + Canvas 方式代替直接 fetch
 * 【裁切修复】若传入的是显示用缩略图 blob URL，先取回原图再裁切，避免裁切缩略图
 */
export async function getLoadableImageUrl(imageUrl: string): Promise<{ url: string; revoke: boolean }> {
    // 【裁切修复】blob URL 可能是显示用缩略图，裁切前需取回原图
    if (imageUrl.startsWith('blob:')) {
        const fullBlob = await getFullBlobForDisplayUrl(imageUrl);
        if (fullBlob) {
            return { url: URL.createObjectURL(fullBlob), revoke: true };
        }
    }

    // 【修复桌面拖入裁切失败】content_ref 引用需先解析
    let resolvedUrl = imageUrl;
    if (imageUrl.startsWith('content_ref:')) {
        try {
            await contentStore.init();
            const contentId = contentStore.extractId(imageUrl);
            let resolved = await contentStore.get(contentId);
            if (!resolved) {
                await new Promise(r => setTimeout(r, 300));
                resolved = await contentStore.get(contentId);
            }
            if (!resolved) throw new Error(`content_ref 不存在: ${contentId}`);
            resolvedUrl = resolved;
        } catch (e) {
            console.error('[getLoadableImageUrl] content_ref 解析失败:', e);
            throw new Error('图片加载失败：无法解析 content_ref');
        }
    }

    // 非 HTTP/HTTPS URL，直接返回（含 blob:、data:、已解析的 content_ref）
    if (!resolvedUrl.startsWith('http://') && !resolvedUrl.startsWith('https://')) {
        return { url: resolvedUrl, revoke: false };
    }

    // 本地缓存 convertFileSrc（http://asset.localhost/...）：WebView 内 fetch 读盘，禁止走 reqwest/公共代理
    try {
        const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
        if (isTauriAssetProtocolUrl(resolvedUrl)) {
            try {
                const res = await fetch(resolvedUrl);
                if (res.ok) {
                    const localBlob = await res.blob();
                    if (localBlob?.size) {
                        return { url: URL.createObjectURL(localBlob), revoke: true };
                    }
                }
            } catch (e) {
                console.warn('[getLoadableImageUrl] asset.localhost 本地读取失败:', e);
            }
            throw new Error('本地缓存图片读取失败');
        }
    } catch (e) {
        if (e instanceof Error && e.message === '本地缓存图片读取失败') throw e;
        /* isTauriAssetProtocolUrl 导入失败则继续远程路径 */
    }
    
    // 对于远程 URL：Tauri 后端 → dev /api/image-proxy → 浏览器 fetch → 公共代理
    let blob: Blob | null = null;
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        blob = await downloadWithFallback(resolvedUrl, 60000);
    } catch (e) {
        console.warn('[getLoadableImageUrl] 下载失败，尝试公共代理:', e);
    }
    if (!blob) {
        try {
            const proxyUrl = `https://wsrv.nl/?url=${encodeURIComponent(resolvedUrl)}&output=png&fit=inside&w=99999&h=99999`;
            const res = await fetch(proxyUrl);
            if (res.ok) blob = await res.blob();
        } catch {
            /* ignore */
        }
    }
    if (!blob) {
        try {
            const rawUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(resolvedUrl)}`;
            const res = await fetch(rawUrl);
            if (res.ok) blob = await res.blob();
        } catch {
            /* ignore */
        }
    }
    if (blob) {
        return { url: URL.createObjectURL(blob), revoke: true };
    }
    // 打包环境下已尝试 Tauri + 代理仍失败时，直接报错避免继续用跨域 URL 导致误导
    // 仅在非浏览器环境（有 Tauri invoke 可能）下报此错；纯浏览器下继续走 Image+Canvas
    const mayBeTauri = typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
    if (mayBeTauri) {
        throw new Error('无法下载图片，请检查网络或使用打包版以绕过 CORS');
    }
    
    // 方式2：使用 Image + Canvas 方式（绕过部分 CORS 限制）
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        
        const timeout = setTimeout(() => {
            reject(new Error('图片加载超时'));
        }, 30000);
        
        img.onload = () => {
            clearTimeout(timeout);
            try {
                // 创建 canvas 并绘制图片
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('无法创建 canvas context'));
                    return;
                }
                ctx.drawImage(img, 0, 0);
                
                // 尝试将 canvas 转换为 blob
                canvas.toBlob((blob) => {
                    if (blob) {
                        resolve({ url: URL.createObjectURL(blob), revoke: true });
                    } else {
                        // toBlob 失败，尝试使用 toDataURL
                        try {
                            const dataUrl = canvas.toDataURL('image/png');
                            resolve({ url: dataUrl, revoke: false });
                        } catch (e) {
                            reject(new Error('Canvas 导出失败（可能是 CORS 限制）'));
                        }
                    }
                }, 'image/png');
            } catch (e) {
                // Canvas 操作失败（通常是 CORS 限制导致的 "tainted canvas"）
                // 方式3：直接返回已解析 URL，让调用方自己处理
                console.warn('[getLoadableImageUrl] Canvas 导出失败，返回已解析 URL:', e);
                resolve({ url: resolvedUrl, revoke: false });
            }
        };
        
        img.onerror = () => {
            clearTimeout(timeout);
            // 加载失败，返回原始 URL 让调用方尝试
            console.warn('[getLoadableImageUrl] 图片加载失败，返回原始 URL');
            resolve({ url: resolvedUrl, revoke: false });
        };
        
        img.src = resolvedUrl;
    });
}

/**
 * 按单个矩形裁切图片（用于自由裁切单块）
 * 【修复】添加 crossOrigin 支持跨域图片裁切
 */
export function cropImageByRect(imageUrl: string, rect: CropRect): Promise<CroppedImage> {
    return new Promise(async (resolve, reject) => {
        try {
            const { url: loadableUrl, revoke } = await getLoadableImageUrl(imageUrl);
            const img = new Image();
            // 【修复】设置 crossOrigin 以支持跨域图片
            img.crossOrigin = 'anonymous';
            const timeout = setTimeout(() => {
                if (revoke) URL.revokeObjectURL(loadableUrl);
                reject(new Error('图片加载超时'));
            }, 30000);
            img.onload = () => {
                clearTimeout(timeout);
                const { x, y, w, h } = rect;
                const cropX = Math.max(0, Math.min(x, img.width - 1));
                const cropY = Math.max(0, Math.min(y, img.height - 1));
                const cropW = Math.min(Math.max(1, w), img.width - cropX);
                const cropH = Math.min(Math.max(1, h), img.height - cropY);
                const canvas = document.createElement('canvas');
                canvas.width = cropW;
                canvas.height = cropH;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, cropW, cropH);
                    ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
                }
                try {
                    canvas.toBlob((blob) => {
                        if (revoke) URL.revokeObjectURL(loadableUrl);
                        if (blob) {
                            resolve({ url: URL.createObjectURL(blob), width: cropW, height: cropH });
                        } else {
                            const dataUrl = canvas.toDataURL('image/png');
                            resolve({ url: dataUrl, width: cropW, height: cropH });
                        }
                    }, 'image/png');
                } catch {
                    if (revoke) URL.revokeObjectURL(loadableUrl);
                    const dataUrl = canvas.toDataURL('image/png');
                    resolve({ url: dataUrl, width: cropW, height: cropH });
                }
            };
            img.onerror = () => {
                clearTimeout(timeout);
                if (revoke) URL.revokeObjectURL(loadableUrl);
                reject(new Error('图片加载失败'));
            };
            img.src = loadableUrl;
        } catch (e) {
            reject(e);
        }
    });
}

/**
 * 按多个矩形区域自由裁切图片（区域为图片像素坐标）
 * 用于自由裁切：用户框选多个区域，按顺序生成多张图
 * 【修复】添加 crossOrigin 支持跨域图片裁切
 */
export async function splitImageByRegions(imageUrl: string, regions: CropRect[]): Promise<CroppedImage[]> {
    if (!regions.length) return [];
    const { url: loadableUrl, revoke } = await getLoadableImageUrl(imageUrl);
    return new Promise((resolve, reject) => {
        const img = new Image();
        // 【修复】设置 crossOrigin 以支持跨域图片
        img.crossOrigin = 'anonymous';
        const timeout = setTimeout(() => {
            if (revoke) URL.revokeObjectURL(loadableUrl);
            reject(new Error('图片加载超时'));
        }, 30000);
        img.onload = () => {
            clearTimeout(timeout);
            const results: CroppedImage[] = [];
            const imgW = img.width;
            const imgH = img.height;
            const cropOne = (rect: CropRect, index: number): Promise<CroppedImage> => {
                return new Promise((res, rej) => {
                    const cropX = Math.max(0, Math.min(rect.x, imgW - 1));
                    const cropY = Math.max(0, Math.min(rect.y, imgH - 1));
                    const cropW = Math.min(Math.max(1, rect.w), imgW - cropX);
                    const cropH = Math.min(Math.max(1, rect.h), imgH - cropY);
                    const canvas = document.createElement('canvas');
                    canvas.width = cropW;
                    canvas.height = cropH;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, cropW, cropH);
                        ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
                    }
                    try {
                        canvas.toBlob((blob) => {
                            if (blob) {
                                res({ url: URL.createObjectURL(blob), width: cropW, height: cropH });
                            } else {
                                res({ url: canvas.toDataURL('image/png'), width: cropW, height: cropH });
                            }
                        }, 'image/png');
                    } catch {
                        res({ url: canvas.toDataURL('image/png'), width: cropW, height: cropH });
                    }
                });
            };
            Promise.all(regions.map((r, i) => cropOne(r, i)))
                .then((arr) => {
                    if (revoke) URL.revokeObjectURL(loadableUrl);
                    resolve(arr);
                })
                .catch((err) => {
                    if (revoke) URL.revokeObjectURL(loadableUrl);
                    reject(err);
                });
        };
        img.onerror = () => {
            clearTimeout(timeout);
            if (revoke) URL.revokeObjectURL(loadableUrl);
            reject(new Error('图片加载失败'));
        };
        img.src = loadableUrl;
    });
}

/**
 * 九宫格裁切优化：自动去除纯黑边或纯白边（网格分隔线、画布白边等）
 * 通过扫描每行/列像素，检测「几乎纯黑」或「几乎纯白」且方差低的边缘并裁剪
 */
function trimBlackWhiteBorders(canvas: HTMLCanvasElement): HTMLCanvasElement {
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    const w = canvas.width;
    const h = canvas.height;
    if (w < 8 || h < 8) return canvas;

    const data = ctx.getImageData(0, 0, w, h);
    const d = data.data;
    const BLACK_THRESH = 40;   // 低于此灰度视为黑边
    const WHITE_THRESH = 235;  // 高于此灰度视为白边
    const VARIANCE_THRESH = 25; // 方差低于此视为均匀（边缘）
    const MAX_TRIM_RATIO = 0.12; // 单边最多裁掉 12%，避免误裁内容中的大块黑/白

    const maxTrimX = Math.max(1, Math.floor(w * MAX_TRIM_RATIO));
    const maxTrimY = Math.max(1, Math.floor(h * MAX_TRIM_RATIO));

    function isUniformBorderRow(y: number): boolean {
        let sum = 0, sumSq = 0;
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            const g = (d[i] + d[i + 1] + d[i + 2]) / 3;
            sum += g;
            sumSq += g * g;
        }
        const mean = sum / w;
        const variance = (sumSq / w) - (mean * mean);
        return (mean < BLACK_THRESH || mean > WHITE_THRESH) && variance < VARIANCE_THRESH;
    }

    function isUniformBorderCol(x: number): boolean {
        let sum = 0, sumSq = 0;
        for (let y = 0; y < h; y++) {
            const i = (y * w + x) * 4;
            const g = (d[i] + d[i + 1] + d[i + 2]) / 3;
            sum += g;
            sumSq += g * g;
        }
        const mean = sum / h;
        const variance = (sumSq / h) - (mean * mean);
        return (mean < BLACK_THRESH || mean > WHITE_THRESH) && variance < VARIANCE_THRESH;
    }

    let top = 0, bottom = h - 1, left = 0, right = w - 1;
    for (let y = 0; y < Math.min(maxTrimY, h); y++) {
        if (!isUniformBorderRow(y)) break;
        top = y + 1;
    }
    for (let y = h - 1; y >= Math.max(0, h - maxTrimY); y--) {
        if (!isUniformBorderRow(y)) break;
        bottom = y - 1;
    }
    for (let x = 0; x < Math.min(maxTrimX, w); x++) {
        if (!isUniformBorderCol(x)) break;
        left = x + 1;
    }
    for (let x = w - 1; x >= Math.max(0, w - maxTrimX); x--) {
        if (!isUniformBorderCol(x)) break;
        right = x - 1;
    }

    if (right < left || bottom < top) return canvas;
    const outW = Math.max(4, right - left + 1);
    const outH = Math.max(4, bottom - top + 1);
    if (outW >= w && outH >= h) return canvas;

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const outCtx = out.getContext('2d');
    if (!outCtx) return canvas;
    outCtx.drawImage(canvas, left, top, outW, outH, 0, 0, outW, outH);
    return out;
}

function canvasExportPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
    return new Promise((resolve) => {
        try {
            canvas.toBlob((blob) => resolve(blob), 'image/png');
        } catch {
            resolve(null);
        }
    });
}

export async function splitGridImage(imageUrl: string, cols: number = 3, rows: number = 3): Promise<CroppedImage[]> {
    // 【裁切修复】blob URL 可能是显示用缩略图，裁切前需取回原图
    let loadableImageUrl = imageUrl;
    let displayResolvedCleanup = false;
    if (imageUrl.startsWith('blob:')) {
        const fullBlob = await getFullBlobForDisplayUrl(imageUrl);
        if (fullBlob) {
            loadableImageUrl = URL.createObjectURL(fullBlob);
            displayResolvedCleanup = true;
        }
    }

    // 【修复桌面拖入裁切失败】content_ref 引用需先解析为实际图片 URL
    // 【打包修复】使用静态 import 确保与 useFileDropHandler 共用同一 contentStore 实例
    if (loadableImageUrl.startsWith('content_ref:')) {
        try {
            await contentStore.init();
            const contentId = contentStore.extractId(imageUrl);
            let resolved = await contentStore.get(contentId);
            // 【打包修复】IndexedDB 在 packaged 下可能延迟就绪，重试一次
            if (!resolved) {
                await new Promise(r => setTimeout(r, 300));
                resolved = await contentStore.get(contentId);
            }
            if (!resolved) {
                throw new Error(`content_ref 不存在: ${contentId}`);
            }
            loadableImageUrl = resolved;
        } catch (e) {
            console.error('[splitGridImage] content_ref 解析失败:', e);
            throw new Error('图片加载失败：无法解析 content_ref');
        }
    }
    
    return new Promise(async (resolve, reject) => {
        try {
            // 【关键修复】先将图片完全下载并转换为本地 Blob
            let cleanBlobUrl = loadableImageUrl;
            let needsCleanup = displayResolvedCleanup;

            const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
            const isLocalTauriAsset = isTauriAssetProtocolUrl(loadableImageUrl);

            // convertFileSrc（asset.localhost）与页面不同源：直接 Image.src 再 drawImage 会污染 canvas，
            // toBlob/toDataURL 抛 SecurityError。必须先 WebView fetch→blob:（同源）再切图。
            // 这是「读盘成 Blob」而非远程下载；配合串行切格/落盘，避免再叠四路并行峰值。
            if (isLocalTauriAsset) {
                try {
                    const res = await fetch(loadableImageUrl);
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    const localBlob = await res.blob();
                    if (!localBlob?.size) throw new Error('empty local asset blob');
                    cleanBlobUrl = URL.createObjectURL(localBlob);
                    needsCleanup = true;
                } catch (e) {
                    console.error('[splitGridImage] asset.localhost 读盘失败:', e);
                    reject(new Error('本地缓存图片读取失败'));
                    return;
                }
            } else if (
                loadableImageUrl.startsWith('http://') ||
                loadableImageUrl.startsWith('https://')
            ) {
                // 远程 URL：先下载到本地 Blob（避免跨域 URL 直接画 canvas 导致 Tainted canvas）
                try {
                    const response = await fetch(loadableImageUrl, {
                        mode: 'cors',
                        credentials: 'omit'
                    });
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}`);
                    }
                    const blob = await response.blob();
                    cleanBlobUrl = URL.createObjectURL(blob);
                    needsCleanup = true;
                } catch (fetchError) {
                    // 跨域时 fetch 失败；按旧版逻辑：开发环境同源代理 → Tauri 后端 → 代理1 → 代理2，任一成功即可裁切
                    console.warn('[splitGridImage] Fetch failed, trying dev proxy / Tauri then proxies:', fetchError);
                    let blob: Blob | null = null;
                    const urlToGet = loadableImageUrl;

                    // 0) 开发环境：同源 /api/image-proxy 绕过 CORS（仅 localhost）
                    if (typeof window !== 'undefined' && window.location?.origin && /^https?:\/\/localhost(:\d+)?$/.test(window.location.origin)) {
                        try {
                            const proxyUrl = `${window.location.origin}/api/image-proxy?url=${encodeURIComponent(urlToGet)}`;
                            const res = await fetch(proxyUrl);
                            if (res.ok) blob = await res.blob();
                        } catch (e) {
                            console.warn('[splitGridImage] Dev image-proxy failed:', e);
                        }
                    }

                    // 1) 先走后端下载（不依赖 __TAURI__ 检测，downloadWithFallback 内部会先 try Tauri）
                    if (!blob) {
                        try {
                            const { downloadWithFallback } = await import('./tauriDownloader');
                            blob = await downloadWithFallback(urlToGet, 60000);
                        } catch (e) {
                            console.warn('[splitGridImage] Tauri download failed, trying proxies:', e);
                        }
                    }

                    // 2) 代理：wsrv.nl（旧版用的）
                    if (!blob) {
                        try {
                            const proxyUrl = `https://wsrv.nl/?url=${encodeURIComponent(urlToGet)}&output=png&fit=inside&w=99999&h=99999`;
                            const res = await fetch(proxyUrl);
                            if (res.ok) blob = await res.blob();
                        } catch (e) {
                            console.warn('[splitGridImage] wsrv.nl failed:', e);
                        }
                    }

                    // 3) 代理：allorigins.win/raw（备用）
                    if (!blob) {
                        try {
                            const rawUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(urlToGet)}`;
                            const res = await fetch(rawUrl);
                            if (res.ok) blob = await res.blob();
                        } catch (e) {
                            console.warn('[splitGridImage] allorigins proxy failed:', e);
                        }
                    }

                    if (blob) {
                        cleanBlobUrl = URL.createObjectURL(blob);
                        needsCleanup = true;
                    } else {
                        console.error('[splitGridImage] All download attempts failed');
                        reject(new Error('无法下载图片，请检查网络或使用打包版以绕过 CORS'));
                        return;
                    }
                }
            }
            
            // 【关键】创建一个新的 Image 对象，不设置任何 crossOrigin
            const img = new Image();
            
            const timeout = setTimeout(() => {
                console.error('[splitGridImage] Timeout after 30s');
                if (needsCleanup) {
                    URL.revokeObjectURL(cleanBlobUrl);
                }
                reject(new Error('图片加载超时'));
            }, 30000);

            const cleanupSource = () => {
                try {
                    img.removeAttribute('src');
                } catch {
                    /* ignore */
                }
                if (needsCleanup && cleanBlobUrl.startsWith('blob:')) {
                    URL.revokeObjectURL(cleanBlobUrl);
                }
            };
            
            img.onload = () => {
                clearTimeout(timeout);
                void (async () => {
                    try {
                        // 大图解码后先让出一帧，避免与画布绘制同帧卡死
                        await yieldToMain();

                        // 【关键修复】按余数分摊像素，确保可无损切分并拼回原图尺寸
                        const baseW = Math.floor(img.width / cols);
                        const baseH = Math.floor(img.height / rows);
                        const remW = img.width % cols;
                        const remH = img.height % rows;
                        const colWidths = new Array(cols).fill(baseW).map((v, i) => v + (i < remW ? 1 : 0));
                        const rowHeights = new Array(rows).fill(baseH).map((v, i) => v + (i < remH ? 1 : 0));

                        // MJ 2×2：宫格无边框线，跳过 getImageData 扫边（大图上极贵）
                        const skipBorderTrim = cols === 2 && rows === 2;
                        const results: CroppedImage[] = [];

                        for (let row = 0; row < rows; row++) {
                            for (let col = 0; col < cols; col++) {
                                if (results.length > 0) await yieldToMain();

                                const cropX = colWidths.slice(0, col).reduce((a, b) => a + b, 0);
                                const cropY = rowHeights.slice(0, row).reduce((a, b) => a + b, 0);
                                const cropW = colWidths[col] ?? baseW;
                                const cropH = rowHeights[row] ?? baseH;

                                const cropCanvas = document.createElement('canvas');
                                cropCanvas.width = cropW;
                                cropCanvas.height = cropH;
                                const cropCtx = cropCanvas.getContext('2d');
                                if (cropCtx) {
                                    cropCtx.fillStyle = '#ffffff';
                                    cropCtx.fillRect(0, 0, cropW, cropH);
                                    cropCtx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
                                }

                                const exportCanvas =
                                    skipBorderTrim || cropW * cropH > 1_500_000
                                        ? cropCanvas
                                        : trimBlackWhiteBorders(cropCanvas);
                                const exportW = exportCanvas.width;
                                const exportH = exportCanvas.height;

                                let blob = await canvasExportPngBlob(exportCanvas);
                                let outUrl = '';
                                if (blob) {
                                    outUrl = URL.createObjectURL(blob);
                                } else {
                                    try {
                                        outUrl = exportCanvas.toDataURL('image/png');
                                    } catch (dataUrlError) {
                                        console.error(
                                            `[splitGridImage] Crop [${row},${col}] export failed:`,
                                            dataUrlError,
                                        );
                                        cleanupSource();
                                        reject(
                                            dataUrlError instanceof Error &&
                                                /tainted|SecurityError/i.test(String(dataUrlError))
                                                ? new Error(
                                                      'Canvas 导出失败：图片跨域污染，请确认本地缓存已落盘为同源 blob',
                                                  )
                                                : new Error('Canvas 导出失败'),
                                        );
                                        return;
                                    }
                                }

                                // 尽快释放画布像素缓冲
                                cropCanvas.width = 0;
                                cropCanvas.height = 0;
                                if (exportCanvas !== cropCanvas) {
                                    exportCanvas.width = 0;
                                    exportCanvas.height = 0;
                                }
                                blob = null;

                                results.push({ url: outUrl, width: exportW, height: exportH });
                            }
                        }

                        cleanupSource();
                        resolve(results);
                    } catch (error) {
                        console.error('[splitGridImage] Error during split:', error);
                        cleanupSource();
                        reject(error);
                    }
                })();
            };
        
            img.onerror = (e) => {
                clearTimeout(timeout);
                console.error('[splitGridImage] Image load error:', e);
                cleanupSource();
                reject(new Error('图片加载失败'));
            };
        
            img.src = cleanBlobUrl;
        } catch (error) {
            console.error('[splitGridImage] Unexpected error:', error);
            reject(error);
        }
    });
}

/**
 * 切割2x2四图（用于MJ/Jimeng四图拆切）
 */
export async function split2x2Image(imageUrl: string): Promise<CroppedImage[]> {
    return splitGridImage(imageUrl, 2, 2);
}


/** 敏感字段名（小写），用于导出时移除，避免 key 写入 JSON/工作流文件 */
const SENSITIVE_KEYS_LOWER = new Set([
    'key', 'apikey', 'api_key', 'api_key_encrypted',
    'secret', 'apisecret', 'api_secret',
    'token', 'accesstoken', 'access_token', 'authtoken', 'auth_token',
    'bearertoken', 'bearer_token',
    'sessionid', 'session_id', 'jimengsessionid', 'jimeng_session_id',
    'jimengsession', 'jimeng_session', 'sessiontoken', 'session_token', 'sid',
    'password', 'passwd', 'pwd', 'authorization', 'credentials', 'credential',
    'privatekey', 'private_key', 'clientsecret', 'client_secret',
    'refreshtoken', 'refresh_token',
    'globalapikey', 'global_api_key',  // 全局 API Key
    'rhapikey', 'rh_api_key',          // RH App / RH ComfyUI 节点 API Key
]);

/**
 * 清理敏感信息（API密钥、Session ID等）
 * 用于在保存项目 JSON、导出工作流 JSON 时移除敏感信息，确保导出的文件不包含用户 key。
 */
export function sanitizeSensitiveData<T>(data: T): T {
    if (data === null || data === undefined) {
        return data;
    }

    // 如果是数组，递归处理每个元素
    if (Array.isArray(data)) {
        return data.map(item => sanitizeSensitiveData(item)) as unknown as T;
    }

    // 如果是对象，处理每个属性
    if (typeof data === 'object') {
        const sanitized = { ...data } as Record<string, unknown>;

        // 1）按名称精确移除已知敏感字段
        const sensitiveKeys = [
            'key', 'apiKey', 'api_key', 'API_KEY', 'apikey',
            'secret', 'apiSecret', 'api_secret', 'API_SECRET',
            'token', 'accessToken', 'access_token', 'ACCESS_TOKEN',
            'authToken', 'auth_token', 'AUTH_TOKEN',
            'bearerToken', 'bearer_token', 'BEARER_TOKEN',
            'sessionId', 'session_id', 'SESSION_ID', 'sessionid',
            'jimengSessionId', 'jimeng_session_id', 'JIMENG_SESSION_ID',
            'jimengSession', 'jimeng_session', 'JIMENG_SESSION',
            'sessionToken', 'session_token', 'SESSION_TOKEN', 'sid', 'SID',
            'password', 'passwd', 'pwd', 'PASSWORD',
            'authorization', 'Authorization', 'AUTHORIZATION',
            'credentials', 'credential',
            'privateKey', 'private_key', 'PRIVATE_KEY',
            'clientSecret', 'client_secret', 'CLIENT_SECRET',
            'refreshToken', 'refresh_token', 'REFRESH_TOKEN',
            'globalApiKey', 'global_api_key', 'GLOBAL_API_KEY',
            'rhApiKey', 'rh_api_key', 'RH_API_KEY',  // RH App / RH ComfyUI 节点 API Key
        ];
        for (const k of sensitiveKeys) {
            if (k in sanitized) delete sanitized[k];
        }

        // 2）按小写匹配再扫一遍，防止遗漏任意大小写变体
        for (const key of Object.keys(sanitized)) {
            if (SENSITIVE_KEYS_LOWER.has(key.toLowerCase())) {
                delete sanitized[key];
            }
        }

        // 3）显式清理 apiConfig（如 history[].apiConfig.apiKey）
        if ('apiConfig' in sanitized && typeof sanitized.apiConfig === 'object' && sanitized.apiConfig !== null) {
            const apiConfig = sanitized.apiConfig as Record<string, unknown>;
            const cleaned = { ...apiConfig };
            for (const k of sensitiveKeys) {
                if (k in cleaned) delete cleaned[k];
            }
            for (const k of Object.keys(cleaned)) {
                if (SENSITIVE_KEYS_LOWER.has(k.toLowerCase())) delete cleaned[k];
            }
            sanitized.apiConfig = sanitizeSensitiveData(cleaned);
        }

        // 4）显式清理 apiConfigs 数组（整表配置中的 key）
        if ('apiConfigs' in sanitized && Array.isArray(sanitized.apiConfigs)) {
            sanitized.apiConfigs = (sanitized.apiConfigs as unknown[]).map((c: unknown) => {
                if (c !== null && typeof c === 'object' && !Array.isArray(c)) {
                    const obj = { ...(c as Record<string, unknown>) };
                    for (const k of sensitiveKeys) {
                        if (k in obj) delete obj[k];
                    }
                    for (const k of Object.keys(obj)) {
                        if (SENSITIVE_KEYS_LOWER.has(k.toLowerCase())) delete obj[k];
                    }
                    return sanitizeSensitiveData(obj);
                }
                return c;
            });
        }

        // 5）显式清理 settings（节点等）
        if ('settings' in sanitized && typeof sanitized.settings === 'object' && sanitized.settings !== null) {
            const settings = sanitized.settings as Record<string, unknown>;
            const cleanedSettings = { ...settings };
            for (const k of sensitiveKeys) {
                if (k in cleanedSettings) delete cleanedSettings[k];
            }
            for (const k of Object.keys(cleanedSettings)) {
                if (SENSITIVE_KEYS_LOWER.has(k.toLowerCase())) delete cleanedSettings[k];
            }
            if ('_executeTrigger' in cleanedSettings) delete cleanedSettings._executeTrigger;
            sanitized.settings = sanitizeSensitiveData(cleanedSettings);
        }

        // 6）递归处理其余属性
        for (const key in sanitized) {
            if (typeof sanitized[key] === 'object' && sanitized[key] !== null) {
                sanitized[key] = sanitizeSensitiveData(sanitized[key]);
            }
        }

        return sanitized as T;
    }

    return data;
}

/**
 * OpenAI 兼容 images 接口的 `b64_json`：有的网关返回裸 base64，有的已返回完整 `data:image/...;base64,...`。
 * 若对后者再包一层 `data:image/png;base64,` 会得到非法 URL（浏览器报 ERR_INVALID_URL）。
 */
export function normalizeB64JsonFieldToDataUrl(b64Json: string): string {
    const trimmed = b64Json.trim();
    if (trimmed.startsWith('data:')) {
        return trimmed;
    }
    let mimeType = 'image/png';
    if (trimmed.startsWith('/9j/')) {
        mimeType = 'image/jpeg';
    } else if (trimmed.startsWith('R0lGOD')) {
        mimeType = 'image/gif';
    } else if (trimmed.startsWith('UklGR')) {
        mimeType = 'image/webp';
    } else if (['PD94bWwg', 'PHN2Z', '77u/PD94', '77u/PHN2Z'].some((prefix) => trimmed.startsWith(prefix))) {
        // GPT Image 2.6 output_format=svg：b64_json 为 UTF-8 XML（<?xml / <svg，可能带 BOM）
        mimeType = 'image/svg+xml';
    }
    return `data:${mimeType};base64,${trimmed}`;
}
