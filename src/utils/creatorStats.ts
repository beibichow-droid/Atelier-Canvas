import type { HistoryItem } from '../types';
import type { CodexChatUsage } from './codexChat';
import { getHistoryItemSortTime } from './historySort';

export type CreatorActivity = { id: string; at: number; images: number; videos: number; input: number; output: number; reported: number };
export type CreatorMetric = 'works' | 'images' | 'videos' | 'tokens';
export type CreatorDay = { date: string; images: number; videos: number; input: number; output: number; reported: number };
export type CreatorRange = '1' | '30' | '90' | '365' | 'all';

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
export function creatorDate(value: number | Date): string {
    const date = new Date(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function creatorDateOffset(date: Date, days: number): Date {
    const next = new Date(date); next.setHours(12, 0, 0, 0); next.setDate(next.getDate() + days); return next;
}

export function creatorHistoryActivity(item: HistoryItem): CreatorActivity | null {
    if (!item.id || item.status !== 'completed' || (item.type !== 'image' && item.type !== 'video')) return null;
    // One history row can hold a batch. Asset IDs and URLs describe the same slots.
    const slots = Math.max(new Set(item.mjImages?.filter(Boolean)).size, new Set(item._mjAssetIds?.filter(Boolean)).size);
    if (!slots && !item.url && !item.originalUrl && !item._assetId && !item.localFilePath && !item._ossRemoteUrl) return null;
    const amount = Math.max(1, slots);
    return { id: `media:${item.id}`, at: getHistoryItemSortTime(item), images: item.type === 'image' ? amount : 0, videos: item.type === 'video' ? amount : 0, input: 0, output: 0, reported: 0 };
}

export function creatorTokenActivity(id: string, usage: CodexChatUsage, at: number): CreatorActivity {
    // Normalized input includes cache traffic; reasoning is already part of output.
    return { id: `tokens:${id}`, at, images: 0, videos: 0, input: Math.max(count(usage.inputTokens), count(usage.cachedInputTokens) + count(usage.cacheWriteTokens)), output: count(usage.outputTokens), reported: 1 };
}

export type SavedCreatorUsage = { id: string; role: string; timestamp: number; endedAt?: number; outcome?: string; usage?: CodexChatUsage; usageLedger?: { uncachedInput: number; cacheRead: number; cacheWrite?: number; output: number } };
export function creatorSavedUsageActivity(message: SavedCreatorUsage, trackingStartedAt: number): CreatorActivity | null {
    // Only settled rounds from before tracking began; current callbacks already record each request.
    if (message.role !== 'assistant' || !message.endedAt || message.endedAt >= trackingStartedAt || message.outcome === 'running') return null;
    const ledger = message.usageLedger;
    const usage = ledger ? { inputTokens: count(ledger.uncachedInput) + count(ledger.cacheRead) + count(ledger.cacheWrite), cachedInputTokens: 0, outputTokens: count(ledger.output) } : message.usage;
    return usage ? creatorTokenActivity(`saved:${message.id}`, usage, message.endedAt) : null;
}

export function mergeCreatorActivity(previous: CreatorActivity | undefined, next: CreatorActivity): CreatorActivity {
    if (!previous) return next;
    return { ...next, at: previous.at || next.at, images: Math.max(previous.images, next.images), videos: Math.max(previous.videos, next.videos), input: Math.max(previous.input, next.input), output: Math.max(previous.output, next.output), reported: Math.max(previous.reported, next.reported) };
}

export function creatorMetricValue(day: CreatorDay, metric: CreatorMetric): number {
    return metric === 'works' ? day.images + day.videos : metric === 'tokens' ? day.input + day.output : day[metric];
}
export function creatorHeatLevel(value: number, max: number): number {
    return value <= 0 ? 0 : Math.max(1, Math.min(4, Math.ceil(value / Math.max(1, max) * 4)));
}
export function formatCreatorCount(value: number): string {
    if (value >= 100000000) return `${Number((value / 100000000).toFixed(1))}亿`;
    if (value >= 10000) return `${Number((value / 10000).toFixed(1))}万`;
    return value.toLocaleString('zh-CN');
}
export function summarizeCreatorActivity(records: CreatorActivity[], range: CreatorRange = 'all', now = new Date()) {
    const today = creatorDate(now);
    const since = range === 'all' ? '' : creatorDate(creatorDateOffset(now, 1 - Number(range)));
    const days = new Map<string, CreatorDay>();
    const total: CreatorDay = { date: '', images: 0, videos: 0, input: 0, output: 0, reported: 0 };
    let undated = 0;
    const unique = new Map<string, CreatorActivity>();
    for (const row of records) unique.set(row.id, mergeCreatorActivity(unique.get(row.id), row));
    for (const row of unique.values()) {
        const date = row.at > 0 ? creatorDate(row.at) : '';
        if (date > today || (since && date < since)) continue;
        if (!date) undated += row.images + row.videos;
        const day = days.get(date) || { date, images: 0, videos: 0, input: 0, output: 0, reported: 0 };
        for (const key of ['images', 'videos', 'input', 'output', 'reported'] as const) { day[key] += count(row[key]); total[key] += count(row[key]); }
        if (date) days.set(date, day);
    }
    const activeDates = [...days.values()].filter(day => day.images + day.videos + day.input + day.output > 0).map(day => day.date).sort();
    let longest = 0, streak = 0, previous = '';
    for (const date of activeDates) {
        streak = previous === creatorDate(creatorDateOffset(new Date(`${date}T12:00:00`), -1)) ? streak + 1 : 1;
        longest = Math.max(longest, streak); previous = date;
    }
    const active = new Set(activeDates);
    let current = 0, cursor = active.has(today) ? now : creatorDateOffset(now, -1);
    while (active.has(creatorDate(cursor))) { current++; cursor = creatorDateOffset(cursor, -1); }
    const heatmap: CreatorDay[] = [];
    // 53 calendar weeks ending in the current week. Future cells stay blank.
    const end = creatorDateOffset(now, 6 - (now.getDay() + 6) % 7);
    for (let i = 370; i >= 0; i--) {
        const date = creatorDate(creatorDateOffset(end, -i));
        heatmap.push(days.get(date) || { date, images: 0, videos: 0, input: 0, output: 0, reported: 0 });
    }
    return { total, days, heatmap, current, longest, activeDays: activeDates.length, undated, since, today };
}
export type CreatorSummary = ReturnType<typeof summarizeCreatorActivity>;
