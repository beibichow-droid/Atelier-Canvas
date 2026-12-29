/**
 * 生产历史 SQLite 前端桥：分页查询 / UPSERT / 墓碑。
 * 非 Tauri 环境自动降级（返回 null），由 JSON 持久化兜底。
 */

import { invoke } from '@tauri-apps/api/core';
import { isTeachingMode, isTeachingVisible } from './teachingMode';
import type { HistoryItem } from '../types';
import {
    isGlobalOssUploadEnabled,
    historyItemStorageModeFlags,
} from './globalOssMaterial';
import {
    HISTORY_PROMPT_PREVIEW_MAX,
    isHistoryPromptPreview,
    toHistoryPromptPreview,
} from './historyListLoadPolicy';
import { getHistoryItemSortTime } from './historySort';
import { isTauriEnvironment } from './tauriProxy';

export type HistoryStorageMode = 'local' | 'oss';

export interface HistoryDbPageResult {
    items: HistoryItem[];
    total: number;
    offset: number;
    limit: number;
    hasMore: boolean;
}

interface HistoryDbStatus {
    open: boolean;
    path?: string | null;
    count: number;
}

interface HistoryUpsertItem {
    id: string;
    payload: HistoryItem;
    isLocal: number;
    isOss: number;
    itemType: string;
    status: string;
    sortTs: number;
    modelName?: string;
    promptPreview?: string;
    promptFull?: string;
    sourceNodeId?: string;
    assetId?: string;
}

let openPromise: Promise<boolean> | null = null;
let sqliteReady = false;
/** 已打开的 DB 路径：与 chatSqlite 一致，路径变化时自愈重开，避免切缓存目录后仍读写旧目录 DB */
let openedDbPath: string | undefined;

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

function sortTsOf(item: HistoryItem): number {
    // 与生产历史 / 批量素材一致：可回退解析 ISO time，避免音频仅有 time 时索引落到「此刻」
    const resolved = getHistoryItemSortTime(item);
    if (resolved > 0) return Math.floor(resolved);
    // 无可靠绝对时间（仅 HH:mm:ss / 无 startTime/timestamp）时排到末尾，
    // 与 sortHistoryItemsNewestFirst 把无时间条目靠后一致，避免用 Date.now() 把旧条目顶到最前。
    return 0;
}

export function currentHistoryStorageMode(): HistoryStorageMode {
    return isGlobalOssUploadEnabled() ? 'oss' : 'local';
}

export function toHistoryUpsertItem(item: HistoryItem): HistoryUpsertItem | null {
    const id = String(item.id || '').trim();
    if (!id) return null;
    const flags = historyItemStorageModeFlags(item);
    const prompt = typeof item.prompt === 'string' ? item.prompt : undefined;
    const promptFull =
        prompt && !isHistoryPromptPreview(prompt) ? prompt : undefined;
    const promptPreview =
        toHistoryPromptPreview(prompt) ||
        (prompt ? prompt.slice(0, HISTORY_PROMPT_PREVIEW_MAX) : undefined);
    return {
        id,
        payload: item,
        isLocal: flags.local ? 1 : 0,
        isOss: flags.oss ? 1 : 0,
        itemType: item.type || 'image',
        status: item.status || 'completed',
        sortTs: sortTsOf(item),
        modelName: item.modelName,
        promptPreview,
        promptFull,
        sourceNodeId: item.sourceNodeId ? String(item.sourceNodeId) : undefined,
        assetId: item._assetId ? String(item._assetId) : undefined,
    };
}

/** 生产历史专用子目录（不与 images/videos 等裸放在缓存根） */
export const HISTORY_CACHE_DIR = 'history';

function joinCachePath(root: string, ...parts: string[]): string {
    const normalized = root.replace(/[\\/]+$/, '').replace(/\\/g, '/');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

async function migrateBareHistorySqliteIfNeeded(root: string, nestedDb: string): Promise<void> {
    try {
        const { exists, mkdir, rename } = await import('@tauri-apps/plugin-fs');
        const bareDb = joinCachePath(root, 'history.sqlite');
        if (!(await exists(bareDb))) return;
        // nested 已存在时由 Rust history_db_open 在 count=0 时从根目录旧库恢复
        if (await exists(nestedDb)) return;
        const dir = joinCachePath(root, HISTORY_CACHE_DIR);
        await mkdir(dir, { recursive: true });
        await rename(bareDb, nestedDb);
        for (const suffix of ['-wal', '-shm']) {
            const from = `${bareDb}${suffix}`;
            const to = `${nestedDb}${suffix}`;
            if (await exists(from)) {
                try {
                    await rename(from, to);
                } catch {
                    // ignore sidecar migrate failures
                }
            }
        }
        console.log('[historySqlite] migrated bare history.sqlite → history/');
    } catch (e) {
        console.warn('[historySqlite] migrate bare sqlite skipped:', e);
    }
}

async function resolveDbPath(): Promise<string | undefined> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
        if (root) {
            const nested = joinCachePath(root, HISTORY_CACHE_DIR, 'history.sqlite');
            await migrateBareHistorySqliteIfNeeded(root, nested);
            return nested;
        }
    } catch {
        // ignore
    }
    return undefined;
}

/** 打开（或复用）SQLite；失败返回 false，调用方走 JSON。 */
export async function ensureHistorySqlite(): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = await resolveDbPath();
    // 路径自愈：缓存目录切换后 openedDbPath 与最新 dbPath 不一致时强制重开（对齐 chatSqlite）
    if (sqliteReady && openedDbPath === dbPath) return true;
    if (openedDbPath !== dbPath) {
        sqliteReady = false;
    }
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            const dbPath = await resolveDbPath();
            let status = await invoke<HistoryDbStatus>('history_db_open', {
                dbPath: dbPath ?? null,
            });
            // nested history/history.sqlite 若被误清空，回退打开缓存根旧版 history.sqlite
            if (status?.open && (Number(status.count) || 0) <= 0) {
                try {
                    const { localCacheManager } = await import('../hooks/useCacheDirectory');
                    const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
                    if (root) {
                        const bare = joinCachePath(root, 'history.sqlite');
                        const { exists } = await import('@tauri-apps/plugin-fs');
                        if (bare && (await exists(bare)) && bare !== dbPath) {
                            const bareStatus = await invoke<HistoryDbStatus>('history_db_open', {
                                dbPath: bare,
                            });
                            if (bareStatus?.open && (Number(bareStatus.count) || 0) > 0) {
                                console.warn(
                                    '[historySqlite] nested db empty; using legacy root history.sqlite',
                                    { count: bareStatus.count, path: bare },
                                );
                                status = bareStatus;
                            }
                        }
                    }
                } catch (e) {
                    console.warn('[historySqlite] legacy sqlite fallback failed:', e);
                }
            }
            sqliteReady = Boolean(status?.open);
            openedDbPath = dbPath;
            return sqliteReady;
        } catch (e) {
            console.warn('[historySqlite] open failed:', e);
            sqliteReady = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

/** 强制重新打开 DB（用于切换缓存目录 / 从空 nested 恢复后） */
export function resetHistorySqliteClientState(): void {
    sqliteReady = false;
    openPromise = null;
    openedDbPath = undefined;
}

export async function historySqliteStatus(): Promise<HistoryDbStatus | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        return await invoke<HistoryDbStatus>('history_db_status');
    } catch {
        return null;
    }
}

export async function historySqliteGetMeta(key: string): Promise<string | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        const v = await invoke<string | null>('history_db_get_meta', { key });
        return v ?? null;
    } catch {
        return null;
    }
}

export async function historySqliteSetMeta(key: string, value: string): Promise<void> {
    if (!(await ensureHistorySqlite())) return;
    try {
        await invoke('history_db_set_meta', { key, value });
    } catch (e) {
        console.warn('[historySqlite] set meta failed:', e);
    }
}

const historyWriteListeners = new Set<(items: HistoryItem[]) => void>();
export function subscribeHistorySqliteWrites(listener: (items: HistoryItem[]) => void) {
    historyWriteListeners.add(listener);
    return () => { historyWriteListeners.delete(listener); };
}

export async function historySqliteUpsert(items: HistoryItem[]): Promise<number> {
    if (!items.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    const rows = items
        .map(toHistoryUpsertItem)
        .filter((x): x is HistoryUpsertItem => Boolean(x));
    if (!rows.length) return 0;
    try {
        const count = await invoke<number>('history_db_upsert', { items: rows });
        if (count === rows.length) for (const listener of historyWriteListeners) {
            try { listener(rows.map(row => row.payload)); }
            catch (error) { console.warn('[historySqlite] write listener failed:', error); }
        }
        return count;
    } catch (e) {
        console.warn('[historySqlite] upsert failed:', e);
        return 0;
    }
}

export async function historySqliteQueryPage(options: {
    teachingOnly?: boolean;
    storageMode?: HistoryStorageMode;
    offset?: number;
    limit?: number;
    mediaType?: 'image' | 'video' | 'audio' | '3d' | 'all' | null;
    search?: string | null;
}): Promise<HistoryDbPageResult | null> {
    if (!(await ensureHistorySqlite())) return null;
    const storageMode = options.storageMode ?? currentHistoryStorageMode();
    const offset = Math.max(0, options.offset ?? 0);
    const limit = Math.min(500, Math.max(1, options.limit ?? 200));
    const mediaType =
        options.mediaType && options.mediaType !== 'all' ? options.mediaType : null;
    const search = String(options.search || '').trim() || null;
    try {
        const raw = await invoke<{
            items: HistoryItem[];
            total: number;
            offset: number;
            limit: number;
            hasMore: boolean;
        }>('history_db_query_page', {
            teachingOnly: options.teachingOnly === true,
            storageMode,
            offset,
            limit,
            mediaType,
            search,
        });
        return {
            items: Array.isArray(raw.items) ? (options.teachingOnly ? raw.items.filter(isTeachingVisible) : raw.items) : [],
            total: Number(raw.total) || 0,
            offset: Number(raw.offset) || offset,
            limit: Number(raw.limit) || limit,
            hasMore: Boolean(raw.hasMore),
        };
    } catch (e) {
        console.warn('[historySqlite] query page failed:', e);
        return null;
    }
}

export async function historySqliteGetById(id: string): Promise<HistoryItem | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        const item = await invoke<HistoryItem | null>('history_db_get_by_id', {
            id: String(id || '').trim(),
        });
        return item ?? null;
    } catch {
        return null;
    }
}

export async function historySqliteGetPrompt(id: string): Promise<string | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        const prompt = await invoke<string | null>('history_db_get_prompt', {
            id: String(id || '').trim(),
        });
        return prompt && !isHistoryPromptPreview(prompt) ? prompt : null;
    } catch {
        return null;
    }
}

export async function historySqliteDeleteIds(ids: string[]): Promise<number> {
    const cleaned = [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_delete_ids', { ids: cleaned });
    } catch (e) {
        console.warn('[historySqlite] delete failed:', e);
        return 0;
    }
}

/** 仅写 ID 墓碑（不删行），供 LS→SQL 迁移 */
export async function historySqliteAddDeletedIds(ids: string[]): Promise<number> {
    const cleaned = [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_add_deleted_ids', { ids: cleaned });
    } catch (e) {
        console.warn('[historySqlite] add deleted ids failed:', e);
        return 0;
    }
}

export async function historySqliteRemoveDeletedIds(ids: string[]): Promise<number> {
    const cleaned = [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_remove_deleted_ids', { ids: cleaned });
    } catch (e) {
        console.warn('[historySqlite] remove deleted ids failed:', e);
        return 0;
    }
}

export async function historySqliteRemoveDeletedUrls(urls: string[]): Promise<number> {
    const cleaned = [...new Set(urls.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_remove_deleted_urls', { urls: cleaned });
    } catch (e) {
        console.warn('[historySqlite] remove deleted urls failed:', e);
        return 0;
    }
}

/** 清掉仍存在于 history_items 的误标 ID 墓碑 */
export async function historySqliteReconcileLiveTombstones(): Promise<number> {
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_reconcile_live_tombstones');
    } catch (e) {
        console.warn('[historySqlite] reconcile live tombstones failed:', e);
        return 0;
    }
}

export async function historySqliteListDeletedIds(): Promise<string[] | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        const ids = await invoke<string[]>('history_db_list_deleted_ids');
        return Array.isArray(ids) ? ids.map(String) : [];
    } catch (e) {
        console.warn('[historySqlite] list deleted ids failed:', e);
        return null;
    }
}

export async function historySqliteListDeletedUrls(): Promise<string[] | null> {
    if (!(await ensureHistorySqlite())) return null;
    try {
        const urls = await invoke<string[]>('history_db_list_deleted_urls');
        return Array.isArray(urls) ? urls.map(String) : [];
    } catch (e) {
        console.warn('[historySqlite] list deleted urls failed:', e);
        return null;
    }
}

export async function historySqliteAddDeletedUrls(urls: string[]): Promise<number> {
    const cleaned = [...new Set(urls.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_add_deleted_urls', { urls: cleaned });
    } catch (e) {
        console.warn('[historySqlite] add deleted urls failed:', e);
        return 0;
    }
}

export async function historySqliteUpsertPrompts(
    prompts: Array<{ id: string; promptFull: string }>,
): Promise<number> {
    const rows = prompts
        .map((p) => ({
            id: String(p.id || '').trim(),
            promptFull: String(p.promptFull || '').trim(),
        }))
        .filter((p) => p.id && p.promptFull && !isHistoryPromptPreview(p.promptFull));
    if (!rows.length) return 0;
    if (!(await ensureHistorySqlite())) return 0;
    try {
        return await invoke<number>('history_db_upsert_prompts', { prompts: rows });
    } catch (e) {
        console.warn('[historySqlite] upsert prompts failed:', e);
        return 0;
    }
}

/** 清空当前存储模式下 SQLite 中的全部历史，返回被删 id */
/** Explicit IDs also protect hidden rows when the renderer is newer than the running native host. */
async function deleteTeachingHistory(storageMode: HistoryStorageMode | undefined, failedOnly: boolean): Promise<string[]> {
    const ids: string[] = [];
    let offset = 0;
    for (;;) {
        const page = await historySqliteQueryPage({ storageMode, teachingOnly: true, offset, limit: 500 });
        if (!page) throw new Error('无法读取教学记录，已取消删除。');
        ids.push(...page.items.filter(item => item.teaching === true && (!failedOnly || item.status === 'failed')).map(item => String(item.id)));
        if (!page.hasMore) break;
        offset += page.limit;
    }
    if (ids.length && await historySqliteDeleteIds(ids) !== ids.length) throw new Error('教学记录删除尚未完成，请刷新后重试。');
    return ids;
}

export async function historySqliteClearStorageMode(
    storageMode?: HistoryStorageMode,
): Promise<string[]> {
    if (!(await ensureHistorySqlite())) return [];
    if (isTeachingMode()) return deleteTeachingHistory(storageMode, false);
    try {
        const ids = await invoke<string[]>('history_db_clear_storage_mode', {
            teachingOnly: isTeachingMode(),
            storageMode: storageMode ?? currentHistoryStorageMode(),
        });
        return Array.isArray(ids) ? ids.map(String) : [];
    } catch (e) {
        console.warn('[historySqlite] clear storage mode failed:', e);
        return [];
    }
}

/** 删除当前模式下 status=failed 的条目 */
export async function historySqliteDeleteFailedByMode(
    storageMode?: HistoryStorageMode,
): Promise<string[]> {
    if (!(await ensureHistorySqlite())) return [];
    if (isTeachingMode()) return deleteTeachingHistory(storageMode, true);
    try {
        const ids = await invoke<string[]>('history_db_delete_failed_by_mode', {
            teachingOnly: isTeachingMode(),
            storageMode: storageMode ?? currentHistoryStorageMode(),
        });
        return Array.isArray(ids) ? ids.map(String) : [];
    } catch (e) {
        console.warn('[historySqlite] delete failed by mode failed:', e);
        return [];
    }
}

const JSON_MIGRATED_META = 'json_migrated_v1';
/** 把 JSON 再 UPSERT 一遍以重算 is_local/is_oss（修复云端列表空白 / OSS 音频误进本地） */
const JSON_FLAGS_RESYNC_META = 'json_flags_resync_v3';
/** 提示词旁路 JSON → history_prompts */
export const PROMPTS_SIDECAR_MIGRATED_META = 'prompts_sidecar_migrated_v1';
/** LS 墓碑 → history_deleted_* */
export const TOMBSTONES_LS_MIGRATED_META = 'tombstones_ls_migrated_v1';

/** 首次把 JSON 权威源灌入 SQLite；并做一次标志位重同步 */
export async function migrateHistoryJsonToSqliteIfNeeded(
    loadJson: () => Promise<HistoryItem[]>,
): Promise<boolean> {
    if (!(await ensureHistorySqlite())) return false;
    const migrated = await historySqliteGetMeta(JSON_MIGRATED_META);
    if (migrated !== '1') {
        const status = await historySqliteStatus();
        try {
            // 库已有行时也要从 JSON 合并：此前「有数据就跳过」会漏掉仍在 JSON 里的云端项
            const items = await loadJson();
            if (items.length > 0) {
                const chunk = 200;
                for (let i = 0; i < items.length; i += chunk) {
                    await historySqliteUpsert(items.slice(i, i + chunk));
                }
            }
            await historySqliteSetMeta(JSON_MIGRATED_META, '1');
            await historySqliteSetMeta(JSON_FLAGS_RESYNC_META, '1');
            console.log(
                `[historySqlite] migrated/merged ${items.length} items from JSON` +
                    (status && status.count > 0 ? ' (db already had rows)' : ''),
            );
            return true;
        } catch (e) {
            console.warn('[historySqlite] migrate failed:', e);
            return false;
        }
    }

    // 已迁移过：再跑一次 flags 重算（只一次），把漏标 is_oss 的云端项修回来
    const resynced = await historySqliteGetMeta(JSON_FLAGS_RESYNC_META);
    if (resynced === '1') return true;
    try {
        const items = await loadJson();
        if (items.length > 0) {
            const chunk = 200;
            for (let i = 0; i < items.length; i += chunk) {
                await historySqliteUpsert(items.slice(i, i + chunk));
            }
            console.log(`[historySqlite] resynced storage flags for ${items.length} JSON items`);
        }
        await historySqliteSetMeta(JSON_FLAGS_RESYNC_META, '1');
        return true;
    } catch (e) {
        console.warn('[historySqlite] flags resync failed:', e);
        return true;
    }
}
