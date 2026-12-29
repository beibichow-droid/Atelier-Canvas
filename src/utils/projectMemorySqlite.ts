/**
 * Project Memory SQLite bridge. The desktop app uses SQLite as source of truth;
 * browser/dev builds keep the existing localStorage fallback.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauriEnvironment } from './tauriProxy';

export type ProjectMemoryUsageWrite = {
    id: string;
    memoryId: string;
    projectId?: string | null;
    agent: 'canvas' | 'local-skill';
    runId?: string | null;
    query?: string | null;
    usedAt: number;
};

type DbStatus = { open: boolean; path: string; usageCount: number };

let openPromise: Promise<boolean> | null = null;
let ready = false;
let openedPath: string | undefined;
let resolvedDbPath: string | null = null;
let switchedFromSnapshot: unknown = null;

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

async function resolveDbPath(): Promise<string | undefined> {
    try {
        const cacheMod = await import('../hooks/useCacheDirectory');
        if (typeof cacheMod.ensureCacheRootReadyForWrite === 'function') {
            await cacheMod.ensureCacheRootReadyForWrite();
        }
        const root = String(cacheMod.localCacheManager.getDirectoryPathTauri() || '').trim();
        if (!root) return undefined;
        return `${root.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/Memory/project-memory.sqlite`;
    } catch {
        return undefined;
    }
}

export async function ensureProjectMemorySqlite(): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = await resolveDbPath();
    if (ready && openedPath === dbPath) return true;
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            // Switching cache directory after startup: capture existing DB snapshot before re-opening.
            if (ready && openedPath !== dbPath) {
                try {
                    const prev = await invoke<unknown>('project_memory_db_get_state');
                    if (prev) switchedFromSnapshot = prev;
                } catch {
                    // ignore old db read failure; caller still keeps localStorage snapshot
                }
            }
            const status = await invoke<DbStatus>('project_memory_db_open', { dbPath: dbPath ?? null });
            ready = Boolean(status?.open);
            openedPath = dbPath;
            resolvedDbPath = status?.path || dbPath || null;
            return ready;
        } catch (error) {
            console.warn('[projectMemorySqlite] open failed:', error);
            ready = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

export function getProjectMemoryDbPath(): string | null {
    return resolvedDbPath;
}

export function consumeMigratedSqliteState<T>(): T | null {
    const value = switchedFromSnapshot as T | null;
    switchedFromSnapshot = null;
    return value;
}

export async function projectMemorySqliteGetState<T>(): Promise<T | null> {
    if (!(await ensureProjectMemorySqlite())) return null;
    try {
        return await invoke<T | null>('project_memory_db_get_state');
    } catch (error) {
        console.warn('[projectMemorySqlite] load failed:', error);
        return null;
    }
}

export async function projectMemorySqliteSetState(payload: unknown): Promise<boolean> {
    if (!(await ensureProjectMemorySqlite())) return false;
    try {
        await invoke('project_memory_db_set_state', { payload, updatedAt: Date.now() });
        return true;
    } catch (error) {
        console.warn('[projectMemorySqlite] persist failed:', error);
        return false;
    }
}

export async function projectMemorySqliteRecordUsage(items: ProjectMemoryUsageWrite[]): Promise<void> {
    if (!items.length || !(await ensureProjectMemorySqlite())) return;
    try {
        await invoke('project_memory_db_record_usage', { items });
    } catch (error) {
        console.warn('[projectMemorySqlite] record usage failed:', error);
    }
}

export function isProjectMemorySqliteAvailable(): boolean {
    return canUseSqlite();
}
