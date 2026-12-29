/**
 * OSS 索引 SQLite：上传去重 + 素材库路径索引。
 * 调用方传入 cacheRoot，避免与 useCacheDirectory 循环依赖。
 */

import { invoke } from '@tauri-apps/api/core';
import { isTauriEnvironment } from './tauriProxy';

export const OSS_INDEX_CACHE_DIR = 'oss_index';
export const OSS_INDEX_SQLITE_FILE = 'oss_index.sqlite';

export type MaterialOssIndexKind = 'global' | 'backup';

export interface OssDedupEntry {
    fingerprint: string;
    remoteUrl: string;
    displayUrl: string;
    mediaType?: string | null;
    imageWidth?: number | null;
    imageHeight?: number | null;
    updatedAt: number;
    payload?: Record<string, unknown> | null;
}

export interface MaterialOssEntry {
    pathKey: string;
    remoteUrl: string;
    displayUrl?: string | null;
    updatedAt: number;
    payload?: Record<string, unknown> | null;
}

interface OssIndexDbStatus {
    open: boolean;
    path?: string | null;
    dedupCount: number;
    materialCount: number;
}

let openPromise: Promise<boolean> | null = null;
let sqliteReady = false;
let openedDbPath: string | undefined;
let migrateOnce: Promise<boolean> | null = null;
let migrateForPath: string | undefined;

const DEDUP_MIGRATED_META = 'dedup_ls_migrated_v1';
const MATERIAL_GLOBAL_MIGRATED_META = 'material_global_ls_migrated_v1';
const MATERIAL_BACKUP_MIGRATED_META = 'material_backup_ls_migrated_v1';

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

function joinCachePath(root: string, ...parts: string[]): string {
    const normalized = root.replace(/[\\/]+$/, '').replace(/\\/g, '/');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

function resolveDbPath(cacheRoot?: string | null): string | undefined {
    const root = String(cacheRoot || '').trim();
    if (!root) return undefined;
    return joinCachePath(root, OSS_INDEX_CACHE_DIR, OSS_INDEX_SQLITE_FILE);
}

export async function ensureOssIndexSqlite(cacheRoot?: string | null): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = resolveDbPath(cacheRoot);
    if (sqliteReady && openedDbPath === dbPath) return true;
    if (openedDbPath !== dbPath) sqliteReady = false;
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            const status = await invoke<OssIndexDbStatus>('oss_index_db_open', {
                dbPath: dbPath ?? null,
            });
            sqliteReady = Boolean(status?.open);
            openedDbPath = dbPath;
            return sqliteReady;
        } catch (e) {
            console.warn('[ossIndexSqlite] open failed:', e);
            sqliteReady = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

export function resetOssIndexSqliteClientState(): void {
    sqliteReady = false;
    openPromise = null;
    openedDbPath = undefined;
    migrateOnce = null;
    migrateForPath = undefined;
}

async function getMeta(key: string, cacheRoot?: string | null): Promise<string | null> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return null;
    try {
        return (await invoke<string | null>('oss_index_db_get_meta', { key })) ?? null;
    } catch {
        return null;
    }
}

async function setMeta(key: string, value: string, cacheRoot?: string | null): Promise<void> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return;
    try {
        await invoke('oss_index_db_set_meta', { key, value });
    } catch (e) {
        console.warn('[ossIndexSqlite] set meta failed:', e);
    }
}

export async function ossIndexDedupUpsert(
    scope: string,
    entries: OssDedupEntry[],
    cacheRoot?: string | null,
): Promise<number> {
    if (!entries.length) return 0;
    if (!(await ensureOssIndexSqlite(cacheRoot))) return 0;
    try {
        return await invoke<number>('oss_index_db_dedup_upsert', { scope, entries });
    } catch (e) {
        console.warn('[ossIndexSqlite] dedup upsert failed:', e);
        return 0;
    }
}

export async function ossIndexDedupGet(
    scope: string,
    fingerprint: string,
    cacheRoot?: string | null,
): Promise<OssDedupEntry | null> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return null;
    try {
        return (
            (await invoke<OssDedupEntry | null>('oss_index_db_dedup_get', {
                scope,
                fingerprint,
            })) ?? null
        );
    } catch {
        return null;
    }
}

export async function ossIndexDedupLoadScope(
    scope: string,
    cacheRoot?: string | null,
): Promise<OssDedupEntry[]> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return [];
    try {
        const rows = await invoke<OssDedupEntry[]>('oss_index_db_dedup_load_scope', { scope });
        return Array.isArray(rows) ? rows : [];
    } catch {
        return [];
    }
}

export async function ossIndexMaterialUpsert(
    kind: MaterialOssIndexKind,
    entries: MaterialOssEntry[],
    cacheRoot?: string | null,
): Promise<number> {
    if (!entries.length) return 0;
    if (!(await ensureOssIndexSqlite(cacheRoot))) return 0;
    try {
        return await invoke<number>('oss_index_db_material_upsert', { kind, entries });
    } catch (e) {
        console.warn('[ossIndexSqlite] material upsert failed:', e);
        return 0;
    }
}

export async function ossIndexMaterialGet(
    kind: MaterialOssIndexKind,
    pathKey: string,
    cacheRoot?: string | null,
): Promise<MaterialOssEntry | null> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return null;
    try {
        return (
            (await invoke<MaterialOssEntry | null>('oss_index_db_material_get', {
                kind,
                pathKey,
            })) ?? null
        );
    } catch {
        return null;
    }
}

export async function ossIndexMaterialLoadKind(
    kind: MaterialOssIndexKind,
    cacheRoot?: string | null,
): Promise<MaterialOssEntry[]> {
    if (!(await ensureOssIndexSqlite(cacheRoot))) return [];
    try {
        const rows = await invoke<MaterialOssEntry[]>('oss_index_db_material_load_kind', {
            kind,
        });
        return Array.isArray(rows) ? rows : [];
    } catch {
        return [];
    }
}

function parseLsJsonObject(raw: string | null): Record<string, unknown> | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
}

/** 一次性把 LS / 磁盘镜像灌入 SQLite */
export async function ensureOssIndexMigrated(options: {
    cacheRoot?: string | null;
    dedupScope?: string;
    loadDedupLs?: () => string | null;
    loadMaterialGlobalLs?: () => string | null;
    loadMaterialBackupLs?: () => string | null;
}): Promise<boolean> {
    const cacheRoot = options.cacheRoot;
    const path = resolveDbPath(cacheRoot) || '';
    if (migrateForPath !== path) {
        migrateOnce = null;
        migrateForPath = path;
        if (openedDbPath !== path) {
            sqliteReady = false;
            openPromise = null;
            openedDbPath = undefined;
        }
    }
    if (!(await ensureOssIndexSqlite(cacheRoot))) return false;
    if (!migrateOnce) {
        migrateOnce = (async () => {
            // 1) upload dedup
            if ((await getMeta(DEDUP_MIGRATED_META, cacheRoot)) !== '1') {
                const scope = String(options.dedupScope || '').trim();
                const raw = options.loadDedupLs?.() ?? null;
                const parsed = parseLsJsonObject(raw) as {
                    version?: number;
                    scope?: string;
                    entries?: Record<string, Record<string, unknown>>;
                } | null;
                if (parsed?.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
                    const useScope = String(parsed.scope || scope || '').trim();
                    if (useScope) {
                        const entries: OssDedupEntry[] = Object.entries(parsed.entries).map(
                            ([fp, e]) => ({
                                fingerprint: fp,
                                remoteUrl: String(e.remoteUrl || ''),
                                displayUrl: String(e.displayUrl || ''),
                                mediaType: e.mediaType != null ? String(e.mediaType) : null,
                                imageWidth:
                                    typeof e.imageWidth === 'number' ? e.imageWidth : null,
                                imageHeight:
                                    typeof e.imageHeight === 'number' ? e.imageHeight : null,
                                updatedAt:
                                    typeof e.updatedAt === 'number' ? e.updatedAt : Date.now(),
                                payload: e as Record<string, unknown>,
                            }),
                        );
                        const chunk = 200;
                        for (let i = 0; i < entries.length; i += chunk) {
                            await ossIndexDedupUpsert(
                                useScope,
                                entries.slice(i, i + chunk),
                                cacheRoot,
                            );
                        }
                        console.log(
                            `[ossIndexSqlite] migrated ${entries.length} dedup entries (scope=${useScope})`,
                        );
                    }
                }
                await setMeta(DEDUP_MIGRATED_META, '1', cacheRoot);
            }

            // 2) material global
            if ((await getMeta(MATERIAL_GLOBAL_MIGRATED_META, cacheRoot)) !== '1') {
                const map = parseLsJsonObject(options.loadMaterialGlobalLs?.() ?? null);
                if (map) {
                    const entries: MaterialOssEntry[] = Object.entries(map).map(([pathKey, v]) => {
                        const e = (v || {}) as Record<string, unknown>;
                        return {
                            pathKey,
                            remoteUrl: String(e.remoteUrl || ''),
                            displayUrl: e.displayUrl != null ? String(e.displayUrl) : null,
                            updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : Date.now(),
                            payload: e,
                        };
                    });
                    const chunk = 200;
                    for (let i = 0; i < entries.length; i += chunk) {
                        await ossIndexMaterialUpsert(
                            'global',
                            entries.slice(i, i + chunk),
                            cacheRoot,
                        );
                    }
                    console.log(`[ossIndexSqlite] migrated ${entries.length} material global entries`);
                }
                await setMeta(MATERIAL_GLOBAL_MIGRATED_META, '1', cacheRoot);
            }

            // 3) material backup
            if ((await getMeta(MATERIAL_BACKUP_MIGRATED_META, cacheRoot)) !== '1') {
                const map = parseLsJsonObject(options.loadMaterialBackupLs?.() ?? null);
                if (map) {
                    const entries: MaterialOssEntry[] = Object.entries(map).map(([pathKey, v]) => {
                        const e = (v || {}) as Record<string, unknown>;
                        return {
                            pathKey,
                            remoteUrl: String(e.remoteUrl || ''),
                            displayUrl: e.displayUrl != null ? String(e.displayUrl) : null,
                            updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : Date.now(),
                            payload: e,
                        };
                    });
                    const chunk = 200;
                    for (let i = 0; i < entries.length; i += chunk) {
                        await ossIndexMaterialUpsert(
                            'backup',
                            entries.slice(i, i + chunk),
                            cacheRoot,
                        );
                    }
                    console.log(`[ossIndexSqlite] migrated ${entries.length} material backup entries`);
                }
                await setMeta(MATERIAL_BACKUP_MIGRATED_META, '1', cacheRoot);
            }

            return true;
        })().catch((e) => {
            console.warn('[ossIndexSqlite] migrate failed:', e);
            return false;
        });
    }
    return migrateOnce;
}
