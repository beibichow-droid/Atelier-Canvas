/**
 * Production SQLite bridge.
 *
 * Desktop startup preloads every domain before React mounts so legacy synchronous
 * stores keep their API and restart recovery semantics. LocalStorage remains a
 * browser fallback and a short-lived desktop write-ahead fallback only.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauriEnvironment } from './tauriProxy';

export const PRODUCTION_STATE_DOMAINS = [
    'recipes',
    'triggers',
    'job_queue',
    'history',
    'run_checkpoints',
] as const;

export type ProductionStateDomain = typeof PRODUCTION_STATE_DOMAINS[number];

type DbStatus = {
    open: boolean;
    path: string;
    migratedDomains: string[];
};

export type PreloadedProductionState<T = unknown> = {
    ready: boolean;
    value: T | null;
};

let openPromise: Promise<boolean> | null = null;
let preloadPromise: Promise<boolean> | null = null;
let ready = false;
let preloadReady = false;
let openedPath: string | undefined;
const domainCache = new Map<ProductionStateDomain, unknown | null>();
const writePumps = new Map<ProductionStateDomain, Promise<void>>();
const writeVersions = new Map<ProductionStateDomain, number>();
const pendingWrites = new Map<ProductionStateDomain, {
    legacyKey: string;
    payload: unknown;
    version: number;
}>();

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

async function resolveDbPath(): Promise<string | undefined> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
        if (!root) return undefined;
        return `${root.replace(/[\\/]+$/, '').replace(/\\/g, '/')}/Production/production-state.sqlite`;
    } catch {
        return undefined;
    }
}

export async function ensureProductionStateSqlite(): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = await resolveDbPath();
    if (ready && openedPath === dbPath) return true;
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            const status = await invoke<DbStatus>('production_state_db_open', { dbPath: dbPath ?? null });
            ready = Boolean(status?.open);
            openedPath = dbPath;
            return ready;
        } catch (error) {
            console.warn('[productionStateSqlite] open failed:', error);
            ready = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

/** Load all domains once. Call this after the disk LocalStorage mirror hydrates and before React mounts. */
export async function preloadProductionStateSqlite(): Promise<boolean> {
    if (preloadReady) return ready;
    if (preloadPromise) return preloadPromise;
    preloadPromise = (async () => {
        if (!(await ensureProductionStateSqlite())) return false;
        try {
            const snapshot = await invoke<Record<string, unknown>>('production_state_db_get_all');
            for (const domain of PRODUCTION_STATE_DOMAINS) {
                domainCache.set(domain, Object.prototype.hasOwnProperty.call(snapshot || {}, domain)
                    ? snapshot[domain]
                    : null);
            }
            preloadReady = true;
            return true;
        } catch (error) {
            // Do not mark the cache ready: callers must retain the legacy fallback
            // rather than interpreting a damaged/unreadable database as empty.
            console.warn('[productionStateSqlite] preload failed:', error);
            return false;
        }
    })().finally(() => {
        preloadPromise = null;
    });
    return preloadPromise;
}

export function getPreloadedProductionState<T>(domain: ProductionStateDomain): PreloadedProductionState<T> {
    return {
        ready: preloadReady,
        value: preloadReady ? (domainCache.get(domain) as T | null | undefined) ?? null : null,
    };
}

export async function productionStateSqliteGet<T>(domain: ProductionStateDomain): Promise<T | null> {
    if (!(await ensureProductionStateSqlite())) return null;
    try {
        return await invoke<T | null>('production_state_db_get', { domain });
    } catch (error) {
        console.warn(`[productionStateSqlite] load ${domain} failed:`, error);
        return null;
    }
}

async function writeSqlite(domain: ProductionStateDomain, payload: unknown): Promise<boolean> {
    if (!(await ensureProductionStateSqlite())) return false;
    try {
        await invoke('production_state_db_set', { domain, payload, updatedAt: Date.now() });
        return true;
    } catch (error) {
        console.warn(`[productionStateSqlite] persist ${domain} failed:`, error);
        return false;
    }
}

function writeLegacyFallback(legacyKey: string, payload: unknown): void {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(legacyKey, JSON.stringify(payload));
        }
    } catch {
        /* quota / private mode: in-memory state remains usable */
    }
}

function clearLegacyFallback(legacyKey: string): void {
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(legacyKey);
    } catch {
        /* keep a harmless stale fallback if storage is unavailable */
    }
}

/**
 * Persist in program order. While one invoke is running, rapid changes collapse
 * into one latest snapshot. The fallback is removed only after that latest write
 * commits, so completion order cannot restore stale state or flood the backend.
 */
export function persistProductionState(
    domain: ProductionStateDomain,
    legacyKey: string,
    payload: unknown,
): void {
    domainCache.set(domain, payload);
    writeLegacyFallback(legacyKey, payload);

    if (!canUseSqlite()) return;
    const version = (writeVersions.get(domain) ?? 0) + 1;
    writeVersions.set(domain, version);
    pendingWrites.set(domain, { legacyKey, payload, version });
    if (writePumps.has(domain)) return;

    const pump = (async () => {
        while (pendingWrites.has(domain)) {
            const pending = pendingWrites.get(domain)!;
            pendingWrites.delete(domain);
            const committed = await writeSqlite(domain, pending.payload);
            if (
                committed
                && !pendingWrites.has(domain)
                && writeVersions.get(domain) === pending.version
            ) {
                clearLegacyFallback(pending.legacyKey);
            }
        }
    })();
    writePumps.set(domain, pump);
    void pump.finally(() => {
        if (writePumps.get(domain) === pump) writePumps.delete(domain);
    });
}

/** SQLite already has this domain, so its snapshot is authoritative over any stale fallback. */
export function clearMigratedProductionLegacyState(legacyKey: string): void {
    if (preloadReady) clearLegacyFallback(legacyKey);
}

export function isProductionStateSqliteAvailable(): boolean {
    return canUseSqlite();
}

/** Test-only cache isolation; does not mutate the real desktop database. */
export function resetProductionStateDomainCacheForTests(domain?: ProductionStateDomain): void {
    if (domain) {
        domainCache.delete(domain);
        writePumps.delete(domain);
        pendingWrites.delete(domain);
        writeVersions.delete(domain);
        return;
    }
    domainCache.clear();
    writePumps.clear();
    pendingWrites.clear();
    writeVersions.clear();
    preloadReady = false;
    ready = false;
    openedPath = undefined;
    openPromise = null;
    preloadPromise = null;
}

/** Test-only: emulate the snapshot that desktop preload receives from SQLite. */
export function seedPreloadedProductionStateForTests(
    domain: ProductionStateDomain,
    value: unknown | null,
): void {
    preloadReady = true;
    domainCache.set(domain, value);
}
