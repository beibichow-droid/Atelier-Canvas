import type { HistoryItem } from '../types';

const ABSOLUTE_TIME_CONFLICT_MS = 12 * 60 * 60 * 1000;

function asPositiveMs(value: unknown): number {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value > 0 ? value : 0;
    }
    if (typeof value === 'string' && value.trim()) {
        const asNum = Number(value);
        if (Number.isFinite(asNum) && asNum > 0) return asNum;
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return 0;
}

/** 从候选绝对时间中选出排序键：有冲突时偏可信的历史时刻（较早者）。 */
function pickAbsoluteSortTime(...candidates: unknown[]): number {
    const times = candidates.map(asPositiveMs).filter((t) => t > 0);
    if (times.length === 0) return 0;
    if (times.length === 1) return times[0];
    const min = Math.min(...times);
    const max = Math.max(...times);
    // 例如：startTime=昨天，timestamp 被自愈成「今天+HH:mm:ss」→ 取较早的真实 startTime
    if (max - min > ABSOLUTE_TIME_CONFLICT_MS) return min;
    // 同日：取较新（完成时间略晚于开始时间），新完成的更靠前
    return max;
}

/**
 * 解析展示用 time 字符串为绝对毫秒。
 * 仅 HH:mm:ss / 上午下午 无法跨日，返回 0（禁止当成「今天」参与排序）。
 */
function parseHistoryTimeString(rawTime: string): number {
    const raw = String(rawTime || '').trim();
    if (!raw) return 0;

    // ISO / 含日期的可解析字符串
    if (/[T/\-]/.test(raw) || /^\d{4}/.test(raw)) {
        const parsed = Date.parse(raw);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }

    // 纯时分秒（含可选 上午/下午）——没有日期，不能用于跨日排序
    const timeOnly = raw.match(/^(上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(上午|下午|AM|PM)?$/i);
    if (timeOnly) return 0;

    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** timestamp 是否像旧自愈把纯 HH:mm:ss 写成了「今天 时:分:秒.000」 */
function isLikelyFakeTodayTimestamp(timeStr: string, timestampMs: number, nowMs: number): boolean {
    const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return false;
    const now = new Date(nowMs);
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

/** 生成历史排序用时间戳：新在前。只用绝对时间，禁止把纯 HH:mm:ss 当成今天。 */
export function getHistoryItemSortTime(item: HistoryItem, nowMs: number = Date.now()): number {
    const rec = item as HistoryItem & { timestamp?: number | string };
    const startMs = asPositiveMs(item.startTime);
    let tsMs = asPositiveMs(rec.timestamp);

    // 无 startTime 时，拒绝「今天 + 与 time 字段钟点一致」的假 timestamp
    if (tsMs > 0 && startMs <= 0 && isLikelyFakeTodayTimestamp(String(item.time || ''), tsMs, nowMs)) {
        tsMs = 0;
    }

    const absolute = pickAbsoluteSortTime(tsMs, startMs);
    if (absolute > 0) return absolute;

    return parseHistoryTimeString(String(item.time || ''));
}

/** 按日期+时间倒序；无可靠时间的条目保持原数组相对顺序并靠后。 */
export function sortHistoryItemsNewestFirst(items: HistoryItem[], nowMs: number = Date.now()): HistoryItem[] {
    return items
        .map((item, index) => ({ item, index, time: getHistoryItemSortTime(item, nowMs) }))
        .sort((a, b) => {
            const aHas = a.time > 0;
            const bHas = b.time > 0;
            if (aHas && bHas) return b.time - a.time;
            if (aHas !== bHas) return aHas ? -1 : 1;
            return a.index - b.index;
        })
        .map(({ item }) => item);
}

/** 按日期+时间升序；无可靠时间的条目保持原数组相对顺序并靠后。 */
export function sortHistoryItemsOldestFirst(items: HistoryItem[], nowMs: number = Date.now()): HistoryItem[] {
    return items
        .map((item, index) => ({ item, index, time: getHistoryItemSortTime(item, nowMs) }))
        .sort((a, b) => {
            const aHas = a.time > 0;
            const bHas = b.time > 0;
            if (aHas && bHas) return a.time - b.time;
            if (aHas !== bHas) return aHas ? -1 : 1;
            return a.index - b.index;
        })
        .map(({ item }) => item);
}

/** @deprecated 使用 sortHistoryItemsNewestFirst */
export const sortHistoryByDateTimeDesc = sortHistoryItemsNewestFirst;

/**
 * 列表展示用时间：今天只显示时分秒；跨日带上月-日，避免只看钟点误以为同一天。
 * 优先用 timestamp / startTime，回退 item.time。
 */
export function formatHistoryItemDisplayTime(item: HistoryItem, nowMs: number = Date.now()): string {
    const ms = getHistoryItemSortTime(item);
    if (ms > 0) {
        const d = new Date(ms);
        const now = new Date(nowMs);
        const pad = (n: number) => String(n).padStart(2, '0');
        const hms = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        const sameDay =
            d.getFullYear() === now.getFullYear() &&
            d.getMonth() === now.getMonth() &&
            d.getDate() === now.getDate();
        if (sameDay) return hms;
        const sameYear = d.getFullYear() === now.getFullYear();
        if (sameYear) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hms}`;
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hms}`;
    }

    const timeStr = String(item.time || '').trim();
    if (timeStr.includes('T')) {
        const timePart = timeStr.split('T')[1] || '';
        return timePart.split('.')[0] || timeStr;
    }
    return timeStr;
}

/** 创建历史项时写入的时间字段，保证排序有绝对时间、展示仍可用 time */
export function createHistoryTimeFields(atMs: number = Date.now()): {
    time: string;
    startTime: number;
    timestamp: number;
} {
    return {
        time: new Date(atMs).toLocaleTimeString(),
        startTime: atMs,
        timestamp: atMs,
    };
}

/** 历史音频条目的本地缓存 assetId：优先 _audioAssetId，回退 _assetId */
export function getHistoryAudioAssetId(item: HistoryItem): string | undefined {
    const rec = item as HistoryItem & { _audioAssetId?: string };
    if (item.type === 'audio') {
        return rec._audioAssetId || item._assetId;
    }
    return rec._audioAssetId;
}

export function truncateMusicTitleForHistory(title: string | undefined): string | null {
    if (!title?.trim()) return null;
    const chars = Array.from(title.trim());
    if (chars.length <= 5) return chars.join('');
    return `${chars.slice(0, 5).join('')}...`;
}
