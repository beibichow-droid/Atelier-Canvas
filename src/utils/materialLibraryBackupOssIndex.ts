/**
 * 素材库 OSS 备份公网 URL 索引：本地绝对路径 → HTTPS。
 * 权威：oss_index.sqlite (kind=backup)；有缓存根时热路径不再写 LS。
 */
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../config/materialLibrary';
import { isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import {
    ensureOssIndexMigrated,
    ossIndexMaterialLoadKind,
    ossIndexMaterialUpsert,
} from './ossIndexSqlite';

export const MATERIAL_LIB_BACKUP_OSS_INDEX_KEY = 'qiaodoumayi_material_lib_backup_oss_index';

export type MaterialBackupOssIndexEntry = {
    /** images/ 原图 HTTPS */
    remoteUrl: string;
    /** thumbnails/ 预览（输入节点 / 资源库网格） */
    displayUrl?: string;
    updatedAt: number;
};

let memoryIndex: Record<string, MaterialBackupOssIndexEntry> | null = null;
/** displayUrl → remoteUrl 索引缓存：lookupMaterialBackupOssRemoteByDisplayUrl 由 O(N) 扫描改 O(1) 命中 */
let cachedBackupDisplayMap: Map<string, string> | null = null;

function setMemoryIndex(index: Record<string, MaterialBackupOssIndexEntry> | null): void {
    memoryIndex = index;
    cachedBackupDisplayMap = null;
}
let hydratePromise: Promise<void> | null = null;

/** 统一路径键（Windows 反斜杠 / 大小写） */
export function normalizeMaterialAssetPathKey(assetPath: string): string {
    return String(assetPath || '').trim().replace(/\\/g, '/');
}

function lookupEntry(
    all: Record<string, MaterialBackupOssIndexEntry>,
    assetPath: string,
): MaterialBackupOssIndexEntry | null {
    const direct = all[assetPath];
    if (direct?.remoteUrl?.trim()) return direct;
    const norm = normalizeMaterialAssetPathKey(assetPath);
    for (const [k, v] of Object.entries(all)) {
        if (normalizeMaterialAssetPathKey(k) === norm && v?.remoteUrl?.trim()) return v;
    }
    return null;
}

function loadFromLs(): Record<string, MaterialBackupOssIndexEntry> {
    try {
        const raw = localStorage.getItem(MATERIAL_LIB_BACKUP_OSS_INDEX_KEY);
        if (!raw) return {};
        return JSON.parse(raw) as Record<string, MaterialBackupOssIndexEntry>;
    } catch {
        return {};
    }
}

function saveToLs(all: Record<string, MaterialBackupOssIndexEntry>): void {
    try {
        localStorage.setItem(MATERIAL_LIB_BACKUP_OSS_INDEX_KEY, JSON.stringify(all));
    } catch (e) {
        console.warn('[materialLibraryBackupOssIndex] LS 写入失败:', e);
    }
}

async function resolveCacheRoot(): Promise<string | null> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        return String(localCacheManager.getDirectoryPathTauri() || '').trim() || null;
    } catch {
        return null;
    }
}

export function loadMaterialBackupOssIndex(): Record<string, MaterialBackupOssIndexEntry> {
    if (memoryIndex) return memoryIndex;
    setMemoryIndex(loadFromLs());
    return memoryIndex ?? {};
}

export async function hydrateMaterialBackupOssIndexFromSqlite(): Promise<void> {
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
        const cacheRoot = await resolveCacheRoot();
        await ensureOssIndexMigrated({
            cacheRoot,
            loadMaterialBackupLs: () => {
                try {
                    return localStorage.getItem(MATERIAL_LIB_BACKUP_OSS_INDEX_KEY);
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
            loadDedupLs: () => {
                try {
                    return localStorage.getItem('qiaodoumayi_global_oss_upload_dedup_v1');
                } catch {
                    return null;
                }
            },
        });
        const rows = await ossIndexMaterialLoadKind('backup', cacheRoot);
        if (rows.length > 0) {
            const next: Record<string, MaterialBackupOssIndexEntry> = {};
            for (const row of rows) {
                if (!row.pathKey || !row.remoteUrl) continue;
                next[row.pathKey] = {
                    remoteUrl: row.remoteUrl,
                    ...(row.displayUrl ? { displayUrl: row.displayUrl } : {}),
                    updatedAt: row.updatedAt || Date.now(),
                };
            }
            memoryIndex = next;
            cachedBackupDisplayMap = null;
            // SQL 权威：hydrate 不再回写整表 LS
        } else if (!memoryIndex) {
            setMemoryIndex(loadFromLs());
        }
    })()
        .catch((e) => console.warn('[materialLibraryBackupOssIndex] hydrate failed:', e))
        .finally(() => {
            hydratePromise = null;
        });
    return hydratePromise;
}

function persistEntry(pathKey: string, entry: MaterialBackupOssIndexEntry): void {
    void (async () => {
        const cacheRoot = await resolveCacheRoot();
        if (cacheRoot) {
            try {
                await ossIndexMaterialUpsert(
                    'backup',
                    [
                        {
                            pathKey,
                            remoteUrl: entry.remoteUrl,
                            displayUrl: entry.displayUrl ?? null,
                            updatedAt: entry.updatedAt,
                        },
                    ],
                    cacheRoot,
                );
                return;
            } catch (e) {
                console.warn('[materialLibraryBackupOssIndex] SQL upsert failed, fallback LS:', e);
            }
        }
        const all = loadMaterialBackupOssIndex();
        saveToLs(all);
    })();
}

export function getMaterialBackupOssIndexEntry(assetPath: string): MaterialBackupOssIndexEntry | null {
    const entry = lookupEntry(loadMaterialBackupOssIndex(), assetPath);
    if (!entry?.remoteUrl?.trim() || !isOssPublicHttpUrl(entry.remoteUrl)) return null;
    return entry;
}

export function getMaterialBackupOssOriginalUrl(assetPath: string): string | null {
    const u = getMaterialBackupOssIndexEntry(assetPath)?.remoteUrl;
    return u ? normalizeOssPublicHttpUrl(u) : null;
}

export function getMaterialBackupOssThumbUrl(assetPath: string): string | null {
    const entry = getMaterialBackupOssIndexEntry(assetPath);
    if (!entry) return null;
    const thumb = entry.displayUrl?.trim();
    if (thumb && isOssPublicHttpUrl(thumb)) return normalizeOssPublicHttpUrl(thumb);
    return entry.remoteUrl ? normalizeOssPublicHttpUrl(entry.remoteUrl) : null;
}

/** thumbnails/ 展示 URL → images/ 原图（素材库备份索引） */
export function lookupMaterialBackupOssRemoteByDisplayUrl(displayUrl: string): string | null {
    const key = String(displayUrl || '').trim().split('?')[0];
    if (!key) return null;
    const all = loadMaterialBackupOssIndex();
    // 【性能】旧实现每次调用线性扫描全部索引条目；在生成结果规范化热链里被反复调用
    //（buildCompactGenResultEntriesFromNode → resolveGlobalOssThumbnailToOriginalUrl），
    // 多任务运行时主线程被打满。改 O(1) Map 命中，索引变更时随 setMemoryIndex 失效。
    if (!cachedBackupDisplayMap) {
        const map = new Map<string, string>();
        for (const entry of Object.values(all)) {
            const display = entry.displayUrl?.trim().split('?')[0];
            if (display && entry.remoteUrl?.trim() && !map.has(display)) {
                map.set(display, entry.remoteUrl);
            }
        }
        cachedBackupDisplayMap = map;
    }
    const hit = cachedBackupDisplayMap.get(key);
    return hit ? normalizeOssPublicHttpUrl(hit) : null;
}

export function saveMaterialBackupOssIndexEntry(
    assetPath: string,
    remoteUrl: string,
    displayUrl?: string,
): void {
    const url = normalizeOssPublicHttpUrl(String(remoteUrl || '').trim());
    if (!assetPath || !isOssPublicHttpUrl(url)) return;
    const thumbRaw = String(displayUrl || '').trim();
    const thumb = thumbRaw && isOssPublicHttpUrl(thumbRaw) ? normalizeOssPublicHttpUrl(thumbRaw) : '';
    const all = { ...loadMaterialBackupOssIndex() };
    const key = normalizeMaterialAssetPathKey(assetPath);
    const prev = lookupEntry(all, assetPath);
    const entry: MaterialBackupOssIndexEntry = {
        remoteUrl: url,
        ...(thumb ? { displayUrl: thumb } : prev?.displayUrl ? { displayUrl: prev.displayUrl } : {}),
        updatedAt: Date.now(),
    };
    all[key] = entry;
    setMemoryIndex(all);
    persistEntry(key, entry);
}

/** 仅合并已有备份 URL，勿写入「猜测的」公网地址（本地有文件但未上传 OSS 时） */
export function saveMaterialBackupOssIndexBatch(entries: Record<string, string>): void {
    if (!entries || Object.keys(entries).length === 0) return;
    const all = { ...loadMaterialBackupOssIndex() };
    const now = Date.now();
    const upserts: Array<{ pathKey: string; entry: MaterialBackupOssIndexEntry }> = [];
    for (const [assetPath, remoteUrl] of Object.entries(entries)) {
        const url = normalizeOssPublicHttpUrl(String(remoteUrl || '').trim());
        if (!assetPath || !isOssPublicHttpUrl(url)) continue;
        const key = normalizeMaterialAssetPathKey(assetPath);
        const prev = lookupEntry(all, assetPath);
        const entry: MaterialBackupOssIndexEntry = {
            remoteUrl: url,
            ...(prev?.displayUrl ? { displayUrl: prev.displayUrl } : {}),
            updatedAt: now,
        };
        all[key] = entry;
        upserts.push({ pathKey: key, entry });
    }
    setMemoryIndex(all);
    if (upserts.length) {
        void (async () => {
            const cacheRoot = await resolveCacheRoot();
            if (cacheRoot) {
                try {
                    await ossIndexMaterialUpsert(
                        'backup',
                        upserts.map(({ pathKey, entry }) => ({
                            pathKey,
                            remoteUrl: entry.remoteUrl,
                            displayUrl: entry.displayUrl ?? null,
                            updatedAt: entry.updatedAt,
                        })),
                        cacheRoot,
                    );
                    return;
                } catch (e) {
                    console.warn(
                        '[materialLibraryBackupOssIndex] batch SQL upsert failed, fallback LS:',
                        e,
                    );
                }
            }
            saveToLs(all);
        })();
    }
}

/** 启动/刷新时修复索引里未编码的 OSS URL（空格、中文路径） */
export function migrateMaterialBackupOssIndexEncoding(): void {
    const all = { ...loadMaterialBackupOssIndex() };
    let changed = false;
    for (const [k, entry] of Object.entries(all)) {
        const remoteUrl = normalizeOssPublicHttpUrl(entry.remoteUrl);
        const displayUrl = entry.displayUrl
            ? normalizeOssPublicHttpUrl(entry.displayUrl)
            : undefined;
        if (remoteUrl !== entry.remoteUrl || displayUrl !== entry.displayUrl) {
            all[k] = {
                ...entry,
                remoteUrl,
                ...(displayUrl ? { displayUrl } : {}),
            };
            changed = true;
        }
    }
    if (changed) {
        setMemoryIndex(all);
        void (async () => {
            const cacheRoot = await resolveCacheRoot();
            if (cacheRoot) {
                try {
                    await ossIndexMaterialUpsert(
                        'backup',
                        Object.entries(all).map(([pathKey, entry]) => ({
                            pathKey,
                            remoteUrl: entry.remoteUrl,
                            displayUrl: entry.displayUrl ?? null,
                            updatedAt: entry.updatedAt,
                        })),
                        cacheRoot,
                    );
                    return;
                } catch (e) {
                    console.warn(
                        '[materialLibraryBackupOssIndex] migrate SQL upsert failed, fallback LS:',
                        e,
                    );
                }
            }
            saveToLs(all);
        })();
    }
}

export function collectMaterialBackupOssIndexFromTree(
    folder: MaterialLibraryFolder,
    resolveUrl: (asset: MaterialLibraryAsset) => string | null,
): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (f: MaterialLibraryFolder) => {
        for (const asset of f.assets) {
            const url = resolveUrl(asset);
            if (url) out[normalizeMaterialAssetPathKey(asset.path)] = url;
        }
        for (const child of f.children) walk(child);
    };
    walk(folder);
    return out;
}
