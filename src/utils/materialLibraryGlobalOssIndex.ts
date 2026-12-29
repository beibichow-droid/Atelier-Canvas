/**
 * 素材库「全局 canvas-materials」路径 → OSS URL 索引。
 * 权威：oss_index.sqlite (kind=global)；有缓存根时热路径不再写 LS。
 */
import {
    ensureOssIndexMigrated,
    ossIndexMaterialLoadKind,
    ossIndexMaterialUpsert,
} from './ossIndexSqlite';
import { normalizeMaterialAssetPathKey } from './materialLibraryBackupOssIndex';

export const MATERIAL_LIB_GLOBAL_OSS_INDEX_KEY = 'qiaodoumayi_material_lib_global_oss_index';

export type MaterialLibOssIndexEntry = {
    remoteUrl: string;
    displayUrl: string;
    updatedAt: number;
};

let memoryIndex: Record<string, MaterialLibOssIndexEntry> | null = null;
let hydratePromise: Promise<void> | null = null;

function loadFromLs(): Record<string, MaterialLibOssIndexEntry> {
    try {
        const raw = localStorage.getItem(MATERIAL_LIB_GLOBAL_OSS_INDEX_KEY);
        if (!raw) return {};
        return JSON.parse(raw) as Record<string, MaterialLibOssIndexEntry>;
    } catch {
        return {};
    }
}

function saveToLs(all: Record<string, MaterialLibOssIndexEntry>): void {
    try {
        localStorage.setItem(MATERIAL_LIB_GLOBAL_OSS_INDEX_KEY, JSON.stringify(all));
    } catch (e) {
        console.warn('[materialLibraryGlobalOssIndex] LS 写入失败:', e);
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

function loadIndex(): Record<string, MaterialLibOssIndexEntry> {
    if (memoryIndex) return memoryIndex;
    memoryIndex = loadFromLs();
    return memoryIndex;
}

export async function hydrateMaterialGlobalOssIndexFromSqlite(): Promise<void> {
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
        const cacheRoot = await resolveCacheRoot();
        await ensureOssIndexMigrated({
            cacheRoot,
            loadMaterialGlobalLs: () => {
                try {
                    return localStorage.getItem(MATERIAL_LIB_GLOBAL_OSS_INDEX_KEY);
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
            loadDedupLs: () => {
                try {
                    return localStorage.getItem('qiaodoumayi_global_oss_upload_dedup_v1');
                } catch {
                    return null;
                }
            },
        });
        const rows = await ossIndexMaterialLoadKind('global', cacheRoot);
        if (rows.length > 0) {
            const next: Record<string, MaterialLibOssIndexEntry> = {};
            for (const row of rows) {
                if (!row.pathKey || !row.remoteUrl) continue;
                next[row.pathKey] = {
                    remoteUrl: row.remoteUrl,
                    displayUrl: String(row.displayUrl || row.remoteUrl),
                    updatedAt: row.updatedAt || Date.now(),
                };
            }
            memoryIndex = next;
            // SQL 权威：hydrate 不再回写整表 LS
        } else if (!memoryIndex) {
            memoryIndex = loadFromLs();
        }
    })()
        .catch((e) => console.warn('[materialLibraryGlobalOssIndex] hydrate failed:', e))
        .finally(() => {
            hydratePromise = null;
        });
    return hydratePromise;
}

export function getMaterialLibOssIndexEntry(assetPath: string): MaterialLibOssIndexEntry | null {
    const all = loadIndex();
    const direct = all[assetPath];
    if (direct?.remoteUrl) return direct;
    const norm = normalizeMaterialAssetPathKey(assetPath);
    for (const [k, v] of Object.entries(all)) {
        if (normalizeMaterialAssetPathKey(k) === norm && v?.remoteUrl) return v;
    }
    return null;
}

export function saveMaterialLibOssIndexEntry(
    assetPath: string,
    entry: MaterialLibOssIndexEntry,
): void {
    if (!assetPath || !entry?.remoteUrl) return;
    const key = normalizeMaterialAssetPathKey(assetPath);
    const next = {
        ...loadIndex(),
        [key]: {
            remoteUrl: entry.remoteUrl,
            displayUrl: entry.displayUrl || entry.remoteUrl,
            updatedAt: entry.updatedAt || Date.now(),
        },
    };
    memoryIndex = next;
    void (async () => {
        const cacheRoot = await resolveCacheRoot();
        if (cacheRoot) {
            try {
                await ossIndexMaterialUpsert(
                    'global',
                    [
                        {
                            pathKey: key,
                            remoteUrl: next[key].remoteUrl,
                            displayUrl: next[key].displayUrl,
                            updatedAt: next[key].updatedAt,
                        },
                    ],
                    cacheRoot,
                );
                return;
            } catch (e) {
                console.warn('[materialLibraryGlobalOssIndex] SQL upsert failed, fallback LS:', e);
            }
        }
        saveToLs(next);
    })();
}
