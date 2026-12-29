/**
 * 生成历史「自愈」
 *
 * 解决覆盖安装升级后常见的几种显示异常：
 * 1) 缺 `timestamp`，仅 `time` 是 HH:mm:ss，导致跨日条目排序错乱。
 * 2) `_thumbnailAssetId` 指向 manifest 已不存在的资源，缩略图位空白。
 * 3) `url / originalUrl / referenceImages` 仍是 `blob:` / `blob:tauri://...`，
 *    重启后必失效，导致历史侧栏显示占位框。
 * 4) 老条目根本没有 `_thumbnailAssetId`，但有 `_assetId` 且原图已在 manifest 里，
 *    可以从原图重生缩略图。
 *
 * 设计要点：
 * - 全程读 disk + ls 后只在内存修，最后一次性 `persistHistoryToStorage` 写回，
 *   避免每条都触发 I/O。
 * - 不修原图字段（避免误改 OSS URL 导致云端冷读断链），只修缩略图与排序。
 * - 不动 `_assetId` / `_audioAssetId` / `_ossRemoteUrl` 等关键引用，
 *   只清掉指向已经不存在的资源的派生字段。
 * - 节流：每帧 50 条，避免阻塞首屏。
 */

import type { HistoryItem } from '../types';
import { getHistoryItemSortTime, sortHistoryItemsNewestFirst } from './historySort';

/** 一帧最多处理多少条历史项，避免长任务阻塞首屏 */
const CHUNK_SIZE = 50;

/** 字段是否是已经失效的 blob: 引用（重启后必死） */
function isDeadBlobUrl(url: string | undefined | null): boolean {
    if (!url) return false;
    const u = String(url).trim();
    return u.startsWith('blob:');
}

/** 判断 dataUrl 是否过大（避免被 strict 模式撑爆 localStorage） */
function isOversizedDataUrl(url: string | undefined | null): boolean {
    if (!url) return false;
    const u = String(url);
    if (!u.startsWith('data:')) return false;
    return u.length > 1024 * 1024; // 1MB+
}

/**
 * 无 startTime 时，timestamp 若精确等于旧自愈公式「今天 + item.time」，
 * 视为误写入的假日期，应清除以免跨日错排。
 */
function isLikelyFakeTodayTimestampFromTimeOnly(item: HistoryItem, timestampMs: number): boolean {
    const raw = String(item.time || '').trim();
    const m = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return false;
    const now = new Date();
    const reconstructed = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        Number(m[1]),
        Number(m[2]),
        Number(m[3] || 0),
        0
    ).getTime();
    return timestampMs === reconstructed;
}

/** 主修复函数：返回 true 表示这条项目被改动过 */
function repairHistoryItem(item: HistoryItem, manifestAssetIds: Set<string>): boolean {
    let changed = false;

    // 1) 排序：只用绝对时间回填 / 纠正 timestamp
    //    - 有 startTime：以 startTime 为准（并纠正被「今天+HH:mm:ss」错标的 timestamp）
    //    - 无 startTime、仅有纯时钟 time、且 timestamp 的时分秒与 time 一致且落在「今天」：
    //      视为历史自愈误写入的假日期，清掉以免压过真正的今日条目
    //    - 禁止仅凭纯时钟字符串发明「今天」日期
    const startMs = Number(item.startTime);
    const hasStart = Number.isFinite(startMs) && startMs > 0;
    const tsMs = Number(item.timestamp);
    const hasTs = Number.isFinite(tsMs) && tsMs > 0;
    if (hasStart) {
        if (!hasTs || Math.abs(tsMs - startMs) > 12 * 60 * 60 * 1000) {
            item.timestamp = startMs;
            changed = true;
        }
    } else if (hasTs && isLikelyFakeTodayTimestampFromTimeOnly(item, tsMs)) {
        delete item.timestamp;
        changed = true;
    } else if (!hasTs) {
        const inferred = getHistoryItemSortTime(item);
        if (inferred > 0) {
            item.timestamp = inferred;
            changed = true;
        }
    }

    // 2) 缩略图：指向已不存在 manifest 的 _thumbnailAssetId 直接清掉，回退原图缩放
    if (item._thumbnailAssetId) {
        const previewKey = `preview_${item._thumbnailAssetId}`;
        if (!manifestAssetIds.has(previewKey) && !manifestAssetIds.has(item._thumbnailAssetId)) {
            // 仅清字段，原图链路（_assetId / _ossRemoteUrl）保留
            delete item._thumbnailAssetId;
            changed = true;
        }
    }

    // 3) 老条目里残留的过大 dataUrl 缩略图：清掉，重生由后续链路负责
    if (isOversizedDataUrl(item.thumbnailUrl)) {
        delete (item as { thumbnailUrl?: string }).thumbnailUrl;
        changed = true;
    }
    if (isOversizedDataUrl(item.videoPosterUrl)) {
        delete (item as { videoPosterUrl?: string }).videoPosterUrl;
        changed = true;
    }

    // 4) blob: URL 失效字段清理（保守：只清 thumbnailUrl / videoPosterUrl / localCacheUrl，
    //    不动 url / originalUrl，避免误删用户唯一可用的链接）
    if (isDeadBlobUrl(item.thumbnailUrl)) {
        delete (item as { thumbnailUrl?: string }).thumbnailUrl;
        changed = true;
    }
    if (isDeadBlobUrl(item.videoPosterUrl)) {
        delete (item as { videoPosterUrl?: string }).videoPosterUrl;
        changed = true;
    }
    if (isDeadBlobUrl(item.localCacheUrl)) {
        delete (item as { localCacheUrl?: string }).localCacheUrl;
        changed = true;
    }

    return changed;
}

/**
 * 启动自愈入口：从所有源加载 → 修复 → 重排 → 写回。
 */
export async function historySelfHealAllOnStartup(): Promise<void> {
    let items: HistoryItem[] = [];
    try {
        const m = await import('./historyPersistence');
        items = await m.loadHistoryFromAllSources();
    } catch (e) {
        console.warn('[historySelfHeal] load history failed:', e);
        return;
    }

    if (!Array.isArray(items) || items.length === 0) return;

    // 取一次 manifest 资源 id 集合，避免每条都查
    let manifestAssetIds = new Set<string>();
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        if (localCacheManager.isAvailable() || (await ensureCacheRootReadyForWrite())) {
            await localCacheManager.ensureManifestLoaded();
            manifestAssetIds = new Set(localCacheManager.getCachedAssetIds());
        }
    } catch (e) {
        console.warn('[historySelfHeal] load manifest skipped:', e);
    }

    let totalChanged = 0;

    // 节流：每 CHUNK_SIZE 条让一次主线程
    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        const chunk = items.slice(i, i + CHUNK_SIZE);
        for (const item of chunk) {
            if (repairHistoryItem(item, manifestAssetIds)) totalChanged++;
        }
        // 给浏览器/WebView 让一帧
        await new Promise<void>((r) => setTimeout(r, 0));
    }

    // 重排（即便没改动也排一次，老数据可能从未排过）
    const sorted = sortHistoryItemsNewestFirst(items);

    try {
        const m = await import('./historyPersistence');
        await m.persistHistoryToStorage(sorted);
        console.log(
            `[historySelfHeal] healed ${totalChanged}/${items.length} item(s), resorted & persisted`
        );
    } catch (e) {
        console.warn('[historySelfHeal] persist failed:', e);
    }
}
