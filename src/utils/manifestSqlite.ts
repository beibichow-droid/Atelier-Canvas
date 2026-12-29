/**
 * 本地缓存 manifest SQLite 前端桥：assetId → 路径/元数据。
 * 非 Tauri 环境降级；媒体二进制不进库。
 */

import { invoke } from '@tauri-apps/api/core';
import type { ManifestAsset, ManifestFile } from '../types';
import { isTauriEnvironment } from './tauriProxy';

export const MANIFEST_SQLITE_FILE = 'manifest.sqlite';
const JSON_MIGRATED_META = 'json_migrated_v1';

interface ManifestDbStatus {
    open: boolean;
    path?: string | null;
    assetCount: number;
    deletedCount: number;
    revision: number;
}

interface ManifestAssetRow {
    id: string;
    fileName: string;
    mimeType: string;
    size: number;
    cachedAt: number;
    remoteUrl?: string | null;
    contentHash?: string | null;
    payload: ManifestAsset;
}

interface ManifestSnapshot {
    version: string;
    revision: number;
    createdAt: string;
    updatedAt: string;
    deletedAssetIds: string[];
    assets: ManifestAssetRow[];
}

let openPromise: Promise<boolean> | null = null;
let sqliteReady = false;
let openedDbPath: string | undefined;

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

function joinCachePath(root: string, ...parts: string[]): string {
    const normalized = root.replace(/[\\/]+$/, '').replace(/\\/g, '/');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

function resolveDbPathFromRoot(cacheRoot?: string | null): string | undefined {
    const root = String(cacheRoot || '').trim();
    if (!root) return undefined;
    return joinCachePath(root, MANIFEST_SQLITE_FILE);
}

/**
 * 拒绝把内联载荷（data:/blob:）当作 remoteUrl 存进 manifest。
 * 历史污染会把整张 base64 图片写进 payload（曾把 manifest.sqlite 撑到 68MB，
 * 每次启动全量快照都要跨 IPC 搬 22MB JSON）。展示链路只走磁盘文件，remoteUrl
 * 仅用于去重/溯源，data:/blob: 既不可复用也不该持久化，一律丢弃。
 */
export function sanitizeManifestRemoteUrl(url: unknown): string | undefined {
    if (typeof url !== 'string') return undefined;
    const u = url.trim();
    if (!u) return undefined;
    if (/^data:/i.test(u) || /^blob:/i.test(u)) return undefined;
    return u;
}

function toAssetRow(id: string, asset: ManifestAsset): ManifestAssetRow | null {
    const aid = String(id || '').trim();
    const fileName = String(asset?.fileName || '').trim();
    if (!aid || !fileName) return null;
    return {
        id: aid,
        fileName,
        mimeType: String(asset.mimeType || ''),
        size: Number(asset.size) || 0,
        cachedAt: Number(asset.cachedAt) || 0,
        remoteUrl: sanitizeManifestRemoteUrl(asset.remoteUrl) || null,
        contentHash: asset.contentHash || null,
        payload: asset,
    };
}

function snapshotToManifest(snap: ManifestSnapshot): ManifestFile {
    const assets: Record<string, ManifestAsset> = {};
    for (const row of snap.assets || []) {
        const id = String(row.id || '').trim();
        if (!id) continue;
        const fromPayload =
            row.payload && typeof row.payload === 'object' ? row.payload : null;
        assets[id] = {
            fileName: fromPayload?.fileName || row.fileName,
            mimeType: fromPayload?.mimeType || row.mimeType || '',
            size: Number(fromPayload?.size ?? row.size) || 0,
            cachedAt: Number(fromPayload?.cachedAt ?? row.cachedAt) || 0,
            remoteUrl: fromPayload?.remoteUrl ?? row.remoteUrl ?? undefined,
            contentHash: fromPayload?.contentHash ?? row.contentHash ?? undefined,
            temporaryOssRestore: fromPayload?.temporaryOssRestore,
        };
    }
    return {
        version: snap.version || '1.0',
        revision: Number(snap.revision) || 0,
        createdAt: snap.createdAt || new Date().toISOString(),
        updatedAt: snap.updatedAt || new Date().toISOString(),
        deletedAssetIds: Array.isArray(snap.deletedAssetIds)
            ? snap.deletedAssetIds.map(String)
            : [],
        assets,
    };
}

function manifestToSnapshot(manifest: ManifestFile): ManifestSnapshot {
    const assets: ManifestAssetRow[] = [];
    for (const [id, asset] of Object.entries(manifest.assets || {})) {
        const row = toAssetRow(id, asset);
        if (row) assets.push(row);
    }
    return {
        version: manifest.version || '1.0',
        revision: Number(manifest.revision) || 0,
        createdAt: manifest.createdAt || new Date().toISOString(),
        updatedAt: manifest.updatedAt || new Date().toISOString(),
        deletedAssetIds: Array.isArray(manifest.deletedAssetIds)
            ? manifest.deletedAssetIds.map(String)
            : [],
        assets,
    };
}

/** @param cacheRoot 缓存根目录；传入可避免与 useCacheDirectory 循环依赖 */
export async function ensureManifestSqlite(cacheRoot?: string | null): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = resolveDbPathFromRoot(cacheRoot);
    if (sqliteReady && openedDbPath === dbPath) return true;
    if (openedDbPath !== dbPath) {
        sqliteReady = false;
    }
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            const status = await invoke<ManifestDbStatus>('manifest_db_open', {
                dbPath: dbPath ?? null,
            });
            sqliteReady = Boolean(status?.open);
            openedDbPath = dbPath;
            return sqliteReady;
        } catch (e) {
            console.warn('[manifestSqlite] open failed:', e);
            sqliteReady = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

export function resetManifestSqliteClientState(): void {
    sqliteReady = false;
    openPromise = null;
    openedDbPath = undefined;
}

export async function manifestSqliteStatus(
    cacheRoot?: string | null,
): Promise<ManifestDbStatus | null> {
    if (!(await ensureManifestSqlite(cacheRoot))) return null;
    try {
        return await invoke<ManifestDbStatus>('manifest_db_status');
    } catch {
        return null;
    }
}

export async function manifestSqliteGetMeta(
    key: string,
    cacheRoot?: string | null,
): Promise<string | null> {
    if (!(await ensureManifestSqlite(cacheRoot))) return null;
    try {
        return (await invoke<string | null>('manifest_db_get_meta', { key })) ?? null;
    } catch {
        return null;
    }
}

export async function manifestSqliteSetMeta(
    key: string,
    value: string,
    cacheRoot?: string | null,
): Promise<void> {
    if (!(await ensureManifestSqlite(cacheRoot))) return;
    try {
        await invoke('manifest_db_set_meta', { key, value });
    } catch (e) {
        console.warn('[manifestSqlite] set meta failed:', e);
    }
}

export async function manifestSqliteLoadManifest(
    cacheRoot?: string | null,
): Promise<ManifestFile | null> {
    if (!(await ensureManifestSqlite(cacheRoot))) return null;
    try {
        const snap = await invoke<ManifestSnapshot>('manifest_db_load_snapshot');
        if (!snap) return null;
        const file = snapshotToManifest(snap);
        if (Object.keys(file.assets).length === 0 && (Number(snap.revision) || 0) <= 0) {
            return null;
        }
        return file;
    } catch (e) {
        console.warn('[manifestSqlite] load failed:', e);
        return null;
    }
}

export async function manifestSqliteApplyManifest(
    manifest: ManifestFile,
    cacheRoot?: string | null,
): Promise<number> {
    if (!(await ensureManifestSqlite(cacheRoot))) return 0;
    try {
        return await invoke<number>('manifest_db_apply_snapshot', {
            snapshot: manifestToSnapshot(manifest),
        });
    } catch (e) {
        console.warn('[manifestSqlite] apply snapshot failed:', e);
        return 0;
    }
}

export async function manifestSqliteUpsertAssets(
    entries: Array<{ id: string; asset: ManifestAsset }>,
    cacheRoot?: string | null,
): Promise<number> {
    const rows = entries
        .map((e) => toAssetRow(e.id, e.asset))
        .filter((x): x is ManifestAssetRow => Boolean(x));
    if (!rows.length) return 0;
    if (!(await ensureManifestSqlite(cacheRoot))) return 0;
    try {
        return await invoke<number>('manifest_db_upsert_assets', { assets: rows });
    } catch (e) {
        console.warn('[manifestSqlite] upsert failed:', e);
        return 0;
    }
}

export async function manifestSqliteDeleteIds(
    ids: string[],
    cacheRoot?: string | null,
): Promise<number> {
    const cleaned = [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureManifestSqlite(cacheRoot))) return 0;
    try {
        return await invoke<number>('manifest_db_delete_ids', { ids: cleaned });
    } catch (e) {
        console.warn('[manifestSqlite] delete failed:', e);
        return 0;
    }
}

/** JSON → SQLite 一次性迁移；之后 flush 双写保持对齐 */
export async function migrateManifestJsonToSqliteIfNeeded(
    loadJson: () => Promise<ManifestFile | null>,
    cacheRoot?: string | null,
): Promise<boolean> {
    if (!(await ensureManifestSqlite(cacheRoot))) return false;
    const migrated = await manifestSqliteGetMeta(JSON_MIGRATED_META, cacheRoot);
    const status = await manifestSqliteStatus(cacheRoot);
    const dbHasRows = Boolean(status && (Number(status.assetCount) || 0) > 0);
    if (migrated === '1' && dbHasRows) return true;
    try {
        const json = await loadJson();
        const jsonCount = json ? Object.keys(json.assets || {}).length : 0;
        if (json && jsonCount > 0 && (!dbHasRows || migrated !== '1')) {
            // 库空或未迁：以 JSON 灌入；库已有行且未标迁移时合并 upsert（不 wipe）
            if (!dbHasRows) {
                await manifestSqliteApplyManifest(json, cacheRoot);
            } else {
                const entries = Object.entries(json.assets || {}).map(([id, asset]) => ({
                    id,
                    asset,
                }));
                const chunk = 200;
                for (let i = 0; i < entries.length; i += chunk) {
                    await manifestSqliteUpsertAssets(entries.slice(i, i + chunk), cacheRoot);
                }
                if (json.deletedAssetIds?.length) {
                    await manifestSqliteDeleteIds(json.deletedAssetIds, cacheRoot);
                }
            }
            console.log(
                `[manifestSqlite] migrated/merged ${jsonCount} assets from JSON` +
                    (dbHasRows ? ' (db already had rows)' : ''),
            );
        }
        await manifestSqliteSetMeta(JSON_MIGRATED_META, '1', cacheRoot);
        return true;
    } catch (e) {
        console.warn('[manifestSqlite] migrate failed:', e);
        return false;
    }
}
