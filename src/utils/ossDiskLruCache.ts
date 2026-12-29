/**
 * 桌面端（Tauri）OSS 本地磁盘 LRU 二级缓存桥接层：
 * - 按规范化 objectKey（剥离易变预签名参数，保留 x-oss-process / imageView2 档位）索引 `.oss-l2-cache/`；
 * - 受 1GB 磁盘定额自动 LRU 淘汰控制，与用户本地工程目录隔离；
 * - 命中时通过 Tauri asset:// 协议零堆拷贝秒出图，切换项目或重启后不再重复出网下载；
 * - 支持微任务合批 lookup（oss_l2_cache_lookup_batch）及单次去重流式拉取（fetchOssDiskL2DisplayUrl），
 *   消除“WebView 下载 + Rust 再下载”的双倍流量和 N 次并发 IPC 排队。
 */
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import { isCanvasViewInteracting, subscribeCanvasInteractionSettled } from './canvasDragState';

const DEFAULT_L2_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const MEMORY_HIT_LIMIT = 2000;
const MEMORY_MISS_LIMIT = 4000;
const LOOKUP_BATCH_MAX = 256;
const FG_FETCH_CONCURRENCY = 6;
const BG_WARM_CONCURRENCY = 2;

const SIGN_PARAMS_TO_STRIP = new Set([
    'x-amz-algorithm',
    'x-amz-credential',
    'x-amz-date',
    'x-amz-expires',
    'x-amz-signedheaders',
    'x-amz-signature',
    'x-amz-security-token',
    'ossaccesskeyid',
    'signature',
    'expires',
    'security-token',
    'token',
    'e',
    'sign',
]);

/** 内存级 L2 命中表：cacheKey -> asset:// URL（避免已命中项重复发 Rust IPC） */
const memoryDisplayUrlHits = new Map<string, string>();
/** 反向表：asset:// URL -> cacheKey（供 img onError 精确失效） */
const cacheKeyByDisplayUrl = new Map<string, string>();
/** 已知未命中表（有界 LRU，避免长会话无限增长） */
const memoryMisses = new Set<string>();
const inflightLookups = new Map<string, Promise<string | null>>();
const inflightFetches = new Map<string, Promise<string | null>>();

let lookupBatchCommandMissing = false;
type LookupBatchWaiter = { resolve: (value: string | null) => void };
let pendingBatchLookups = new Map<string, LookupBatchWaiter[]>();
let lookupBatchScheduled = false;

type FetchJob = {
    key: string;
    url: string;
    priority: 'fg' | 'bg';
    run: () => void;
    cancelled: boolean;
};
let fgFetchActive = 0;
let bgWarmActive = 0;
let fetchResumeSubscribed = false;
let lastRegisteredCacheRoot = '';
const fgFetchQueue: FetchJob[] = [];
const bgWarmQueue: FetchJob[] = [];
const queuedFetchKeys = new Set<string>();
const fgWaitersByKey = new Map<string, Array<(val: string | null) => void>>();

function isTauriRuntime(): boolean {
    return (
        typeof window !== 'undefined' &&
        ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
    );
}

function isQuickHttpUrl(url: string | null | undefined): boolean {
    if (!url) return false;
    const s = url.trimStart();
    return s.startsWith('https://') || s.startsWith('http://') || s.startsWith('HTTPS://') || s.startsWith('HTTP://');
}

function rememberDisplayHit(cacheKey: string, assetUrl: string): void {
    memoryMisses.delete(cacheKey);
    const prevAsset = memoryDisplayUrlHits.get(cacheKey);
    if (prevAsset && prevAsset !== assetUrl) {
        cacheKeyByDisplayUrl.delete(prevAsset);
    }
    memoryDisplayUrlHits.delete(cacheKey);
    memoryDisplayUrlHits.set(cacheKey, assetUrl);
    cacheKeyByDisplayUrl.set(assetUrl, cacheKey);
    if (memoryDisplayUrlHits.size > MEMORY_HIT_LIMIT) {
        const oldest = memoryDisplayUrlHits.keys().next().value;
        if (oldest !== undefined) {
            const oldAsset = memoryDisplayUrlHits.get(oldest);
            memoryDisplayUrlHits.delete(oldest);
            if (oldAsset) cacheKeyByDisplayUrl.delete(oldAsset);
        }
    }
}

function rememberMiss(cacheKey: string): void {
    memoryMisses.delete(cacheKey);
    memoryMisses.add(cacheKey);
    if (memoryMisses.size > MEMORY_MISS_LIMIT) {
        const oldest = memoryMisses.values().next().value;
        if (oldest !== undefined) memoryMisses.delete(oldest);
    }
}

/**
 * 规范化 OSS URL 为稳定的二级缓存 Key：
 * - 剥离预签名/过期时间等动态参数，使 POS/签名 URL 跨会话命中同一缓存文件；
 * - 保留 x-oss-process 与 imageView2 缩略图档位参数，避免 128px 与原图互相覆盖。
 */
export function normalizeOssL2CacheKey(url: string | null | undefined): string {
    if (!isQuickHttpUrl(url)) return '';
    const raw = String(url).trim();
    if (!raw || !/^https?:\/\//i.test(raw)) return '';
    const normalized = normalizeOssPublicHttpUrl(raw) || raw;
    try {
        const parsed = new URL(normalized);
        const keptParams: Array<[string, string]> = [];
        parsed.searchParams.forEach((value, key) => {
            if (SIGN_PARAMS_TO_STRIP.has(key.toLowerCase())) return;
            keptParams.push([key, value]);
        });
        keptParams.sort(([a], [b]) => a.localeCompare(b));
        const qs = keptParams.map(([k, v]) => (v ? `${k}=${v}` : k)).join('&');
        return `${parsed.origin.toLowerCase()}${parsed.pathname}${qs ? `?${qs}` : ''}`;
    } catch {
        return normalized.split('#')[0] || '';
    }
}

function guessExtFromUrlOrMime(url: string, mime?: string): string {
    const m = String(mime || '').toLowerCase();
    if (m.includes('webp')) return 'webp';
    if (m.includes('png')) return 'png';
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    if (m.includes('gif')) return 'gif';
    if (m.includes('mp4')) return 'mp4';
    if (m.includes('webm')) return 'webm';
    if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
    const lower = url.toLowerCase();
    if (/format,webp/i.test(lower)) return 'webp';
    if (/\.webp(?:$|\?|#)/i.test(lower)) return 'webp';
    if (/\.png(?:$|\?|#)/i.test(lower)) return 'png';
    if (/\.jpe?g(?:$|\?|#)/i.test(lower)) return 'jpg';
    if (/\.gif(?:$|\?|#)/i.test(lower)) return 'gif';
    if (/\.mp4(?:$|\?|#)/i.test(lower)) return 'mp4';
    return 'webp';
}

async function resolveTauriCacheRoot(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
        if (!root) return null;
        if (lastRegisteredCacheRoot !== root) {
            await localCacheManager.registerAssetProtocolScope(root).catch(() => {});
            lastRegisteredCacheRoot = root;
        }
        return root;
    } catch {
        return null;
    }
}

/** 同步热路径查询：内存已命中则直接返回本地 asset:// URL */
export function peekOssDiskL2DisplayUrl(url: string | null | undefined): string | null {
    if (!isTauriRuntime() || !isQuickHttpUrl(url)) return null;
    const raw = String(url).trim();
    if (!isOssPublicHttpUrl(raw)) return null;
    const key = normalizeOssL2CacheKey(raw);
    if (!key) return null;
    return memoryDisplayUrlHits.get(key) ?? null;
}

/** 同步判断是否为 L2 已缓存生成的本地 asset:// URL */
export function isOssDiskL2AssetUrl(url: string | null | undefined): boolean {
    return Boolean(url && cacheKeyByDisplayUrl.has(url));
}

async function flushLookupBatch(): Promise<void> {
    lookupBatchScheduled = false;
    const batch = pendingBatchLookups;
    pendingBatchLookups = new Map();
    const keys = [...batch.keys()];
    if (keys.length === 0) return;

    const cacheRoot = await resolveTauriCacheRoot();
    if (!cacheRoot) {
        for (const key of keys) {
            for (const waiter of batch.get(key) ?? []) waiter.resolve(null);
        }
        return;
    }

    for (let i = 0; i < keys.length; i += LOOKUP_BATCH_MAX) {
        const chunk = keys.slice(i, i + LOOKUP_BATCH_MAX);
        let paths: Array<string | null> | null = null;
        if (!lookupBatchCommandMissing) {
            try {
                const res = await invoke<Array<string | null>>('oss_l2_cache_lookup_batch', {
                    cacheRoot,
                    cacheKeys: chunk,
                });
                if (Array.isArray(res) && res.length === chunk.length) {
                    paths = res;
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err ?? '');
                if (/not found|not allowed|unknown command/i.test(msg)) {
                    lookupBatchCommandMissing = true;
                }
            }
        }
        if (!paths) {
            paths = await Promise.all(
                chunk.map((cacheKey) =>
                    invoke<string | null>('oss_l2_cache_lookup', { cacheRoot, cacheKey }).catch(() => null),
                ),
            );
        }
        for (let j = 0; j < chunk.length; j++) {
            const key = chunk[j]!;
            const absPath = paths[j];
            let assetUrl: string | null = null;
            if (absPath) {
                assetUrl = convertFileSrc(absPath);
                rememberDisplayHit(key, assetUrl);
            } else {
                rememberMiss(key);
            }
            for (const waiter of batch.get(key) ?? []) waiter.resolve(assetUrl);
        }
    }
}

function enqueueBatchLookup(key: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
        const list = pendingBatchLookups.get(key);
        if (list) list.push({ resolve });
        else pendingBatchLookups.set(key, [{ resolve }]);
        if (!lookupBatchScheduled) {
            lookupBatchScheduled = true;
            queueMicrotask(() => {
                void flushLookupBatch();
            });
        }
    });
}

/** 异步查磁盘 L2 缓存（微任务自动合批 IPC），命中返回 Tauri asset:// 本地展示 URL */
export async function lookupOssDiskL2DisplayUrl(url: string | null | undefined): Promise<string | null> {
    if (!isTauriRuntime() || !isQuickHttpUrl(url)) return null;
    const raw = String(url).trim();
    if (!raw || !isOssPublicHttpUrl(raw)) return null;
    const key = normalizeOssL2CacheKey(raw);
    if (!key) return null;

    const memHit = memoryDisplayUrlHits.get(key);
    if (memHit) return memHit;
    if (memoryMisses.has(key)) return null;

    const inflight = inflightLookups.get(key);
    if (inflight) return inflight;

    const task = enqueueBatchLookup(key);
    inflightLookups.set(key, task);
    try {
        return await task;
    } finally {
        inflightLookups.delete(key);
    }
}

/** 展示层 asset:// 失败（如磁盘被手动清理）时精确失效并剔除 Rust 索引 */
export function invalidateOssDiskL2Url(urlOrAssetUrl: string | null | undefined): void {
    if (!isTauriRuntime() || !urlOrAssetUrl) return;
    const raw = String(urlOrAssetUrl).trim();
    if (!raw) return;
    const key = cacheKeyByDisplayUrl.get(raw) || normalizeOssL2CacheKey(raw);
    if (!key) return;
    const mappedAsset = memoryDisplayUrlHits.get(key);
    if (mappedAsset) cacheKeyByDisplayUrl.delete(mappedAsset);
    memoryDisplayUrlHits.delete(key);
    rememberMiss(key);
    void resolveTauriCacheRoot().then((cacheRoot) => {
        if (!cacheRoot) return;
        void invoke('oss_l2_cache_invalidate', { cacheRoot, cacheKey: key }).catch(() => {});
    });
}

/** 从本地 L2 磁盘缓存读取 Blob（供编辑/灯箱/工具链零出网复用原图） */
export async function lookupOssDiskL2Blob(url: string | null | undefined): Promise<Blob | null> {
    const assetUrl = await lookupOssDiskL2DisplayUrl(url);
    if (!assetUrl) return null;
    try {
        const resp = await fetch(assetUrl);
        if (!resp.ok) return null;
        const blob = await resp.blob();
        return blob.size > 0 ? blob : null;
    } catch {
        return null;
    }
}

/** 将已拉取的 OSS Blob 写入定额 LRU 磁盘二级缓存（不阻塞主流程） */
export async function persistOssDiskL2Blob(
    url: string,
    blob: Blob,
    mimeType?: string,
): Promise<string | null> {
    if (!isTauriRuntime() || !blob || blob.size <= 0 || blob.size > 64 * 1024 * 1024) {
        return null;
    }
    const key = normalizeOssL2CacheKey(url);
    if (!key) return null;
    const cacheRoot = await resolveTauriCacheRoot();
    if (!cacheRoot) return null;
    try {
        const buf = await blob.arrayBuffer();
        const ext = guessExtFromUrlOrMime(url, mimeType || blob.type);
        const absPath = await invoke<string>('oss_l2_cache_put_bytes', buf, {
            headers: {
                'x-cache-root': encodeURIComponent(cacheRoot),
                'x-cache-key': encodeURIComponent(key),
                'x-cache-ext': encodeURIComponent(ext),
                'x-max-bytes': String(DEFAULT_L2_MAX_BYTES),
            },
        });
        if (!absPath) return null;
        const assetUrl = convertFileSrc(absPath);
        rememberDisplayHit(key, assetUrl);
        return assetUrl;
    } catch {
        return null;
    }
}

function ensureFetchResumeSubscription(): void {
    if (fetchResumeSubscribed) return;
    fetchResumeSubscribed = true;
    subscribeCanvasInteractionSettled(() => {
        pumpFetchQueues();
    });
}

function pumpFetchQueues(): void {
    while (fgFetchActive < FG_FETCH_CONCURRENCY && fgFetchQueue.length > 0) {
        const job = fgFetchQueue.shift()!;
        if (job.cancelled) continue;
        fgFetchActive += 1;
        job.run();
    }
    if (isCanvasViewInteracting()) {
        if (bgWarmQueue.length > 0) ensureFetchResumeSubscription();
        return;
    }
    while (bgWarmActive < BG_WARM_CONCURRENCY && bgWarmQueue.length > 0) {
        if (isCanvasViewInteracting()) {
            ensureFetchResumeSubscription();
            return;
        }
        const job = bgWarmQueue.shift()!;
        if (job.cancelled) continue;
        bgWarmActive += 1;
        job.run();
    }
}

function runFetchToDisk(key: string, rawUrl: string): Promise<string | null> {
    const memHit = memoryDisplayUrlHits.get(key);
    if (memHit) return Promise.resolve(memHit);

    const existing = inflightFetches.get(key);
    if (existing) return existing;

    const task = (async (): Promise<string | null> => {
        const cacheRoot = await resolveTauriCacheRoot();
        if (!cacheRoot) return null;
        try {
            const ext = guessExtFromUrlOrMime(rawUrl);
            const absPath = await invoke<string>('oss_l2_cache_fetch_to_disk', {
                cacheRoot,
                cacheKey: key,
                url: rawUrl,
                ext,
                maxBytes: DEFAULT_L2_MAX_BYTES,
            });
            if (!absPath) return null;
            const assetUrl = convertFileSrc(absPath);
            rememberDisplayHit(key, assetUrl);
            return assetUrl;
        } catch {
            return null;
        }
    })().finally(() => {
        inflightFetches.delete(key);
    });
    inflightFetches.set(key, task);
    return task;
}

/**
 * 桌面端单次拉取 OSS 资源落盘到 L2 缓存并返回 asset:// URL。
 * 与后台预热共享 in-flight 去重，避免“WebView 拉一次 + Rust 再拉一次”的双倍流量。
 */
export function fetchOssDiskL2DisplayUrl(
    url: string | null | undefined,
): Promise<string | null> {
    if (!isTauriRuntime() || !isQuickHttpUrl(url)) return Promise.resolve(null);
    const raw = String(url).trim();
    if (!raw || !isOssPublicHttpUrl(raw)) return Promise.resolve(null);
    const key = normalizeOssL2CacheKey(raw);
    if (!key) return Promise.resolve(null);

    const memHit = memoryDisplayUrlHits.get(key);
    if (memHit) return Promise.resolve(memHit);
    const existing = inflightFetches.get(key);
    if (existing) return existing;

    // 若已在前台排队，直接复用等待者列表，不重复占位
    const pendingWaiters = fgWaitersByKey.get(key);
    if (pendingWaiters) {
        return new Promise<string | null>((resolve) => {
            pendingWaiters.push(resolve);
        });
    }

    // 若已在后台预热排队，直接提权为前台执行
    if (queuedFetchKeys.has(key)) {
        const bgIdx = bgWarmQueue.findIndex((j) => j.key === key);
        if (bgIdx >= 0) {
            const [job] = bgWarmQueue.splice(bgIdx, 1);
            job!.cancelled = true;
            queuedFetchKeys.delete(key);
        }
    }

    return new Promise<string | null>((resolve) => {
        fgWaitersByKey.set(key, [resolve]);
        const resolveAll = (val: string | null) => {
            const waiters = fgWaitersByKey.get(key);
            fgWaitersByKey.delete(key);
            if (!waiters) return;
            for (const w of waiters) w(val);
        };
        const job: FetchJob = {
            key,
            url: raw,
            priority: 'fg',
            cancelled: false,
            run: () => {
                void runFetchToDisk(key, raw)
                    .then(resolveAll, () => resolveAll(null))
                    .finally(() => {
                        queuedFetchKeys.delete(key);
                        fgFetchActive = Math.max(0, fgFetchActive - 1);
                        pumpFetchQueues();
                    });
            },
        };
        queuedFetchKeys.add(key);
        fgFetchQueue.push(job);
        pumpFetchQueues();
    });
}

/**
 * 后台低优先级将 OSS 缩略图流式落入磁盘 L2 缓存（Rust 侧拉取，复用连接池且不经 JS 堆），
 * 下次切换画布或重启软件时通过 asset:// 秒开，零重复出网。
 */
export function warmOssDiskL2ThumbnailInBackground(url: string | null | undefined): void {
    if (!isTauriRuntime() || !isQuickHttpUrl(url)) return;
    const raw = String(url).trim();
    if (!raw || !isOssPublicHttpUrl(raw)) return;
    const key = normalizeOssL2CacheKey(raw);
    if (!key || memoryDisplayUrlHits.has(key) || inflightFetches.has(key) || queuedFetchKeys.has(key)) {
        return;
    }
    if (bgWarmQueue.length >= 64) return;

    queuedFetchKeys.add(key);
    bgWarmQueue.push({
        key,
        url: raw,
        priority: 'bg',
        cancelled: false,
        run: () => {
            void runFetchToDisk(key, raw).finally(() => {
                queuedFetchKeys.delete(key);
                bgWarmActive = Math.max(0, bgWarmActive - 1);
                pumpFetchQueues();
            });
        },
    });
    pumpFetchQueues();
}

export function clearOssDiskL2MemoryIndex(): void {
    memoryDisplayUrlHits.clear();
    cacheKeyByDisplayUrl.clear();
    memoryMisses.clear();
    lastRegisteredCacheRoot = '';
}
