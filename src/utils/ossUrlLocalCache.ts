/**
 * OSS 公网 URL → 本地 blob 展示映射（参考优化 E）
 * 第 1 次经 Tauri/网络拉取并落盘，同 URL 后续走内存 / manifest / IDB，避免重复出网。
 */

import { isOssPublicHttpUrl, isHostedMediaOriginalImageUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import {
    isCanvasLocalCacheMode,
    isCanvasOssDisplayMode,
    resolveCanvasLocalModeDisplayUrl,
} from './canvasStorageMode';
import {
    isHistoryOssNotFoundError,
    isHistoryOssPublicUrlKnownMissing,
    markHistoryOssPublicUrlMissing,
} from './historyOssBackup';

type SessionEntry = {
    blob: Blob;
    blobUrl: string;
    createdAt: number;
    /** 列表/灯箱等多处共用同一 blob 时的引用计数 */
    refCount: number;
    /** 本条目 blobUrl 是否已 revoke；死链时 ensure 会重建映射 */
    revoked: boolean;
    /** 每次 createObjectURL 递增，代替 fetch 探活 */
    urlGeneration: number;
};

/** 同步判定：有 URL 且未标记 revoked（不发起 fetch） */
export function isOssSessionBlobEntryAlive(
    entry: Pick<SessionEntry, 'blobUrl' | 'revoked'>,
): boolean {
    return Boolean(entry.blobUrl) && entry.revoked !== true;
}

function assignFreshSessionBlobUrl(entry: SessionEntry): string {
    if (entry.blobUrl) {
        sessionByBlobUrl.delete(entry.blobUrl);
    }
    entry.blobUrl = URL.createObjectURL(entry.blob);
    entry.revoked = false;
    entry.urlGeneration = (entry.urlGeneration || 0) + 1;
    sessionByBlobUrl.set(entry.blobUrl, entry);
    return entry.blobUrl;
}

function markSessionBlobUrlRevoked(entry: SessionEntry): void {
    if (!entry.blobUrl && entry.revoked) return;
    if (entry.blobUrl) {
        sessionByBlobUrl.delete(entry.blobUrl);
        try {
            URL.revokeObjectURL(entry.blobUrl);
        } catch {
            /* ignore */
        }
    }
    entry.blobUrl = '';
    entry.revoked = true;
}

/**
 * 用 registry generation / revoked 标记代替 fetch 探活。
 * 语义不变：死链（已 revoke）仍重新 createObjectURL 映射。
 */
async function ensureSessionBlobUrlAlive(entry: SessionEntry): Promise<string> {
    if (isOssSessionBlobEntryAlive(entry)) {
        return entry.blobUrl;
    }
    return assignFreshSessionBlobUrl(entry);
}

/** 测试/诊断：对内存中的条目执行一次「死链则重建」 */
export async function remapOssSessionBlobUrlIfDead(entry: {
    blob: Blob;
    blobUrl: string;
    revoked: boolean;
    urlGeneration: number;
}): Promise<string> {
    return ensureSessionBlobUrlAlive(entry as SessionEntry);
}

function acquireSessionDisplayUrl(entry: SessionEntry): string {
    entry.refCount = (entry.refCount || 0) + 1;
    entry.createdAt = Date.now();
    return entry.blobUrl;
}

/** 灯箱/节点卸载时释放 OSS 映射产生的 blob:，避免 revoke 后会话仍返回失效 URL */
export function releaseOssDisplayUrl(displayUrl: string | undefined | null): void {
    const u = String(displayUrl || '').trim();
    if (!u.startsWith('blob:')) return;

    const entry = sessionByBlobUrl.get(u);
    if (entry) {
        entry.refCount = Math.max(0, (entry.refCount || 1) - 1);
        if (entry.refCount <= 0) {
            markSessionBlobUrlRevoked(entry);
            entry.refCount = 0;
            retiredSessionEntries.delete(entry);
        }
        return;
    }

    try {
        URL.revokeObjectURL(u);
    } catch {
        /* ignore */
    }
}

/**
 * 【M2】队列 waiters / completedUrls 命中同一 blob 时递增引用计数。
 * 首个解析者创建时 refCount=1；后续共享者若不递增，任一释放方（Lightbox 等）
 * 会把 refCount 打到 0 并 revoke 仍被其它组件展示的 URL。
 */
export function acquireOssSessionBlobRef(blobUrl: string | null | undefined): void {
    const u = String(blobUrl || '').trim();
    if (!u.startsWith('blob:')) return;
    const entry = sessionByBlobUrl.get(u);
    if (entry) {
        acquireSessionDisplayUrl(entry);
    }
}

const sessionByNormalizedUrl = new Map<string, SessionEntry>();
/** 反向索引：blobUrl -> SessionEntry，避免 release / acquire 每次 O(N) 扫描。 */
const sessionByBlobUrl = new Map<string, SessionEntry>();
// 同源新下载不会夺走旧消费者的 URL；被替换且仍在使用的条目继续计入回收预算。
const retiredSessionEntries = new Set<SessionEntry>();
function allSessionEntries(): SessionEntry[] {
    return [...sessionByNormalizedUrl.values(), ...retiredSessionEntries];
}
function removeSessionEntry(entry: SessionEntry): void {
    markSessionBlobUrlRevoked(entry);
    for (const [key, current] of sessionByNormalizedUrl) {
        if (current === entry) sessionByNormalizedUrl.delete(key);
    }
    retiredSessionEntries.delete(entry);
}
function replaceSessionEntry(key: string, entry: SessionEntry): void {
    const previous = sessionByNormalizedUrl.get(key);
    if (previous && previous !== entry) {
        if (previous.refCount > 0) retiredSessionEntries.add(previous);
        else removeSessionEntry(previous);
    }
    sessionByNormalizedUrl.set(key, entry);
}
const inflightByUrl = new Map<string, Promise<string | null>>();

const SESSION_TTL_MS = 4 * 60 * 60 * 1000;
/** 原图 Blob 不能只按条目数限制；400 张高分辨率图足以占满 WebView2 的 4GB 堆。 */
const MAX_SESSION_ENTRIES = 64;
const MAX_SESSION_BLOB_BYTES = 160 * 1024 * 1024;

function normalizedOssKey(url: string): string {
    return normalizeOssPublicHttpUrl(url.trim()) || url.trim();
}

/** 由 OSS 路径生成稳定 assetId，便于 manifest remoteUrl 去重 */
export function ossUrlToCacheAssetId(url: string): string {
    const key = normalizedOssKey(url);
    const tag = key.includes('/thumbnails/')
        ? 't'
        : key.includes('/videos/')
          ? 'v'
          : key.includes('/images/')
            ? 'i'
            : 'o';
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
        hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
    }
    try {
        const path = new URL(key).pathname;
        const tail = path.split('/').filter(Boolean).slice(-2).join('_').slice(0, 48);
        return `oss_${tag}_${Math.abs(hash).toString(36)}_${tail.replace(/[^\w.\-]+/g, '_')}`;
    } catch {
        return `oss_${tag}_${Math.abs(hash).toString(36)}`;
    }
}

function guessMimeFromOssUrl(url: string, blobType?: string): string {
    if (blobType && blobType !== 'application/octet-stream') return blobType;
    const lower = url.toLowerCase();
    if (lower.includes('.webp')) return 'image/webp';
    if (lower.includes('.png')) return 'image/png';
    if (lower.includes('.jpeg') || lower.includes('.jpg')) return 'image/jpeg';
    if (lower.includes('.gif')) return 'image/gif';
    if (lower.includes('.webm')) return 'video/webm';
    if (lower.includes('.mov')) return 'video/quicktime';
    if (lower.includes('.mp4') || lower.includes('/videos/')) return 'video/mp4';
    if (lower.includes('/thumbnails/')) return 'image/webp';
    return 'application/octet-stream';
}

function pickCacheSubdir(url: string, mimeType: string): string | undefined {
    if (mimeType.startsWith('video/')) return undefined;
    if (url.includes('/thumbnails/')) return 'thumbnails';
    return undefined;
}

/** 图床原图（非 thumbnails/、非视频）：全局 OSS 开启时不落本地 images/ */
function isOssFullImageUrl(url: string): boolean {
    return isHostedMediaOriginalImageUrl(url);
}

/**
 * 全局 OSS URL-only：原图只存云端 images/，展示时仅会话内存 blob，不落本地 images/。
 */
async function shouldSkipPersistOssUrlToLocalDisk(
    url: string,
    explicit?: boolean
): Promise<boolean> {
    if (explicit === true) return true;
    if (explicit === false) return false;
    if (!isOssFullImageUrl(url)) return false;
    try {
        const { isGlobalOssUploadEnabled } = await import('./mediaHostingOss');
        return isGlobalOssUploadEnabled();
    } catch {
        return false;
    }
}

function evictSessionIfNeeded(): void {
    let totalBytes = 0;
    for (const entry of allSessionEntries()) totalBytes += entry.blob.size;
    if (
        (sessionByNormalizedUrl.size + retiredSessionEntries.size) <= MAX_SESSION_ENTRIES &&
        totalBytes <= MAX_SESSION_BLOB_BYTES
    ) {
        return;
    }
    // 硬上限：全部被引用（refCount>0）时也不能让 map 无界膨胀，超硬上限强制驱逐最旧
    const HARD_MAX_SESSION_ENTRIES = MAX_SESSION_ENTRIES * 3;
    const HARD_MAX_SESSION_BLOB_BYTES = MAX_SESSION_BLOB_BYTES * 4;
    const sorted = allSessionEntries().sort((a, b) => a.createdAt - b.createdAt);
    for (const entry of sorted) {
        if (
            (sessionByNormalizedUrl.size + retiredSessionEntries.size) <= MAX_SESSION_ENTRIES &&
            totalBytes <= MAX_SESSION_BLOB_BYTES
        ) {
            break;
        }
        // 【M2】仍被引用（列表/灯箱/节点正在展示）的 blob 常规不驱逐，避免 revoke 后裂图；
        // 但触碰硬上限时必须驱逐（内存安全优先于个别显示瞬断）。
        if (entry.refCount > 0) {
            if (
                (sessionByNormalizedUrl.size + retiredSessionEntries.size) <= HARD_MAX_SESSION_ENTRIES &&
                totalBytes <= HARD_MAX_SESSION_BLOB_BYTES
            ) {
                continue;
            }
        }
        removeSessionEntry(entry);
        totalBytes = Math.max(0, totalBytes - entry.blob.size);
    }
}

/**
 * 内存压力/切换项目时释放 OSS 会话 Blob。
 * 画布组件收到 mediaBlobInvalidated 后会按需用 HTTPS 或重新映射，节点数据不受影响。
 */
/** 进画布：过期且无引用的会话 Blob 立刻丢掉，再按上限驱逐 */
export function cleanupExpiredOssUrlSessionCache(): number {
    const now = Date.now();
    let removed = 0;
    for (const entry of allSessionEntries()) {
        if (now - entry.createdAt < SESSION_TTL_MS || entry.refCount > 0) continue;
        removeSessionEntry(entry);
        removed += 1;
    }
    evictSessionIfNeeded();
    return removed;
}

export function clearOssUrlLocalMemoryCache(): { entries: number; bytes: number } {
    let bytes = 0;
    const entries = sessionByNormalizedUrl.size + retiredSessionEntries.size;
    for (const entry of allSessionEntries()) {
        bytes += entry.blob.size;
        markSessionBlobUrlRevoked(entry);
    }
    sessionByNormalizedUrl.clear();
    sessionByBlobUrl.clear();
    retiredSessionEntries.clear();
    return { entries, bytes };
}

/**
 * 本地缓存 / IDB 按 assetId 取 blob（复制节点等场景优先于 OSS 出网）。
 *
 * 重要：列表展示路径会以同一 assetId 把 256px 缩略图 blob 写到 IDB / 本地缓存；
 * 灯箱原图请求若沿用同一 assetId，会盲命中缩略图 blob → 显示成 256px。
 * `expectedRemoteUrl` 用于在命中后比对资产记录里存的 remoteUrl，不一致即视为未命中。
 */
async function resolveBlobFromAssetIdHints(
    assetIds: (string | undefined | null)[],
    expectedRemoteUrl?: string
): Promise<Blob | null> {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const raw of assetIds) {
        const id = String(raw || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ordered.push(id);
    }
    if (ordered.length === 0) return null;

    const expectedKey = expectedRemoteUrl
        ? normalizedOssKey(expectedRemoteUrl)
        : '';
    const matchesExpected = (recordRemoteUrl: string | undefined): boolean => {
        if (!expectedKey) return true; // 未指定期望 URL：保留旧行为
        const stored = String(recordRemoteUrl || '').trim();
        if (!stored) return false; // 没记录来源就拒绝，避免拿到列表缩略图
        return normalizedOssKey(stored) === expectedKey;
    };

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (typeof localCacheManager.ensureRestored === 'function') {
            await localCacheManager.ensureRestored();
        }
        for (const id of ordered) {
            if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                const manifestEntry = localCacheManager.getManifest()?.assets[id];
                if (!matchesExpected(manifestEntry?.remoteUrl)) continue;
                const fromDisk = await localCacheManager.readAsset(id);
                if (fromDisk?.blob?.size) return fromDisk.blob;
            }
        }
    } catch {
        /* ignore */
    }

    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();
        for (const id of ordered) {
            const record = await assetStore.getAssetRecord(id);
            if (!record?.blob?.size) continue;
            if (!matchesExpected(record.remoteUrl)) continue;
            return record.blob;
        }
    } catch {
        /* ignore */
    }

    return null;
}

async function downloadOssBlob(url: string, timeoutMs: number): Promise<Blob | null> {
    const normalized = normalizedOssKey(url);
    if (isHistoryOssPublicUrlKnownMissing(normalized)) return null;
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        return await downloadWithFallback(normalized, timeoutMs);
    } catch (e) {
        if (isHistoryOssNotFoundError(e)) {
            markHistoryOssPublicUrlMissing(normalized);
        }
        return null;
    }
}

/**
 * 将阿里云 OSS 公网 URL 解析为可展示的 blob:/data: URL；非 OSS 原样返回。
 */
export async function resolveOssPublicUrlForDisplay(
    remoteUrl: string,
    options?: {
        assetId?: string;
        /** 为 true 时不写入磁盘（仅会话内存） */
        skipPersist?: boolean;
        downloadTimeoutMs?: number;
        /** 工具链原图：跳过 session/IDB，强制从 OSS 重新下载 */
        forceNetwork?: boolean;
    }
): Promise<string | null> {
    const raw = String(remoteUrl || '').trim();
    if (!raw) return null;
    if (!isOssPublicHttpUrl(raw)) return raw;
    if (isCanvasLocalCacheMode()) {
        return resolveCanvasLocalModeDisplayUrl(raw, options?.assetId ? [options.assetId] : undefined);
    }
    if (isHistoryOssPublicUrlKnownMissing(raw)) return null;

    const key = normalizedOssKey(raw);

    if (options?.forceNetwork) {
        const timeout = options.downloadTimeoutMs ?? (key.includes('/videos/') ? 300000 : 120000);
        const blob = await downloadOssBlob(key, timeout);
        if (!blob?.size) return null;
        // 【修复】此前直接 createObjectURL 且不进 sessionByNormalizedUrl：无 refCount、无淘汰，
        // clearOssUrlLocalMemoryCache / evictSessionIfNeeded 都管不到，裁剪/扩图/导出等工具链
        // 每次调用都永久钉一张全尺寸原图 Blob+URL，会话内可累积数百 MB 且「怎么清都清不掉」。
        // 现纳入会话缓存托管：可被 evictSessionIfNeeded 超限淘汰、可被内存回收统一 revoke。
        const entry: SessionEntry = {
            blob,
            blobUrl: '',
            createdAt: Date.now(),
            refCount: 1,
            revoked: true,
            urlGeneration: 0,
        };
        const blobUrl = assignFreshSessionBlobUrl(entry);
        replaceSessionEntry(key, entry);
        evictSessionIfNeeded();
        return blobUrl;
    }

    const sessionHit = sessionByNormalizedUrl.get(key);
    if (sessionHit && Date.now() - sessionHit.createdAt < SESSION_TTL_MS) {
        // 先登记消费者，再按 revoked/generation 同步探活（无 fetch）。
        acquireSessionDisplayUrl(sessionHit);
        return (async () => {
            try {
                return await ensureSessionBlobUrlAlive(sessionHit);
            } catch (error) {
                if (sessionHit.blobUrl) releaseOssDisplayUrl(sessionHit.blobUrl);
                else {
                    sessionHit.refCount = Math.max(0, sessionHit.refCount - 1);
                    if (sessionHit.refCount === 0) retiredSessionEntries.delete(sessionHit);
                }
                throw error;
            }
        })();
    }

    const existing = inflightByUrl.get(key);
    if (existing) {
        const url = await existing;
        acquireOssSessionBlobRef(url);
        return url;
    }

    const task = (async (): Promise<string | null> => {
        const { assetStore } = await import('./assetStore');
        const { lookupOssDiskL2Blob, persistOssDiskL2Blob } = await import('./ossDiskLruCache');
        let fromDiskL2 = false;
        let blob =
            (options?.assetId
                ? await resolveBlobFromAssetIdHints([options.assetId], key)
                : null) ||
            (await assetStore.getAssetBlobByRemoteUrl(key));

        if (!blob || !blob.size) {
            // 优先查桌面端受控 1GB LRU 磁盘二级缓存（按规范化 objectKey，重启/切画布零重复出网）
            blob = await lookupOssDiskL2Blob(key);
            if (blob?.size) fromDiskL2 = true;
        }

        if (!blob || !blob.size) {
            const timeout = options?.downloadTimeoutMs ?? (key.includes('/videos/') ? 300000 : 90000);
            blob = await downloadOssBlob(key, timeout);
        }

        if (!blob || !blob.size) {
            return null;
        }

        const mimeType = guessMimeFromOssUrl(key, blob.type);
        // 公网新拉取的资源异步落入受控 L2 磁盘 LRU 缓存（即使 skipPersist 跳过用户工程目录也能跨会话秒开）
        if (!fromDiskL2) {
            void persistOssDiskL2Blob(key, blob, mimeType).catch(() => {});
        }
        const assetId = options?.assetId || ossUrlToCacheAssetId(key);
        const cacheSubdir = pickCacheSubdir(key, mimeType);
        const isTauri =
            typeof window !== 'undefined' &&
            ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
        let diskPersisted = false;
        const skipPersist = await shouldSkipPersistOssUrlToLocalDisk(key, options?.skipPersist);

        if (!skipPersist) {
            try {
                const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
                    '../hooks/useCacheDirectory'
                );
                await ensureCacheRootReadyForWrite();
                if (localCacheManager.isAvailable()) {
                    diskPersisted = await localCacheManager.saveAsset(
                        assetId,
                        blob,
                        mimeType,
                        key,
                        cacheSubdir
                    );
                }
            } catch {
                /* ignore */
            }

            if (isTauri && diskPersisted) {
                void assetStore
                    .saveBlobAsset(assetId, blob, key, cacheSubdir, { silent: true })
                    .catch(() => {});
            } else {
                try {
                    await assetStore.saveBlobAsset(assetId, blob, key, cacheSubdir, { silent: true });
                } catch {
                    /* ignore */
                }
            }
        }

        // 【L1】覆盖前旧条目经 replaceSessionEntry 进入 retired 或 remove（带 revoked 标记），
        // 避免旧 blob 因存活 URL 泄漏；仍被引用的旧 URL 保留到 refCount 归零。
        const entry: SessionEntry = {
            blob,
            blobUrl: '',
            createdAt: Date.now(),
            refCount: 1,
            revoked: true,
            urlGeneration: 0,
        };
        const blobUrl = assignFreshSessionBlobUrl(entry);
        replaceSessionEntry(key, entry);
        evictSessionIfNeeded();
        return blobUrl;
    })();

    inflightByUrl.set(key, task);
    try {
        return await task;
    } finally {
        inflightByUrl.delete(key);
    }
}

/** 列表/节点展示：OSS 则映射本地，否则透传 */
export async function toLocalDisplayUrlIfOss(
    url: string | undefined | null,
    options?: { assetId?: string; skipPersist?: boolean }
): Promise<string | undefined> {
    const u = String(url || '').trim();
    if (!u) return undefined;
    if (!isOssPublicHttpUrl(u)) return u;
    const resolved = await resolveOssPublicUrlForDisplay(u, options);
    return resolved || u;
}

export function shouldMapOssUrlForDisplay(url: string | undefined | null): boolean {
    if (isCanvasLocalCacheMode()) return false;
    // OSS URL-only 的普通展示应保持 HTTPS 直链；需要原始 Blob 的编辑/导出链路会直接调用
    // resolveOssPublicUrlForDisplay，不经过这个展示层判定。
    if (isCanvasOssDisplayMode()) return false;
    return isOssPublicHttpUrl(String(url || '').trim());
}

/**
 * 复制节点时复用已解析的 OSS blob URL，避免 Alt+拖拽重复 fetch 触发 CORS 控制台报错。
 */
export function peekOssSessionDisplayUrl(remoteUrl: string): string | null {
    const raw = String(remoteUrl || '').trim();
    if (!isOssPublicHttpUrl(raw)) return null;
    const key = normalizedOssKey(raw);
    const sessionHit = sessionByNormalizedUrl.get(key);
    if (!sessionHit || Date.now() - sessionHit.createdAt >= SESSION_TTL_MS) return null;
    if (!isOssSessionBlobEntryAlive(sessionHit)) return null;
    acquireSessionDisplayUrl(sessionHit);
    return sessionHit.blobUrl;
}

/** 内存审计：OSS 会话 blob 缓存的体积与引用计数（诊断 1GB+ 堆水位用） */
export function getOssSessionCacheAudit(): {
    entries: number;
    bytes: number;
    refCountSum: number;
    pinnedEntries: number;
} {
    let bytes = 0;
    let refCountSum = 0;
    let pinnedEntries = 0;
    for (const entry of allSessionEntries()) {
        bytes += entry.blob.size;
        refCountSum += entry.refCount || 0;
        if ((entry.refCount || 0) > 0) pinnedEntries += 1;
    }
    return {
        entries: sessionByNormalizedUrl.size + retiredSessionEntries.size,
        bytes,
        refCountSum,
        pinnedEntries,
    };
}
