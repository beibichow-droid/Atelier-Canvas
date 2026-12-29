/**
 * 全局素材 OSS 上传：按文件内容指纹去重，同文件复用已有 images/thumbnails URL。
 * 权威：oss_index.sqlite；同步 lookup 走内存缓存。
 * 有缓存根时热路径不再写 LS；无 SQL 时才降级 LS。
 */
import {
    getMaterialRootPrefix,
    getMediaHostingProvider,
    invalidateKnownQiniuCdnDomainHostsCache,
    loadMediaHostingOssConfig,
    repairQiniuPublicUrl,
} from './mediaHostingOss';
import type { GlobalMaterialUploadResult } from './globalOssMaterial';
import { readLocalStorageCached } from './localStorageShortCache';
import {
    ensureOssIndexSqlite,
    ensureOssIndexMigrated,
    ossIndexDedupLoadScope,
    ossIndexDedupUpsert,
    type OssDedupEntry,
} from './ossIndexSqlite';
import { invoke } from '@tauri-apps/api/core';

const STORAGE_KEY = 'qiaodoumayi_global_oss_upload_dedup_v1';

type GlobalOssUploadDedupEntry = GlobalMaterialUploadResult & {
    updatedAt: number;
};

type GlobalOssUploadDedupStore = {
    version: 1;
    scope: string;
    entries: Record<string, GlobalOssUploadDedupEntry>;
};

/** SQL / 合并后的内存权威（同步 API 用） */
let memoryStore: GlobalOssUploadDedupStore | null = null;
let cachedDedupDisplayIndex: Map<string, string> | null = null;
let cachedDedupRemoteIndex: Map<string, string> | null = null;
let hydratePromise: Promise<void> | null = null;

function currentDedupScope(): string {
    const cfg = loadMediaHostingOssConfig();
    const prefix = getMaterialRootPrefix(cfg);
    if (getMediaHostingProvider(cfg) === 'cloudinary') {
        const cloud = String(cfg.cloudinaryCloudName || '').trim();
        return `cloudinary|${cloud}|${prefix}`;
    }
    if (getMediaHostingProvider(cfg) === 'qiniu') {
        const bucket = String(cfg.bucket || '').trim();
        const domain = String(cfg.qiniuDomain || '').trim();
        return `qiniu|${bucket}|${domain}|${prefix}`;
    }
    const bucket = String(cfg.bucket || '').trim();
    const endpoint = String(cfg.endpoint || '').trim();
    return `oss|${bucket}|${endpoint}|${prefix}`;
}

function parseDedupStore(raw: string | null | undefined): GlobalOssUploadDedupStore | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as GlobalOssUploadDedupStore;
        if (parsed?.version !== 1 || typeof parsed.entries !== 'object') return null;
        return parsed;
    } catch {
        return null;
    }
}

function loadDedupStoreFromLs(): GlobalOssUploadDedupStore | null {
    try {
        return parseDedupStore(localStorage.getItem(STORAGE_KEY));
    } catch {
        return null;
    }
}

function saveDedupStoreToLs(store: GlobalOssUploadDedupStore): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        invalidateKnownQiniuCdnDomainHostsCache();
    } catch (e) {
        console.warn('[globalOssUploadDedup] 写入 LS 失败:', e);
    }
}

function setMemoryStore(store: GlobalOssUploadDedupStore | null): void {
    memoryStore = store;
    cachedDedupDisplayIndex = null;
    cachedDedupRemoteIndex = null;
    cachedDedupStemIndex = null;
    cachedDedupPrefixIndex = null;
}

function loadDedupStore(): GlobalOssUploadDedupStore | null {
    if (memoryStore) return memoryStore;
    const fromLs = loadDedupStoreFromLs();
    if (fromLs) setMemoryStore(fromLs);
    return memoryStore;
}

async function resolveCacheRoot(): Promise<string | null> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        return String(localCacheManager.getDirectoryPathTauri() || '').trim() || null;
    } catch {
        return null;
    }
}

function entryFromSql(row: OssDedupEntry): GlobalOssUploadDedupEntry {
    return {
        remoteUrl: row.remoteUrl,
        displayUrl: row.displayUrl,
        mediaType: (row.mediaType as GlobalMaterialUploadResult['mediaType']) || 'image',
        imageWidth: row.imageWidth ?? undefined,
        imageHeight: row.imageHeight ?? undefined,
        updatedAt: row.updatedAt || Date.now(),
    };
}

/** 缓存目录就绪后调用：LS→SQL 迁移并 hydrate 当前 scope */
export async function hydrateGlobalOssUploadDedupFromSqlite(): Promise<void> {
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
        const cacheRoot = await resolveCacheRoot();
        const scope = currentDedupScope();
        await ensureOssIndexMigrated({
            cacheRoot,
            dedupScope: scope,
            loadDedupLs: () => {
                try {
                    return localStorage.getItem(STORAGE_KEY);
                } catch {
                    return null;
                }
            },
            loadMaterialGlobalLs: () => {
                try {
                    return localStorage.getItem('qiaodoumayi_material_lib_global_oss_index');
                } catch {
                    return null;
                }
            },
            loadMaterialBackupLs: () => {
                try {
                    return localStorage.getItem('qiaodoumayi_material_lib_backup_oss_index');
                } catch {
                    return null;
                }
            },
        });
        const rows = await ossIndexDedupLoadScope(scope, cacheRoot);
        if (rows.length > 0) {
            const entries: Record<string, GlobalOssUploadDedupEntry> = {};
            for (const row of rows) {
                if (!row.fingerprint || !row.remoteUrl || !row.displayUrl) continue;
                entries[row.fingerprint] = entryFromSql(row);
            }
            const store: GlobalOssUploadDedupStore = { version: 1, scope, entries };
            setMemoryStore(store);
            // SQL 权威：hydrate 不再回写整表 LS
        } else {
            const fromLs = loadDedupStoreFromLs();
            if (fromLs && fromLs.scope === scope) setMemoryStore(fromLs);
        }
    })()
        .catch((e) => {
            console.warn('[globalOssUploadDedup] hydrate failed:', e);
        })
        .finally(() => {
            hydratePromise = null;
        });
    return hydratePromise;
}

function persistDedupEntry(fp: string, entry: GlobalOssUploadDedupEntry, scope: string): void {
    void (async () => {
        const cacheRoot = await resolveCacheRoot();
        if (cacheRoot) {
            try {
                await ossIndexDedupUpsert(
                    scope,
                    [
                        {
                            fingerprint: fp,
                            remoteUrl: entry.remoteUrl,
                            displayUrl: entry.displayUrl,
                            mediaType: entry.mediaType,
                            imageWidth: entry.imageWidth ?? null,
                            imageHeight: entry.imageHeight ?? null,
                            updatedAt: entry.updatedAt,
                        },
                    ],
                    cacheRoot,
                );
                return;
            } catch (e) {
                console.warn('[globalOssUploadDedup] SQL upsert failed, fallback LS:', e);
            }
        }
        const store = loadDedupStore();
        if (store) saveDedupStoreToLs(store);
    })();
}

/** 大文件仅采样头尾 + size，与 LocalCacheManager 指纹策略一致 */
export async function computeFileContentFingerprint(file: File | Blob): Promise<string> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return '';
    const size = file.size;
    if (size <= 0) return '';
    const SAMPLE = 16 * 1024;
    let toHash: ArrayBuffer;
    if (size <= SAMPLE * 2) {
        toHash = await file.arrayBuffer();
    } else {
        const head = await file.slice(0, SAMPLE).arrayBuffer();
        const tail = await file.slice(size - SAMPLE).arrayBuffer();
        const combined = new Uint8Array(8 + head.byteLength + tail.byteLength);
        new DataView(combined.buffer).setBigUint64(0, BigInt(size), true);
        combined.set(new Uint8Array(head), 8);
        combined.set(new Uint8Array(tail), 8 + head.byteLength);
        toHash = combined.buffer;
    }
    const hashBuffer = await crypto.subtle.digest('SHA-256', toHash);
    return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export function lookupGlobalOssUploadDedup(
    fingerprint: string,
    expectedMediaType?: GlobalMaterialUploadResult['mediaType'],
): GlobalMaterialUploadResult | null {
    const fp = String(fingerprint || '').trim();
    if (!fp) return null;
    const store = loadDedupStore();
    if (!store || store.scope !== currentDedupScope()) return null;
    const entry = store.entries[fp];
    if (!entry?.remoteUrl || !entry.displayUrl) return null;
    if (expectedMediaType && entry.mediaType !== expectedMediaType) return null;
    return {
        remoteUrl: repairQiniuPublicUrl(entry.remoteUrl),
        displayUrl: repairQiniuPublicUrl(entry.displayUrl),
        mediaType: entry.mediaType,
        imageWidth: entry.imageWidth,
        imageHeight: entry.imageHeight,
    };
}

export function saveGlobalOssUploadDedup(
    fingerprint: string,
    result: GlobalMaterialUploadResult,
): void {
    const fp = String(fingerprint || '').trim();
    if (!fp || !result.remoteUrl || !result.displayUrl) return;
    const scope = currentDedupScope();
    const prev = loadDedupStore();
    const entries =
        prev && prev.scope === scope
            ? { ...prev.entries }
            : ({} as Record<string, GlobalOssUploadDedupEntry>);
    const entry: GlobalOssUploadDedupEntry = {
        remoteUrl: result.remoteUrl,
        displayUrl: result.displayUrl,
        mediaType: result.mediaType,
        imageWidth: result.imageWidth,
        imageHeight: result.imageHeight,
        updatedAt: Date.now(),
    };
    entries[fp] = entry;
    const store: GlobalOssUploadDedupStore = { version: 1, scope, entries };
    setMemoryStore(store);
    persistDedupEntry(fp, entry, scope);
}

export async function tryReuseGlobalOssUploadFromFile(
    file: File,
    expectedMediaType?: GlobalMaterialUploadResult['mediaType'],
): Promise<GlobalMaterialUploadResult | null> {
    // 冷启动等待首次 SQLite hydrate 完成（已 hydrate 时为瞬时 no-op），避免首次上传漏命中重复上传
    if (!memoryStore) {
        await hydrateGlobalOssUploadDedupFromSqlite();
    } else {
        void hydrateGlobalOssUploadDedupFromSqlite();
    }
    const fp = await computeFileContentFingerprint(file);
    if (!fp) return null;
    return lookupGlobalOssUploadDedup(fp, expectedMediaType);
}

/** 清理云端文件之前撤销对应的上传复用记录，避免后续生成命中已删除地址。 */
export async function forgetGlobalOssUploadKeys(keys: string[]): Promise<void> {
    const scope = currentDedupScope();
    const root = await resolveCacheRoot();
    if (!(await ensureOssIndexSqlite(root))) throw new Error('上传索引未就绪，已停止云端删除。');
    const rows = await invoke<OssDedupEntry[]>('oss_index_db_dedup_load_scope', { scope });
    const matches = (url: string) => {
        try { return keys.includes(decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))); }
        catch { return false; }
    };
    const store = loadDedupStore();
    const fingerprints = new Set(rows.filter(row => matches(row.remoteUrl) || matches(row.displayUrl)).map(row => row.fingerprint));
    if (store?.scope === scope) {
        for (const [fingerprint, entry] of Object.entries(store.entries)) {
            if (matches(entry.remoteUrl) || matches(entry.displayUrl)) fingerprints.add(fingerprint);
        }
    }
    await invoke('oss_index_db_dedup_delete', { scope, fingerprints: [...fingerprints] });
    const entries = Object.fromEntries(rows.map(row => [row.fingerprint, entryFromSql(row)]));
    if (store?.scope === scope) Object.assign(entries, store.entries);
    for (const fingerprint of fingerprints) delete entries[fingerprint];
    const next: GlobalOssUploadDedupStore = { version: 1, scope, entries };
    setMemoryStore(next);
    saveDedupStoreToLs(next);
}

export async function rememberGlobalOssUploadForFile(
    file: File,
    result: GlobalMaterialUploadResult,
): Promise<void> {
    const fp = await computeFileContentFingerprint(file);
    if (!fp) return;
    saveGlobalOssUploadDedup(fp, result);
}

/**
 * 【性能优化】Dedup store 同步反序列化与反向索引缓存：
 *  - input-image 链路会在每次 render 多次同步调用 lookupGlobalOssRemoteByDisplayUrl
 *  - 内存 store + displayUrl→remoteUrl Map：命中后 O(1)
 */
function loadDedupStoreCached(): GlobalOssUploadDedupStore | null {
    if (memoryStore) return memoryStore;
    try {
        const raw = readLocalStorageCached(STORAGE_KEY);
        const parsed = parseDedupStore(raw);
        if (parsed) setMemoryStore(parsed);
        return memoryStore;
    } catch {
        return memoryStore;
    }
}

function ensureDedupDisplayIndex(store: GlobalOssUploadDedupStore): Map<string, string> {
    if (cachedDedupDisplayIndex) return cachedDedupDisplayIndex;
    const map = new Map<string, string>();
    for (const entry of Object.values(store.entries)) {
        const display = String(entry.displayUrl || '').trim().split('?')[0];
        if (display && entry.remoteUrl && !map.has(display)) {
            map.set(display, entry.remoteUrl);
        }
    }
    cachedDedupDisplayIndex = map;
    return map;
}

/** 由画布展示 URL（thumbnails/）反查同会话上传索引中的 images/ 原图 URL */
export function lookupGlobalOssRemoteByDisplayUrl(displayUrl: string): string | null {
    const key = String(displayUrl || '').trim().split('?')[0];
    if (!key) return null;
    const store = loadDedupStoreCached();
    if (!store || store.scope !== currentDedupScope()) return null;
    return ensureDedupDisplayIndex(store).get(key) ?? null;
}

function ensureDedupRemoteIndex(store: GlobalOssUploadDedupStore): Map<string, string> {
    if (cachedDedupRemoteIndex) return cachedDedupRemoteIndex;
    const map = new Map<string, string>();
    for (const entry of Object.values(store.entries)) {
        const remote = String(entry.remoteUrl || '').trim().split('?')[0];
        const display = String(entry.displayUrl || '').trim();
        if (remote && display && !map.has(remote)) {
            map.set(remote, display);
        }
    }
    cachedDedupRemoteIndex = map;
    return map;
}

/** 由 images/ 原图反查同会话上传的 thumbnails/ 展示 URL（补齐历史列表封面） */
export function lookupGlobalOssDisplayByRemoteUrl(remoteUrl: string): string | null {
    const key = String(remoteUrl || '').trim().split('?')[0];
    if (!key) return null;
    const store = loadDedupStoreCached();
    if (!store || store.scope !== currentDedupScope()) return null;
    const display = ensureDedupRemoteIndex(store).get(key);
    return display ? repairQiniuPublicUrl(display) : null;
}

/** 图床对象文件名 stem：去掉 -list / 扩展名 / thumb 后缀。无扩展名的截断 URL 也返回剩余段。 */
export function extractOssMaterialObjectStem(url: string): string {
    const key = String(url || '').trim().split('?')[0];
    if (!key) return '';
    let filename = key.split('/').pop() || '';
    try {
        filename = decodeURIComponent(filename);
    } catch {
        /* 保持原文件名 */
    }
    return filename
        .replace(/-list\.(webp|jpe?g|png)$/i, '')
        .replace(/\.(webp|jpe?g|png|gif|bmp|mp4|webm|mov|m4v)$/i, '')
        .replace(/[-_](thumb|preview|list)$/i, '');
}

/**
 * `{timestamp}-{rand}-{safeName}` 里的 safeName。
 * 列表封面与原图随机段不同（9oz1wbnr vs 1rnaytk0），但会共用 historyId_slot。
 */
export function extractOssMaterialLogicalNameKey(url: string): string {
    const stem = extractOssMaterialObjectStem(url);
    if (!stem) return '';
    const m = stem.match(/^\d{10,}-[a-z0-9]{4,12}-(.+)$/i);
    const key = String(m?.[1] || '').trim();
    return key.length >= 4 ? key : '';
}

function ossTimestampPrefix(stem: string): string {
    const m = String(stem || '').match(/^(\d{10,})/);
    return m?.[1] || '';
}

export function addOssStemToIndexes(
    stem: string,
    remoteUrl: string,
    exact: Map<string, string>,
    prefix: Map<string, string>,
    ambiguous: Set<string>,
): void {
    const s = String(stem || '').trim();
    const remote = String(remoteUrl || '').trim();
    if (!s || s.length < 8 || !remote) return;
    if (!exact.has(s)) exact.set(s, remote);
    const ts = ossTimestampPrefix(s);
    if (!ts || ts === s) return;
    const existing = prefix.get(ts);
    if (existing && existing !== remote) ambiguous.add(ts);
    else if (!existing) prefix.set(ts, remote);
}

/** thumbnails/ 文件名 stem 模糊反查（dedup 索引 URL 编码不一致时的兜底） */
export function lookupGlobalOssRemoteByThumbnailStem(displayUrl: string): string | null {
    const key = String(displayUrl || '').trim().split('?')[0];
    if (!key || !/\/thumbnails\//i.test(key)) return null;
    const stem = extractOssMaterialObjectStem(key);
    if (!stem || stem.length < 8) return null;

    const store = loadDedupStoreCached();
    if (!store || store.scope !== currentDedupScope()) return null;

    // 【性能】旧实现每次调用都线性扫描全部 entries（decodeURIComponent + includes），
    // 在生成结果规范化热链（buildCompactGenResultEntriesFromNode → pickCompactOssOriginalUrl）
    // 里被反复调用：多任务运行时 61 节点 × 多次更新 → 主线程被打满（FPS 掉到 ~17）。
    // 改为按 stem 建 Map 索引（O(1) 命中），store 变更时随 setMemoryStore 一起失效。
    const { exact, prefix } = ensureDedupStemIndexes(store);
    return exact.get(stem) ?? prefix.get(stem) ?? null;
}

let cachedDedupStemIndex: Map<string, string> | null = null;
let cachedDedupPrefixIndex: Map<string, string> | null = null;

function ensureDedupStemIndexes(store: GlobalOssUploadDedupStore): {
    exact: Map<string, string>;
    prefix: Map<string, string>;
} {
    if (cachedDedupStemIndex && cachedDedupPrefixIndex) {
        return { exact: cachedDedupStemIndex, prefix: cachedDedupPrefixIndex };
    }
    const exact = new Map<string, string>();
    const prefix = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const entry of Object.values(store.entries)) {
        const remote = String(entry.remoteUrl || '').trim();
        if (!remote) continue;
        addOssStemToIndexes(
            extractOssMaterialObjectStem(String(entry.displayUrl || '')),
            remote,
            exact,
            prefix,
            ambiguous,
        );
        addOssStemToIndexes(extractOssMaterialObjectStem(remote), remote, exact, prefix, ambiguous);
    }
    for (const ts of ambiguous) prefix.delete(ts);
    cachedDedupStemIndex = exact;
    cachedDedupPrefixIndex = prefix;
    return { exact, prefix };
}
