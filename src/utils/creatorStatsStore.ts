import type { HistoryItem } from '../types';
import type { CodexChatUsage } from './codexChat';
import { creatorHistoryActivity, creatorSavedUsageActivity, creatorTokenActivity, mergeCreatorActivity, type CreatorActivity, type SavedCreatorUsage } from './creatorStats';

export const CREATOR_STATS_CHANGED = 'atelier-creator-stats-changed';
export const CREATOR_STATS_ERROR = 'atelier-creator-stats-error';
let database: Promise<IDBDatabase> | undefined;
export function openCreatorDatabase(): Promise<IDBDatabase> {
    return database ||= new Promise((resolve, reject) => {
        const request = indexedDB.open('atelier-local-creator', 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('activity', { keyPath: 'id' });
            const meta = request.result.createObjectStore('meta', { keyPath: 'id' });
            meta.put({ id: 'tracking', at: Date.now() });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => { database = undefined; reject(request.error); };
    });
}

export async function putCreatorActivities(rows: CreatorActivity[]): Promise<void> {
    if (!rows.length) return;
    const db = await openCreatorDatabase();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('activity', 'readwrite'), store = tx.objectStore('activity');
        let changed = false;
        // Collapse duplicate snapshots before the transaction so one task has one row.
        const unique = new Map<string, CreatorActivity>();
        for (const row of rows) unique.set(row.id, mergeCreatorActivity(unique.get(row.id), row));
        for (const row of unique.values()) {
            const request = store.get(row.id);
            request.onsuccess = () => {
                const next = mergeCreatorActivity(request.result, row);
                if (JSON.stringify(request.result) === JSON.stringify(next)) return;
                store.put(next); changed = true;
            };
        }
        tx.oncomplete = () => { if (changed) window.dispatchEvent(new Event(CREATOR_STATS_CHANGED)); resolve(); };
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('创作统计保存失败'));
    });
}
export async function readCreatorActivities(): Promise<CreatorActivity[]> {
    const db = await openCreatorDatabase();
    return new Promise((resolve, reject) => {
        const request = db.transaction('activity').objectStore('activity').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
export async function readCreatorMeta<T>(id: string): Promise<T | undefined> {
    const db = await openCreatorDatabase();
    return new Promise((resolve, reject) => {
        const request = db.transaction('meta').objectStore('meta').get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
export async function writeCreatorMeta(id: string, value: object): Promise<void> {
    const db = await openCreatorDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ ...value, id });
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('本地资料保存失败'));
    });
}
function report(error: unknown) {
    console.warn('[CreatorStats] 本地统计写入失败:', error);
    window.dispatchEvent(new Event(CREATOR_STATS_ERROR));
}
export function recordCreatorHistory(items: HistoryItem[]): void {
    if (typeof indexedDB === 'undefined') return;
    const rows = items.map(creatorHistoryActivity).filter((row): row is CreatorActivity => !!row);
    void putCreatorActivities(rows).catch(report);
}
export function recordCreatorUsage(id: string, usage: CodexChatUsage | null | undefined, at = Date.now()): void {
    if (!usage || typeof indexedDB === 'undefined') return;
    void putCreatorActivities([creatorTokenActivity(id, usage, at)]).catch(report);
}
const usageRequests = new WeakMap<object, { id: string; at: number }>();
export function recordCreatorResponseUsage(owner: object, usage: CodexChatUsage | null | undefined): void {
    if (!usage || typeof indexedDB === 'undefined') return;
    let request = usageRequests.get(owner);
    if (!request) { request = { id: crypto.randomUUID(), at: Date.now() }; usageRequests.set(owner, request); }
    recordCreatorUsage(request.id, usage, request.at);
}

/** Read both local and OSS indexes; only numeric facts enter this local database. */
export async function backfillCreatorHistory(signal: AbortSignal): Promise<void> {
    const { loadHistoryPage } = await import('./historyPersistence');
    for (const storageMode of ['local', 'oss'] as const) {
        let offset = 0;
        while (!signal.aborted) {
            const page = await loadHistoryPage({ storageMode, offset, limit: 500 });
            if (signal.aborted) return;
            await putCreatorActivities(page.items.map(creatorHistoryActivity).filter((row): row is CreatorActivity => !!row));
            if (!page.hasMore) break;
            if (page.limit <= 0) throw new Error('历史分页读取失败');
            offset += page.limit;
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    }
}

export async function backfillCreatorTokens(signal: AbortSignal): Promise<void> {
    const tracking = await readCreatorMeta<{ at: number }>('tracking');
    if (!tracking) return;
    const { getStudioHomeThreads } = await import('../app/studioShell/studioHomeThreads');
    const { readLocalSkillRecord } = await import('./localSkillSessionDb');
    const save = async (messages: SavedCreatorUsage[] = []) => {
        if (signal.aborted) return;
        await putCreatorActivities(messages.map(message => creatorSavedUsageActivity(message, tracking.at)).filter((row): row is CreatorActivity => !!row));
    };
    for (const thread of getStudioHomeThreads()) {
        if (signal.aborted) return;
        if (thread.kind !== 'local-skill') continue;
        const record = await readLocalSkillRecord<{ messages: SavedCreatorUsage[] }>(`thread:${thread.id}`);
        await save(record?.messages);
    }
    // The older local index can retain settled rounds absent from the runtime database.
    let buckets: Array<{ messages?: SavedCreatorUsage[] }> = [];
    try { buckets = Object.values(JSON.parse(localStorage.getItem('qiaodoumayi_studio_home_local_skill') || '{}').byRoot || {}); } catch { /* A missing legacy index has no usage to recover. */ }
    for (const bucket of buckets) await save(bucket.messages);
}
