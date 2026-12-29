/**
 * 资源缓存目录下的 localStorage/ 磁盘层
 *
 * 浏览器 localStorage 上限约 5MB；大 key 写入 `{cacheRoot}/localStorage/{key}.json`，
 * 浏览器内只保留极短占位符。清空浏览器 localStorage 后，重启或缓存目录就绪时从磁盘恢复。
 */

import { localCacheManager } from '../hooks/useCacheDirectory';
import { CACHE_DIRECTORY_READY_EVENT } from './nodeCustomization';

/** 浏览器 localStorage 中标记「正文在磁盘」的占位值（约 20 字节） */
export const DISK_LS_MARKER = '__QDMY_DISK_V1__';

/** 超过此大小的 key 在缓存目录可用时自动落盘 */
export const DISK_LS_OFFLOAD_MIN_BYTES = 4096;

/** 常见大体积 key（诊断中占比较高的项） */
export const DISK_LS_OFFLOAD_KEYS = new Set([
    'qiaodoumayi_history',
    'qiaodoumayi_chat_sessions',
    'qiaodoumayi_platform_pricing_cache',
    'qiaodoumayi_platform_pricing_cache_v1',
    'qiaodoumayi_global_oss_upload_dedup_v1',
    'qiaodoumayi_saved_skills',
    'qiaodoumayi_history_deleted_urls',
    'qiaodoumayi_history_deleted_ids',
    'qiaodoumayi_prompt_library',
    'qiaodoumayi_api_configs',
    'qiaodoumayi_endpoint_connections_v1',
    'qiaodoumayi_api_providers_v1',
    'qiaodoumayi_material_lib_global_oss_index',
    'qiaodoumayi_material_lib_backup_oss_index',
]);

/**
 * 这些正文已有独立异步读取链路，不应为了兼容同步 localStorage.getItem 而整份常驻 JS 堆：
 * - history：historyPersistence / localCacheManager.loadHistory
 * - chat：useChat / localCacheManager.loadChatSessions
 * - inspiration：inspirationStorage 直接 readDiskLocalStorageEntry（约 45MB，常驻会占 60MB+ 堆）
 */
export const COLD_DISK_LS_KEYS = new Set([
    'qiaodoumayi_history',
    'qiaodoumayi_chat_sessions',
    'qiaodoumayi_inspiration_v1',
    'qiaodoumayi_inspiration_meta_v1',
]);

const diskMirror = new Map<string, string>();
const diskBackedKeys = new Set<string>();
const diskWrites = new Map<string, Promise<void>>();
const diskWriteErrors = new Map<string, unknown>();
let migrationDone = false;
let migrationPromise: Promise<void> | null = null;

type RawLsOps = {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
};

let rawLsOps: RawLsOps | null = null;

export function registerRawLocalStorageOps(ops: RawLsOps): void {
    rawLsOps = ops;
}

export function isDiskLsMarker(value: string | null | undefined): boolean {
    return value === DISK_LS_MARKER;
}

export function isDiskStorageReady(): boolean {
    try {
        return localCacheManager.isAvailable();
    } catch {
        return false;
    }
}

export function isDiskBackedKey(key: string): boolean {
    return diskBackedKeys.has(key);
}

export function isMigrationDone(): boolean {
    return migrationDone;
}

export function shouldOffloadToDisk(key: string, value: string): boolean {
    if (!isDiskStorageReady()) return false;
    if (DISK_LS_OFFLOAD_KEYS.has(key)) return true;
    return value.length >= DISK_LS_OFFLOAD_MIN_BYTES;
}

/**
 * 若 key 由磁盘层托管，返回镜像值；否则返回 undefined（走浏览器 localStorage）。
 */
export function getDiskMirroredValue(key: string): string | null | undefined {
    if (!diskBackedKeys.has(key)) return undefined;
    if (COLD_DISK_LS_KEYS.has(key)) return null;
    if (diskMirror.has(key)) return diskMirror.get(key)!;
    return null;
}

export function setDiskMirroredValue(key: string, value: string): void {
    diskBackedKeys.add(key);
    if (COLD_DISK_LS_KEYS.has(key)) {
        diskMirror.delete(key);
    } else {
        diskMirror.set(key, value);
    }
    void flushDiskEntry(key, value);
}

export function removeDiskMirroredKey(key: string): void {
    diskMirror.delete(key);
    diskBackedKeys.delete(key);
    void removeDiskEntry(key);
}

function primeMirror(key: string, value: string): void {
    diskBackedKeys.add(key);
    if (COLD_DISK_LS_KEYS.has(key)) {
        diskMirror.delete(key);
        return;
    }
    diskMirror.set(key, value);
}

// 同一文件按调用顺序落盘，防止较慢的旧写入在删除后又把密钥写回来。
function queueDiskEntry(key: string, value: string | null): Promise<void> {
    const pending = (diskWrites.get(key) ?? Promise.resolve()).then(async () => {
        if (!localCacheManager.isAvailable()) return;
        if (value === null) await localCacheManager.removeDiskLocalStorageEntry(key);
        else await localCacheManager.writeDiskLocalStorageEntry(key, value);
        diskWriteErrors.delete(key);
    }).catch((e) => {
        diskWriteErrors.set(key, e);
        console.warn('[cacheDirLocalStorage] 更新磁盘失败:', key, e);
    }).finally(() => {
        if (diskWrites.get(key) === pending) diskWrites.delete(key);
    });
    diskWrites.set(key, pending);
    return pending;
}

function flushDiskEntry(key: string, value: string): Promise<void> {
    return queueDiskEntry(key, value);
}

function removeDiskEntry(key: string): Promise<void> {
    return queueDiskEntry(key, null);
}

function looksLikeEmptyJsonPayload(raw: string): boolean {
    const t = raw.trim();
    return t === '' || t === '[]' || t === '{}' || t === 'null';
}

function pickNewer(browserRaw: string | null, diskRaw: string | null): string | null {
    if (browserRaw && !isDiskLsMarker(browserRaw) && diskRaw) {
        // 空 WebView 配置不能把磁盘上已有的大 JSON 盖成 [] / {}
        if (looksLikeEmptyJsonPayload(browserRaw) && diskRaw.length > browserRaw.length) {
            return diskRaw;
        }
        return browserRaw.length >= diskRaw.length ? browserRaw : diskRaw;
    }
    if (browserRaw && !isDiskLsMarker(browserRaw)) return browserRaw;
    return diskRaw;
}

/**
 * 缓存目录就绪后：从磁盘灌入镜像，并把浏览器里的大 key 迁出以释放配额。
 */
export async function migrateAndHydrateDiskLocalStorage(): Promise<void> {
    if (migrationPromise) return migrationPromise;

    migrationPromise = (async () => {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../hooks/useCacheDirectory');
        const ready = localCacheManager.isAvailable() || (await ensureCacheRootReadyForWrite());
        if (!ready || !rawLsOps) return;

        const diskKeys = await localCacheManager.listDiskLocalStorageKeys();
        for (const key of diskKeys) {
            if (COLD_DISK_LS_KEYS.has(key)) {
                diskBackedKeys.add(key);
                continue;
            }
            const diskRaw = await localCacheManager.readDiskLocalStorageEntry(key);
            if (diskRaw != null) primeMirror(key, diskRaw);
        }

        const browserKeys: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k) browserKeys.push(k);
        }

        const candidateKeys = new Set<string>([...diskKeys, ...browserKeys, ...DISK_LS_OFFLOAD_KEYS]);
        let migratedCount = 0;
        let freedBytes = 0;

        for (const key of candidateKeys) {
            const browserRaw = rawLsOps!.getItem(key);
            if (COLD_DISK_LS_KEYS.has(key) && diskKeys.includes(key)) {
                diskBackedKeys.add(key);
                diskMirror.delete(key);
                // 已是 marker 时磁盘正文就是唯一真源：不要为“水合”再读一遍超大 JSON。
                if (!browserRaw || isDiskLsMarker(browserRaw)) {
                    if (!isDiskLsMarker(browserRaw)) {
                        try {
                            rawLsOps!.setItem(key, DISK_LS_MARKER);
                        } catch {
                            /* ignore */
                        }
                    }
                    migratedCount++;
                    continue;
                }
                // 浏览器仍有正文时视为待迁移的新值；直接覆盖磁盘，避免同时持有两份大字符串。
                await localCacheManager.writeDiskLocalStorageEntry(key, browserRaw);
                freedBytes += browserRaw.length;
                try {
                    rawLsOps!.setItem(key, DISK_LS_MARKER);
                } catch {
                    rawLsOps!.removeItem(key);
                }
                migratedCount++;
                continue;
            }
            const diskRaw = COLD_DISK_LS_KEYS.has(key)
                ? await localCacheManager.readDiskLocalStorageEntry(key)
                : diskMirror.get(key) ?? null;
            const merged = pickNewer(browserRaw, diskRaw);
            if (!merged) continue;

            const shouldOffload =
                DISK_LS_OFFLOAD_KEYS.has(key) || merged.length >= DISK_LS_OFFLOAD_MIN_BYTES;
            if (!shouldOffload) continue;

            primeMirror(key, merged);
            await localCacheManager.writeDiskLocalStorageEntry(key, merged);

            if (browserRaw && !isDiskLsMarker(browserRaw)) {
                freedBytes += browserRaw.length;
            }
            try {
                rawLsOps!.setItem(key, DISK_LS_MARKER);
            } catch {
                try {
                    rawLsOps!.removeItem(key);
                } catch {
                    /* ignore */
                }
            }
            migratedCount++;
        }

        migrationDone = true;
        if (migratedCount > 0) {
            console.log(
                `[cacheDirLocalStorage] 已迁移 ${migratedCount} 个大 key 至缓存目录 localStorage/，` +
                    `约释放浏览器配额 ${(freedBytes / 1024).toFixed(0)} KB`
            );
        }
    })().finally(() => {
        migrationPromise = null;
    });

    return migrationPromise;
}

export function registerDiskLocalStorageOnCacheReady(): void {
    if (typeof window === 'undefined') return;

    const run = () => {
        void migrateAndHydrateDiskLocalStorage();
    };

    window.addEventListener(CACHE_DIRECTORY_READY_EVENT, run);

    void import('../hooks/useCacheDirectory').then(({ ensureCacheRootReadyForWrite }) => {
        void ensureCacheRootReadyForWrite().then((ok) => {
            if (ok) run();
        });
    });
}

/** Wait for one draft to reach disk, or for all writes before switching directories. */
export async function flushDiskLocalStorage(key?: string): Promise<void> {
    if (migrationPromise) await migrationPromise;
    if (key !== undefined) {
        while (diskWrites.has(key)) await diskWrites.get(key);
        if (diskWriteErrors.has(key)) throw diskWriteErrors.get(key);
        return;
    }
    while (diskWrites.size) await Promise.all(diskWrites.values());
    if (diskWriteErrors.size) throw diskWriteErrors.values().next().value;
}
