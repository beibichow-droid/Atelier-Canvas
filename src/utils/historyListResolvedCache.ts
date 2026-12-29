/**
 * 生成历史列表：会话内缓存已解析的本地缩略图/原图/音频 URL。
 * 避免面板关闭再打开、或虚拟列表复用卡片时重复解析导致闪烁。
 * 图片/视频封面只缓存稳态 URL（convertFileSrc / thumbnails/），不缓存 blob:。
 */

import {
    acceptHistoryListDisplayUrl,
    isEphemeralHistoryListDisplayUrl,
} from './historyListLoadPolicy';

export interface HistoryListResolvedSnapshot {
    thumbnail: string | null;
    url: string | null;
    mjThumbnails: string[] | null;
    mjUrls: string[] | null;
    audioUrl: string | null;
    isCachedLocally: boolean;
    localCheckComplete: boolean;
    /** 会话内冻结的耗时文案，避免虚拟列表复用/反复 heal 导致秒数跳动 */
    durationLabel?: string | null;
}

const EMPTY: HistoryListResolvedSnapshot = {
    thumbnail: null,
    url: null,
    mjThumbnails: null,
    mjUrls: null,
    audioUrl: null,
    isCachedLocally: false,
    localCheckComplete: false,
};

const cache = new Map<string, HistoryListResolvedSnapshot>();
const HISTORY_LIST_RESOLVED_CACHE_MAX = 200;

function touchHistoryListCache(id: string, value: HistoryListResolvedSnapshot): void {
    cache.delete(id);
    cache.set(id, value);
    while (cache.size > HISTORY_LIST_RESOLVED_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
    }
}

function sanitizeThumbnail(url: string | null | undefined): string | null {
    if (!url) return null;
    if (isEphemeralHistoryListDisplayUrl(url)) return null;
    return acceptHistoryListDisplayUrl(url) ?? null;
}

function sanitizeMjThumbnails(urls: string[] | null | undefined): string[] | null {
    if (!urls?.length) return urls ?? null;
    const next = urls.map((u) => sanitizeThumbnail(u) || '');
    return next.some(Boolean) ? next : null;
}

export function getHistoryListResolvedCache(itemId: string): HistoryListResolvedSnapshot | undefined {
    const id = String(itemId);
    const value = cache.get(id);
    if (value) touchHistoryListCache(id, value);
    return value;
}

export function patchHistoryListResolvedCache(
    itemId: string,
    patch: Partial<HistoryListResolvedSnapshot>
): void {
    const id = String(itemId);
    const prev = cache.get(id) ?? { ...EMPTY };
    const next: HistoryListResolvedSnapshot = { ...prev, ...patch };
    if ('thumbnail' in patch) {
        next.thumbnail = sanitizeThumbnail(patch.thumbnail);
    }
    if ('mjThumbnails' in patch) {
        next.mjThumbnails = sanitizeMjThumbnails(patch.mjThumbnails);
    }
    // 列表阶段不缓存原图 URL（音频除外，url 字段仅音频使用）
    if ('mjUrls' in patch) {
        next.mjUrls = null;
    }
    if ('url' in patch && patch.url && isEphemeralHistoryListDisplayUrl(patch.url)) {
        // 音频 blob 可缓存于会话内供同面板复用；超大 data 仍丢弃
        if (String(patch.url).startsWith('data:') && String(patch.url).length > 96 * 1024) {
            next.url = null;
        }
    }
    touchHistoryListCache(id, next);
}

export function clearHistoryListResolvedCache(itemId?: string): void {
    if (itemId != null) {
        cache.delete(String(itemId));
        return;
    }
    cache.clear();
}
