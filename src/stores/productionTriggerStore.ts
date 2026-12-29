import { useSyncExternalStore } from 'react';
import {
    createScheduleTrigger,
    createWatchFolderTrigger,
    normalizeProductionTrigger,
    normalizeProductionTriggerState,
    PRODUCTION_TRIGGER_LS_KEY,
    productionTriggerLimit,
    type ProductionTrigger,
    type ProductionTriggerState,
} from '../utils/productionTrigger';
import {
    clearMigratedProductionLegacyState,
    getPreloadedProductionState,
    persistProductionState,
    resetProductionStateDomainCacheForTests,
} from '../utils/productionStateSqlite';

type Listener = () => void;

let state: ProductionTriggerState = { notifyOnFailure: true, items: [] };
let hydrated = false;
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) listener();
}

function normalizeTriggerState(value: unknown): ProductionTriggerState {
    const normalized = normalizeProductionTriggerState(value);
    const byId = new Map<string, ProductionTrigger>();
    for (const item of normalized.items) {
        const previous = byId.get(item.id);
        if (!previous || item.updatedAt >= previous.updatedAt) byId.set(item.id, item);
    }
    return {
        notifyOnFailure: normalized.notifyOnFailure,
        items: [...byId.values()]
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, productionTriggerLimit()),
    };
}

function readLegacyDisk(): ProductionTriggerState {
    try {
        if (typeof localStorage === 'undefined') return state;
        const raw = localStorage.getItem(PRODUCTION_TRIGGER_LS_KEY);
        if (!raw) return state;
        return normalizeTriggerState(JSON.parse(raw));
    } catch {
        return state;
    }
}

function readDisk(): ProductionTriggerState {
    const sqlite = getPreloadedProductionState<unknown>('triggers');
    if (sqlite.ready && sqlite.value !== null) {
        clearMigratedProductionLegacyState(PRODUCTION_TRIGGER_LS_KEY);
        return normalizeTriggerState(sqlite.value);
    }
    const legacy = readLegacyDisk();
    if (sqlite.ready) persistProductionState('triggers', PRODUCTION_TRIGGER_LS_KEY, legacy);
    return legacy;
}

function writeDisk(next: ProductionTriggerState): void {
    state = normalizeTriggerState(next);
    persistProductionState('triggers', PRODUCTION_TRIGGER_LS_KEY, state);
}

function hydrate(): ProductionTriggerState {
    if (!hydrated) {
        state = readDisk();
        hydrated = true;
    }
    return state;
}

function commit(next: ProductionTriggerState): ProductionTriggerState {
    writeDisk(next);
    emit();
    return state;
}

export function subscribeProductionTriggers(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getProductionTriggerState(): ProductionTriggerState {
    return hydrate();
}

export function listProductionTriggers(): ProductionTrigger[] {
    return hydrate().items;
}

export function useProductionTriggerState(): ProductionTriggerState {
    return useSyncExternalStore(subscribeProductionTriggers, getProductionTriggerState, getProductionTriggerState);
}

export function setProductionFailureNotify(enabled: boolean): void {
    commit({ ...hydrate(), notifyOnFailure: enabled });
}

export function addScheduleTrigger(input: { recipeId: string; everyMinutes?: number }): ProductionTrigger {
    const item = createScheduleTrigger(input);
    commit({ ...hydrate(), items: [item, ...hydrate().items] });
    return item;
}

export function addWatchFolderTrigger(input: { recipeId: string; folderPath: string }): ProductionTrigger {
    const item = createWatchFolderTrigger(input);
    commit({ ...hydrate(), items: [item, ...hydrate().items] });
    return item;
}

export function updateProductionTrigger(id: string, patch: Partial<ProductionTrigger>): void {
    const now = Date.now();
    commit({
        ...hydrate(),
        items: hydrate().items.map((item) => {
            if (item.id !== id) return item;
            return normalizeProductionTrigger({ ...item, ...patch, id: item.id, kind: item.kind, updatedAt: now }, now)!;
        }),
    });
}

export function deleteProductionTrigger(id: string): void {
    commit({ ...hydrate(), items: hydrate().items.filter((item) => item.id !== id) });
}

/**
 * 将桌面后台扫描得到的运行字段合并回 UI 状态。
 * 配置字段仍以前端为准，避免后台旧快照覆盖用户刚修改的开关、Recipe 或目录。
 */
export function reconcileProductionTriggerRuntime(items: ProductionTrigger[]): boolean {
    const runtimeById = new Map(items.map((item) => [item.id, item]));
    let changed = false;
    const nextItems = hydrate().items.map((item) => {
        const runtime = runtimeById.get(item.id);
        if (!runtime) return item;
        const next: ProductionTrigger = {
            ...item,
            lastFiredAt: runtime.lastFiredAt,
            lastFingerprint: runtime.lastFingerprint,
            pendingFiles: runtime.pendingFiles,
            lastImportedFiles: runtime.lastImportedFiles,
            lastError: runtime.lastError,
            lastRunStatus: runtime.lastRunStatus,
            lastStartedAt: runtime.lastStartedAt,
            lastCompletedAt: runtime.lastCompletedAt,
            lastFireKey: runtime.lastFireKey,
            updatedAt: Math.max(item.updatedAt, runtime.updatedAt || 0),
        };
        const beforeRuntime = JSON.stringify([
            item.lastFiredAt,
            item.lastFingerprint,
            item.pendingFiles,
            item.lastImportedFiles,
            item.lastError,
            item.lastRunStatus,
            item.lastStartedAt,
            item.lastCompletedAt,
            item.lastFireKey,
            item.updatedAt,
        ]);
        const afterRuntime = JSON.stringify([
            next.lastFiredAt,
            next.lastFingerprint,
            next.pendingFiles,
            next.lastImportedFiles,
            next.lastError,
            next.lastRunStatus,
            next.lastStartedAt,
            next.lastCompletedAt,
            next.lastFireKey,
            next.updatedAt,
        ]);
        if (beforeRuntime !== afterRuntime) changed = true;
        return next;
    });
    if (!changed) return false;
    writeDisk({ ...hydrate(), items: nextItems });
    emit();
    return true;
}

export function resetProductionTriggersForTests(): void {
    state = { notifyOnFailure: true, items: [] };
    hydrated = true;
    resetProductionStateDomainCacheForTests('triggers');
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PRODUCTION_TRIGGER_LS_KEY);
    } catch {
        /* ignore */
    }
}

export function simulateProductionTriggersReloadForTests(): void {
    state = { notifyOnFailure: true, items: [] };
    hydrated = false;
}
