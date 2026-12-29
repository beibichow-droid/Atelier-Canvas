import { invoke } from '@tauri-apps/api/core';
import { ensureProductionStateSqlite } from '../../utils/productionStateSqlite';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { getUnavailableCacheLocation, isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { patternTools } from './patternCatalog';

type Draft = { state: string; updatedAt: number };
type Snapshot = { version: 2; tools: Record<string, Draft> };
type Backend = { read(): Promise<Snapshot | null>; write(snapshot: Snapshot): Promise<void> };
const legacyKey = (id: string) => `qiaodoumayi_pattern_studio_v1_${id}`;
let sessionId = 0;

/** Serial writes prevent an older slider value from committing after a newer one. */
export class PatternDraftStore {
    readonly sessionId = ++sessionId;
    private snapshot: Snapshot = { version: 2, tools: {} };
    private dirty = false;
    private pending: Promise<void> | null = null;
    private loaded = false;
    constructor(private backend: Backend) {}
    async load() {
        const saved = await this.backend.read();
        if (saved && (saved.version !== 2 || !saved.tools || typeof saved.tools !== 'object' || Array.isArray(saved.tools))) throw new Error('图案记录格式无法读取，请保留缓存后重试。');
        if (saved) this.snapshot = saved;
        this.loaded = true;
        // Only read legacy storage for migration. New operations never write there.
        const migrated: string[] = [];
        for (const tool of patternTools) {
            const raw = localStorage.getItem(legacyKey(tool.id));
            if (!raw) continue;
            if (!this.snapshot.tools[tool.id]) {
                try { const value = JSON.parse(raw); if (!value || typeof value !== 'object' || Array.isArray(value)) continue; }
                catch { continue; }
                this.snapshot.tools[tool.id] = { state: raw, updatedAt: Date.now() }; this.dirty = true;
            }
            migrated.push(legacyKey(tool.id));
        }
        if (this.dirty) await this.flush();
        for (const key of migrated) localStorage.removeItem(key);
        return this;
    }
    get(id: string): string | null { return this.snapshot.tools[id]?.state ?? null; }
    hasPendingChanges() { return this.dirty || this.pending !== null; }
    save(id: string, state: string) {
        if (!this.loaded) return Promise.reject(new Error('图案记录尚未读取，暂时不能覆盖保存。'));
        this.snapshot.tools[id] = { state, updatedAt: Date.now() }; this.dirty = true;
        return this.flush().then(() => this.dirty ? this.flush() : undefined);
    }
    flush(): Promise<void> {
        if (this.pending) return this.pending;
        if (!this.dirty) return Promise.resolve();
        this.pending = (async () => {
            while (this.dirty) {
                const copy: Snapshot = { version: 2, tools: { ...this.snapshot.tools } };
                this.dirty = false;
                try { await this.backend.write(copy); }
                catch (error) { this.dirty = true; throw error; }
            }
        })().finally(() => { this.pending = null; });
        return this.pending;
    }
}

async function currentScope() {
    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
    return String(localCacheManager.getDirectoryPathTauri() || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export async function openPatternDraftStore() {
    if (isTauriEnvironment()) {
        const scope = await currentScope();
        const check = async () => {
            if (isStorageTransactionActive() || getUnavailableCacheLocation()) throw new Error('缓存目录正在变更或不可用，请恢复连接后重试。');
            if (scope !== await currentScope()) throw new Error('缓存目录已变化，请重新打开图案工具。');
            if (!await ensureProductionStateSqlite()) throw new Error('无法打开图案 SQLite 记录，请检查缓存目录。');
            if (isStorageTransactionActive() || scope !== await currentScope()) throw new Error('缓存目录已变化，请稍后重试。');
        };
        return new PatternDraftStore({
            read: async () => { await check(); return invoke<Snapshot | null>('production_state_db_get', { domain: 'pattern_tools' }); },
            write: async payload => { await check(); await invoke('production_state_db_set', { domain: 'pattern_tools', payload, updatedAt: Date.now() }); },
        }).load();
    }
    // The browser preview has no Rust SQLite bridge; use transactional IndexedDB.
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('atelier-pattern-drafts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('drafts');
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const run = <T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((resolve, reject) => {
        const transaction = db.transaction('drafts', mode), request = operation(transaction.objectStore('drafts'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('图案记录写入失败。'));
    });
    return new PatternDraftStore({
        read: async () => (await run('readonly', store => store.get('session'))) ?? null,
        write: async snapshot => { await run('readwrite', store => store.put(snapshot, 'session')); },
    }).load();
}
