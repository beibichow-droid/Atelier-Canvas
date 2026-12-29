/**
 * Production 历史中心：归档每次任务的输入、产物、审批和修改记录。
 * 只展示任务数量、完成数、运行时间、成功/失败、当前步骤和并发占用，不存金额。
 */

import type { ProductionJob } from './productionJobQueue';
import { countProductionOccupancy, formatProductionDuration } from './productionJobQueue';
import {
    normalizeProductionRun,
    productionRunMaxConcurrentJobs,
    type ProductionApproval,
    type ProductionArtifact,
    type ProductionChangeSet,
    type ProductionRun,
    type ProductionRunEvent,
    type ProductionRunStatus,
} from './productionRun';
import {
    clearMigratedProductionLegacyState,
    getPreloadedProductionState,
    persistProductionState,
    resetProductionStateDomainCacheForTests,
} from './productionStateSqlite';

export const PRODUCTION_HISTORY_LS_KEY = 'qiaodoumayi_production_history_v1';

export type ProductionHistoryRecord = {
    version: 1;
    runId: string;
    projectId: string | null;
    name: string;
    goal: string;
    status: ProductionRunStatus;
    taskCount: number;
    completedCount: number;
    runtimeMs: number;
    currentStep: string;
    occupancy: { running: number; queued: number; maxConcurrent: number };
    startedAt: number;
    updatedAt: number;
    completedAt?: number;
    scopeLabel: string;
    artifacts: ProductionArtifact[];
    approvals: ProductionApproval[];
    changeSets: ProductionChangeSet[];
    events: ProductionRunEvent[];
    jobs: Array<
        Pick<ProductionJob, 'id' | 'taskId' | 'nodeId' | 'status' | 'currentStep' | 'priority' | 'lastError' | 'retryOf'>
        & { action?: ProductionJob['action'] }
    >;
    delivery?: ProductionRun['delivery'];
};

export type ProductionHistoryFilter = {
    projectId?: string | null;
    status?: ProductionRunStatus | 'all';
    range?: 'today' | '7d' | 'all';
};

const MAX_RECORDS = 80;

function text(value: unknown, max = 240): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function productionRunRuntimeMs(run: Pick<ProductionRun, 'startedAt' | 'updatedAt' | 'completedAt'>, now = Date.now()): number {
    const end = run.completedAt ?? run.updatedAt ?? now;
    return Math.max(0, end - (run.startedAt || end));
}

export function productionHistoryCurrentStep(run: ProductionRun, jobs: ProductionJob[] = []): string {
    const runningJob = jobs.find((job) => job.status === 'running');
    if (runningJob) return runningJob.currentStep;
    const queuedJob = jobs.find((job) => job.status === 'queued');
    if (queuedJob) return queuedJob.currentStep;
    const failedJob = [...jobs].reverse().find((job) => job.status === 'failed');
    if (failedJob) return failedJob.currentStep;
    return run.events[run.events.length - 1]?.summary || run.preflight.summary || run.status;
}

export function compactProductionHistoryRecord(
    run: ProductionRun,
    jobs: ProductionJob[] = [],
    now = Date.now(),
): ProductionHistoryRecord {
    const runJobs = jobs.filter((job) => job.runId === run.id);
    const occupancy = countProductionOccupancy(runJobs, productionRunMaxConcurrentJobs(run));
    const completedCount = run.tasks.filter((task) => task.status === 'completed').length
        || runJobs.filter((job) => job.status === 'completed').length;
    return {
        version: 1,
        runId: run.id,
        projectId: run.projectId,
        name: run.name,
        goal: run.goal,
        status: run.status,
        taskCount: Math.max(run.tasks.length, runJobs.length),
        completedCount,
        runtimeMs: productionRunRuntimeMs(run, now),
        currentStep: productionHistoryCurrentStep(run, runJobs),
        occupancy: {
            running: occupancy.running,
            queued: occupancy.queued,
            maxConcurrent: occupancy.maxConcurrent,
        },
        startedAt: run.startedAt,
        updatedAt: run.updatedAt,
        completedAt: run.completedAt,
        scopeLabel: run.scope.label,
        artifacts: run.artifacts.slice(-80),
        approvals: run.approvals.slice(-40),
        changeSets: run.changeSets.slice(-40),
        events: run.events.slice(-80),
        jobs: runJobs.slice(-80).map((job) => ({
            id: job.id,
            taskId: job.taskId,
            nodeId: job.nodeId,
            action: job.action,
            status: job.status,
            currentStep: job.currentStep,
            priority: job.priority,
            lastError: job.lastError,
            retryOf: job.retryOf,
        })),
        delivery: run.delivery,
    };
}

export function normalizeProductionHistoryRecord(value: unknown): ProductionHistoryRecord | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    const run = raw.run && typeof raw.run === 'object'
        ? normalizeProductionRun(raw.run)
        : normalizeProductionRun({
            ...raw,
            id: raw.id || raw.runId,
            goal: raw.goal || '生产任务',
            scope: raw.scope || {
                kind: 'project',
                projectId: raw.projectId ?? null,
                nodeIds: [],
                label: raw.scopeLabel || '整个项目',
                capturedStateVersion: 0,
            },
            tasks: raw.tasks || [],
            preflight: raw.preflight || { summary: raw.currentStep || '生产任务' },
        });
    if (!run && !text(raw.runId, 128)) return null;
    const runId = text(raw.runId, 128) || run?.id || '';
    if (!runId) return null;
    const occupancyRaw = raw.occupancy && typeof raw.occupancy === 'object'
        ? raw.occupancy as Record<string, unknown>
        : {};
    return {
        version: 1,
        runId,
        projectId: raw.projectId == null || text(raw.projectId, 128) === ''
            ? run?.projectId ?? null
            : text(raw.projectId, 128),
        name: text(raw.name, 120) || run?.name || '生产任务',
        goal: text(raw.goal, 600) || run?.goal || '',
        status: (run?.status || String(raw.status || 'planning')) as ProductionRunStatus,
        taskCount: Math.max(0, Number(raw.taskCount) || run?.tasks.length || 0),
        completedCount: Math.max(0, Number(raw.completedCount) || 0),
        runtimeMs: Math.max(0, Number(raw.runtimeMs) || (run ? productionRunRuntimeMs(run) : 0)),
        currentStep: text(raw.currentStep, 300) || run?.events[run.events.length - 1]?.summary || '',
        occupancy: {
            running: Math.max(0, Number(occupancyRaw.running) || 0),
            queued: Math.max(0, Number(occupancyRaw.queued) || 0),
            maxConcurrent: Math.max(1, Math.min(
                12,
                Number(occupancyRaw.maxConcurrent) || (run ? productionRunMaxConcurrentJobs(run) : 3),
            )),
        },
        startedAt: Number(raw.startedAt) || run?.startedAt || Date.now(),
        updatedAt: Number(raw.updatedAt) || run?.updatedAt || Date.now(),
        completedAt: Number.isFinite(Number(raw.completedAt)) ? Number(raw.completedAt) : run?.completedAt,
        scopeLabel: text(raw.scopeLabel, 120) || run?.scope.label || '整个项目',
        artifacts: run?.artifacts ?? [],
        approvals: run?.approvals ?? [],
        changeSets: run?.changeSets ?? [],
        events: run?.events ?? [],
        jobs: Array.isArray(raw.jobs)
            ? raw.jobs.filter((item): item is ProductionHistoryRecord['jobs'][number] => Boolean(item) && typeof item === 'object').slice(-80)
            : [],
        delivery: run?.delivery,
    };
}

export function filterProductionHistory(
    records: ProductionHistoryRecord[],
    filter: ProductionHistoryFilter,
    now = Date.now(),
): ProductionHistoryRecord[] {
    const start = filter.range === 'today'
        ? new Date(now).setHours(0, 0, 0, 0)
        : filter.range === '7d'
            ? now - 7 * 24 * 60 * 60 * 1000
            : 0;
    return records.filter((record) => {
        if (filter.projectId && record.projectId !== filter.projectId) return false;
        if (filter.status && filter.status !== 'all' && record.status !== filter.status) return false;
        if (start && record.updatedAt < start) return false;
        return true;
    }).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function describeProductionChangeSet(change: ProductionChangeSet): string {
    return `Before v${change.beforeRevision} → After v${change.afterRevision} · ${change.nodeIds.length} 个节点${change.destructive ? ' · 含破坏性操作' : ''}`;
}

export function formatProductionHistoryStats(record: ProductionHistoryRecord): {
    taskCount: number;
    completedCount: number;
    runtime: string;
    status: ProductionRunStatus;
    currentStep: string;
    occupancy: string;
} {
    return {
        taskCount: record.taskCount,
        completedCount: record.completedCount,
        runtime: formatProductionDuration(record.runtimeMs),
        status: record.status,
        currentStep: record.currentStep,
        occupancy: `${record.occupancy.running}/${record.occupancy.maxConcurrent} 并发 · ${record.occupancy.queued} 排队`,
    };
}

function normalizeHistoryList(value: unknown): ProductionHistoryRecord[] {
    if (!Array.isArray(value)) return [];
    const byRunId = new Map<string, ProductionHistoryRecord>();
    for (const raw of value) {
        const item = normalizeProductionHistoryRecord(raw);
        if (!item) continue;
        const previous = byRunId.get(item.runId);
        if (!previous || item.updatedAt >= previous.updatedAt) byRunId.set(item.runId, item);
    }
    return [...byRunId.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_RECORDS);
}

function readLegacyDisk(): ProductionHistoryRecord[] {
    try {
        if (typeof localStorage === 'undefined') return memoryRecords;
        const raw = localStorage.getItem(PRODUCTION_HISTORY_LS_KEY);
        if (!raw) return memoryRecords;
        return normalizeHistoryList(JSON.parse(raw));
    } catch {
        return memoryRecords;
    }
}

function readDisk(): ProductionHistoryRecord[] {
    const sqlite = getPreloadedProductionState<unknown>('history');
    if (sqlite.ready && sqlite.value !== null) {
        clearMigratedProductionLegacyState(PRODUCTION_HISTORY_LS_KEY);
        return normalizeHistoryList(sqlite.value);
    }
    const legacy = readLegacyDisk();
    if (sqlite.ready) persistProductionState('history', PRODUCTION_HISTORY_LS_KEY, legacy);
    return legacy;
}

function writeDisk(records: ProductionHistoryRecord[]): void {
    memoryRecords = normalizeHistoryList(records);
    persistProductionState('history', PRODUCTION_HISTORY_LS_KEY, memoryRecords);
}

let memoryRecords: ProductionHistoryRecord[] = [];
let hydrated = false;
const listeners = new Set<() => void>();

function emit(): void {
    for (const listener of listeners) listener();
}

export function subscribeProductionHistory(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function hydrate(): ProductionHistoryRecord[] {
    if (!hydrated) {
        memoryRecords = readDisk();
        hydrated = true;
    }
    return memoryRecords;
}

export function listProductionHistory(): ProductionHistoryRecord[] {
    return hydrate();
}

export function archiveProductionHistoryRecord(
    run?: ProductionRun | null,
    jobs: ProductionJob[] = [],
): ProductionHistoryRecord | null {
    if (!run) return null;
    const record = compactProductionHistoryRecord(run, jobs);
    const records = hydrate().filter((item) => item.runId !== record.runId);
    records.unshift(record);
    writeDisk(records);
    emit();
    return record;
}

export function getProductionHistoryRecord(runId: string): ProductionHistoryRecord | null {
    return hydrate().find((item) => item.runId === runId) ?? null;
}

/** 删除一条任务记录；只移除生产元数据，不删除已经生成的画布节点或文件。 */
export function deleteProductionHistoryRecord(runId: string): boolean {
    const id = text(runId, 128);
    if (!id) return false;
    const records = hydrate();
    if (!records.some((item) => item.runId === id)) return false;
    writeDisk(records.filter((item) => item.runId !== id));
    emit();
    return true;
}

export function resetProductionHistoryForTests(): void {
    memoryRecords = [];
    hydrated = true;
    resetProductionStateDomainCacheForTests('history');
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PRODUCTION_HISTORY_LS_KEY);
    } catch {
        /* ignore */
    }
}

export function simulateProductionHistoryReloadForTests(): void {
    memoryRecords = [];
    hydrated = false;
}
