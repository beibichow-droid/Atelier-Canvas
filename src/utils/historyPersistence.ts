/**
 * 生成历史持久化：SQLite 权威（history.sqlite）。
 * JSON / localStorage 仅在 SQL 不可用时降级双写；墓碑迁移完成后也不再写 LS。
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';
import { isTeachingMode, isTeachingVisible } from './teachingMode';
import { recordCreatorHistory } from './creatorStatsStore';
import type { HistoryItem } from '../types';
import { isDiskLsMarker, isDiskStorageReady, setDiskMirroredValue } from './cacheDirLocalStorage';
import { isGlobalOssUploadEnabled, isHistoryGlobalOssDisplay, isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import {
    expandAtTagsAsHistoryImages,
    HISTORY_PAGE_SIZE,
    isHistoryPromptPreview,
    preferFullHistoryPrompt,
} from './historyListLoadPolicy';
import {
    lookupHistoryPromptSidecar,
    migrateHistoryPromptSidecarToSqliteIfNeeded,
    upsertHistoryPromptsToSidecar,
} from './historyPromptSidecar';
import {
    currentHistoryStorageMode,
    ensureHistorySqlite,
    historySqliteAddDeletedIds,
    historySqliteAddDeletedUrls,
    historySqliteClearStorageMode,
    historySqliteDeleteFailedByMode,
    historySqliteDeleteIds,
    historySqliteGetById,
    historySqliteGetMeta,
    historySqliteGetPrompt,
    historySqliteListDeletedIds,
    historySqliteListDeletedUrls,
    historySqliteQueryPage,
    historySqliteReconcileLiveTombstones,
    historySqliteRemoveDeletedIds,
    historySqliteRemoveDeletedUrls,
    historySqliteSetMeta,
    historySqliteStatus,
    historySqliteUpsert,
    migrateHistoryJsonToSqliteIfNeeded,
    resetHistorySqliteClientState,
    TOMBSTONES_LS_MIGRATED_META,
    type HistoryDbPageResult,
    type HistoryStorageMode,
} from './historySqlite';
import { sortHistoryItemsNewestFirst } from './historySort';
import { healStaleGeneratingHistoryItem, historyItemHasDisplayableResult } from './historyTaskLifecycle';

export type { HistoryDbPageResult, HistoryStorageMode };
export { HISTORY_PAGE_SIZE };

/** 清空当前本地/OSS 模式下 SQLite 全量历史，并写墓碑；返回被删 id */
export async function clearHistoryStorageMode(
    storageMode?: HistoryStorageMode,
): Promise<string[]> {
    const mode = storageMode ?? currentHistoryStorageMode();
    await ensureHistorySqliteMigrated();
    const ids = await historySqliteClearStorageMode(mode);
    if (ids.length > 0) {
        addDeletedHistoryIds(ids);
    }
    return ids;
}

/** 删除当前模式下 SQLite 中 failed 条目；返回被删 id */
export async function deleteFailedHistoryByStorageMode(
    storageMode?: HistoryStorageMode,
): Promise<string[]> {
    const mode = storageMode ?? currentHistoryStorageMode();
    await ensureHistorySqliteMigrated();
    const ids = await historySqliteDeleteFailedByMode(mode);
    if (ids.length > 0) {
        addDeletedHistoryIds(ids);
    }
    return ids;
}

/** 可选：从画布节点取回完整提示词（磁盘曾被冷索引截断覆盖时的回退） */
let historyNodePromptLookup: ((sourceNodeId: string) => string | undefined) | null = null;
/** 可选：用 160 字预览前缀在画布节点里找回全文（无 sourceNodeId / 源节点已改 id 时） */
let historyPromptByPreviewLookup: ((preview: string) => string | undefined) | null = null;

export function registerHistoryNodePromptLookup(
    lookup: ((sourceNodeId: string) => string | undefined) | null,
): void {
    historyNodePromptLookup = lookup;
}

export function registerHistoryPromptByPreviewLookup(
    lookup: ((preview: string) => string | undefined) | null,
): void {
    historyPromptByPreviewLookup = lookup;
}

function parseHistoryItemsJson(raw: string | null | undefined): HistoryItem[] {
    if (!raw || isDiskLsMarker(raw)) return [];
    try {
        const parsed = JSON.parse(raw) as HistoryItem[];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function readHistoryFromLocalStorageSync(): HistoryItem[] {
    try {
        return parseHistoryItemsJson(localStorage.getItem(STORAGE_KEYS.HISTORY));
    } catch {
        return [];
    }
}

/**
 * 冷 key（qiaodoumayi_history）下 sync getItem 恒为 null，真源在缓存目录 localStorage/*.json。
 * 持久化合并 / 按需取全文必须走这条异步读，否则关面板冷索引会整表覆盖磁盘正文。
 */
async function readHistoryFromDiskLocalStorageFile(): Promise<HistoryItem[]> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (!localCacheManager.isAvailable()) return [];
        const raw = await localCacheManager.readDiskLocalStorageEntry(STORAGE_KEYS.HISTORY);
        return parseHistoryItemsJson(raw);
    } catch {
        return [];
    }
}

/** 合并浏览器 LS + 磁盘 LS 文件 + history.json，供持久化前「existing」与全量加载共用 */
async function loadExistingHistoryAuthority(): Promise<HistoryItem[]> {
    let merged = readHistoryFromLocalStorageSync();
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (localCacheManager.isAvailable()) {
            const fromDiskLs = await readHistoryFromDiskLocalStorageFile();
            if (fromDiskLs.length > 0) {
                merged = mergeHistoryLists(merged, fromDiskLs);
            }
            const fromHistJson = await localCacheManager.loadHistory();
            if (fromHistJson && fromHistJson.length > 0) {
                merged = mergeHistoryLists(merged, fromHistJson);
            }
        }
    } catch {
        // ignore
    }
    return merged;
}

/** 按 taskId 从磁盘权威源取历史项（未经 sanitize，保留落盘 OSS 字段） */
export async function lookupHistoryItemByIdFromAuthority(
    taskId: string
): Promise<HistoryItem | null> {
    const id = String(taskId || '').trim();
    if (!id) return null;
    try {
        const fromSqlite = await historySqliteGetById(id);
        if (fromSqlite) return fromSqlite;
    } catch {
        // fall through
    }
    const all = await loadExistingHistoryAuthority();
    return all.find((h) => String(h.id) === id) ?? null;
}

function resolvePromptFromCanvasNodes(item: {
    prompt?: string;
    sourceNodeId?: string;
}): string | undefined {
    const sourceNodeId = item.sourceNodeId ? String(item.sourceNodeId) : '';
    if (sourceNodeId && historyNodePromptLookup) {
        try {
            const fromNode = historyNodePromptLookup(sourceNodeId);
            if (fromNode && String(fromNode).trim() && !isHistoryPromptPreview(fromNode)) {
                // 节点多为 @1，历史展开为 图片1；复制时统一成可读展开态
                return expandAtTagsAsHistoryImages(String(fromNode));
            }
        } catch {
            // ignore
        }
    }
    const preview = typeof item.prompt === 'string' ? item.prompt : '';
    if (preview && isHistoryPromptPreview(preview) && historyPromptByPreviewLookup) {
        try {
            const fromPreview = historyPromptByPreviewLookup(preview);
            if (fromPreview && String(fromPreview).trim() && !isHistoryPromptPreview(fromPreview)) {
                return String(fromPreview);
            }
        } catch {
            // ignore
        }
    }
    return undefined;
}

/** 冷索引写回时：用磁盘已有全文提示词 / 媒体 URL 补齐，避免 160 字预览覆盖正文 */
function mergeItemPreservingDiskRichness(
    incoming: HistoryItem,
    existing: HistoryItem | undefined,
): HistoryItem {
    if (!existing) return incoming;
    const prompt = preferFullHistoryPrompt(incoming.prompt, existing.prompt);
    const pickUrl = (next: string | undefined, prev: string | undefined) =>
        next && String(next).trim() ? next : prev;
    return {
        ...existing,
        ...incoming,
        prompt,
        url: pickUrl(incoming.url, existing.url) || '',
        originalUrl: pickUrl(incoming.originalUrl, existing.originalUrl),
        thumbnailUrl: pickUrl(incoming.thumbnailUrl, existing.thumbnailUrl),
        audioUrl: pickUrl(incoming.audioUrl, existing.audioUrl),
        videoPosterUrl: pickUrl(incoming.videoPosterUrl, existing.videoPosterUrl),
        localCacheUrl: pickUrl(incoming.localCacheUrl, existing.localCacheUrl),
        mjOriginalUrl: pickUrl(incoming.mjOriginalUrl, existing.mjOriginalUrl),
        mjImages:
            incoming.mjImages && incoming.mjImages.length > 0
                ? incoming.mjImages
                : existing.mjImages,
        mjThumbnails:
            incoming.mjThumbnails && incoming.mjThumbnails.length > 0
                ? incoming.mjThumbnails
                : existing.mjThumbnails,
        _mjAssetIds:
            Array.isArray(incoming._mjAssetIds) && incoming._mjAssetIds.length > 0
                ? incoming._mjAssetIds
                : existing._mjAssetIds,
        _assetId: incoming._assetId || existing._assetId,
        _audioAssetId: incoming._audioAssetId || existing._audioAssetId,
        _thumbnailAssetId: incoming._thumbnailAssetId || existing._thumbnailAssetId,
        _ossRemoteUrl: (() => {
            const next = String(incoming._ossRemoteUrl || '').trim();
            const prev = String(existing._ossRemoteUrl || '').trim();
            const nextBare =
                next &&
                !/\/thumbnails\//i.test(next) &&
                !/-list\.webp(?:$|\?)/i.test(next)
                    ? next
                    : '';
            const prevBare =
                prev &&
                !/\/thumbnails\//i.test(prev) &&
                !/-list\.webp(?:$|\?)/i.test(prev)
                    ? prev
                    : '';
            return nextBare || prevBare || next || prev || undefined;
        })(),
        _ossThumbnailUrl: incoming._ossThumbnailUrl || existing._ossThumbnailUrl,
        sourceNodeId: incoming.sourceNodeId || existing.sourceNodeId,
        remoteTaskId: incoming.remoteTaskId || existing.remoteTaskId,
        falModelPath: incoming.falModelPath || existing.falModelPath,
        apiConfig: incoming.apiConfig || existing.apiConfig,
    };
}

/**
 * 持久化前合并：内存冷索引（截断 prompt / 空 url / 仅 80 条）不得抹掉磁盘全文与其余条目。
 */
export function mergeHistoryForPersist(
    incoming: HistoryItem[],
    existing: HistoryItem[],
): HistoryItem[] {
    const existingById = new Map(existing.map((h) => [String(h.id), h]));
    const incomingIds = new Set(incoming.map((h) => String(h.id)));
    const merged = incoming.map((h) =>
        mergeItemPreservingDiskRichness(h, existingById.get(String(h.id))),
    );
    for (const old of existing) {
        if (!incomingIds.has(String(old.id))) {
            merged.push(old);
        }
    }
    return sortHistoryItemsNewestFirst(filterDeletedHistoryItems(merged));
}

/** 按 taskId 从旁路 / SQLite / localStorage / 磁盘 LS / history.json 取完整提示词（不灌入 React 列表） */
export async function lookupHistoryPromptById(taskId: string): Promise<string | null> {
    const id = String(taskId || '').trim();
    if (!id) return null;

    let best = '';
    const consider = (prompt: string | undefined) => {
        const next = preferFullHistoryPrompt(prompt, best);
        if (next) best = next;
    };

    try {
        const fromSqlite = await historySqliteGetPrompt(id);
        if (fromSqlite) consider(fromSqlite);
    } catch {
        // ignore
    }

    try {
        const fromSidecar = await lookupHistoryPromptSidecar(id);
        if (fromSidecar) consider(fromSidecar);
    } catch {
        // ignore
    }

    if (best && !isHistoryPromptPreview(best)) return best;

    for (const h of await loadExistingHistoryAuthority()) {
        if (String(h.id) === id) consider(h.prompt);
    }

    if (best && !isHistoryPromptPreview(best)) return best;
    return best || null;
}

/**
 * 复制提示词：优先内存全文 → 磁盘全文 → 画布源节点 / 预览前缀匹配。
 * 列表展示用的 160 字预览不会被当成正文复制出去。
 */
export async function resolveHistoryItemPrompt(
    item: {
        id?: string;
        prompt?: string;
        sourceNodeId?: string;
        positivePrompt?: string;
    },
): Promise<string> {
    const memory = preferFullHistoryPrompt(
        item.prompt,
        typeof item.positivePrompt === 'string' ? item.positivePrompt : undefined,
    );
    if (memory && !isHistoryPromptPreview(memory)) return memory;

    const fromStore = await lookupHistoryPromptById(String(item.id));
    if (fromStore && !isHistoryPromptPreview(fromStore)) return fromStore;

    const fromCanvas = resolvePromptFromCanvasNodes({
        prompt: memory || item.prompt,
        sourceNodeId: item.sourceNodeId,
    });
    if (fromCanvas) return fromCanvas;

    return preferFullHistoryPrompt(memory, fromStore) || '';
}

const DELETED_IDS_KEY = 'qiaodoumayi_history_deleted_ids';
const DELETED_URLS_KEY = 'qiaodoumayi_history_deleted_urls';
const MAX_DELETED_IDS = 8000;
const MAX_DELETED_URLS = 12000;
/** history.json 必须按调用顺序落盘，防止较早的 generating 快照晚于 completed 快照写完。 */
let historyDiskSyncWorker: Promise<void> | null = null;
let pendingHistoryDiskSnapshot: HistoryItem[] | null = null;

/** SQL + LS 合并后的墓碑缓存（同步 filter 用）；null = 尚未 hydrate */
let deletedIdsCache: Set<string> | null = null;
let deletedUrlsCache: Set<string> | null = null;

function readDeletedIdsRaw(): string[] {
    try {
        const raw = localStorage.getItem(DELETED_IDS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function readDeletedUrlsRaw(): string[] {
    try {
        const raw = localStorage.getItem(DELETED_URLS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function writeDeletedIdsToLs(ids: Iterable<string>): void {
    const list = [...ids].map(String).filter(Boolean);
    const trimmed =
        list.length > MAX_DELETED_IDS ? list.slice(list.length - MAX_DELETED_IDS) : list;
    try {
        localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(trimmed));
    } catch (e) {
        console.warn('[historyPersistence] 写入删除 ID 墓碑失败:', e);
    }
}

function writeDeletedUrlsToLs(urls: Iterable<string>): void {
    const list = [...urls].map(String).filter(Boolean);
    const trimmed =
        list.length > MAX_DELETED_URLS ? list.slice(list.length - MAX_DELETED_URLS) : list;
    try {
        localStorage.setItem(DELETED_URLS_KEY, JSON.stringify(trimmed));
    } catch (e) {
        console.warn('[historyPersistence] 写入删除 URL 墓碑失败:', e);
    }
}

/** 已删除的历史项 id（跨 localStorage / history.json / OSS 恢复生效） */
export function loadDeletedHistoryIds(): Set<string> {
    if (deletedIdsCache) return new Set(deletedIdsCache);
    return new Set(readDeletedIdsRaw());
}

/** 已删除的历史项 URL（全局 OSS 反扫按 URL 建项时生效） */
export function loadDeletedHistoryUrls(): Set<string> {
    if (deletedUrlsCache) return new Set(deletedUrlsCache);
    return new Set(readDeletedUrlsRaw());
}

/** 墓碑已迁入 SQL 后，热路径不再写 LS（内存缓存 + SQL 权威） */
let tombstonesSqlAuthority = false;

/** Apply IDs already deleted in a committed SQLite transaction to the hot filter. */
export function rememberDeletedHistoryIds(incoming: string[]): void {
    if (!incoming.length) return;
    const set = loadDeletedHistoryIds();
    for (const id of incoming) set.add(id);
    deletedIdsCache = set;
    if (!tombstonesSqlAuthority) writeDeletedIdsToLs(set);
}

export function addDeletedHistoryIds(ids: Iterable<string>): void {
    const incoming = [...ids].map(String).filter(Boolean);
    if (!incoming.length) return;
    rememberDeletedHistoryIds(incoming);
    void historySqliteDeleteIds(incoming).catch(() => {
        // SQL 失败时回退 LS，避免墓碑丢失
        tombstonesSqlAuthority = false;
        writeDeletedIdsToLs(loadDeletedHistoryIds());
    });
}

/** 从误标墓碑中恢复仍存在于权威库的 id（模式切换误删时用） */
export function removeDeletedHistoryIds(ids: Iterable<string>): void {
    const remove = new Set([...ids].map(String).filter(Boolean));
    if (remove.size === 0) return;
    const next = [...loadDeletedHistoryIds()].filter((id) => !remove.has(String(id)));
    deletedIdsCache = new Set(next);
    void historySqliteRemoveDeletedIds([...remove]).catch(() => {
        tombstonesSqlAuthority = false;
        writeDeletedIdsToLs(next);
    });
    if (!tombstonesSqlAuthority) {
        writeDeletedIdsToLs(next);
    }
}

/** 撤销 URL 墓碑（关面板冷压缩误写时，与 removeDeletedHistoryIds 配套） */
export function removeDeletedHistoryUrls(items: Iterable<HistoryItem | string>): void {
    const remove = new Set<string>();
    for (const entry of items) {
        if (typeof entry === 'string') {
            const u = normalizeHistoryDeletedUrl(entry);
            if (u) remove.add(u);
            continue;
        }
        for (const u of collectHistoryItemUrls(entry)) {
            remove.add(u);
        }
    }
    if (remove.size === 0) return;
    const next = [...loadDeletedHistoryUrls()].filter((u) => !remove.has(String(u)));
    deletedUrlsCache = new Set(next);
    // SQL 权威时也必须删库内 URL 墓碑，并回写 LS：否则下次 hydrate 会把旧 LS URL 并回缓存，控制台反复「撤销误标」
    void historySqliteRemoveDeletedUrls([...remove]).catch(() => {
        tombstonesSqlAuthority = false;
        writeDeletedUrlsToLs(next);
    });
    writeDeletedUrlsToLs(next);
}

/** SQL 仍有行的条目：撤销其 ID + URL 前端墓碑（避免列表被滤空） */
export function untombstoneLiveHistoryItems(items: HistoryItem[]): void {
    if (!items.length) return;
    removeDeletedHistoryIds(items.map((h) => String(h.id)));
    removeDeletedHistoryUrls(items);
}

export function addDeletedHistoryUrls(items: Iterable<HistoryItem | string>): void {
    // Teaching and ordinary records may reference the same asset; scoped IDs are sufficient here.
    if (isTeachingMode()) return;
    const incoming: string[] = [];
    for (const entry of items) {
        if (typeof entry === 'string') {
            const u = normalizeHistoryDeletedUrl(entry);
            if (u) incoming.push(u);
            continue;
        }
        for (const u of collectHistoryItemUrls(entry)) {
            incoming.push(u);
        }
    }
    if (incoming.length === 0) return;
    const set = loadDeletedHistoryUrls();
    for (const u of incoming) set.add(u);
    deletedUrlsCache = set;
    void historySqliteAddDeletedUrls(incoming).catch(() => {
        tombstonesSqlAuthority = false;
        writeDeletedUrlsToLs(set);
    });
    if (!tombstonesSqlAuthority) {
        writeDeletedUrlsToLs(set);
    }
}

/** 扫 SQLite 两模式全量活条目（不走 loadHistoryPage，避免 tombstone migrate 重入） */
async function loadLiveHistoryItemsFromSqliteForTombstoneHeal(): Promise<HistoryItem[]> {
    const byId = new Map<string, HistoryItem>();
    for (const mode of ['oss', 'local'] as const) {
        let offset = 0;
        for (let page = 0; page < 40; page++) {
            const result = await historySqliteQueryPage({
                storageMode: mode,
                offset,
                limit: 500,
            });
            if (!result) break;
            for (const item of result.items) {
                const id = String(item.id || '').trim();
                if (id) byId.set(id, item);
            }
            if (!result.hasMore || result.items.length === 0) break;
            offset = result.offset + result.items.length;
        }
    }
    return [...byId.values()];
}

/** LS 墓碑合并进 SQLite，并 hydrate 同步缓存 */
export async function migrateHistoryTombstonesToSqliteIfNeeded(): Promise<boolean> {
    if (!(await ensureHistorySqlite())) {
        deletedIdsCache = new Set(readDeletedIdsRaw());
        deletedUrlsCache = new Set(readDeletedUrlsRaw());
        return false;
    }
    try {
        const migrated = await historySqliteGetMeta(TOMBSTONES_LS_MIGRATED_META);
        const lsIds = readDeletedIdsRaw();
        const lsUrls = readDeletedUrlsRaw();
        if (migrated !== '1') {
            if (lsIds.length > 0) {
                const chunk = 500;
                for (let i = 0; i < lsIds.length; i += chunk) {
                    await historySqliteAddDeletedIds(lsIds.slice(i, i + chunk));
                }
            }
            if (lsUrls.length > 0) {
                const chunk = 500;
                for (let i = 0; i < lsUrls.length; i += chunk) {
                    await historySqliteAddDeletedUrls(lsUrls.slice(i, i + chunk));
                }
            }
            await historySqliteSetMeta(TOMBSTONES_LS_MIGRATED_META, '1');
            console.log(
                `[historyPersistence] migrated tombstones → SQLite (ids=${lsIds.length}, urls=${lsUrls.length})`,
            );
        }

        // 关面板冷压缩 / 找回后 LS URL 回流：清掉库里仍有行的 ID+URL 墓碑（静默，避免每次开面板刷屏）
        await historySqliteReconcileLiveTombstones();

        const sqlIds = (await historySqliteListDeletedIds()) || [];
        const sqlUrls = (await historySqliteListDeletedUrls()) || [];
        // ID / URL 均以 SQL 为准。禁止再把 LS URL 并进缓存：找回后的活条目 URL 仍留在
        // qiaodoumayi_history_deleted_urls.json，每次打开面板都会被当成墓碑再「撤销」一遍。
        const mergedIds = new Set<string>([...sqlIds].map(String).filter(Boolean));
        const mergedUrls = new Set<string>();
        for (const u of sqlUrls) {
            const norm = normalizeHistoryDeletedUrl(u);
            if (norm) mergedUrls.add(norm);
        }
        deletedIdsCache = mergedIds;
        deletedUrlsCache = mergedUrls;
        tombstonesSqlAuthority = true;

        // 库内仍存活的条目：撤销其 URL 墓碑（history.json 只有几十条，必须扫 SQLite 全量）
        try {
            const live = await loadLiveHistoryItemsFromSqliteForTombstoneHeal();
            const fromJson = await loadExistingHistoryAuthority();
            const byId = new Map<string, HistoryItem>();
            for (const h of [...fromJson, ...live]) {
                const id = String(h.id || '').trim();
                if (id) byId.set(id, h);
            }
            if (byId.size > 0) {
                removeDeletedHistoryUrls([...byId.values()]);
            }
        } catch {
            /* ignore */
        }

        writeDeletedIdsToLs(deletedIdsCache || mergedIds);
        writeDeletedUrlsToLs(deletedUrlsCache || mergedUrls);
        return true;
    } catch (e) {
        console.warn('[historyPersistence] tombstone migrate failed:', e);
        deletedIdsCache = new Set(readDeletedIdsRaw());
        deletedUrlsCache = new Set(readDeletedUrlsRaw());
        return false;
    }
}

// 【性能】墓碑过滤在每次历史写入（分页、加载、保存）时对全部条目的全部 URL 规范化，
// 每个 URL 要走多次 new URL() 和七牛域名判断；打开生成历史后拖画布会因此出现上百毫秒长任务。
// 规范化结果只取决于 URL 字符串和图床配置，按字符串缓存（条目对象会被原地改写，不能按对象缓存）。
// 图床配置变化时整体失效。
const NORMALIZED_DELETED_URL_CACHE_MAX = 8000;
const normalizedDeletedUrlCache = new Map<string, string>();

function invalidateHistoryUrlNormalizeCaches(): void {
    normalizedDeletedUrlCache.clear();
}

if (typeof window !== 'undefined') {
    // 与 mediaHostingOss 的 MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT 同名；不直接 import 以免引入循环依赖
    window.addEventListener('atelier-media-hosting-oss-config-changed', invalidateHistoryUrlNormalizeCaches);
}

function normalizeHistoryDeletedUrlUncached(u: string): string {
    if (isOssPublicHttpUrl(u)) {
        return normalizeOssPublicHttpUrl(u) || u;
    }
    return u;
}

function normalizeHistoryDeletedUrl(url: string | undefined | null): string | null {
    const u = String(url || '').trim();
    if (!u) return null;
    // data: / blob: 等非 http 链不会被图床规范化改写，也不值得占缓存
    if (!/^https?:\/\//i.test(u)) return normalizeHistoryDeletedUrlUncached(u);
    const cached = normalizedDeletedUrlCache.get(u);
    if (cached !== undefined) return cached;
    const result = normalizeHistoryDeletedUrlUncached(u);
    if (normalizedDeletedUrlCache.size >= NORMALIZED_DELETED_URL_CACHE_MAX) {
        const oldest = normalizedDeletedUrlCache.keys().next().value;
        if (oldest !== undefined) normalizedDeletedUrlCache.delete(oldest);
    }
    normalizedDeletedUrlCache.set(u, result);
    return result;
}

/** 收集历史项关联的 HTTPS / 展示 URL，供 URL 墓碑过滤 */
export function collectHistoryItemUrls(item: HistoryItem): string[] {
    const raw = [
        item.url,
        item.originalUrl,
        item._ossRemoteUrl,
        item._ossThumbnailUrl,
        item.thumbnailUrl,
        item.videoPosterUrl,
        item.localCacheUrl,
        item.audioUrl,
        item.mjOriginalUrl,
        ...(item.mjImages || []),
        ...(item.mjThumbnails || []),
    ];
    const out = new Set<string>();
    for (const u of raw) {
        const norm = normalizeHistoryDeletedUrl(u);
        if (norm) out.add(norm);
    }
    return [...out];
}

export function shouldKeepAllHistory(items: HistoryItem[]): boolean {
    if (isGlobalOssUploadEnabled()) return true;
    return items.some((item) => isHistoryGlobalOssDisplay(item));
}

export function filterDeletedHistoryItems(items: HistoryItem[]): HistoryItem[] {
    const deletedIds = loadDeletedHistoryIds();
    const deletedUrls = loadDeletedHistoryUrls();
    if (deletedIds.size === 0 && deletedUrls.size === 0) return items;
    return items.filter((h) => {
        if (deletedIds.has(String(h.id))) return false;
        if (deletedUrls.size === 0) return true;
        for (const u of collectHistoryItemUrls(h)) {
            if (deletedUrls.has(u)) return false;
        }
        return true;
    });
}

async function syncHistoryToDiskInOrder(items: HistoryItem[]): Promise<void> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        if (localCacheManager.isAvailable()) {
            await localCacheManager.syncHistory(items);
        }
    } catch (e) {
        console.warn('[historyPersistence] 同步 history.json 失败:', e);
    }
}

function enqueueHistoryDiskSync(items: HistoryItem[]): Promise<void> {
    // 只保留排队期间的最新快照。旧实现每次更新都把一份完整历史闭包串进 Promise 链，
    // 生成完成阶段几十次封面/尺寸更新会同时钉住几十份合并结果与 JSON 字符串。
    pendingHistoryDiskSnapshot = items.slice();
    if (!historyDiskSyncWorker) {
        historyDiskSyncWorker = (async () => {
            while (pendingHistoryDiskSnapshot) {
                const snapshot = pendingHistoryDiskSnapshot;
                pendingHistoryDiskSnapshot = null;
                await syncHistoryToDiskInOrder(snapshot);
            }
        })().finally(() => {
            historyDiskSyncWorker = null;
            // finally 前若恰好来了新快照，补启动一次 worker。
            if (pendingHistoryDiskSnapshot) {
                void enqueueHistoryDiskSync(pendingHistoryDiskSnapshot);
            }
        });
    }
    return historyDiskSyncWorker;
}

/** 画布交互中合并待落盘快照，避免拖动期间堆积 setTimeout / IPC */
let pendingPersistWhileInteracting: HistoryItem[] | null = null;
let persistInteractTimer: number | null = null;

export type PersistHistoryOptions = {
    /** MJ 切宫格等终态：跳过交互/爆发期 defer，立刻 UPSERT SQLite */
    force?: boolean;
    /** 桌面编辑器只有 SQL 已提交才能确认保存，避免把降级快照当作可查询的编辑记录。 */
    requireSql?: boolean;
};

/**
 * 写入生产历史。
 * Tauri + SQLite 可用时：只 UPSERT SQL（+ 提示词表），跳过整表 localStorage / history.json。
 * SQL 失败时才降级双写 JSON，保证非桌面/库损坏可恢复。
 * 拖动画布时推迟写入，避免 history_db_upsert 同步 IPC 抢主线程导致卡顿。
 */
export async function persistHistoryToStorage(
    items: HistoryItem[],
    options?: PersistHistoryOptions,
): Promise<void> {
    const force = Boolean(options?.force);
    try {
        const { isCanvasViewInteracting, isCanvasGenerationBurst } = await import(
            './canvasDragState'
        );
        if (!force && (isCanvasViewInteracting() || isCanvasGenerationBurst())) {
            pendingPersistWhileInteracting = items.slice();
            if (persistInteractTimer == null) {
                persistInteractTimer = window.setTimeout(() => {
                    persistInteractTimer = null;
                    const snapshot = pendingPersistWhileInteracting;
                    pendingPersistWhileInteracting = null;
                    if (snapshot) {
                        void persistHistoryToStorage(snapshot).catch(() => {});
                    }
                }, 450);
            }
            return;
        }
    } catch {
        /* ignore */
    }

    const filtered = filterDeletedHistoryItems(items);
    recordCreatorHistory(filtered);
    let sqlOk = false;
    try {
        if (await ensureHistorySqlite()) {
            sqlOk = await historySqliteUpsert(filtered) === filtered.length;
        }
    } catch (e) {
        console.warn('[historyPersistence] SQLite upsert 失败:', e);
    }

    // 提示词：SQL 权威（sidecar 内部在已迁移后也不再写 JSON）
    void upsertHistoryPromptsToSidecar(filtered).catch(() => {});

    if (sqlOk) {
        return;
    }
    if (options?.requireSql) {
        throw new Error('编辑记录未能写入 SQL 历史，编辑器内容仍保留，请检查缓存目录后重试保存');
    }

    // —— 降级路径：整表合并写 LS + history.json ——
    const existing = await loadExistingHistoryAuthority();
    const toPersist = mergeHistoryForPersist(filtered, existing);
    const payload = JSON.stringify(toPersist);
    try {
        localStorage.setItem(STORAGE_KEYS.HISTORY, payload);
    } catch (e) {
        if (isDiskStorageReady()) {
            setDiskMirroredValue(STORAGE_KEYS.HISTORY, payload);
            console.warn('[historyPersistence] 浏览器配额不足，已改写入缓存目录 localStorage/');
        } else {
            console.warn('[historyPersistence] 写入 localStorage 失败:', e);
            throw e;
        }
    }
    await enqueueHistoryDiskSync(toPersist);
}

/** 从 localStorage / 磁盘 LS / history.json 按 taskId 合并加载；同一任务终态优先，并应用墓碑过滤。 */
export async function loadHistoryFromAllSources(options?: {
    /** 为 true 时不过滤 ID/URL 墓碑（救回误删历史用） */
    includeTombstoned?: boolean;
}): Promise<HistoryItem[]> {
    const merged = await loadExistingHistoryAuthority();
    if (options?.includeTombstoned) return merged;
    return filterDeletedHistoryItems(merged);
}

let migrateOnce: Promise<void> | null = null;

/** 确保 SQLite 已打开并完成 JSON / 旁路提示词 / 墓碑 → SQLite 迁移 */
export async function ensureHistorySqliteMigrated(): Promise<boolean> {
    // 若上次打开的是空 nested 库，允许重新 open 以触发 legacy 回退 / 恢复
    try {
        const st = await historySqliteStatus();
        if (st?.open && (Number(st.count) || 0) <= 0) {
            resetHistorySqliteClientState();
            migrateOnce = null;
            deletedIdsCache = null;
            deletedUrlsCache = null;
            tombstonesSqlAuthority = false;
        }
    } catch {
        /* ignore */
    }
    const ok = await ensureHistorySqlite();
    if (!ok) return false;
    if (!migrateOnce) {
        migrateOnce = (async () => {
            await migrateHistoryJsonToSqliteIfNeeded(() => loadHistoryFromAllSources());
            await migrateHistoryPromptSidecarToSqliteIfNeeded();
            await migrateHistoryTombstonesToSqliteIfNeeded();
            await purgeSpuriousAutoRecoveredHistoryOnce();
        })()
            .then(() => undefined)
            .catch(() => undefined);
    }
    await migrateOnce;
    return true;
}

/** 曾误自愈灌入的占位历史（oss-dedup /「API 回传」/「云端素材」），一律不要 */
function isSpuriousAutoRecoveredHistoryItem(item: HistoryItem): boolean {
    const id = String(item.id || '');
    if (id.startsWith('oss-dedup-')) return true;
    const model = String(item.modelName || '').trim();
    return model === 'API 回传' || model === '云端素材';
}

const PURGE_SPURIOUS_RECOVERED_META = 'purge_spurious_oss_dedup_history_v1';

/** 一次性：从 SQLite 删掉误自愈条目，恢复到「有真实模型名/提示词」的原列表（约 95 条） */
async function purgeSpuriousAutoRecoveredHistoryOnce(): Promise<void> {
    try {
        if ((await historySqliteGetMeta(PURGE_SPURIOUS_RECOVERED_META)) === '1') return;
        // 两模式都扫：误灌的主要在 oss
        const dropIds: string[] = [];
        for (const mode of ['oss', 'local'] as const) {
            let offset = 0;
            for (let page = 0; page < 40; page++) {
                const result = await historySqliteQueryPage({
                    storageMode: mode,
                    offset,
                    limit: 500,
                });
                if (!result) break;
                for (const item of result.items) {
                    if (isSpuriousAutoRecoveredHistoryItem(item)) {
                        dropIds.push(String(item.id));
                    }
                }
                if (!result.hasMore || result.items.length === 0) break;
                offset = result.offset + result.items.length;
            }
        }
        const uniq = [...new Set(dropIds.filter(Boolean))];
        if (uniq.length > 0) {
            await historySqliteDeleteIds(uniq);
            console.log(`[historyPersistence] 已清除 ${uniq.length} 条误自愈占位历史`);
        }
        await historySqliteSetMeta(PURGE_SPURIOUS_RECOVERED_META, '1');
    } catch (e) {
        console.warn('[historyPersistence] 清除误自愈历史失败:', e);
    }
}

/**
 * 按当前模式连续翻页，直到 SQL hasMore=false（无前端条数上限）。
 * 单页仍走 loadHistoryPage；打开生产历史 / 批量管理时用此拉齐全量目录。
 */
export async function loadAllHistoryPages(options?: {
    storageMode?: HistoryStorageMode;
    pageSize?: number;
    /** 安全阀：默认 40 页 × 500 ≈ 2 万条 */
    maxPages?: number;
    mediaType?: 'image' | 'video' | 'audio' | '3d' | 'all' | null;
    search?: string | null;
}): Promise<HistoryDbPageResult> {
    const pageSize = Math.min(500, Math.max(1, options?.pageSize ?? HISTORY_PAGE_SIZE));
    const maxPages = Math.max(1, options?.maxPages ?? 40);
    const byId = new Map<string, HistoryItem>();
    let offset = 0;
    let total = 0;
    let lastLimit = pageSize;

    for (let page = 0; page < maxPages; page++) {
        const result = await loadHistoryPage({
            storageMode: options?.storageMode,
            offset,
            limit: pageSize,
            mediaType: options?.mediaType,
            search: options?.search,
        });
        total = result.total;
        lastLimit = result.limit;
        for (const item of result.items) {
            const id = String(item.id || '').trim();
            if (!id || byId.has(id)) continue;
            if (isSpuriousAutoRecoveredHistoryItem(item)) continue;
            byId.set(id, item);
        }
        if (!result.hasMore) break;
        // 按 SQL 页大小（result.limit）推进，不能按过滤后的 items.length——
        // 否则整页被占位/URL 墓碑过滤空时 offset 停滞、hasMore 永远为 true。
        offset += result.limit;
    }

    const items = sortHistoryItemsNewestFirst([...byId.values()]);
    return {
        items,
        total: items.length,
        offset: 0,
        limit: lastLimit,
        hasMore: false,
    };
}

/** 每个存储模式每会话只做一次「漏标回填」自检，避免每次翻页都整读 JSON。 */
const modeFlagsReconciledAt: Record<string, boolean> = {};

/**
 * JSON 权威在该模式下的可见条目数若大于 SQLite 已收录数，说明存在漏标 is_local/is_oss，
 * 回填一遍 flags（复用 toHistoryUpsertItem 的重算逻辑），修复「部分条目在对应模式不可见」。
 */
async function reconcileModeFlagsOnce(storageMode: HistoryStorageMode): Promise<boolean> {
    if (modeFlagsReconciledAt[storageMode]) return false;
    modeFlagsReconciledAt[storageMode] = true;
    try {
        const probe = await historySqliteQueryPage({ storageMode, offset: 0, limit: 1 });
        const sqlTotal = probe?.total ?? 0;
        const { shouldShowHistoryItemInStorageMode } = await import('./globalOssMaterial');
        const ossMode = storageMode === 'oss';
        const jsonAll = filterDeletedHistoryItems(await loadHistoryFromAllSources()).filter(
            (h) => !isSpuriousAutoRecoveredHistoryItem(h),
        );
        const modeItems = jsonAll.filter((h) => shouldShowHistoryItemInStorageMode(h, ossMode));
        if (modeItems.length <= sqlTotal) return false;
        const chunk = 200;
        for (let i = 0; i < modeItems.length; i += chunk) {
            await historySqliteUpsert(modeItems.slice(i, i + chunk));
        }
        console.warn(
            `[historyPersistence] 回填 ${modeItems.length - sqlTotal} 条 ${storageMode} 漏标历史（JSON ${modeItems.length} > SQL ${sqlTotal}）`,
        );
        return true;
    } catch (e) {
        console.warn('[historyPersistence] 模式标志漂移自检失败:', e);
        return false;
    }
}

/**
 * 按当前本地/OSS 模式分页加载生产历史（全历史入口）。
 * SQLite 不可用时回退 JSON，并在内存中按 offset/limit 切片。
 */
export async function loadHistoryPage(options?: {
    storageMode?: HistoryStorageMode;
    offset?: number;
    limit?: number;
    mediaType?: 'image' | 'video' | 'audio' | '3d' | 'all' | null;
    search?: string | null;
}): Promise<HistoryDbPageResult> {
    const storageMode = options?.storageMode ?? currentHistoryStorageMode();
    const offset = Math.max(0, options?.offset ?? 0);
    const limit = Math.min(500, Math.max(1, options?.limit ?? HISTORY_PAGE_SIZE));
    const mediaType = options?.mediaType ?? null;
    const search = options?.search ?? null;

    await ensureHistorySqliteMigrated();
    // 首页（offset=0）自检一次：JSON 权威在该模式条目多于 SQL 收录 → 漏标回填，避免部分条目不可见。
    if (offset === 0) {
        await reconcileModeFlagsOnce(storageMode);
    }
    const fromSqlite = await historySqliteQueryPage({
        storageMode,
        offset,
        limit,
        mediaType,
        search,
        teachingOnly: isTeachingMode(),
    });
    // SQLite 有该模式数据时直接用；total=0 时不要早退（可能 is_oss 漏标），走 JSON 兜底并回填标志
    if (fromSqlite && fromSqlite.total > 0) {
        const filtered = filterDeletedHistoryItems(fromSqlite.items).filter(
            (h) => !isSpuriousAutoRecoveredHistoryItem(h),
        );
        // SQL 已返回的条目视为存活；若被前端 ID/URL 墓碑滤掉，撤销误标（关面板冷压缩曾误写）
        // 占位自愈项不参与复活
        if (filtered.length < fromSqlite.items.length) {
            const kept = new Set(filtered.map((h) => String(h.id)));
            const resurrected = fromSqlite.items.filter(
                (h) =>
                    !kept.has(String(h.id)) && !isSpuriousAutoRecoveredHistoryItem(h),
            );
            if (resurrected.length > 0) {
                untombstoneLiveHistoryItems(resurrected);
                return {
                    ...fromSqlite,
                    items: fromSqlite.items.filter(
                        (h) => !isSpuriousAutoRecoveredHistoryItem(h),
                    ),
                };
            }
        }
        return {
            ...fromSqlite,
            items: filtered,
        };
    }

    // JSON / 磁盘权威源按模式过滤再分页；若 SQLite 可用则 UPSERT 回填 is_local/is_oss
    const { shouldShowHistoryItemInStorageMode } = await import('./globalOssMaterial');
    const ossMode = storageMode === 'oss';
    let all = filterDeletedHistoryItems(await loadHistoryFromAllSources()).filter(
        (h) => !isSpuriousAutoRecoveredHistoryItem(h),
    );
    all = all.filter((h) => isTeachingVisible(h) && shouldShowHistoryItemInStorageMode(h, ossMode));
    if (mediaType && mediaType !== 'all') {
        all = all.filter((h) => h.type === mediaType);
    }
    if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        all = all.filter((h) => {
            const hay = `${h.prompt || ''} ${h.modelName || ''} ${h.id}`.toLowerCase();
            return hay.includes(q);
        });
    }
    all = sortHistoryItemsNewestFirst(all);

    if (all.length > 0 && fromSqlite) {
        try {
            // 回填漏标项，下次可直接走 SQLite 模式分页
            const chunk = 200;
            for (let i = 0; i < all.length; i += chunk) {
                await historySqliteUpsert(all.slice(i, i + chunk));
            }
            const healed = await historySqliteQueryPage({
                teachingOnly: isTeachingMode(),
                storageMode,
                offset,
                limit,
                mediaType,
                search,
            });
            if (healed && healed.total > 0) {
                return {
                    ...healed,
                    items: filterDeletedHistoryItems(healed.items).filter(
                        (h) => !isSpuriousAutoRecoveredHistoryItem(h),
                    ),
                };
            }
        } catch (e) {
            console.warn('[historyPersistence] SQLite 模式标志回填失败，使用 JSON 分页:', e);
        }
    }

    const items = all.slice(offset, offset + limit);
    return {
        items,
        total: all.length,
        offset,
        limit,
        hasMore: offset + items.length < all.length,
    };
}

function isTerminalHistoryItem(item: HistoryItem): boolean {
    return item.status === 'completed' || item.status === 'failed';
}

/**
 * 合并同一 taskId 的两份持久化快照。
 * `fresh` 通常来自同步写入的 localStorage/当前内存，`fallback` 通常来自异步 history.json 或 OSS。
 * 无论来源顺序如何，终态永远不能被旧 generating 覆盖。
 */
export function mergeHistoryItemSnapshots(
    fresh: HistoryItem,
    fallback: HistoryItem,
): HistoryItem {
    const freshTerminal = isTerminalHistoryItem(fresh);
    const fallbackTerminal = isTerminalHistoryItem(fallback);
    let preferred = fresh;

    if (fallbackTerminal && !freshTerminal) {
        preferred = fallback;
    } else if (!freshTerminal && !fallbackTerminal) {
        const freshHasResult = historyItemHasDisplayableResult(fresh);
        const fallbackHasResult = historyItemHasDisplayableResult(fallback);
        if (fallbackHasResult && !freshHasResult) {
            preferred = fallback;
        } else if (freshHasResult === fallbackHasResult && (fallback.progress ?? 0) > (fresh.progress ?? 0)) {
            preferred = fallback;
        }
    }

    const secondary = preferred === fresh ? fallback : fresh;
    const merged = { ...secondary, ...preferred };
    if (preferred.status === 'completed') merged.progress = 100;
    merged.prompt = preferFullHistoryPrompt(preferred.prompt, secondary.prompt);
    return healStaleGeneratingHistoryItem(merged);
}

function mergeHistoryLists(localStorageItems: HistoryItem[], diskItems: HistoryItem[]): HistoryItem[] {
    const map = new Map<string, HistoryItem>();
    for (const diskItem of diskItems) {
        map.set(String(diskItem.id), healStaleGeneratingHistoryItem(diskItem));
    }
    for (const localItem of localStorageItems) {
        const id = String(localItem.id);
        const diskItem = map.get(id);
        map.set(
            id,
            diskItem
                ? mergeHistoryItemSnapshots(localItem, diskItem)
                : healStaleGeneratingHistoryItem(localItem),
        );
    }
    return sortHistoryItemsNewestFirst([...map.values()]);
}
